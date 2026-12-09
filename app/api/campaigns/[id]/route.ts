import { touchCampaign } from "@/lib/campaign-activity";
import { after, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { deleteCampaign, toFields, updateCampaign } from "@/lib/campaigns";
import { isSampleMode } from "@/lib/config";
import { getCampaign } from "@/lib/data";
import { siteOrigin } from "@/lib/origin";
import { syncCampaignRequests } from "@/lib/request-sync";

// Team only (middleware). Edit a campaign's details.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (isSampleMode()) return NextResponse.json({ error: "Connect Airtable to edit campaigns." }, { status: 400 });
  const { id } = await params;
  after(() => touchCampaign(id));
  const current = await getCampaign(id);
  if (!current) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });

  const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  // A campaign from a request form keeps that form's type.
  if (current.formType && "type" in input && input.type !== current.formType) {
    return NextResponse.json(
      { error: `This campaign came from the ${current.formType} request form, so it stays ${current.formType}.` },
      { status: 400 },
    );
  }
  const { fields, error } = toFields(input);
  if (error) return NextResponse.json({ error }, { status: 400 });
  if (!Object.keys(fields).length) return NextResponse.json({ ok: true });

  const before = current;
  const { typeSaved, skipped } = await updateCampaign(id, fields);
  revalidateTag("airtable");
  // Marking a campaign Complete (or Live) moves its original request along in the operations base.
  const status = input.status;
  if ((status === "Complete" || status === "Live") && before?.status !== status) {
    const origin = await siteOrigin();
    after(() => syncCampaignRequests(id, status === "Complete" ? "wrapped" : "live", `${origin}/campaigns/${id}`));
  }
  return NextResponse.json({ ok: true, typeSaved, skipped });
}

// Delete a campaign with its roster, drafts, posts and stats history.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (isSampleMode()) return NextResponse.json({ error: "Connect Airtable to delete campaigns." }, { status: 400 });
  const { id } = await params;
  if (!(await getCampaign(id))) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  const removed = await deleteCampaign(id);
  revalidateTag("airtable");
  return NextResponse.json({ ok: true, removed });
}
