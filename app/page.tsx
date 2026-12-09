'use client';

import { useState } from 'react';
import Link from 'next/link';
import Duck3D, { type DuckMood } from '@/components/Duck3D';
import Icon from '@/components/Icon';
import RecentTables from '@/components/RecentTables';
import { useHost } from '@/lib/host-client';
import { playQuack, unlockAudio } from '@/lib/notify';

const LINES = ['¿Quién pidió el guacamole?', 'Aquí nadie se hace pato.', 'Cada quien lo suyo, al centavo.', 'Paga desde tu banco con CoDi.'];

export default function Home() {
  const [mood, setMood] = useState<DuckMood>('idle');
  const [line, setLine] = useState(0);
  const host = useHost();
  const tap = () => {
    unlockAudio(); playQuack();
    setMood('happy'); setLine((l) => (l + 1) % LINES.length);
    setTimeout(() => setMood('idle'), 900);
  };

  return (
    <main>
      <section className="center rise" style={{ paddingTop: 8 }}>
        <Duck3D mood={mood} size={210} onTap={tap} />
        <div className="speech" style={{ marginTop: -6 }} aria-live="polite">{LINES[line]}</div>
        {host?.kind === 'restaurant' ? (
          <>
            <h1 style={{ fontSize: '2.1rem', margin: '18px 0 6px' }}>Cobra cada mesa.<br />Sin terminal.</h1>
            <p className="muted" style={{ margin: '0 auto', maxWidth: 340 }}>Cada comensal paga su parte con CoDi y el dinero llega directo a tu cuenta.</p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: '2.1rem', margin: '18px 0 6px' }}>Divide la cuenta.<br />Sin hacerte pato.</h1>
            <p className="muted" style={{ margin: '0 auto', maxWidth: 340 }}>Cada quien marca lo suyo y paga su parte con CoDi desde su banco, en segundos.</p>
          </>
        )}
      </section>

      {host?.kind === 'restaurant' ? (
        <>
          <p className="section-title">{host.name}</p>
          <div className="stack">
            <Link href="/restaurante" className="action primary rise">
              <span className="ico-wrap"><Icon name="table" size={24} /></span>
              <span><span className="t">Panel de mesas</span><span className="d">Mesas abiertas, lo que falta cobrar y el historial</span></span>
              <Icon name="chevron" className="go" />
            </Link>
            <Link href="/nueva" className="action trust rise">
              <span className="ico-wrap"><Icon name="receipt" size={24} /></span>
              <span><span className="t">Abrir cuenta de una mesa</span><span className="d">Sube la foto del ticket y elige la mesa</span></span>
              <Icon name="chevron" className="go" />
            </Link>
            <Link href="/anfitrion/mesas" className="action trust rise">
              <span className="ico-wrap"><Icon name="qr" size={24} /></span>
              <span><span className="t">QR de mesas</span><span className="d">Imprime el QR fijo de cada mesa</span></span>
              <Icon name="chevron" className="go" />
            </Link>
            <Link href="/anfitrion" className="action trust rise">
              <span className="ico-wrap"><Icon name="bank" size={24} /></span>
              <span><span className="t">Mi cuenta</span><span className="d">CLABE, número de mesas y seguridad</span></span>
              <Icon name="chevron" className="go" />
            </Link>
          </div>
        </>
      ) : (
        <>
        <p className="section-title">¿Qué quieres hacer?</p>
        <div className="stack">
          <Link href="/nueva" className="action primary rise">
            <span className="ico-wrap"><Icon name="receipt" size={24} /></span>
            <span><span className="t">Dividir una cuenta</span><span className="d">Foto del ticket y cada quien paga lo suyo</span></span>
            <Icon name="chevron" className="go" />
          </Link>
          <Link href="/renta" className="action trust rise">
            <span className="ico-wrap"><Icon name="home" size={24} /></span>
            <span><span className="t">Cobrar la renta</span><span className="d">Se cobra sola cada mes a tus roomies</span></span>
            <Icon name="chevron" className="go" />
          </Link>
          <Link href="/anfitrion?tipo=restaurante" className="action trust rise">
            <span className="ico-wrap"><Icon name="store" size={24} /></span>
            <span><span className="t">Tengo un restaurante</span><span className="d">QR por mesa, el dinero llega a tu cuenta</span></span>
            <Icon name="chevron" className="go" />
          </Link>
        </div>
          <RecentTables />
        </>
      )}

      <Link href="/manual" className="action trust rise" style={{ marginTop: 12 }}>
        <span className="ico-wrap"><Icon name="spark" size={24} /></span>
        <span><span className="t">¿Primera vez? Mira cómo funciona</span><span className="d">Manual paso a paso, también en PDF</span></span>
        <Icon name="chevron" className="go" />
      </Link>

      <div className="trust-row" style={{ marginTop: 22 }}><Icon name="shield" size={16} /> Pagas en la app de tu banco. Aquí nunca escribes tarjetas.</div>
      {!host && <p className="center small" style={{ marginTop: 10 }}><Link href="/anfitrion">¿Tú recibes el dinero? Entra a tu cuenta</Link></p>}
    </main>
  );
}
