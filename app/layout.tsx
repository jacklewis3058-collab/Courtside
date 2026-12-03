import type { Metadata } from 'next';
import { AdSenseScript } from '@/components/ads/adsense-script';
import './globals.css';

export const metadata: Metadata = {
  title: 'Courtside — College Basketball, Ranked',
  description: 'Find the best college basketball game to watch tonight, ranked by team quality, competitiveness, atmosphere, and rivalry.',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }],
    shortcut: '/favicon.svg',
    apple: '/courtside-logo.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <AdSenseScript />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
