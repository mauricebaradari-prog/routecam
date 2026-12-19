import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/settings',
  title: 'Settings – RouteCam',
  description: 'Language, map style, notifications and account settings for RouteCam.',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
