import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/kalam/400.css';
import '@fontsource/kalam/700.css';
import { Providers } from '@/components/Providers';
import { THEME_INIT_SCRIPT } from '@/components/ThemeProvider';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'CollabDocs', template: '%s · CollabDocs' },
  description: 'Real-time collaborative documents and canvases',
  openGraph: {
    type: 'website',
    siteName: 'CollabDocs',
    title: 'CollabDocs',
    description: 'Real-time collaborative documents and canvases',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#121212' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
