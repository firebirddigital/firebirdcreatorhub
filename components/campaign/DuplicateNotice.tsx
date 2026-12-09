"use client";

export interface DuplicateMatch {
  id: string;
  name: string;
}

/**
 * Shown when a new campaign looks like one that already exists: links to the existing dashboard(s), plus an
 * escape hatch for the rare campaign that really is separate.
 */
export function DuplicateNotice({
  matches,
  message,
  onCreateAnyway,
  busy,
  children,
}: {
  matches: DuplicateMatch[];
  message: string;
  onCreateAnyway: () => void;
  busy?: boolean;
  /** Extra actions, e.g. "Add the request to it". */
  children?: React.ReactNode;
}) {
  return (
    <div role="alert" className="banner space-y-2.5">
      <p className="font-bold">{message}</p>
      <ul className="space-y-1 text-sm">
        {matches.map((m) => (
          <li key={m.id}>
            <a href={`/campaigns/${m.id}`} className="font-bold underline underline-offset-2 hover:text-fb-red">
              Open {m.name}
            </a>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <button type="button" onClick={onCreateAnyway} disabled={busy} className="btn btn-sm btn-quiet">
          Create anyway
        </button>
      </div>
    </div>
  );
}
