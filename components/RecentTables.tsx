'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { dayLabel, readHistory, withLabel, type HistoryEntry } from '@/lib/history';
import { meKey, store } from '@/lib/client';
import { formatCents } from '@/lib/money';
import Icon, { AvatarStack } from './Icon';

interface Live {
  title: string;         // "Tacos El Güero · Mesa 4" en vez de un id
  status: 'selecting' | 'collecting' | 'complete';
  mine: { status: string; cents: number | null; isOrganizer: boolean; coveredBy?: string | null; outside?: string | null } | null;
}
type Row = HistoryEntry & { live?: Live | null };

const OUTSIDE: Record<string, string> = { efectivo: 'en efectivo', tarjeta: 'con tarjeta', transferencia: 'por transferencia', otro: 'por fuera' };

/** Lee el estado real de cada cuenta (público: sin datos privados) para decir si ya pagaste o te falta. */
async function loadLive(h: HistoryEntry): Promise<Live | null> {
  try {
    const r = await fetch(`/api/bills/${encodeURIComponent(h.id)}/state`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    const b = j.bill;
    const meId = store.get(meKey(h.id));
    const me = (j.participants as Array<Record<string, unknown>>).find((p) => p.id === meId);
    const looksLikeId = !b.title || b.title === h.id || /^[a-z0-9]{4,8}$/.test(b.title);
    const title = b.mode === 'restaurant'
      ? `${b.organizer_name}${b.table_label ? ` · Mesa ${b.table_label}` : ''}`
      : looksLikeId ? `Cuenta de ${b.organizer_name}` : b.title;
    return {
      title, status: b.status,
      mine: me ? {
        status: String(me.status), cents: (me.amount_cents as number | null) ?? null, isOrganizer: Boolean(me.is_organizer),
        coveredBy: (me.covered_by_name as string | null) ?? null, outside: (me.settled_method as string | null) ?? null,
      } : null,
    };
  } catch { return null; }
}

function statusOf(r: Row): { text: string; tone: 'ok' | 'due' | 'wait' | 'none' } {
  const m = r.live?.mine;
  if (!r.live) return { text: '', tone: 'none' };
  if (m?.isOrganizer) return r.live.status === 'complete' ? { text: '✓ Todos pagaron', tone: 'ok' } : { text: 'Organizas · cobrando', tone: 'wait' };
  if (m?.status === 'paid') {
    if (m.coveredBy) return { text: `✓ Lo pagó ${m.coveredBy}`, tone: 'ok' };
    if (m.outside) return { text: `✓ Pagado ${OUTSIDE[m.outside] ?? 'por fuera'}`, tone: 'ok' };
    return { text: '✓ Pagaste con CoDi', tone: 'ok' };
  }
  if (m && (m.cents ?? 0) > 0 && r.live.status !== 'complete') return { text: 'Te falta pagar', tone: 'due' };
  if (r.live.status === 'selecting') return { text: 'Eligiendo platillos', tone: 'wait' };
  if (r.live.status === 'complete') return { text: '✓ Cuenta cerrada', tone: 'ok' };
  return { text: 'Pendiente', tone: 'wait' };
}

/** "Tus pagos": lo que te falta pagar arriba, y tu historial con lo que pagaste (solo en este celular). */
export default function RecentTables() {
  const [rows, setRows] = useState<Row[]>([]);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const list = readHistory();
    setRows(list);
    Promise.all(list.map(async (h) => ({ ...h, live: await loadLive(h) }))).then(setRows);
  }, []);
  if (rows.length === 0) return null;

  const due = rows.filter((r) => statusOf(r).tone === 'due');
  const rest = rows.filter((r) => statusOf(r).tone !== 'due');
  const shown = all ? rest : rest.slice(0, 4);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const paidThisMonth = rows.filter((r) => r.live?.mine?.status === 'paid' && !r.live.mine.isOrganizer && new Date(r.at) >= monthStart);
  const monthCents = paidThisMonth.reduce((a, r) => a + (r.live?.mine?.cents ?? 0), 0);

  return (
    <>
      <p className="section-title">Tus pagos</p>

      {due.length > 0 && (
        <div className="card stack" style={{ borderColor: 'var(--amber)', borderWidth: 2, marginTop: 0 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Te falta pagar</h2>
          {due.map((r) => (
            <Link key={r.id} href={`/v/${r.id}`} className="pay-row due">
              <span className="ico-chip"><Icon name={r.mode === 'restaurant' ? 'store' : r.kind === 'renta' ? 'home' : 'receipt'} size={18} /></span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="pt">{r.live?.title ?? r.title}</span>
                <span className="small muted">{dayLabel(r.at)}{withLabel(r.with)}</span>
              </span>
              <span className="pay-now">{formatCents(r.live?.mine?.cents ?? r.myCents ?? 0)} <Icon name="arrow" size={16} /></span>
            </Link>
          ))}
        </div>
      )}

      {monthCents > 0 && (
        <p className="small muted" style={{ margin: '8px 4px' }}>
          Este mes pagaste <b style={{ color: 'var(--ink)' }}>{formatCents(monthCents)}</b> en {paidThisMonth.length} {paidThisMonth.length === 1 ? 'cuenta' : 'cuentas'}.
        </p>
      )}

      {shown.length > 0 && (
        <div className="card" style={{ padding: '4px 14px', marginTop: 0 }}>
          {shown.map((r) => {
            const st = statusOf(r);
            const cents = r.live?.mine && !r.live.mine.isOrganizer ? r.live.mine.cents : r.myCents;
            return (
              <Link key={r.id} href={`/v/${r.id}`} className="pay-row">
                <span className="ico-chip"><Icon name={r.mode === 'restaurant' ? 'store' : r.kind === 'renta' ? 'home' : 'receipt'} size={18} /></span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="pt">{r.live?.title ?? r.title}</span>
                  <span className="small muted">{dayLabel(r.at)}{withLabel(r.with)}</span>
                  {st.text && <span className={`pay-st ${st.tone}`}>{st.text}</span>}
                </span>
                <span className="row" style={{ gap: 8, flex: 'none' }}>
                  {r.with.length > 0 && <AvatarStack names={r.with} size={22} max={3} />}
                  {cents !== null && cents > 0 && <strong>{formatCents(cents)}</strong>}
                </span>
              </Link>
            );
          })}
          {rest.length > 4 && (
            <button className="btn ghost small" onClick={() => setAll(!all)} style={{ margin: '4px auto 8px' }}>
              {all ? 'Ver menos' : `Ver todas (${rest.length})`}
            </button>
          )}
        </div>
      )}
      <p className="small muted center" style={{ margin: '6px 0 0' }}><Icon name="lock" size={12} /> Tu historial vive solo en este celular.</p>
    </>
  );
}
