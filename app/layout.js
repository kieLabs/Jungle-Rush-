import './globals.css';

export const metadata = {
  title: 'Jungle Rush – GamerKie Presents',
  description: 'Fast-paced 60 FPS HTML5 jungle endless runner built for Gamerkie.com',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#070810',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
