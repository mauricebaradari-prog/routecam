import { pageMetadata } from '@/lib/pageMeta';

export const metadata = pageMetadata({
  path: '/support',
  title: 'Support – RouteCam',
  description: 'Help with RouteCam: questions, problems and feedback.',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
