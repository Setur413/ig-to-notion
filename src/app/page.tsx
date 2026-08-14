export default function HomePage() {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 640 }}>
      <h1>IG → Notion Reels Sync</h1>
      <p>
        This is a minimal placeholder page. Build an admin UI here as needed (list connected
        accounts, show last sync times, expose a &quot;Sync now&quot; button, show reconnect
        prompts for expired tokens).
      </p>
      <p>
        To connect an Instagram account, send the owner to <code>/api/auth/instagram</code>.
      </p>
      <p>
        View connected accounts, sync status, and the error log at{" "}
        <a href="/admin">/admin</a> (requires the admin username/password you set in
        environment variables).
      </p>
    </main>
  );
}
