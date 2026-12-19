import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/sync',
  title: 'Align video – RouteCam',
  description: 'Line up your ride video with its GPS track.',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
