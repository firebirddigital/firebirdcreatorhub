import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { isSampleMode } from "@/lib/config";
import { getPosts } from "@/lib/data";
import { refreshStats } from "@/lib/refresh";
import { addPosts, listPosts, postStoreMeta } from "@/lib/post-store";
import { detectPlatform, postKey } from "@/lib/social";

export const maxDuration = 300;

const MAX_LINKS = 100;

type Skipped = { url: string; reason: "duplicate" | "unsupported" };

// Team only (middleware). Where posts are kept: when the one-time copy from Airtable ran and what's stored now.
export async function GET() {
  if (isSampleMode()) return NextResponse.json({ sample: true });
  const posts = await listPosts();
  return NextResponse.json({ store: "hub disk", ...(await postStoreMeta()), posts: posts.length });
}

// Adds one or more live post links to a campaign, then pulls their first stats straight away.
export async function POST(req: Request) {
  if (isSampleMode()) {
    return NextResponse.json({ error: "Connect Airtable to add real posts." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    url?: string;
    urls?: string[];
    campaignId?: string;
    creatorId?: string;
    postedAt?: string;
  };
  const urls = (body.urls ?? (body.url ? [body.url] : [])).map((u) => u.trim()).filter(Boolean);
  if (!urls.length || !body.campaignId) {
    return NextResponse.json({ error: "Paste a post link." }, { status: 400 });
  }

  // Skip links already on this campaign, repeats within the paste, and anything that isn't Instagram, TikTok or YouTube.
  const existing = await getPosts({ fresh: true });
  const seen = new Set(existing.filter((p) => p.campaignId === body.campaignId).map((p) => postKey(p.url)));
  const skipped: Skipped[] = [];
  const toAdd: { url: string; platform: NonNullable<ReturnType<typeof detectPlatform>> }[] = [];
  for (const url of urls) {
    const platform = detectPlatform(url);
    if (!platform) {
      skipped.push({ url, reason: "unsupported" });
      continue;
    }
    const key = postKey(url);
    if (seen.has(key)) {
      skipped.push({ url, reason: "duplicate" });
      continue;
    }
    seen.add(key);
    toAdd.push({ url, platform });
  }

  // Only new links count toward the cap, so re-pasting a whole export with old posts in it still works.
  if (toAdd.length > MAX_LINKS) {
    return NextResponse.json(
      { error: `That's ${toAdd.length} new links. Add up to ${MAX_LINKS} at a time.` },
      { status: 400 },
    );
  }

  if (!toAdd.length) {
    const error =
      urls.length === 1
        ? skipped[0].reason === "duplicate"
          ? "That post is already on this campaign."
          : "Only Instagram, TikTok and YouTube links work for now."
        : "None of those links could be added: they're already on this campaign or aren't Instagram, TikTok or YouTube links.";
    return NextResponse.json({ error, skipped }, { status: skipped.every((s) => s.reason === "duplicate") ? 409 : 400 });
  }

  let records: { id: string }[];
  try {
    records = await addPosts(
      toAdd.map(({ url, platform }) => ({
        url,
        platform,
        campaignId: body.campaignId,
        creatorId: body.creatorId || undefined,
        postedAt: body.postedAt || new Date().toISOString().slice(0, 10),
      })),
    );
  } catch (err) {
    // Say why instead of a bare "try again", so a failed add can be traced.
    console.error("Adding posts failed:", err);
    return NextResponse.json({ error: `The hub couldn't save the post: ${err instanceof Error ? err.message.slice(0, 300) : err}` }, { status: 500 });
  }

  let note: string | undefined;
  try {
    const result = await refreshStats({ postIds: records.map((r) => r.id) });
    if (result.errors.some((e) => e.includes("YOUTUBE_API_KEY")))
      note = "YouTube stats will show once the YouTube API key is added to the hub's settings.";
    else if (result.errors.length) note = "Stats will fill in on the next refresh.";
    else if (result.missed.length) {
      note =
        records.length === 1
          ? "No stats came back. Check the post is public."
          : `No stats came back for ${result.missed.length}. Check those posts are public.`;
    }
  } catch {
    note = "Stats will fill in on the next refresh.";
  }

  revalidateTag("airtable");
  return NextResponse.json({ ok: true, added: records.length, ids: records.map((r) => r.id), skipped, note });
}
