"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** The ⋯ button at the end of a folder row: copy the folder's partner link, or delete the folder. Team only. */
export function FolderRowMenu({ folder, shareUrl }: { folder: { id: string; name: string }; shareUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setConfirming(false);
    setCopied(false);
    setError(undefined);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  async function copyLink() {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(close, 1200);
  }

  async function remove() {
    setBusy(true);
    setError(undefined);
    const res = await fetch(`/api/folders/${folder.id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work. Try again.");
      return;
    }
    close();
    router.refresh();
  }

  return (
    <div ref={box} className="export-wrap">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${folder.name}`}
        className="row-menu-button"
      >
        <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" fill="currentColor">
          <circle cx="4" cy="10" r="1.7" />
          <circle cx="10" cy="10" r="1.7" />
          <circle cx="16" cy="10" r="1.7" />
        </svg>
      </button>

      {open && (
        <div role="menu" className="export-menu row-menu">
          {!confirming ? (
            <>
              <button role="menuitem" type="button" onClick={copyLink}>
                {copied ? "Link copied" : "Copy partner link"}
                {copied && <span aria-hidden className="text-fb-red">✓</span>}
              </button>
              <button role="menuitem" type="button" onClick={() => setConfirming(true)} className="menu-danger">
                Delete
              </button>
            </>
          ) : (
            <div className="menu-confirm">
              <p className="font-bold">Delete “{folder.name}”?</p>
              <p className="mt-1 text-xs text-secondary">
                The campaigns inside aren&apos;t touched. The folder&apos;s partner link stops working, and this
                can&apos;t be undone.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={busy} onClick={remove} className="btn btn-sm btn-primary">
                  {busy ? "Deleting…" : "Delete"}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="btn btn-sm btn-quiet">
                  Cancel
                </button>
              </div>
            </div>
          )}
          {error && <p className="menu-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
