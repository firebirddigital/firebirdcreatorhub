import { createRecords, updateRecords } from "./airtable";
import { fetchInstagramStats, fetchTikTokStats, type PostAuthor, type PostResult } from "./apify";
import {
  CREATOR_FIELDS as CRF,
  TABLES,
  isSampleMode,
} from "./config";
import { getCreators, getPosts } from "./data";
import { addCreatorsToCampaign } from "./roster";
import { addSnapshots, updatePosts, type PostPatch } from "./post-store";
import { postKey } from "./social";
import type { Snapshot, Stats } from "./types";
import { fetchYouTubeStats } from "./youtube";

export interface RefreshResult {
  checked: number;
  updated: number;
  creatorsMatched: number;
  creatorsCreated: number;
  missed: string[];
  errors: string[];
}

const authorKey = (a: PostAuthor) => `${a.platform}:${a.handle.toLowerCase()}`;

/**
 * Fetches fresh stats for live posts, writes them onto each post and logs a snapshot.
 * Posts with no creator are matched to the Creators table by handle; unknown handles become
 * new creators. Matched creators are added to the post's campaign.
 * Scope with campaignId (one campaign) or postIds (specific posts); no scope = every live post.
 */
export async function refreshStats(opts: { campaignId?: string; postIds?: string[] } = {}): Promise<RefreshResult> {
  if (isSampleMode()) {
    return { checked: 0, updated: 0, creatorsMatched: 0, creatorsCreated: 0, missed: [], errors: ["Sample mode: connect Airtable first."] };
  }

  const posts = (await getPosts({ fresh: true })).filter(
    (p) =>
      p.status === "Live" &&
      (!opts.campaignId || p.campaignId === opts.campaignId) &&
      (!opts.postIds || opts.postIds.includes(p.id)),
  );

  const errors: string[] = [];
  const results = new Map<string, PostResult>();
  const igUrls = posts.filter((p) => p.platform === "instagram").map((p) => p.url);
  const ttUrls = posts.filter((p) => p.platform === "tiktok").map((p) => p.url);
  const ytUrls = posts.filter((p) => p.platform === "youtube").map((p) => p.url);

  const [ig, tt, yt] = await Promise.allSettled([
    fetchInstagramStats(igUrls),
    fetchTikTokStats(ttUrls),
    fetchYouTubeStats(ytUrls),
  ]);
  if (ig.status === "fulfilled") ig.value.forEach((v, k) => results.set(k, v));
  else errors.push(`Instagram: ${ig.reason instanceof Error ? ig.reason.message : ig.reason}`);
  if (tt.status === "fulfilled") tt.value.forEach((v, k) => results.set(k, v));
  else errors.push(`TikTok: ${tt.reason instanceof Error ? tt.reason.message : tt.reason}`);
  if (yt.status === "fulfilled") yt.value.forEach((v, k) => results.set(k, v));
  else errors.push(`YouTube: ${yt.reason instanceof Error ? yt.reason.message : yt.reason}`);

  // ---- Match post authors to creators ----
  const creators = await getCreators({ fresh: true });
  const creatorByHandle = new Map<string, string>();
  for (const c of creators) {
    if (c.instagram) creatorByHandle.set(`instagram:${c.instagram.toLowerCase()}`, c.id);
    if (c.tiktok) creatorByHandle.set(`tiktok:${c.tiktok.toLowerCase()}`, c.id);
  }

  const newAuthors = new Map<string, PostAuthor>();
  for (const p of posts) {
    const a = results.get(postKey(p.url))?.author;
    if (!p.creatorId && a && !creatorByHandle.has(authorKey(a))) newAuthors.set(authorKey(a), a);
  }

  let creatorsCreated = 0;
  if (newAuthors.size) {
    const authors = [...newAuthors.values()];
    // If Airtable won't take new creators (say the base is at its record limit), still save the stats:
    // those posts just stay unassigned until the next refresh can add their creators.
    const created = await createRecords(
      TABLES.creators,
      authors.map((a) => ({
        fields: {
          [CRF.name]: a.name ?? a.handle,
          [a.platform === "instagram" ? CRF.instagram : CRF.tiktok]: a.handle,
          ...(a.followers
            ? { [a.platform === "instagram" ? CRF.instagramFollowers : CRF.tiktokFollowers]: a.followers }
            : {}),
          [CRF.notes]: "Added automatically from a campaign post. Add tags and rate.",
        },
      })),
    ).catch((e) => {
      errors.push(`New creators: ${e instanceof Error ? e.message : String(e)}`);
      return [] as { id: string }[];
    });
    created.forEach((rec, i) => creatorByHandle.set(authorKey(authors[i]), rec.id));
    creatorsCreated = created.length;
  }

  // ---- Write stats, creator links and snapshots ----
  const now = new Date().toISOString();
  const postUpdates: { id: string; patch: PostPatch }[] = [];
  const snapshots: Omit<Snapshot, "id">[] = [];
  const followerUpdates = new Map<string, Record<string, unknown>>();
  const campaignAdds = new Map<string, Set<string>>();
  const missed: string[] = [];
  let creatorsMatched = 0;

  for (const p of posts) {
    const platformFailed =
      (p.platform === "instagram" && ig.status === "rejected") ||
      (p.platform === "tiktok" && tt.status === "rejected") ||
      (p.platform === "youtube" && yt.status === "rejected");
    if (platformFailed) continue;

    const r = results.get(postKey(p.url));
    if (!r) {
      missed.push(p.url);
      postUpdates.push({ id: p.id, patch: { refreshNote: "No stats returned. Check the link is public and correct." } });
      continue;
    }

    const fields: PostPatch & Stats = {
      // Counts only go up on live posts; ignore a scraper glitch that reports zero.
      views: r.views || p.views,
      likes: r.likes || p.likes,
      comments: r.comments || p.comments,
      shares: r.shares || p.shares,
      lastRefreshed: now,
      refreshNote: undefined,
    };

    let creatorId = p.creatorId;
    if (!creatorId && r.author) {
      creatorId = creatorByHandle.get(authorKey(r.author));
      if (creatorId) {
        fields.creatorId = creatorId;
        creatorsMatched++;
      }
    }
    if (creatorId && r.author?.followers) {
      followerUpdates.set(creatorId, {
        ...followerUpdates.get(creatorId),
        [r.author.platform === "instagram" ? CRF.instagramFollowers : CRF.tiktokFollowers]: r.author.followers,
      });
    }
    if (creatorId && p.campaignId) {
      campaignAdds.set(p.campaignId, (campaignAdds.get(p.campaignId) ?? new Set()).add(creatorId));
    }

    postUpdates.push({ id: p.id, patch: fields });
    snapshots.push({
      postId: p.id,
      campaignId: p.campaignId,
      capturedAt: now,
      views: fields.views,
      likes: fields.likes,
      comments: fields.comments,
      shares: fields.shares,
    });
  }

  // Posts and their history live on the hub's disk (lib/post-store), not in Airtable.
  await updatePosts(postUpdates);
  await addSnapshots(snapshots);

  // Keep follower counts current; failures here shouldn't fail the refresh
  try {
    if (followerUpdates.size) {
      await updateRecords(
        TABLES.creators,
        [...followerUpdates].map(([id, fields]) => ({ id, fields })),
      );
    }
    // Creators found on live posts are booked on the campaign roster as approved
    for (const [campaignId, creatorIds] of campaignAdds) {
      await addCreatorsToCampaign(campaignId, [...creatorIds], "Approved");
    }
  } catch (e) {
    errors.push(`Creator details: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { checked: posts.length, updated: snapshots.length, creatorsMatched, creatorsCreated, missed, errors };
}
