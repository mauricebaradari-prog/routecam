import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/dashboard',
  title: 'My rides – RouteCam',
  description: 'Your RouteCam rides, groups and stats.',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
