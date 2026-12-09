'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ApiError, creds, post, store } from '@/lib/client';
import { formatCents } from '@/lib/money';
import type { Participant } from '@/lib/types';
import Icon from './Icon';
import Duck3D from './Duck3D';
import HelpTip from './HelpTip';

type Step = 'idle' | 'sent' | 'qr' | 'demo' | 'nocodi';
interface PayResponse { demo?: boolean; method: 'pn' | 'qr'; qrImage?: string | null; qrString?: string }

const PHONE_KEY = 'quackpay:phone';

export default function PayPanel({ billId, participant, monthlyDay, forTarget, onCancel }: {
  billId: string; participant: Participant;
  monthlyDay?: number | null; // renta que se cobra sola: ofrece "cóbrame automático cada mes"
  forTarget?: Participant;    // "Yo pago lo de Manuel": participant paga la parte de forTarget
  onCancel?: () => void;
}) {
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<Step>('idle');
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [autoMonthly, setAutoMonthly] = useState(false);
  const [autoSaved, setAutoSaved] = useState(false);
  const owed = forTarget ?? participant;
  const dueCents = (owed.amount_cents ?? 0) - (owed.paid_cents ?? 0);
  const amount = formatCents(dueCents);
  const [whole, cents] = amount.split('.');

  useEffect(() => { setPhone(store.get(PHONE_KEY) ?? ''); }, []);

  async function pay(method: 'pn' | 'qr') {
    setBusy(true); setError(null); setChecked(false);
    try {
      if (method === 'pn') store.set(PHONE_KEY, phone);
      const url = forTarget ? `/api/bills/${billId}/participants/${forTarget.id}/cover` : `/api/bills/${billId}/pay`;
      const r = await post<PayResponse & { autoMonthly?: boolean }>(url, {
        participantId: participant.id, method, phone, autoMonthly: Boolean(!forTarget && monthlyDay && autoMonthly),
      }, creds(billId));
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
      const r = await post<{ paid: boolean }>(`/api/bills/${billId}/check`, { participantId: participant.id, forId: forTarget?.id }, creds(billId));
      setChecked(!r.paid);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function simulate() {
    setBusy(true); setError(null);
    try { await post(`/api/bills/${billId}/demo-pay`, { participantId: participant.id, forId: forTarget?.id }, creds(billId)); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card stack rise" style={{ paddingTop: 20 }}>
      {(step === 'sent' || step === 'qr') && <Duck3D mood="waiting" size={130} />}
      <div className="amount-hero">
        <div className="k">{forTarget ? `Pagas la parte de ${forTarget.name}` : step === 'idle' || step === 'nocodi' ? 'Tu parte' : 'Pagando'}</div>
        <div className="v">{whole}{cents ? <small>.{cents}</small> : null}</div>
      </div>
      {(owed.paid_cents ?? 0) > 0 && (
        <p className="notice small" style={{ margin: 0 }}>
          Pago incompleto: llegaron {formatCents(owed.paid_cents ?? 0)} de {formatCents(owed.amount_cents ?? 0)}. Falta pagar {amount}.
        </p>
      )}

      {step === 'idle' && (
        <>
          <div>
            <label htmlFor="phone">Tu celular <span className="muted" style={{ fontWeight: 500 }}>(el de tu app del banco)</span></label>
            <div className="field">
              <Icon name="phone" />
              <input id="phone" inputMode="numeric" autoComplete="tel-national" placeholder="81 1234 5678"
                value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
            </div>
          </div>
          {forTarget && (
            <p className="small muted center" style={{ margin: 0 }}>
              El cobro te llega a ti y la parte de {forTarget.name} queda pagada. A {forTarget.name} ya no se le cobra.
            </p>
          )}
          {monthlyDay && !forTarget ? (
            <label className="row small" style={{ gap: 10, margin: 0, fontWeight: 500, alignItems: 'flex-start' }}>
              <input type="checkbox" checked={autoMonthly} onChange={(e) => setAutoMonthly(e.target.checked)} style={{ width: 22, minHeight: 22, marginTop: 2 }} />
              <span>Cóbrame automático el día {monthlyDay} de cada mes a este número. Solo me llega el cobro CoDi y yo lo apruebo; lo puedo apagar cuando quiera.</span>
            </label>
          ) : null}
          <button className="btn" disabled={busy || phone.length !== 10} onClick={() => pay('pn')}>
            {busy ? 'Enviando a tu banco…' : <>Pagar {amount} con CoDi <Icon name="arrow" /></>}
          </button>
          <button className="btn ghost" disabled={busy} onClick={() => pay('qr')} style={{ margin: '0 auto' }}><Icon name="qr" size={18} /> Prefiero un QR CoDi</button>
          {onCancel && <button className="btn ghost" disabled={busy} onClick={onCancel} style={{ margin: '0 auto' }}>Mejor no</button>}
          <div className="trust-row"><Icon name="shield" size={15} /> Te llega un aviso a tu app del banco. Solo lo apruebas.</div>
          <HelpTip q="¿Qué es CoDi y es seguro?">
            CoDi es la forma de pagar del Banco de México. Funciona con la app de tu banco (BBVA, Banorte, Santander y casi todos).
            Te llega un aviso con el monto exacto: si estás de acuerdo lo apruebas y listo. Nunca escribes tu tarjeta ni tus contraseñas aquí,
            y el dinero va directo de tu banco a la cuenta de quien cobra.
          </HelpTip>
          <HelpTip q="No me llegó el aviso, ¿qué hago?">
            Revisa que el número sea el que tienes en la app de tu banco y que ahí tengas CoDi activado (búscalo como «CoDi» o «Cobro digital»).
            También puedes tocar «Prefiero un QR CoDi» y escanearlo desde la app de tu banco.
          </HelpTip>
        </>
      )}

      {step === 'sent' && (
        <>
          <ol className="timeline" aria-label="Estado de tu pago">
            <li className="done"><span className="dot"><Icon name="check" size={16} stroke={3} /></span><span><span className="tt">Cobro enviado</span><span className="td">A tu app del banco, terminación ···{phone.slice(-4)}</span></span></li>
            <li className="now"><span className="dot"><Icon name="bank" size={15} /></span><span><span className="tt">Apruébalo en tu banco</span><span className="td">Busca la notificación CoDi de {amount}</span></span></li>
            <li><span className="dot"><Icon name="spark" size={15} /></span><span><span className="tt">¡Listo!</span><span className="td">Esta pantalla cambia sola al confirmarse</span></span></li>
          </ol>
          {autoSaved && <p className="small center" style={{ color: 'var(--ok-ink)', margin: 0, display: 'flex', gap: 6, justifyContent: 'center' }}><Icon name="repeat" size={16} /> Los siguientes meses te llegará solo el día {monthlyDay}.</p>}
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
          <button className="btn" disabled={busy} onClick={simulate}><Icon name="check" /> Simular que el banco aprobó</button>
        </>
      )}

      {error && <p className="error center">{error}</p>}
    </div>
  );
}
