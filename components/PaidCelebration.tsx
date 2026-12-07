'use client';

import { formatCents } from '@/lib/money';
import Duck3D from './Duck3D';
import Icon from './Icon';

/** "Ya quedó": el pato 3D celebra con lluvia de monedas cuando el pago acaba de confirmarse. */
export default function PaidCelebration({ amountCents, fresh, punctual }: { amountCents: number; fresh: boolean; punctual: boolean }) {
  return (
    <div className="card paid-card rise" role="status">
      <Duck3D mood={fresh ? 'celebrate' : 'idle'} size={fresh ? 190 : 120} />
      <h2 style={{ margin: '6px 0 4px', fontSize: '1.4rem' }}>{fresh ? '¡Quack! Pago recibido' : 'Ya pagaste tu parte'}</h2>
      <p style={{ margin: 0 }}><strong>{formatCents(amountCents)}</strong> · confirmado por tu banco con CoDi</p>
      {punctual && <p style={{ margin: '12px 0 0' }}><span className="badge punctual" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Icon name="clock" size={14} /> Pato Puntual</span> <span className="small muted">pagaste en menos de 10 min</span></p>}
    </div>
  );
}
