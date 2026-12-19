import type { Metadata } from 'next';

// Own <head> for the app's sub-pages (title, description, canonical, link preview).
// The root layout only describes the home page; without this every sub-page repeated it.
// openGraph/twitter are replaced as a whole by Next, so the share image is set here again.
const SITE = 'https://routecam.app';
const OG_IMAGE = `${SITE}/og-share.jpg`;

export function pageMetadata({ path, title, description, noindex = false, canonical = true }: {
  path: string;
  title: string;
  description: string;
  noindex?: boolean;
  canonical?: boolean;
}): Metadata {
  const url = `${SITE}${path}`;
  return {
    title,
    description,
    ...(canonical ? { alternates: { canonical: url } } : {}),
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title,
      description,
      url,
      siteName: 'RouteCam',
      images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'RouteCam: a motorcycle ride on a coastal road, headline routecam.app' }],
      locale: 'en_US',
      type: 'website',
    },
    twitter: { card: 'summary_large_image', title, description, images: [OG_IMAGE] },
  };
}
