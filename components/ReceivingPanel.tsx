'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { post } from '@/lib/client';

interface Receiving { linked: boolean; legacy?: boolean; hostName?: string; clabeLast4?: string | null; codiStatus?: string | null; canReceive: boolean; usesDefault?: boolean }

/** Para quien organiza: a qué cuenta le llega el dinero de esta vaquita (o cómo conectarla). */
export default function ReceivingPanel({ vaquitaId, adminToken }: { vaquitaId: string; adminToken: string }) {
  const [info, setInfo] = useState<Receiving | null>(null);
  const [hostLogged, setHostLogged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    fetch(`/api/vaquitas/${vaquitaId}/receiving`, { headers: { 'x-admin-token': adminToken }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null));
  };
  useEffect(() => {
    load();
    fetch('/api/host/me').then((r) => r.json()).then((j) => setHostLogged(Boolean(j.host))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaquitaId, adminToken]);

  async function link() {
    setBusy(true); setError(null);
    try { await post(`/api/vaquitas/${vaquitaId}/receiving`, { adminToken }); load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (!info) return null;

  if (info.linked && info.canReceive) {
    const pending = info.codiStatus && info.codiStatus !== 'ACTIVE';
    return (
      <p className={`small center ${pending ? '' : 'muted'}`}>
        💰 El dinero llega a {info.clabeLast4 ? `tu CLABE ···· ${info.clabeLast4}` : 'tu cuenta'}
        {pending ? ' (Banxico la está activando; los cobros funcionarán al quedar activa)' : ''}.
        {!info.legacy && <> <Link href="/anfitrion">Mi cuenta</Link></>}
      </p>
    );
  }

  return (
    <div className="card stack">
      <h2>¿A qué cuenta te llega el dinero?</h2>
      {info.linked ? (
        <p className="notice small" style={{ margin: 0 }}>Tu cuenta de anfitrión todavía no tiene CLABE. Guárdala para poder cobrar.</p>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>Para cobrar necesitas tu cuenta de anfitrión con tu CLABE. Se hace una sola vez y sirve para todas tus vaquitas.</p>
      )}
      {!info.linked && hostLogged ? (
        <button className="btn" disabled={busy} onClick={link}>Recibir en mi cuenta de anfitrión</button>
      ) : (
        <Link className="btn" href={`/anfitrion?vincular=${vaquitaId}`}>{info.linked ? 'Guardar mi CLABE' : 'Hacerme anfitrión (1 minuto)'}</Link>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
