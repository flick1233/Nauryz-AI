import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Nauryz AI — Агро-ассистент',
  description: 'ИИ-помощник для казахстанских фермеров',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#ebe6dc" />
        {/* Onest is self-hosted (see globals.css); preload the Cyrillic file the first screen needs. */}
        <link rel="preload" href="/fonts/onest/onest-cyrillic.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/lora/lora-cyrillic.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
