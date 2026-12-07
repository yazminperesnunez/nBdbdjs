'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { Vaquita } from '@/lib/types';
import Icon from './Icon';

/** QR y botones para compartir la vaquita con la mesa o los roomies. */
export default function ShareCard({ vaquita }: { vaquita: Vaquita }) {
  const [url, setUrl] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const u = `${window.location.origin}/v/${vaquita.id}`;
    setUrl(u);
    QRCode.toDataURL(u, { errorCorrectionLevel: 'M', margin: 2, width: 560 }).then(setQr).catch(() => setQr(null));
  }, [vaquita.id]);

  // Mensaje con personalidad: cada cobro que se paga trae a alguien nuevo a QuackPay.
  const text = vaquita.kind === 'renta'
    ? `🏠 Ya está la renta de "${vaquita.title}". Liquida tu parte con CoDi en 10 seg, sin hacerte pato 🦆`
    : vaquita.status === 'selecting'
      ? `🧾 Ya está la cuenta de ${vaquita.title}. Marca lo que pediste y paga tu parte con CoDi en 10 seg, sin hacerte pato 🦆`
      : `Te toca poner tu parte de ${vaquita.title} 🦆 Liquida aquí en 10 seg sin hacerte pato:`;

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: vaquita.title, text, url }); return; } catch { /* cancelado */ }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sin portapapeles */ }
  }

  return (
    <div className="card center rise">
      <p className="steps-label" style={{ marginBottom: 4 }}>{vaquita.status === 'selecting' ? 'Paso 3 de 3 · Comparte' : 'Comparte el cobro'}</p>
      <h2 style={{ fontSize: '1.3rem' }}>{vaquita.status === 'selecting' ? 'Que la mesa escanee esto' : 'Mándales su cobro'}</h2>
      <p className="small muted" style={{ margin: '0 0 6px' }}>Abren la cuenta en su celular, sin instalar nada.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <div className="qr-frame"><img className="qr" src={qr} alt="QR para abrir la cuenta" /></div>}
      <div className="seg" style={{ marginTop: 12 }}>
        <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noreferrer"><Icon name="chat" /> WhatsApp</a>
        <button className="btn secondary" onClick={share}><Icon name={copied ? 'check' : 'share'} /> {copied ? '¡Copiada!' : 'Liga'}</button>
      </div>
    </div>
  );
}
