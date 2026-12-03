import type { Metadata } from 'next';
import { Onest } from 'next/font/google';
import './globals.css';

// Self-hosted at build time; cyrillic-ext carries the Kazakh letters (Ә Ғ Қ Ң Ө Ұ Ү Һ І).
const onest = Onest({ subsets: ['latin', 'cyrillic', 'cyrillic-ext'], weight: ['300', '400', '500', '600'], variable: '--font-onest', display: 'swap' });

export const metadata: Metadata = {
  title: 'Nauryz AI — Агро-ассистент',
  description: 'ИИ-помощник для казахстанских фермеров',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${onest.variable} theme-dark`} suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0c1714" />
      </head>
      <body>{children}</body>
    </html>
  );
}
