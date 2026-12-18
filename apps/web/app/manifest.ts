import type { MetadataRoute } from 'next';

// Lets a phone add Gleaner to its home screen with the right name, colours and icon.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Gleaner',
    short_name: 'Gleaner',
    description: 'Scheduled, polite web scraping with price and stock history, alerts and exports.',
    start_url: '/',
    display: 'standalone',
    background_color: '#14161A',
    theme_color: '#14161A',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  };
}
