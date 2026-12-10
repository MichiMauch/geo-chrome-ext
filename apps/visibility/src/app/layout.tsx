import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/toast';
import './globals.css';

// Inter, served from the app itself: the build needs no font server (SIL OFL, src/fonts/LICENSE-Inter.txt).
const inter = localFont({ src: '../fonts/inter-latin-wght-normal.woff2', weight: '100 900', variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'KI-Sichtbarkeit · Paul AI GEO Analyzer', template: '%s · KI-Sichtbarkeit' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de-CH" className={inter.variable}>
      <body className="min-h-screen font-sans">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
