import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Boutika — vends en ligne, simplement",
    template: "%s · Boutika",
  },
  description:
    "Boutika permet aux commerçants d'Afrique de l'Ouest de créer une boutique en ligne légère, de recevoir des commandes fiables et de les suivre depuis un tableau de bord.",
  applicationName: "Boutika",
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pas de maximum-scale : le zoom reste possible (accessibilité).
  themeColor: "#0b3d2e",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
