import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { createCampaign, toFields } from "@/lib/campaigns";
import { isSampleMode } from "@/lib/config";
import { getCampaigns } from "@/lib/data";
import { findDuplicates, duplicateResponse } from "@/lib/duplicates";

// Team only (middleware). Start a new campaign.
export async function POST(req: Request) {
  if (isSampleMode()) return NextResponse.json({ error: "Connect Airtable to create campaigns." }, { status: 400 });
  const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  // Content Seeding is Live only and always shared.
  const seeding = input.type === "Content Seeding";
  const { fields, error } = toFields({ name: "", ...input, ...(seeding ? { stage: "live", sharingEnabled: true } : {}) });
  if (error) return NextResponse.json({ error }, { status: 400 });

  // One dashboard per campaign: if it looks like it already exists, say so unless the team insists.
  if (input.force !== true) {
    const dupes = findDuplicates(
      {
        name: String(input.name ?? ""),
        artist: String(input.artist ?? ""),
        song: typeof input.song === "string" ? input.song : undefined,
        type: input.type === "Content Seeding" || input.type === "Influencer" ? input.type : undefined,
      },
      await getCampaigns({ fresh: true }),
    );
    if (dupes.length) return NextResponse.json(duplicateResponse(dupes), { status: 409 });
  }

  const { id, typeSaved, skipped } = await createCampaign(fields);
  revalidateTag("airtable");
  return NextResponse.json({ ok: true, id, typeSaved, skipped });
}
