'use client';

import { formatCents } from '@/lib/money';
import type { Item, Participant, Vaquita } from '@/lib/types';

export default function ProgressCard({ vaquita, items, participants, isAdmin = false }: { vaquita: Vaquita; items: Item[]; participants: Participant[]; isAdmin?: boolean }) {
  const collectingToPay = isAdmin && vaquita.organizer_pays === 'after';
  if (vaquita.status === 'selecting') {
    const bill = items.reduce((a, i) => a + i.line_total_cents, 0);
    const total = bill + Math.round((bill * Number(vaquita.tip_percent)) / 100);
    const paidEarly = participants.filter((p) => p.locked_at && p.status === 'paid').reduce((a, p) => a + (p.amount_cents ?? 0), 0);
    return (
      <div className="card">
        <div className="row between">
          <span className="muted">Total de la cuenta</span>
          <span className="small muted">{participants.length} {participants.length === 1 ? 'persona' : 'personas'}</span>
        </div>
        <div className="big-number">{formatCents(total)}</div>
        <p className="small muted" style={{ margin: 0 }}>
          {Number(vaquita.tip_percent) > 0 ? `Incluye ${Number(vaquita.tip_percent)}% de propina. ` : ''}Cada quien está marcando lo que pidió…
        </p>
        {paidEarly > 0 && (
          <p className="small" style={{ margin: '6px 0 0', color: 'var(--brand)', fontWeight: 600 }}>
            Ya se pagaron {formatCents(paidEarly)} de quienes terminaron antes
          </p>
        )}
      </div>
    );
  }

  const total = vaquita.total_cents;
  const collected = participants.filter((p) => p.status === 'paid').reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  const missing = Math.max(0, total - collected);
  const pct = total > 0 ? Math.min(100, Math.round((collected / total) * 100)) : 0;
  const pendingNames = participants.filter((p) => p.status !== 'paid').map((p) => p.name);

  return (
    <div className="card">
      <span className="muted">{missing === 0 ? 'Completo' : 'Faltan'}</span>
      <div className="big-number">{formatCents(missing)}</div>
      <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ margin: '10px 0 8px' }}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="row between small muted">
        <span>{collectingToPay ? 'Juntado para pagar: ' : ''}{formatCents(collected)} de {formatCents(total)}</span>
        <span>{pct}%</span>
      </div>
      {pendingNames.length > 0 && <p className="small muted" style={{ margin: '8px 0 0' }}>Falta: {pendingNames.join(', ')}</p>}
    </div>
  );
}
