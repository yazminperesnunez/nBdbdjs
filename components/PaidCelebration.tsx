'use client';

import { formatCents } from '@/lib/money';
import { DuckMark } from './Logo';

/** "Ya quedó": el pato celebra el pago (la animación solo corre cuando el pago acaba de llegar). */
export default function PaidCelebration({ amountCents, fresh, punctual }: { amountCents: number; fresh: boolean; punctual: boolean }) {
  return (
    <div className="card paid-card" role="status">
      {fresh ? <DuckMark size={112} className="duck-pop" /> : <DuckMark size={56} />}
      <h2 style={{ margin: '10px 0 4px' }}>{fresh ? '¡Quack! Pago recibido' : 'Ya pagaste tu parte'}</h2>
      <p style={{ margin: 0 }}><strong>{formatCents(amountCents)}</strong> · confirmado por tu banco con CoDi</p>
      {punctual && <p style={{ margin: '10px 0 0' }}><span className="badge punctual">⏱️ Pato Puntual</span> <span className="small muted">pagaste en menos de 10 min</span></p>}
    </div>
  );
}
