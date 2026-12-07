// When each campaign was last edited through the hub, kept on the hub's disk. Airtable has no Last Modified
// field on Campaigns (and the hub's token can't add one), so this is what "recently edited" sorts by.
import { readJson, writeJson } from "./storage";

const KEY = "campaign-activity.json";

export async function getCampaignActivity(): Promise<Record<string, string>> {
  return (await readJson<Record<string, string>>(KEY).catch(() => undefined)) ?? {};
}

let queue: Promise<unknown> = Promise.resolve();

/** Marks a campaign as edited now. Never throws: a failed write only affects sort order. */
export function touchCampaign(id: string | undefined): Promise<void> {
  if (!id) return Promise.resolve();
  const run = queue.then(async () => {
    const all = await getCampaignActivity();
    all[id] = new Date().toISOString();
    await writeJson(KEY, all);
  });
  queue = run.catch(() => undefined);
  return run.catch(() => undefined);
}
