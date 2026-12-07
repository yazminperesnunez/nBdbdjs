'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';

/** Hoja imprimible con el QR fijo de cada mesa del restaurante. */
export default function MesasQr() {
  const [host, setHost] = useState<{ name: string; slug: string | null; tablesCount: number; kind: string } | null | undefined>(undefined);
  const [qrs, setQrs] = useState<Array<{ n: number; src: string }>>([]);

  useEffect(() => {
    fetch('/api/host/me').then((r) => r.json()).then((j) => setHost(j.host ?? null)).catch(() => setHost(null));
  }, []);

  useEffect(() => {
    if (!host?.slug || host.kind !== 'restaurant') return;
    const origin = window.location.origin;
    Promise.all(Array.from({ length: host.tablesCount }, (_, i) => i + 1).map(async (n) => ({
      n, src: await QRCode.toDataURL(`${origin}/mesa/${host.slug}/${n}`, { errorCorrectionLevel: 'M', margin: 2, width: 480 }),
    }))).then(setQrs).catch(() => setQrs([]));
  }, [host]);

  if (host === undefined) return <main className="center muted" style={{ paddingTop: 80 }}>Cargando…</main>;
  if (!host || host.kind !== 'restaurant') {
    return <main className="center"><h1>Solo para restaurantes</h1><Link className="btn" href="/anfitrion?tipo=restaurante">Entrar como restaurante</Link></main>;
  }

  return (
    <main style={{ maxWidth: 900 }}>
      <div className="no-print">
        <h1>QR de las mesas</h1>
        <p className="muted">Imprímelos y pega cada uno en su mesa. Siempre abren la cuenta abierta de esa mesa.</p>
        <div className="row">
          <button className="btn" onClick={() => window.print()}>🖨️ Imprimir</button>
          <Link className="btn secondary" href="/anfitrion">Volver</Link>
        </div>
      </div>
      <div className="qr-sheet">
        {qrs.map((q) => (
          <div key={q.n} className="qr-tile">
            <div className="small muted">{host.name}</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={q.src} alt={`QR de la mesa ${q.n}`} />
            <div style={{ fontWeight: 800, fontSize: '1.3rem' }}>Mesa {q.n}</div>
            <div className="small">Escanea para pagar tu parte con CoDi 🐮</div>
          </div>
        ))}
      </div>
    </main>
  );
}
