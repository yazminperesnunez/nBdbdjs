'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import HostBanner from '@/components/HostBanner';
import HostGate from '@/components/HostGate';
import { adminKey, post, rememberMe, seriesAdminKey, store } from '@/lib/client';
import { formatCents, parsePesosToCents } from '@/lib/money';
import { splitEqually } from '@/lib/split';
import Link from 'next/link';
import { useHost } from '@/lib/host-client';

export default function Renta() {
  const host = useHost();
  const router = useRouter();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('Renta de ' + new Date().toLocaleDateString('es-MX', { month: 'long' }));
  const [total, setTotal] = useState('');
  const [roomies, setRoomies] = useState<string[]>(['']);
  const [saving, setSaving] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recurring, setRecurring] = useState(true);
  const [day, setDay] = useState(1);

  const totalCents = parsePesosToCents(total) ?? 0;
  const names = roomies.map((r) => r.trim()).filter(Boolean);
  const shares = totalCents > 0 && names.length > 0 ? splitEqually(totalCents, ['yo', ...names]) : [];

  async function create() {
    setError(null);
    setSaving(true);
    try {
      const r = await post<{ id: string; adminToken: string; participantId: string; participantToken?: string; seriesId: string | null }>('/api/bills', {
        kind: 'renta', title, organizerName: name,
        rent: { totalCents, roommates: names.map((n) => ({ name: n })), recurring: recurring ? { dayOfMonth: day } : undefined },
      });
      store.set(adminKey(r.id), r.adminToken);
      rememberMe(r.id, r.participantId, r.participantToken);
      if (r.seriesId) store.set(seriesAdminKey(r.seriesId), r.adminToken);
      router.push(`/v/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  // Qué falta (en vez de un botón gris sin explicación)
  const rentMissing = totalCents <= 0 ? 'Escribe cuánto es la renta.' : !name.trim() ? 'Escribe tu nombre.' : names.length === 0 ? 'Agrega al menos a un roomie.' : null;

  if (host?.kind === 'restaurant') {
    return (
      <main className="center" style={{ paddingTop: 40 }}>
        <h1>La renta es para personas</h1>
        <p className="muted">Estás dentro como restaurante. Para cobrar una renta entra con una cuenta personal.</p>
        <Link className="btn" href="/restaurante">Ir al panel de mesas</Link>
      </main>
    );
  }

  return (
    <main>
      <h1>Cobrar la renta</h1>
      <p className="muted">Cada roomie paga su parte con CoDi y te llega directo a tu cuenta.</p>
      <HostBanner />
      <HostGate back="/renta">

      <div className="card stack">
        <div>
          <label htmlFor="total">Renta total</label>
          <input id="total" inputMode="decimal" placeholder="$12,000" value={total} onChange={(e) => setTotal(e.target.value.replace(/,/g, ''))} />
        </div>
        <div>
          <label htmlFor="title">Concepto</label>
          <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="name">Tu nombre</label>
          <input id="name" placeholder="Yazmin" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      </div>

      <div className="card">
        <h2>Roomies</h2>
        {roomies.map((r, i) => (
          <div className="row" key={i} style={{ margin: '8px 0' }}>
            <input aria-label={`Roomie ${i + 1}`} placeholder={`Roomie ${i + 1}`} value={r}
              onChange={(e) => setRoomies((rs) => rs.map((x, k) => (k === i ? e.target.value : x)))} />
            {roomies.length > 1 && (
              <button className="icon-btn" aria-label="Quitar" onClick={() => setRoomies((rs) => rs.filter((_, k) => k !== i))}>×</button>
            )}
          </div>
        ))}
        <button className="btn ghost" onClick={() => setRoomies((rs) => [...rs, ''])}>+ Agregar roomie</button>
      </div>

      <div className="card stack">
        <label className="row" style={{ gap: 12, margin: 0, fontWeight: 600 }}>
          <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} style={{ width: 22, minHeight: 22 }} />
          Que se cobre sola cada mes
        </label>
        {recurring && (
          <>
            <div className="row">
              <span className="grow">Día de cobro</span>
              <select aria-label="Día de cobro" value={day} onChange={(e) => setDay(Number(e.target.value))} style={{ width: 110 }}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>día {d}</option>)}
              </select>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Cada mes se crea el cobro y, a quien lo acepte al pagar, le llega el cobro CoDi a su app del banco ese día. Nadie tiene que acordarse.
            </p>
          </>
        )}
      </div>

      {shares.length > 0 && (
        <div className="card">
          <h2>Parejo entre {shares.length}</h2>
          <ul className="people">
            {shares.map((s, i) => (
              <li key={s.participantId}><span>{i === 0 ? `${name || 'Tú'} (tú)` : names[i - 1]}</span><strong>{formatCents(s.totalCents)}</strong></li>
            ))}
          </ul>
        </div>
      )}

      {error && <p className="error">{error}</p>}

      <div className="sticky-bottom">
        <button className="btn" disabled={saving} onClick={() => (rentMissing ? setNudge(true) : create())}>
          {saving ? 'Creando…' : 'Crear cobro y compartir'}
        </button>
        {rentMissing && <p className={`small center ${nudge ? 'error' : 'muted'}`} role={nudge ? 'alert' : undefined} style={{ margin: '6px auto 0' }}>{rentMissing}</p>}
      </div>
      </HostGate>
    </main>
  );
}
