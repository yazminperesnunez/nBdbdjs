'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, post } from '@/lib/client';
import Icon from './Icon';
import Duck3D from './Duck3D';
import HelpTip from './HelpTip';

/**
 * Verificar el celular con CoDi: mandamos un cobro de $0.01 a la app del banco ligada a ese número.
 * Si lo aprueba, el celular es suyo (y tiene CoDi activo). La pantalla consulta sola hasta que se confirma.
 */
export default function VerifyPhoneCard({ phoneLast4, onVerified }: { phoneLast4: string; onVerified: () => void }) {
  const [step, setStep] = useState<'idle' | 'sent' | 'done'>('idle');
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const check = async () => {
    try {
      const r = await post<{ verified: boolean }>('/api/host/verify-phone/check', {});
      if (r.verified) { setStep('done'); if (timer.current) clearInterval(timer.current); setTimeout(onVerified, 1600); }
    } catch { /* se reintenta en el siguiente ciclo */ }
  };

  useEffect(() => {
    if (step !== 'sent' || demo) return;
    timer.current = setInterval(check, 4000);
    const stop = setTimeout(() => timer.current && clearInterval(timer.current), 11 * 60 * 1000); // el cobro vence a los 10 min
    return () => { if (timer.current) clearInterval(timer.current); clearTimeout(stop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, demo]);

  async function send() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ demo: boolean }>('/api/host/verify-phone', {});
      setDemo(r.demo); setStep('sent');
    } catch (e) {
      setError(e instanceof ApiError && e.type === 'PHONE_NOT_CODI'
        ? 'Ese celular no tiene CoDi activo en su banco. Actívalo en la app de tu banco (sección CoDi o Cobros digitales) e intenta de nuevo.'
        : (e as Error).message);
    } finally { setBusy(false); }
  }

  async function simulate() {
    setBusy(true);
    try { await post('/api/host/verify-phone/simulate', {}); setStep('done'); setTimeout(onVerified, 1600); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card stack rise" style={{ border: '2px solid var(--accent)' }}>
      <p className="steps-label" style={{ margin: 0 }}>Paso 2 de 3 · Verifica tu celular</p>
      {step === 'done' ? (
        <div className="center stack">
          <Duck3D mood="celebrate" size={150} />
          <h2 style={{ margin: 0 }}>¡Celular verificado!</h2>
          <p className="small muted" style={{ margin: 0 }}>Confirmamos con tu banco que el ···{phoneLast4} es tuyo.</p>
        </div>
      ) : step === 'sent' ? (
        <>
          <Duck3D mood="waiting" size={120} />
          <ol className="timeline" aria-label="Estado de la verificación">
            <li className="done"><span className="dot"><Icon name="check" size={16} stroke={3} /></span><span><span className="tt">Cobro de $0.01 enviado</span><span className="td">A la app de tu banco, celular ···{phoneLast4}</span></span></li>
            <li className="now"><span className="dot"><Icon name="bank" size={15} /></span><span><span className="tt">Apruébalo en tu banco</span><span className="td">Aparece como «QuackPay verificar celular»</span></span></li>
            <li><span className="dot"><Icon name="shield" size={15} /></span><span><span className="tt">Celular verificado</span><span className="td">Esta pantalla cambia sola</span></span></li>
          </ol>
          {demo
            ? <button className="btn" disabled={busy} onClick={simulate}><Icon name="check" /> Simular que el banco aprobó</button>
            : <button className="btn secondary" disabled={busy} onClick={check}>Ya lo aprobé</button>}
          <button className="btn ghost small" disabled={busy} onClick={send} style={{ margin: '0 auto' }}>No me llegó: mandar otro</button>
        </>
      ) : (
        <>
          <h2 style={{ margin: 0 }}>Confirma que el celular es tuyo</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Te mandamos un cobro CoDi de <b>$0.01</b> a la app del banco ligada al ···{phoneLast4}. Si lo apruebas, sabemos que el número es tuyo y que ya puedes recibir con CoDi.
          </p>
          <button className="btn" disabled={busy} onClick={send}>{busy ? 'Enviando…' : <>Mandar cobro de $0.01 <Icon name="arrow" /></>}</button>
          <HelpTip q="¿Por qué me cobran un centavo?">
            Es la forma más segura de comprobar que este celular es tuyo: el aviso solo le llega a la app del banco ligada a tu número.
            Así nadie puede abrir una cuenta con tu celular. El centavo es simbólico y se queda en QuackPay como comprobante.
          </HelpTip>
        </>
      )}
      {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
