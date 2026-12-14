// Pulls public YouTube Shorts (and regular video) stats from the official YouTube Data API v3.
// Free: each call costs 1 unit of the 10,000-unit daily allowance and covers up to 50 videos.
// Needs YOUTUBE_API_KEY (a Google Cloud API key with "YouTube Data API v3" enabled).
// YouTube doesn't publish share counts, so shares stay at 0.
import { youtubeId } from "./social";
import type { PostResult } from "./apify";

const API = "https://www.googleapis.com/youtube/v3";
const BATCH = 50;

type Json = Record<string, unknown>;

async function get(path: string, params: Record<string, string>): Promise<Json> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY is not set");
  const qs = new URLSearchParams({ ...params, key });
  const res = await fetch(`${API}/${path}?${qs}`, { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    const message = ((body.error as Json | undefined)?.message as string | undefined) ?? res.statusText;
    throw new Error(`YouTube API ${path} failed (${res.status}): ${message}`);
  }
  return body;
}

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return isFinite(n) ? n : 0;
};

const chunks = <T,>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Returns stats keyed by postKey(url) (`youtube:<videoId>`) so they can be matched back to posts. */
export async function fetchYouTubeStats(urls: string[]): Promise<Map<string, PostResult>> {
  const out = new Map<string, PostResult>();
  const ids = [...new Set(urls.map(youtubeId).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return out;

  for (const batch of chunks(ids, BATCH)) {
    const data = await get("videos", { part: "statistics,snippet", id: batch.join(","), maxResults: String(BATCH) });
    for (const it of (data.items ?? []) as Json[]) {
      const id = it.id as string;
      const stats = (it.statistics ?? {}) as Json;
      out.set(`youtube:${id}`, {
        views: num(stats.viewCount),
        // Creators can hide likes; the API then leaves likeCount out.
        likes: num(stats.likeCount),
        comments: num(stats.commentCount),
        shares: 0,
      });
    }
  }
  // Links in any format (youtu.be, watch?v=, shorts/) share one key through postKey.
  return out;
}
