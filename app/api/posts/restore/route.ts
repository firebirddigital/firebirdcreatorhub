import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { isSampleMode } from "@/lib/config";
import { listPosts, restorePostStore } from "@/lib/post-store";
import type { Post, Snapshot } from "@/lib/types";

export const maxDuration = 60;

// Team only (middleware). Puts posts and their stats history back from a backup after the disk was wiped.
// Refuses to overwrite a store that has more posts than the backup unless { force: true }.
export async function POST(req: Request) {
  if (isSampleMode()) return NextResponse.json({ error: "Sample mode." }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { posts?: unknown; snapshots?: unknown; force?: boolean };
  const posts = Array.isArray(body.posts) ? (body.posts as Post[]) : [];
  const snapshots = Array.isArray(body.snapshots) ? (body.snapshots as Snapshot[]) : [];
  const valid =
    posts.length > 0 &&
    posts.every((p) => typeof p?.id === "string" && typeof p?.url === "string" && typeof p?.platform === "string") &&
    snapshots.every((s) => typeof s?.postId === "string" && typeof s?.capturedAt === "string");
  if (!valid) return NextResponse.json({ error: "That isn't a post backup." }, { status: 400 });

  const current = await listPosts();
  if (current.length > posts.length && !body.force) {
    return NextResponse.json({ error: `The hub has ${current.length} posts and the backup only ${posts.length}.` }, { status: 409 });
  }
  const restored = await restorePostStore(posts, snapshots);
  revalidateTag("airtable");
  return NextResponse.json({ ok: true, restored });
}
