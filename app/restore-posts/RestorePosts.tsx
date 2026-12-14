"use client";
import { useState } from "react";

export function RestorePosts() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<{ msg: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);

  async function restore(raw: string) {
    setBusy(true);
    setStatus(undefined);
    try {
      const data = JSON.parse(raw);
      const res = await fetch("/api/posts/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: string; restored?: { posts: number; snapshots: number } };
      if (!res.ok) setStatus({ msg: out.error ?? `Restore failed (error ${res.status}).`, error: true });
      else setStatus({ msg: `Restored ${out.restored?.posts} posts and ${out.restored?.snapshots} stats history rows.` });
    } catch {
      setStatus({ msg: "That file isn't a post backup.", error: true });
    }
    setBusy(false);
  }

  return (
    <section className="card mt-4 space-y-3">
      <label className="block">
        <span className="field-label">Backup file</span>
        <input
          type="file"
          accept="application/json,.json"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await restore(await f.text());
          }}
        />
      </label>
      <label className="block">
        <span className="field-label">Or paste the backup</span>
        <textarea rows={4} className="field" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
      </label>
      <button className="btn btn-primary" disabled={busy || !text} onClick={() => restore(text)}>
        {busy ? "Restoring" : "Restore pasted backup"}
      </button>
      {status && <p role="status" className={`text-sm ${status.error ? "text-fb-red font-bold" : ""}`}>{status.msg}</p>}
    </section>
  );
}
