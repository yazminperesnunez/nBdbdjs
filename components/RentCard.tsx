'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { creds, post } from '@/lib/client';
import { formatCents } from '@/lib/money';
import { monthLabel } from '@/lib/rent-dates';

interface AdminInfo {
  dayOfMonth: number;
  active: boolean;
  nextCharge: string | null;
  nextRunLabel: string;
  members: Array<{ name: string; isOrganizer: boolean; amountCents: number; auto: boolean }>;
  months: Array<{ id: string; period: string | null; status: string; total_cents: number }>;
}

interface RunResult { vaquitaId: string; sent: string[]; failed: string[]; withoutAuto: string[] }

const STATUS: Record<string, string> = { complete: '✓ completa', collecting: 'cobrando', selecting: 'abierta' };

/** Panel del organizador: renta que se cobra sola cada mes. */
export function RentAdminCard({ vaquitaId, adminToken, currentId }: { vaquitaId: string; adminToken: string; currentId: string }) {
  const [info, setInfo] = useState<AdminInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(`/api/vaquitas/${vaquitaId}/rent`, { headers: { 'x-admin-token': adminToken }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null));
  }, [vaquitaId, adminToken]);
  useEffect(load, [load]);

  async function act(action: 'run_next' | 'pause' | 'resume') {
    if (action === 'run_next' && !window.confirm(`¿Cobrar ${info?.nextRunLabel} ahora? Se manda el cobro CoDi a quien tiene cobro automático.`)) return;
    setBusy(true); setError(null); setMsg(null);
    try {
      const r = await post<RunResult & { active?: boolean }>(`/api/vaquitas/${vaquitaId}/rent`, { action, adminToken });
      if (action === 'run_next') {
        const parts = [
          r.sent.length ? `Cobro CoDi enviado a ${r.sent.join(', ')}` : null,
          r.failed.length ? `${r.failed.join(', ')} pagará con liga (su número no aceptó el cobro)` : null,
          r.withoutAuto.length ? `${r.withoutAuto.join(', ')} pagará con liga` : null,
        ].filter(Boolean);
        setMsg(parts.join('. ') || 'Listo.');
      }
      load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (!info) return null;
  return (
    <div className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>🔁 Se cobra sola cada mes</h2>
        <span className={`badge ${info.active ? 'paid' : ''}`}>{info.active ? `día ${info.dayOfMonth}` : 'en pausa'}</span>
      </div>
      {info.active && info.nextCharge && <p className="small muted" style={{ margin: 0 }}>Próximo cobro: {info.nextCharge}.</p>}

      <ul className="people small" style={{ marginTop: 0 }}>
        {info.members.filter((m) => !m.isOrganizer).map((m) => (
          <li key={m.name}>
            <span>{m.name} · {formatCents(m.amountCents)}</span>
            <span className={`badge ${m.auto ? 'paid' : ''}`}>{m.auto ? 'cobro automático' : 'paga con liga'}</span>
          </li>
        ))}
      </ul>
      {info.members.some((m) => !m.isOrganizer && !m.auto) && (
        <p className="small muted" style={{ margin: 0 }}>Quien todavía no tiene cobro automático lo puede activar al pagar este mes.</p>
      )}

      <button className="btn secondary" disabled={busy} onClick={() => act('run_next')}>Cobrar {info.nextRunLabel} ahora</button>
      <button className="btn ghost" disabled={busy} onClick={() => act(info.active ? 'pause' : 'resume')}>{info.active ? 'Pausar cobro automático' : 'Reanudar cobro automático'}</button>
      {msg && <p className="success small">{msg}</p>}
      {error && <p className="error">{error}</p>}

      {info.months.length > 1 && (
        <>
          <h2 style={{ marginTop: 8 }}>Meses</h2>
          <ul className="people small" style={{ marginTop: 0 }}>
            {info.months.map((m) => (
              <li key={m.id}>
                {m.id === currentId ? <strong>{m.period ? monthLabel(m.period) : m.id} (este)</strong>
                  : <Link href={`/v/${m.id}`}>{m.period ? monthLabel(m.period) : m.id}</Link>}
                <span className={`badge ${m.status === 'complete' ? 'paid' : ''}`}>{STATUS[m.status] ?? m.status}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Línea para el roomie: día de cobro y su cobro automático (con opción de apagarlo). */
export function RentRoommateInfo({ vaquitaId, participantId }: { vaquitaId: string; participantId: string }) {
  const [info, setInfo] = useState<{ dayOfMonth: number; active: boolean; myAuto: boolean } | null>(null);
  const load = useCallback(() => {
    fetch(`/api/vaquitas/${vaquitaId}/rent?participantId=${encodeURIComponent(participantId)}`, { headers: creds(vaquitaId), cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null));
  }, [vaquitaId, participantId]);
  useEffect(load, [load]);

  async function optOut() {
    if (!window.confirm('¿Apagar tu cobro automático? Los siguientes meses pagarás con la liga.')) return;
    await post(`/api/vaquitas/${vaquitaId}/rent`, { action: 'optout', participantId }, creds(vaquitaId)).catch(() => {});
    load();
  }

  if (!info || !info.active) return null;
  return (
    <p className="small muted center">
      🔁 Esta renta se cobra el día {info.dayOfMonth} de cada mes.{' '}
      {info.myAuto ? <>Tienes cobro automático. <button className="btn ghost small" style={{ display: 'inline', padding: 0, minHeight: 0 }} onClick={optOut}>Apagarlo</button></> : null}
    </p>
  );
}
