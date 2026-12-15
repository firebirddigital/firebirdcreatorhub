// Storage for what the hub keeps outside its main Airtable tables. Server-side only.
// JSON settings (folders, request statuses, campaign settings, streams…) go to Airtable's "Hub Data" table,
// because the server's disk on Render is wiped on every deploy. Only these stay on disk, under DATA_DIR:
// uploaded draft videos and their in-progress uploads, and the encrypted Gmail connection.
//   DATA_DIR   Folder to store files in. Locally it defaults to ./.data (ignored by git).
import { createReadStream, type ReadStream } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { deleteHubData, readHubData, writeHubData } from "./hub-data";

export const dataDir = () => process.env.DATA_DIR || path.join(process.cwd(), ".data");

/** A storage key is a relative path like "drafts/rec123/v1-abc.mp4". Only plain characters, no "..". */
export function isSafeKey(key: string): boolean {
  if (!key || key.length > 300) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(key)) return false;
  return !key.split("/").some((part) => part === "" || part === "." || part === "..");
}

function fullPath(key: string): string {
  if (!isSafeKey(key)) throw new Error(`Bad storage key: ${key}`);
  return path.join(dataDir(), key);
}

async function ensureParent(file: string) {
  await mkdir(path.dirname(file), { recursive: true });
}

const notFound = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";

/** JSON kept in Airtable rather than on disk: everything except temp upload state and the Gmail connection. */
function inAirtable(key: string): boolean {
  if (!process.env.AIRTABLE_TOKEN || !process.env.AIRTABLE_BASE_ID) return false;
  if (!isSafeKey(key)) throw new Error(`Bad storage key: ${key}`);
  return key.endsWith(".json") && !/^(tmp|email|drafts)\//.test(key);
}

export async function readJson<T>(key: string): Promise<T | undefined> {
  if (inAirtable(key)) return readHubData<T>(key);
  try {
    return JSON.parse(await readFile(fullPath(key), "utf8")) as T;
  } catch (e) {
    if (notFound(e)) return undefined;
    throw e;
  }
}

/** Writes to a temp file first and renames, so a crash mid-write never leaves a half-written file. */
export async function writeJson(key: string, value: unknown) {
  if (inAirtable(key)) return writeHubData(key, value);
  const file = fullPath(key);
  await ensureParent(file);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(value), "utf8");
  await rename(tmp, file);
}

export async function deleteFile(key: string) {
  if (inAirtable(key)) return deleteHubData(key);
  await rm(fullPath(key), { force: true });
}

export async function fileSize(key: string): Promise<number | undefined> {
  try {
    const s = await stat(fullPath(key));
    return s.isFile() ? s.size : undefined;
  } catch (e) {
    if (notFound(e)) return undefined;
    throw e;
  }
}

export function openFile(key: string, range?: { start: number; end: number }): ReadStream {
  return createReadStream(fullPath(key), range);
}

/** Adds bytes to the end of a file, creating it (and its folders) on first write. */
export async function appendToFile(key: string, bytes: Uint8Array) {
  const file = fullPath(key);
  await ensureParent(file);
  await appendFile(file, bytes);
}

/** Moves a finished upload from the temp area to its final key. */
export async function moveFile(fromKey: string, toKey: string) {
  const to = fullPath(toKey);
  await ensureParent(to);
  await rename(fullPath(fromKey), to);
}

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  json: "application/json",
};

export function contentTypeFor(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[ext] ?? "application/octet-stream";
}
