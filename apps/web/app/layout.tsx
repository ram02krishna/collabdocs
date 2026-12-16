import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CollabDocs',
  description: 'Real-time collaborative block editor',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
