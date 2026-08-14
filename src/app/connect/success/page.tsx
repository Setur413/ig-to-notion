export default function ConnectSuccessPage({ searchParams }: { searchParams: { imported?: string } }) {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 640 }}>
      <h1>Account connected</h1>
      <p>Imported {searchParams.imported ?? 0} Reel(s) so far. Scheduled jobs will keep it in sync.</p>
      <a href="/">Back home</a>
    </main>
  );
}
