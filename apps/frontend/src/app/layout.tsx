import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppProviders } from '@/providers';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: {
    default: 'LensVault',
    template: '%s | LensVault',
  },
  description:
    'Your documents. Your answers. Always grounded. Privacy-first document intelligence platform.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
