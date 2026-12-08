import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

// El OCR de tickets (Tesseract) se carga del CDN de jsDelivr, corre en un Web Worker (blob:) y usa WebAssembly.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net blob:${dev ? " 'unsafe-eval'" : ''}`,
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // La cámara se usa para la foto del ticket (input type=file con capture); nada de micrófono ni ubicación.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // La dirección vieja (vaquita-codi) manda a la nueva (quackpay). Las rutas /api se quedan donde están:
  // el webhook de pey sigue llegando sin redirecciones.
  async redirects() {
    return [{
      source: '/:path((?!api/).*)',
      has: [{ type: 'host', value: 'vaquita-codi.vercel.app' }],
      destination: 'https://quackpay.vercel.app/:path',
      permanent: true,
    }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
