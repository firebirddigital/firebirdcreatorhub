import { TeamShell } from "@/components/Header";
import { RestorePosts } from "./RestorePosts";

export const dynamic = "force-dynamic";

// Team only (middleware). One-off page to put posts and their stats history back from a backup file.
export default function RestorePostsPage() {
  return (
    <TeamShell active="campaigns">
      <h1>Restore posts</h1>
      <p className="mt-2 text-sm text-secondary">
        Puts every live post and its stats history back from a backup file. Use this only after the hub&apos;s posts were lost.
      </p>
      <RestorePosts />
    </TeamShell>
  );
}
