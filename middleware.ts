import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";

// Everything is team-only except the login page, link preview images, partner share links (and their review API), artist results links,
// creator upload links, the cron endpoint (which checks its own secret) and signed file links.
export async function middleware(req: NextRequest) {
  if (await isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) return rememberCampaignsTab(req);

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

const TAB_COOKIE = "campaigns_tab";
const TABS = ["influencer", "seeding", "folders"];

/**
 * The Campaigns page opens on whichever tab (Influencer, Content Seeding or Folders) was used last, so the side
 * bar's Campaigns link and coming back out of a campaign land where you were.
 */
function rememberCampaignsTab(req: NextRequest) {
  if (req.nextUrl.pathname !== "/campaigns") return NextResponse.next();
  const type = req.nextUrl.searchParams.get("type");
  if (type && TABS.includes(type)) {
    const res = NextResponse.next();
    if (req.cookies.get(TAB_COOKIE)?.value !== type) {
      res.cookies.set(TAB_COOKIE, type, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
    }
    return res;
  }
  const saved = req.cookies.get(TAB_COOKIE)?.value;
  if (!type && saved && TABS.includes(saved) && saved !== "influencer") {
    const url = req.nextUrl.clone();
    url.searchParams.set("type", saved);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/|favicon\\.ico|brand/|login|opengraph-image|share/|submit/|roster/|artist/|api/login|api/refresh|api/share/|api/submit/|api/files/).*)"],
};
