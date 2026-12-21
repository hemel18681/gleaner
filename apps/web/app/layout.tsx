import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Gleaner', template: '%s · Gleaner' },
  description: 'Scheduled, polite web scraping with price and stock history, alerts and exports.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#14161a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Sans:wght@400;500;600&family=Schibsted+Grotesk:wght@600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      {/* Browser extensions add attributes to <body> before React loads; that is not our markup changing. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
