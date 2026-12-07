'use client';

import { formatCents } from '@/lib/money';
import { progressLabel, tableProgress } from '@/lib/quack';
import type { Claim, Item, Participant, Vaquita } from '@/lib/types';

/**
 * Barra de la mesa siempre visible arriba ("75% cubierto — falta 1 persona"): lo inconcluso empuja
 * a terminar. Quien organiza ve los montos; el comensal NO ve el total de la mesa (solo su parte, más abajo).
 */
export default function ProgressCard({ vaquita, items, participants, claims, isAdmin = false }: {
  vaquita: Vaquita; items: Item[]; participants: Participant[]; claims: Claim[]; isAdmin?: boolean;
}) {
  const billCents = items.reduce((a, i) => a + i.line_total_cents, 0);
  const p = tableProgress({
    mode: vaquita.mode, status: vaquita.status, totalCents: vaquita.total_cents, billCents,
    tipPercent: Number(vaquita.tip_percent), participants, claims,
  });
  const restaurant = vaquita.mode === 'restaurant';
  const showBar = vaquita.status !== 'selecting' || p.coveredCents > 0 || restaurant;
  const pendingNames = participants.filter((x) => !x.is_organizer && x.status !== 'paid').map((x) => x.name);
  const collectingToPay = isAdmin && vaquita.organizer_pays === 'after';

  return (
    <>
      {showBar && (
        <div className="table-progress" role="status" aria-live="polite">
          <div className="label"><strong>{progressLabel(p.pct, vaquita.status === 'selecting' && !restaurant ? 0 : p.pendingPeople)}</strong><span>{p.pct}%</span></div>
          <div className="progress" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${p.pct}%` }} /></div>
        </div>
      )}

      {isAdmin && (
        <div className="card">
          {vaquita.status === 'selecting' ? (
            <>
              <div className="row between">
                <span className="muted">{restaurant ? 'Consumo de la mesa' : 'Total de la cuenta'}</span>
                <span className="small muted">{participants.length} {participants.length === 1 ? 'persona' : 'personas'}</span>
              </div>
              <div className="big-number">{formatCents(restaurant ? billCents : p.totalCents)}</div>
              <p className="small muted" style={{ margin: 0 }}>
                {!restaurant && Number(vaquita.tip_percent) > 0 ? `Incluye ${Number(vaquita.tip_percent)}% de propina. ` : ''}
                {restaurant ? 'Cada comensal elige su propina al pagar. ' : ''}Cada quien está marcando lo que pidió…
              </p>
              {p.coveredCents > 0 && (
                <p className="small" style={{ margin: '6px 0 0', color: 'var(--ok-ink)', fontWeight: 600 }}>
                  Ya se pagaron {formatCents(p.coveredCents)} de quienes terminaron antes
                </p>
              )}
            </>
          ) : (
            <>
              <span className="muted">{p.coveredCents >= p.totalCents ? 'Completo' : 'Faltan'}</span>
              <div className="big-number">{formatCents(Math.max(0, p.totalCents - p.coveredCents))}</div>
              <div className="row between small muted" style={{ marginTop: 6 }}>
                <span>{collectingToPay ? 'Juntado para pagar: ' : ''}{formatCents(p.coveredCents)} de {formatCents(p.totalCents)}</span>
              </div>
              {pendingNames.length > 0 && <p className="small muted" style={{ margin: '8px 0 0' }}>Falta: {pendingNames.join(', ')}</p>}
            </>
          )}
        </div>
      )}
    </>
  );
}
