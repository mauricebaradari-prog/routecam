import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/channel',
  title: 'Rider channel – RouteCam',
  description: 'All rides of a RouteCam rider: ride videos synced with their GPS routes on a 3D globe, with elevation and speed.',
  // the real address carries ?u=…; functions/_middleware.js adds the canonical for it
  canonical: false,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
