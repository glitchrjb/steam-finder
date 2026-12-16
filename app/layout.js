import "./globals.css";
export const metadata = { title: "Steam Promos", description: "Promos Steam et Epic, séries de jeux et alertes de prix" };

export default function RootLayout({ children }) {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 7);
  const msg = process.env.VERCEL_GIT_COMMIT_MESSAGE || "";
  return (
    <html lang="fr">
      <body>
        {children}
        <footer className="ver">Version {sha}{msg ? ` · ${msg}` : ""}</footer>
      </body>
    </html>
  );
}
