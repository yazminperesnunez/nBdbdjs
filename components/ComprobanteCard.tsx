'use client';

import { useEffect, useState } from 'react';
import { CEP_URL, comprobanteText, type Comprobante } from '@/lib/comprobante';
import { formatCents } from '@/lib/money';
import { creds } from '@/lib/client';

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' });

/** Botón "Ver comprobante" que despliega el comprobante del pago con su clave de rastreo SPEI. */
export default function ComprobanteCard({ vaquitaId, participantId, label = 'Ver comprobante' }: { vaquitaId: string; participantId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Comprobante | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!open || data) return;
    fetch(`/api/vaquitas/${vaquitaId}/participants/${participantId}/comprobante`, { headers: creds(vaquitaId), cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'No se pudo cargar'); return j as Comprobante; })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [open, data, vaquitaId, participantId]);

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1500); } catch { /* sin portapapeles */ }
  }

  async function share() {
    if (!data) return;
    const text = comprobanteText(data, formatCents, fmtDate);
    if (navigator.share) { try { await navigator.share({ title: 'Comprobante de pago', text }); return; } catch { /* cancelado */ } }
    copy(text, 'todo');
  }

  if (!open) return <button className="btn ghost small" onClick={() => setOpen(true)}>🧾 {label}</button>;

  return (
    <div className="card receipt" style={{ textAlign: 'left' }}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>Comprobante de pago</h2>
        <button className="icon-btn" aria-label="Cerrar" onClick={() => setOpen(false)}>×</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted small">Cargando…</p>}
      {data && (
        <>
          <div className="center" style={{ margin: '10px 0' }}>
            <div className="big-number">{formatCents(data.amountCents)}</div>
            <div className="small muted">{data.payerName} → {data.receiverName}</div>
          </div>
          {data.isTest && <p className="notice small">Pago de prueba: no hubo movimiento real de dinero.</p>}
          <dl className="receipt-list">
            <dt>Fecha</dt><dd>{fmtDate(data.paidAt)}</dd>
            <dt>Concepto</dt><dd>{data.concept}</dd>
            {data.trackingKey && (<><dt>Clave de rastreo</dt><dd className="mono">{data.trackingKey}
              <button className="btn ghost small" onClick={() => copy(data.trackingKey!, 'clave')}>{copied === 'clave' ? '¡Copiada!' : 'Copiar'}</button></dd></>)}
            {data.numRef && (<><dt>Referencia</dt><dd className="mono">{data.numRef}</dd></>)}
            {data.payerAccountLast4 && (<><dt>Cuenta de origen</dt><dd>···· {data.payerAccountLast4}</dd></>)}
            {data.receiverAccountLast4 && (<><dt>Cuenta destino</dt><dd>···· {data.receiverAccountLast4}</dd></>)}
            <dt>Operación</dt><dd className="mono small">{data.transactionId}</dd>
          </dl>
          <div className="stack">
            <button className="btn secondary" onClick={share}>{copied === 'todo' ? '¡Copiado!' : 'Compartir comprobante'}</button>
            {!data.isTest && (
              <a className="btn ghost" href={CEP_URL} target="_blank" rel="noreferrer">Verificar en Banxico (CEP)</a>
            )}
          </div>
          {!data.isTest && (
            <p className="small muted" style={{ marginTop: 8 }}>
              En el CEP de Banxico te pedirán la fecha, la clave de rastreo, tu banco, el banco destino y el monto.
            </p>
          )}
        </>
      )}
    </div>
  );
}
