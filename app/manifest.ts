import type { MetadataRoute } from 'next';

// Permite "Agregar a pantalla de inicio" y que se vea como app (PWA).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Vaquita · divide y cobra con CoDi',
    short_name: 'Vaquita',
    description: 'Divide la cuenta o la renta y cobra con CoDi.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f6f3ec',
    theme_color: '#0f7b5f',
    lang: 'es-MX',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
