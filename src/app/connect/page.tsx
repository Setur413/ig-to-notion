export default function ConnectPage({ searchParams }: { searchParams: { error?: string } }) {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 640 }}>
      <h1>Connect Instagram</h1>
      {searchParams.error && (
        <p style={{ color: "crimson" }}>Connection failed: {searchParams.error}</p>
      )}
      <a href="/api/auth/instagram">Connect an Instagram Professional account</a>
    </main>
  );
}
