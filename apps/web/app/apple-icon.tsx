import { ImageResponse } from 'next/og';

// The home-screen icon for iPhones: the logo mark on a full square (iOS rounds the corners itself).
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 24 24"><path d="M16 26V9" stroke="#1A1405" stroke-width="2.2" stroke-linecap="round"/><ellipse cx="12.2" cy="13" rx="2.4" ry="4" transform="rotate(-30 12.2 13)" fill="#1A1405"/><ellipse cx="19.8" cy="13" rx="2.4" ry="4" transform="rotate(30 19.8 13)" fill="#1A1405"/><ellipse cx="12.2" cy="19.5" rx="2.4" ry="4" transform="rotate(-30 12.2 19.5)" fill="#1A1405"/><ellipse cx="19.8" cy="19.5" rx="2.4" ry="4" transform="rotate(30 19.8 19.5)" fill="#1A1405"/></svg>';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#E9B949' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img width={132} height={132} alt="" src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString('base64')}`} />
      </div>
    ),
    size,
  );
}
