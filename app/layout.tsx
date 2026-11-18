import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { getSiteUrl } from "@/lib/site-url";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: "Mo's Spoilerz | GTA 6 Videos & Community Clips",
  description: "Browse GTA 6 fan videos, gameplay clips, theories, and reactions. Community uploads may contain story spoilers; watch at your discretion.",
  applicationName: "Mo's Spoilerz",
  keywords: [
    "GTA 6 videos",
    "GTA VI clips",
    "Grand Theft Auto VI gameplay",
    "GTA 6 community videos",
    "GTA 6 theories",
    "GTA 6 reactions",
    "GTA 6 spoilers",
    "GTA VI fan clips",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    title: "Mo's Spoilerz | GTA 6 Videos & Community Clips",
    description: "A community feed for GTA 6 videos, gameplay clips, theories, and reactions. Story spoilers may appear.",
    siteName: "Mo's Spoilerz",
  },
  twitter: {
    card: "summary",
    title: "Mo's Spoilerz | GTA 6 Community Clips",
    description: "GTA 6 fan videos, gameplay clips, theories, and reactions. Story spoilers may appear.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark",
  themeColor: "#101211",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
