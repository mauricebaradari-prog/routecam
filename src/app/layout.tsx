import ErrorLogger from "@/components/ErrorLogger";
import { I18nProvider } from "@/lib/i18n";
import ConsentBanner from "@/components/ConsentBanner";
import RideCreatedToast from "@/components/RideCreatedToast";
import Tooltips from "@/components/Tooltips";
import type { Metadata } from "next";
import "./globals.css";
import { Geist, Geist_Mono } from "next/font/google";

// Fonts are downloaded at build time and served from our own server –
// visitors' browsers never contact Google Fonts.
const geist = Geist({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-geist-sans", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-geist-mono", display: "swap" });

const TITLE = "RouteCam – Fahrvideos auf dem 3D-Globus";
const DESCRIPTION =
  "Fahrvideo und GPS-Strecke synchron: Während das YouTube-Video läuft, fährt die Route über einen 3D-Globus mit Höhenprofil. Kostenlos, im Browser, ohne Download.";
const SITE = "https://routecam.app";
const OG_IMAGE = `${SITE}/og-share.jpg`;
// Link previews (WhatsApp, Instagram, X …): same card as the /site landing page
const SHARE_TITLE = "RouteCam – Your ride. In 3D.";
const SHARE_DESCRIPTION =
  "Turn your ride videos into interactive 3D journeys: video, GPS route on a 3D globe, elevation and speed, perfectly in sync. Free, right in your browser.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
    url: `${SITE}/`,
    siteName: "RouteCam",
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: "RouteCam: a motorcycle ride on a coastal road, headline routecam.app" }],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
    images: [OG_IMAGE],
  },
};

export const viewport = {
  themeColor: "#12171c",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className={`${geist.variable} ${geistMono.variable} h-full bg-black`}>
      <head>
        {/*
         * MapLibre GL CSS is served as a static public file to avoid Turbopack
         * PostCSS processing issues with this particular stylesheet.
         */}
        <link rel="stylesheet" href={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/maplibre-gl.css`} />
      </head>
      <body className="h-full antialiased font-sans">
        <ErrorLogger />
        <I18nProvider>{children}<ConsentBanner /><RideCreatedToast /><Tooltips /></I18nProvider>
      </body>
    </html>
  );
}
