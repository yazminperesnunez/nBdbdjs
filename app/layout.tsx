import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { DuckMark, Wordmark } from '@/components/Logo';
import HostChip from '@/components/HostChip';
import './globals.css';

// Títulos: geométrica y amigable. Números y texto: Inter con dígitos tabulares.
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-jakarta', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: 'QuackPay · divide y paga con CoDi sin hacerte pato',
  description: 'Escanea el QR, marca lo tuyo y paga tu parte con CoDi en segundos. Sin instalar nada.',
  appleWebApp: { capable: true, title: 'QuackPay', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#141E46',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-MX" className={`${jakarta.variable} ${inter.variable}`}>
      <body>
        <header className="topbar no-print">
          <div className="topbar-in">
            <Link href="/" aria-label="QuackPay, inicio"><DuckMark size={30} bg={false} /><Wordmark /></Link>
            <HostChip />
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
