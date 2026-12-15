// Server-side only. The hub's own settings (folders, request statuses, campaign settings, streams…) kept as
// JSON in Airtable's "Hub Data" table, one row per storage key. Render's disk is wiped on every deploy, so
// nothing that has to last can live there. A value too long for one Airtable cell is split across rows
// "key", "key#1", "key#2"…
import { createRecords, deleteRecords, listAll, updateRecords } from "./airtable";

const TABLE = "Hub Data";
const KEY = "Key";
const VALUE = "Value";
const PART = 90_000; // Airtable long text holds 100,000 characters
const TTL = 60_000;

interface Row {
  id: string;
  value: string;
}

let cache: { rows: Map<string, Row>; at: number } | undefined;
let loading: Promise<Map<string, Row>> | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function rows(): Promise<Map<string, Row>> {
  if (cache && Date.now() - cache.at < TTL) return cache.rows;
  loading ??= listAll(TABLE, {}, { fresh: true })
    .then((records) => {
      const map = new Map<string, Row>();
      for (const r of records) {
        const key = typeof r.fields[KEY] === "string" ? (r.fields[KEY] as string) : "";
        if (key) map.set(key, { id: r.id, value: typeof r.fields[VALUE] === "string" ? (r.fields[VALUE] as string) : "" });
      }
      cache = { rows: map, at: Date.now() };
      return map;
    })
    .finally(() => (loading = undefined));
  return loading;
}

const partKey = (key: string, i: number) => (i === 0 ? key : `${key}#${i}`);

function partsOf(map: Map<string, Row>, key: string): Row[] {
  const out: Row[] = [];
  for (let i = 0; map.has(partKey(key, i)); i++) out.push(map.get(partKey(key, i))!);
  return out;
}

/** Writes run one at a time, so two saves of the same key can't interleave. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

export async function readHubData<T>(key: string): Promise<T | undefined> {
  await queue;
  const parts = partsOf(await rows(), key);
  if (!parts.length) return undefined;
  return JSON.parse(parts.map((p) => p.value).join("")) as T;
}

export function writeHubData(key: string, value: unknown): Promise<void> {
  return serial(async () => {
    const map = await rows();
    const text = JSON.stringify(value);
    const chunks: string[] = [];
    for (let i = 0; i < text.length || i === 0; i += PART) chunks.push(text.slice(i, i + PART));
    const existing = partsOf(map, key);

    const updates = chunks.slice(0, existing.length).map((v, i) => ({ id: existing[i].id, fields: { [VALUE]: v } }));
    const creates = chunks.slice(existing.length).map((v, i) => ({ fields: { [KEY]: partKey(key, existing.length + i), [VALUE]: v } }));
    const extra = existing.slice(chunks.length);

    if (updates.length) await updateRecords(TABLE, updates);
    const created = creates.length ? await createRecords(TABLE, creates) : [];
    if (extra.length) await deleteRecords(TABLE, extra.map((r) => r.id));

    updates.forEach((u, i) => map.set(partKey(key, i), { id: u.id, value: chunks[i] }));
    created.forEach((r, i) => map.set(partKey(key, existing.length + i), { id: r.id, value: chunks[existing.length + i] }));
    extra.forEach((_, i) => map.delete(partKey(key, chunks.length + i)));
  });
}

export function deleteHubData(key: string): Promise<void> {
  return serial(async () => {
    const map = await rows();
    const parts = partsOf(map, key);
    if (parts.length) await deleteRecords(TABLE, parts.map((p) => p.id));
    parts.forEach((_, i) => map.delete(partKey(key, i)));
  });
}
