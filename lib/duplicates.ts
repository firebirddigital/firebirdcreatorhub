// Spotting a campaign that already exists, so the hub never makes a second dashboard for the same campaign.
import { campaignType, type Campaign, type CampaignType } from "./types";

// Words that say what kind of campaign it is rather than which one.
const FILLER = new Set([
  "a", "an", "and", "the", "of", "for", "ft", "feat", "featuring", "x", "with",
  "campaign", "campaigns", "creator", "creators", "content", "seeding", "influencer", "influencers", "promo", "promotion",
]);

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

function words(name: string, artist: string): Set<string> {
  const artistWords = new Set(clean(artist).split(" "));
  return new Set(clean(name).split(" ").filter((w) => w && !FILLER.has(w) && !artistWords.has(w)));
}

const sameArtist = (a: string, b: string) => {
  const x = clean(a);
  const y = clean(b);
  return Boolean(x && y) && (x === y || x.includes(y) || y.includes(x));
};

export interface CampaignLike {
  name: string;
  artist: string;
  song?: string;
  type?: CampaignType;
}

/**
 * Campaigns that look like the same campaign: same artist and the same name, ignoring punctuation and filler
 * words like "campaign" or "seeding" (or one name is the other with extra words). An exact name match counts
 * across types; otherwise only the same type does, since an Influencer campaign and a Content Seeding campaign
 * for one moment are separate dashboards on purpose. "Fly Baby (Romantic)" and "Fly Baby (Fashion)" stay apart.
 */
export function findDuplicates(candidate: CampaignLike, campaigns: Campaign[]): Campaign[] {
  const type = candidate.type ?? campaignType({ name: candidate.name, song: candidate.song });
  const mine = words(candidate.name, candidate.artist);
  const exact = clean(candidate.name);
  return campaigns.filter((c) => {
    if (!sameArtist(c.artist, candidate.artist)) return false;
    if (clean(c.name) === exact) return true;
    if (campaignType(c) !== type) return false;
    const theirs = words(c.name, c.artist);
    if (!mine.size || !theirs.size) return false;
    const [small, big] = mine.size <= theirs.size ? [mine, theirs] : [theirs, mine];
    return [...small].every((w) => big.has(w));
  });
}

/** The 409 the create routes send when a campaign already exists. */
export const duplicateResponse = (dupes: Campaign[]) => ({
  error:
    dupes.length === 1
      ? `“${dupes[0].name}” looks like the same campaign. Use that one, or create this anyway if it really is separate.`
      : `${dupes.length} campaigns look like this one. Use one of those, or create this anyway if it really is separate.`,
  duplicates: dupes.map((c) => ({ id: c.id, name: c.name })),
});
