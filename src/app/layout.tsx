export const metadata = {
  title: "IG → Notion Reels Sync",
  description: "Admin surface for the Instagram-to-Notion synchronization service",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
