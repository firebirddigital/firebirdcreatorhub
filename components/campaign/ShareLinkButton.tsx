"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Team only: copies the partner share link. Sits top right on every campaign, next to Edit campaign. On a
 * campaign whose partner link is still off, the first click switches it on and then copies it.
 */
export function ShareLinkButton({ url, on, campaignId, sample }: { url: string; on: boolean; campaignId: string; sample?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function share() {
    setBusy(true);
    try {
      if (!on) {
        const res = await fetch(`/api/campaigns/${campaignId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sharingEnabled: true }),
        });
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't switch the link on.");
        router.refresh();
      }
      await navigator.clipboard.writeText(url);
      setNote(on ? "Link copied" : "Link on and copied");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
    setBusy(false);
    setTimeout(() => setNote(undefined), 2500);
  }

  return (
    <button
      type="button"
      onClick={share}
      disabled={busy || (sample && !on)}
      title={on ? "Copies the partner link to send to the partner." : "The partner link is off. Click to switch it on and copy it."}
      className="btn btn-primary inline-flex items-center gap-2"
    >
      <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
        <line x1="15.4" y1="6.5" x2="8.6" y2="10.5" />
      </svg>
      <span aria-live="polite">{busy ? "Sharing…" : (note ?? "Partner share link")}</span>
    </button>
  );
}
