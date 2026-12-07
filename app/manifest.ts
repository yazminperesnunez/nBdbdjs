import type { MetadataRoute } from 'next';

// Permite "Agregar a pantalla de inicio" y que se vea como app (PWA).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'QuackPay · divide y paga con CoDi',
    short_name: 'QuackPay',
    description: 'Divide la cuenta o la renta y cobra con CoDi.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F7F9FC',
    theme_color: '#141E46',
    lang: 'es-MX',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
