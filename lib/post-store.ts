// Live posts and their stats history (snapshots), kept on the hub's own disk instead of Airtable.
// Snapshots grow by one row per live post on every refresh, which filled the Airtable base's record limit.
//
// Files under DATA_DIR:
//   posts/posts.json                     every post (Post[])
//   posts/snapshots/<campaignId>.json    each campaign's stats history (Snapshot[]); "_none" for posts with no campaign
//   posts/meta.json                      when the one-time copy from Airtable ran, and how much it copied
//
// The first read copies whatever is in Airtable's Posts and Snapshots tables, once. After that Airtable's
// copies are unused and can be cleared to free the base's record allowance.
// Server-side only. Render runs one instance with one disk, so an in-process queue keeps writes in order.
import { randomBytes } from "node:crypto";
import { ids, listAll, num, str } from "./airtable";
import { POST_FIELDS as PF, SNAPSHOT_FIELDS as SF, TABLES } from "./config";
import { detectPlatform } from "./social";
import { readJson, writeJson } from "./storage";
import type { Platform, Post, Snapshot } from "./types";

const POSTS_KEY = "posts/posts.json";
const META_KEY = "posts/meta.json";
const NO_CAMPAIGN = "_none";
const snapshotsKey = (campaignId?: string) => `posts/snapshots/${safe(campaignId) || NO_CAMPAIGN}.json`;
const safe = (id?: string) => (id ?? "").replace(/[^A-Za-z0-9]/g, "");

export interface PostStoreMeta {
  migratedAt: string;
  copied: { posts: number; snapshots: number };
}

// ---------- One write at a time ----------

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

// ---------- One-time copy from Airtable ----------

let migrating: Promise<void> | undefined;

/** Copies Airtable's posts and snapshots onto the disk the first time the store is used. */
async function ready(): Promise<void> {
  if (await readJson<PostStoreMeta>(META_KEY)) return;
  migrating ??= serial(async () => {
    if (await readJson<PostStoreMeta>(META_KEY)) return;
    const [postRows, snapRows] = await Promise.all([
      listAll(TABLES.posts, {}, { fresh: true }),
      listAll(TABLES.snapshots, {}, { fresh: true }),
    ]);
    const posts = postRows
      .map((r): Post | undefined => {
        const url = str(r.fields[PF.url]);
        if (!url) return undefined;
        const field = str(r.fields[PF.platform])?.toLowerCase();
        const platform: Platform | undefined =
          field === "instagram" || field === "tiktok" || field === "youtube" ? field : detectPlatform(url);
        if (!platform) return undefined;
        return {
          id: r.id,
          url,
          platform,
          creatorId: ids(r.fields[PF.creator])[0],
          campaignId: ids(r.fields[PF.campaign])[0],
          postedAt: str(r.fields[PF.postedAt]),
          views: num(r.fields[PF.views]),
          likes: num(r.fields[PF.likes]),
          comments: num(r.fields[PF.comments]),
          shares: num(r.fields[PF.shares]),
          lastRefreshed: str(r.fields[PF.lastRefreshed]),
          refreshNote: str(r.fields[PF.refreshNote]),
          status: str(r.fields[PF.status]) === "Removed" ? "Removed" : "Live",
        };
      })
      .filter((p): p is Post => Boolean(p));

    const byCampaign = new Map<string, Snapshot[]>();
    let snapshots = 0;
    for (const r of snapRows) {
      const postId = ids(r.fields[SF.post])[0];
      if (!postId) continue;
      const campaignId = ids(r.fields[SF.campaign])[0] ?? str(r.fields[SF.campaignRecordId]);
      const s: Snapshot = {
        id: r.id,
        postId,
        campaignId,
        capturedAt: str(r.fields[SF.capturedAt]) ?? r.createdTime,
        views: num(r.fields[SF.views]),
        likes: num(r.fields[SF.likes]),
        comments: num(r.fields[SF.comments]),
        shares: num(r.fields[SF.shares]),
      };
      const key = snapshotsKey(campaignId);
      byCampaign.set(key, [...(byCampaign.get(key) ?? []), s]);
      snapshots++;
    }

    for (const [key, list] of byCampaign) {
      await writeJson(key, list.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)));
    }
    await writeJson(POSTS_KEY, posts);
    // Written last: if anything above fails, the copy simply runs again next time.
    await writeJson(META_KEY, { migratedAt: new Date().toISOString(), copied: { posts: posts.length, snapshots } } satisfies PostStoreMeta);
  }).finally(() => {
    migrating = undefined;
  });
  await migrating;
}

export async function postStoreMeta(): Promise<PostStoreMeta | undefined> {
  return readJson<PostStoreMeta>(META_KEY);
}

// ---------- Posts ----------

const newId = (prefix: string) => `${prefix}${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;

export async function listPosts(): Promise<Post[]> {
  await ready();
  return (await readJson<Post[]>(POSTS_KEY)) ?? [];
}

export type NewPost = Pick<Post, "url" | "platform" | "campaignId" | "creatorId" | "postedAt">;

export async function addPosts(input: NewPost[]): Promise<Post[]> {
  await ready();
  return serial(async () => {
    const all = (await readJson<Post[]>(POSTS_KEY)) ?? [];
    const created: Post[] = input.map((p) => ({
      ...p,
      id: newId("post"),
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      status: "Live",
    }));
    await writeJson(POSTS_KEY, [...all, ...created]);
    return created;
  });
}

export type PostPatch = Partial<Omit<Post, "id">>;

/** Applies each patch to its post. A key set to undefined clears that value. */
export async function updatePosts(updates: { id: string; patch: PostPatch }[]): Promise<void> {
  if (!updates.length) return;
  await ready();
  await serial(async () => {
    const byId = new Map(updates.map((u) => [u.id, u.patch]));
    const all = (await readJson<Post[]>(POSTS_KEY)) ?? [];
    await writeJson(
      POSTS_KEY,
      all.map((p) => {
        const patch = byId.get(p.id);
        if (!patch) return p;
        const next = { ...p, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (next as Record<string, unknown>)[k];
        return next;
      }),
    );
  });
}

/** Deletes posts and their stats history. Returns how many snapshots went with them. */
export async function removePosts(postIds: string[]): Promise<{ posts: number; snapshots: number }> {
  if (!postIds.length) return { posts: 0, snapshots: 0 };
  await ready();
  return serial(async () => {
    const gone = new Set(postIds);
    const all = (await readJson<Post[]>(POSTS_KEY)) ?? [];
    const removed = all.filter((p) => gone.has(p.id));
    await writeJson(POSTS_KEY, all.filter((p) => !gone.has(p.id)));
    let snapshots = 0;
    for (const key of new Set(removed.map((p) => snapshotsKey(p.campaignId)))) {
      const list = (await readJson<Snapshot[]>(key)) ?? [];
      const kept = list.filter((s) => !gone.has(s.postId));
      snapshots += list.length - kept.length;
      if (kept.length !== list.length) await writeJson(key, kept);
    }
    return { posts: removed.length, snapshots };
  });
}

// ---------- Snapshots ----------

export async function listSnapshots(campaignId: string): Promise<Snapshot[]> {
  await ready();
  return ((await readJson<Snapshot[]>(snapshotsKey(campaignId))) ?? []).filter((s) => s.campaignId === campaignId);
}

export async function addSnapshots(input: Omit<Snapshot, "id">[]): Promise<void> {
  if (!input.length) return;
  await ready();
  await serial(async () => {
    const byKey = new Map<string, Snapshot[]>();
    for (const s of input) {
      const key = snapshotsKey(s.campaignId);
      byKey.set(key, [...(byKey.get(key) ?? []), { ...s, id: newId("snap") }]);
    }
    for (const [key, added] of byKey) {
      await writeJson(key, [...((await readJson<Snapshot[]>(key)) ?? []), ...added]);
    }
  });
}

// ---------- Restore ----------

/**
 * Replaces the whole store with a backup (posts plus every snapshot). Used to put the data back after the
 * server's disk was wiped. Snapshots are regrouped by campaign. Returns what was written.
 */
export async function restorePostStore(posts: Post[], snapshots: Snapshot[]): Promise<{ posts: number; snapshots: number }> {
  return serial(async () => {
    const byKey = new Map<string, Snapshot[]>();
    for (const s of snapshots) {
      const key = snapshotsKey(s.campaignId);
      byKey.set(key, [...(byKey.get(key) ?? []), s]);
    }
    for (const [key, list] of byKey) {
      await writeJson(key, list.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)));
    }
    await writeJson(POSTS_KEY, posts);
    await writeJson(META_KEY, {
      migratedAt: new Date().toISOString(),
      copied: { posts: posts.length, snapshots: snapshots.length },
    } satisfies PostStoreMeta);
    return { posts: posts.length, snapshots: snapshots.length };
  });
}
