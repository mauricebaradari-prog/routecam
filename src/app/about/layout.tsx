import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/about',
  title: 'About RouteCam – ride videos synced with a 3D map',
  description: 'What RouteCam is, who is behind it, support and contact, terms, privacy policy and legal notice.',
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
