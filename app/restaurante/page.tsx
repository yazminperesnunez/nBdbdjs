'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import { adminKey, store } from '@/lib/client';
import { formatCents } from '@/lib/money';

interface Row {
  id: string; title: string; kind: string; mode: string; table: string | null; status: 'selecting' | 'collecting' | 'complete';
  createdAt: string; completedAt: string | null; adminToken?: string;
  consumptionCents: number; totalCents: number; collectedCents: number; codiCents: number; outsideCents: number;
  people: number; paidPeople: number;
  pending: Array<{ name: string; cents: number }>; choosing: string[];
  outside: Array<{ name: string; method: string | null; cents: number }>;
}
interface PanelHost { name: string; kind: 'person' | 'restaurant'; tablesCount: number; canReceive: boolean; codiStatus: string | null; clabeLast4: string | null }

const METHOD: Record<string, string> = { efectivo: 'efectivo', tarjeta: 'tarjeta', transferencia: 'transferencia', otro: 'otro' };
const isToday = (iso: string | null) => Boolean(iso) && new Date(iso!).toDateString() === new Date().toDateString();
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
const sinceMin = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

/**
 * Panel del restaurante: pensado para la computadora de la caja o una tablet.
 * "Mesas ahora" (lo que está abierto, se actualiza solo) y "Historial" (lo ya cobrado) quedan separados.
 */
export default function Restaurante() {
  const router = useRouter();
  const [host, setHost] = useState<PanelHost | null | undefined>(undefined);
  const [active, setActive] = useState<Row[]>([]);
  const [history, setHistory] = useState<Row[]>([]);
  const [tab, setTab] = useState<'now' | 'history'>('now');
  const [range, setRange] = useState<'today' | 'all'>('today');
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/host/panel', { cache: 'no-store' });
      if (r.status === 401 || r.status === 403) { setHost(null); return; }
      const j = await r.json();
      setHost(j.host ?? null); setActive(j.active ?? []); setHistory(j.history ?? []); setUpdated(new Date());
    } catch { /* sin red: se reintenta en el siguiente ciclo */ }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  function open(row: Row) {
    if (row.adminToken) store.set(adminKey(row.id), row.adminToken);
    router.push(`/v/${row.id}`);
  }

  // Mesas numeradas del restaurante + cualquier mesa abierta con otro nombre ("Barra", "Terraza 2"…)
  const tables = useMemo(() => {
    const n = host?.tablesCount ?? 0;
    const labels = Array.from({ length: n }, (_, i) => String(i + 1));
    for (const r of active) if (r.table && !labels.includes(r.table)) labels.push(r.table);
    return labels.map((label) => ({ label, row: active.find((r) => r.table === label) ?? null }));
  }, [host, active]);
  const untabled = active.filter((r) => !r.table);

  const shownHistory = range === 'today' ? history.filter((r) => isToday(r.completedAt ?? r.createdAt)) : history;
  const today = history.filter((r) => isToday(r.completedAt ?? r.createdAt));
  const sum = (xs: Row[], k: 'collectedCents' | 'codiCents' | 'outsideCents') => xs.reduce((a, r) => a + r[k], 0);
  const pendingNow = active.reduce((a, r) => a + r.pending.reduce((x, p) => x + p.cents, 0), 0);

  if (host === undefined) return <main className="center muted" style={{ paddingTop: 80 }}>Cargando tu panel…</main>;
  if (!host) {
    return (
      <main className="center" style={{ paddingTop: 40 }}>
        <span className="ico-chip" style={{ width: 64, height: 64, borderRadius: 20, margin: '0 auto' }}><Icon name="store" size={30} /></span>
        <h1>Panel del restaurante</h1>
        <p className="muted">Entra con el celular y PIN de tu restaurante para ver tus mesas.</p>
        <Link className="btn" href="/anfitrion?tipo=restaurante&volver=/restaurante">Entrar como restaurante <Icon name="arrow" /></Link>
      </main>
    );
  }

  return (
    <main className="panel">
      <header className="panel-head">
        <div>
          <p className="steps-label" style={{ margin: 0 }}>{host.kind === 'restaurant' ? 'Panel del restaurante' : 'Panel de cobros'}</p>
          <h1 style={{ margin: '2px 0 0' }}>{host.name}</h1>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            <span className={`status-dot ${host.canReceive ? 'ok' : 'warn'}`} aria-hidden /> {host.canReceive ? 'Recibiendo pagos CoDi' : 'Falta activar tu cuenta para recibir'}
            {updated && <> · actualizado {hhmm(updated.toISOString())}</>}
          </p>
        </div>
        <div className="panel-actions">
          <Link className="btn" href="/nueva"><Icon name="plus" /> Abrir mesa</Link>
          {host.kind === 'restaurant' && <Link className="btn secondary" href="/anfitrion/mesas"><Icon name="qr" size={18} /> QR de mesas</Link>}
          <Link className="btn ghost" href="/anfitrion"><Icon name="users" size={18} /> Mi cuenta</Link>
        </div>
      </header>

      {!host.canReceive && (
        <p className="notice">Para abrir mesas primero verifica tu celular y guarda tu CLABE en <Link href="/anfitrion">Mi cuenta</Link>.</p>
      )}

      <section className="tiles" aria-label="Resumen de hoy">
        <div className="tile"><span className="k">Mesas abiertas</span><span className="v">{active.length}</span></div>
        <div className="tile"><span className="k">Por cobrar ahora</span><span className="v">{formatCents(pendingNow)}</span></div>
        <div className="tile"><span className="k">Cobrado hoy</span><span className="v">{formatCents(sum(today, 'collectedCents'))}</span><span className="d">{today.length} {today.length === 1 ? 'mesa' : 'mesas'}</span></div>
        <div className="tile"><span className="k">Hoy por CoDi / por fuera</span><span className="v small-v">{formatCents(sum(today, 'codiCents'))} <span className="muted">/ {formatCents(sum(today, 'outsideCents'))}</span></span></div>
      </section>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'now'} className="tab" onClick={() => setTab('now')}>
          <span className="live" aria-hidden /> Mesas ahora <span className="count">{active.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'history'} className="tab" onClick={() => setTab('history')}>
          <Icon name="clock" size={16} /> Historial <span className="count">{history.length}</span>
        </button>
      </div>

      {tab === 'now' && (
        <>
          {tables.length === 0 && untabled.length === 0 && (
            <div className="card center">
              <p style={{ margin: 0 }}>No tienes mesas abiertas.</p>
              <p className="small muted">Toca <b>Abrir mesa</b>, sube la foto del ticket (desde el celular o la computadora) y escribe el número de mesa.</p>
            </div>
          )}
          <div className="table-grid">
            {tables.map(({ label, row }) => row ? (
              <TableCard key={label} label={`Mesa ${label}`} row={row} onOpen={() => open(row)} />
            ) : (
              <Link key={label} href={`/nueva?mesa=${encodeURIComponent(label)}`} className="tcard free">
                <span className="tname">Mesa {label}</span>
                <span className="tstate">Libre</span>
                <span className="topen"><Icon name="plus" size={16} /> Abrir cuenta</span>
              </Link>
            ))}
            {untabled.map((r) => <TableCard key={r.id} label={r.title} row={r} onOpen={() => open(r)} />)}
          </div>
          <p className="small muted center" style={{ marginTop: 14 }}>Se actualiza solo cada 5 segundos. Toca una mesa para ver quién pagó, cobrar por fuera o cerrarla.</p>
        </>
      )}

      {tab === 'history' && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <div className="row between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0 }}>Cuentas cobradas</h2>
            <div className="chips" role="radiogroup" aria-label="Periodo">
              <button className="chip" aria-pressed={range === 'today'} onClick={() => setRange('today')}>Hoy</button>
              <button className="chip" aria-pressed={range === 'all'} onClick={() => setRange('all')}>Todo</button>
            </div>
          </div>
          {shownHistory.length === 0 ? <p className="muted small">Todavía no hay cuentas cobradas {range === 'today' ? 'hoy' : ''}.</p> : (
            <table className="htable">
              <thead><tr><th>Hora</th><th>Mesa</th><th className="num">Consumo</th><th className="num">Cobrado</th><th className="num">CoDi</th><th className="num">Por fuera</th><th /></tr></thead>
              <tbody>
                {shownHistory.map((r) => (
                  <tr key={r.id}>
                    <td>{range === 'all' && <span className="muted">{new Date(r.completedAt ?? r.createdAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })} </span>}{hhmm(r.completedAt ?? r.createdAt)}</td>
                    <td>{r.table ? `Mesa ${r.table}` : r.title}</td>
                    <td className="num">{formatCents(r.consumptionCents)}</td>
                    <td className="num"><b>{formatCents(r.collectedCents)}</b></td>
                    <td className="num">{formatCents(r.codiCents)}</td>
                    <td className="num" title={r.outside.map((o) => `${o.name}: ${METHOD[o.method ?? 'otro']}`).join(', ')}>
                      {r.outsideCents > 0 ? <>{formatCents(r.outsideCents)} <span className="muted small">({[...new Set(r.outside.map((o) => METHOD[o.method ?? 'otro']))].join(', ')})</span></> : '—'}
                    </td>
                    <td><button className="btn ghost small-btn" onClick={() => open(r)}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Total</td><td className="num"><b>{formatCents(sum(shownHistory, 'collectedCents'))}</b></td><td className="num">{formatCents(sum(shownHistory, 'codiCents'))}</td><td className="num">{formatCents(sum(shownHistory, 'outsideCents'))}</td><td /></tr></tfoot>
            </table>
          )}
          <p className="small muted" style={{ marginTop: 10 }}>Lo de CoDi ya está en tu cuenta de banco. «Por fuera» es lo que marcaste como cobrado en efectivo, tarjeta o transferencia.</p>
        </div>
      )}
    </main>
  );
}

function TableCard({ label, row, onOpen }: { label: string; row: Row; onOpen: () => void }) {
  const total = row.status === 'selecting' ? row.consumptionCents : row.totalCents;
  const pct = row.totalCents > 0 ? Math.min(100, Math.round((row.collectedCents / row.totalCents) * 100)) : 0;
  const state = row.pending.length === 0 && row.choosing.length > 0 ? 'Eligiendo platillos'
    : row.pending.length > 0 ? `Falta${row.pending.length === 1 ? '' : 'n'} ${row.pending.length} por pagar` : 'Abierta';
  return (
    <button className={`tcard ${row.pending.length > 0 ? 'due' : 'busy'}`} onClick={onOpen}>
      <span className="row between" style={{ width: '100%' }}>
        <span className="tname">{label}</span>
        <span className="small muted">{sinceMin(row.createdAt)} min</span>
      </span>
      <span className="tstate">{state}</span>
      <span className="tamount">{formatCents(row.collectedCents)} <span className="muted small">de {formatCents(total)}</span></span>
      <span className="progress" style={{ width: '100%', display: 'block' }}><span style={{ display: 'block', height: '100%', width: `${pct}%`, background: 'var(--ok)', borderRadius: 999 }} /></span>
      <span className="small muted" style={{ textAlign: 'left' }}>
        {row.paidPeople} de {row.people} {row.people === 1 ? 'persona pagó' : 'personas pagaron'}
        {row.pending.length > 0 && <> · debe{row.pending.length === 1 ? '' : 'n'}: {row.pending.map((p) => `${p.name} ${formatCents(p.cents)}`).join(', ')}</>}
        {row.choosing.length > 0 && <> · eligiendo: {row.choosing.join(', ')}</>}
      </span>
    </button>
  );
}
