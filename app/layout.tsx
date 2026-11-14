import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vaquita · divide y cobra con CoDi',
  description: 'Toma foto del ticket, cada quien marca lo suyo y paga su parte con CoDi en segundos.',
  appleWebApp: { capable: true, title: 'Vaquita', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f7b5f',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-MX">
      <body>{children}</body>
    </html>
  );
}
