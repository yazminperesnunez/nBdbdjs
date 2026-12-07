'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ApiError, creds, post, store } from '@/lib/client';
import { formatCents } from '@/lib/money';
import type { Participant } from '@/lib/types';

type Step = 'idle' | 'sent' | 'qr' | 'demo' | 'nocodi';
interface PayResponse { demo?: boolean; method: 'pn' | 'qr'; qrImage?: string | null; qrString?: string }

const PHONE_KEY = 'vaquita:phone';

export default function PayPanel({ vaquitaId, participant, monthlyDay }: {
  vaquitaId: string; participant: Participant;
  monthlyDay?: number | null; // renta que se cobra sola: ofrece "cóbrame automático cada mes"
}) {
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<Step>('idle');
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [autoMonthly, setAutoMonthly] = useState(false);
  const [autoSaved, setAutoSaved] = useState(false);
  const amount = formatCents((participant.amount_cents ?? 0) - (participant.paid_cents ?? 0));

  useEffect(() => { setPhone(store.get(PHONE_KEY) ?? ''); }, []);

  async function pay(method: 'pn' | 'qr') {
    setBusy(true); setError(null); setChecked(false);
    try {
      if (method === 'pn') store.set(PHONE_KEY, phone);
      const r = await post<PayResponse & { autoMonthly?: boolean }>(`/api/vaquitas/${vaquitaId}/pay`, {
        participantId: participant.id, method, phone, autoMonthly: Boolean(monthlyDay && autoMonthly),
      }, creds(vaquitaId));
      if (r.autoMonthly) setAutoSaved(true);
      if (r.demo) { setStep('demo'); return; }
      if (method === 'qr') {
        // pey puede regresar la imagen; si no, codificamos qrString tal cual (corrección M, borde 4).
        const src = r.qrImage ? `data:image/png;base64,${r.qrImage}`
          : await QRCode.toDataURL(r.qrString ?? '', { errorCorrectionLevel: 'M', margin: 4, width: 560 });
        setQrSrc(src);
        setStep('qr');
      } else {
        setStep('sent');
      }
    } catch (e) {
      // El número no tiene CoDi: no es un error "raro", es un paso más. Ofrecemos QR o activarlo.
      if (e instanceof ApiError && e.type === 'PHONE_NOT_CODI') { setStep('nocodi'); return; }
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  async function check() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ paid: boolean }>(`/api/vaquitas/${vaquitaId}/check`, { participantId: participant.id }, creds(vaquitaId));
      setChecked(!r.paid);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function simulate() {
    setBusy(true); setError(null);
    try { await post(`/api/vaquitas/${vaquitaId}/demo-pay`, { participantId: participant.id }, creds(vaquitaId)); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card stack">
      <div className="center">
        <span className="muted">Tu parte</span>
        <div className="big-number">{amount}</div>
      </div>
      {(participant.paid_cents ?? 0) > 0 && (
        <p className="notice small" style={{ margin: 0 }}>
          Pago incompleto: llegaron {formatCents(participant.paid_cents ?? 0)} de {formatCents(participant.amount_cents ?? 0)}. Falta pagar {amount}.
        </p>
      )}

      {step === 'idle' && (
        <>
          <div>
            <label htmlFor="phone">Tu celular (el de tu app del banco)</label>
            <input id="phone" inputMode="numeric" autoComplete="tel-national" placeholder="81 1234 5678"
              value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
          </div>
          {monthlyDay ? (
            <label className="row small" style={{ gap: 10, margin: 0, fontWeight: 500, alignItems: 'flex-start' }}>
              <input type="checkbox" checked={autoMonthly} onChange={(e) => setAutoMonthly(e.target.checked)} style={{ width: 22, minHeight: 22, marginTop: 2 }} />
              <span>Cóbrame automático el día {monthlyDay} de cada mes a este número. Solo me llega el cobro CoDi y yo lo apruebo; lo puedo apagar cuando quiera.</span>
            </label>
          ) : null}
          <button className="btn" disabled={busy || phone.length !== 10} onClick={() => pay('pn')}>
            {busy ? 'Enviando…' : `Pagar ${amount} con CoDi`}
          </button>
          <button className="btn ghost" disabled={busy} onClick={() => pay('qr')}>Prefiero un QR CoDi</button>
          <p className="small muted center">Te llega una solicitud de cobro a la app de tu banco. Solo la apruebas.</p>
        </>
      )}

      {step === 'sent' && (
        <>
          <p className="success center">📲 Revisa la app de tu banco y aprueba el cobro CoDi de {amount}.</p>
          {autoSaved && <p className="small center" style={{ color: 'var(--ok-ink)', margin: 0 }}>🔁 Listo: los siguientes meses te llegará solo el día {monthlyDay}.</p>}
          <p className="small muted center">Esta pantalla se actualiza sola cuando se confirme.</p>
          <button className="btn secondary" disabled={busy} onClick={check}>Ya lo aprobé</button>
          {checked && <p className="small muted center">Todavía no vemos tu pago. Espera unos segundos e intenta de nuevo.</p>}
          <div className="row">
            <button className="btn ghost grow" disabled={busy} onClick={() => pay('pn')}>Reenviar</button>
            <button className="btn ghost grow" disabled={busy} onClick={() => pay('qr')}>Usar QR</button>
          </div>
        </>
      )}

      {step === 'qr' && qrSrc && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="qr" src={qrSrc} alt={`QR CoDi por ${amount}`} />
          <p className="small muted center">Escanéalo con la app de tu banco desde otro celular, o guarda la imagen y ábrela desde la opción CoDi de tu app.</p>
          <a className="btn secondary" href={qrSrc} download="cobro-codi.png">Guardar imagen</a>
          <button className="btn ghost" disabled={busy} onClick={check}>Ya pagué</button>
          {checked && <p className="small muted center">Todavía no vemos tu pago.</p>}
        </>
      )}

      {step === 'nocodi' && (
        <>
          <p className="notice center">
            Tu número no tiene CoDi activado en tu app del banco. Puedes activarlo en 1 minuto (busca &quot;CoDi&quot; en tu app) o pagar ahora con QR.
          </p>
          <button className="btn" disabled={busy} onClick={() => pay('qr')}>Pagar con QR</button>
          <button className="btn secondary" disabled={busy} onClick={() => pay('pn')}>
            {busy ? 'Reintentando…' : 'Ya lo activé, reintentar'}
          </button>
          <button className="btn ghost" disabled={busy} onClick={() => setStep('idle')}>Usar otro número</button>
        </>
      )}

      {step === 'demo' && (
        <>
          <p className="notice center">Modo demo: no se envió un cobro real.</p>
          <button className="btn" disabled={busy} onClick={simulate}>✓ Simular que el banco aprobó</button>
        </>
      )}

      {error && <p className="error center">{error}</p>}
    </div>
  );
}
