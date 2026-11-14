'use client';

import { useState } from 'react';
import { post } from '@/lib/client';
import { formatCents } from '@/lib/money';
import type { Claim, Item, Participant } from '@/lib/types';

export default function ItemPicker({ vaquitaId, items, participants, claims, me, onChange }: {
  vaquitaId: string; items: Item[]; participants: Participant[]; claims: Claim[]; me: Participant; onChange: () => void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => participants.find((p) => p.id === id)?.name ?? '¿?';

  async function setWeight(itemId: string, weight: number) {
    setPending(itemId); setError(null);
    try {
      await post(`/api/vaquitas/${vaquitaId}/claims`, { participantId: me.id, itemId, weight });
      onChange();
    } catch (e) { setError((e as Error).message); } finally { setPending(null); }
  }

  return (
    <div className="card">
      <h2>Toca lo que pediste</h2>
      <p className="small muted">Si lo compartieron, márquenlo varios y se divide entre ustedes.</p>
      {items.map((item) => {
        const itemClaims = claims.filter((c) => c.item_id === item.id);
        const myClaim = itemClaims.find((c) => c.participant_id === me.id);
        const weight = myClaim ? Number(myClaim.weight) : 0;
        return (
          <div key={item.id}>
            <button
              className={`item${myClaim ? ' mine' : ''}`}
              disabled={pending === item.id}
              onClick={() => setWeight(item.id, myClaim ? 0 : 1)}
              aria-pressed={Boolean(myClaim)}
            >
              <span className="check" aria-hidden>{myClaim ? '✓' : ''}</span>
              <span className="grow">
                <span style={{ display: 'block', fontWeight: 600 }}>{item.quantity > 1 ? `${item.quantity}× ` : ''}{item.name}</span>
                {itemClaims.length > 0 && (
                  <span className="who">
                    {itemClaims.map((c) => `${nameOf(c.participant_id)}${Number(c.weight) > 1 ? ` ×${c.weight}` : ''}`).join(', ')}
                  </span>
                )}
              </span>
              <strong>{formatCents(item.line_total_cents)}</strong>
            </button>
            {myClaim && item.quantity > 1 && (
              <div className="row small muted" style={{ justifyContent: 'flex-end', margin: '-4px 4px 8px' }}>
                <span>¿Cuántos fueron tuyos?</span>
                <button className="icon-btn" aria-label="Menos" disabled={weight <= 1} onClick={() => setWeight(item.id, weight - 1)}>−</button>
                <strong>{weight}</strong>
                <button className="icon-btn" aria-label="Más" disabled={weight >= item.quantity} onClick={() => setWeight(item.id, weight + 1)}>+</button>
              </div>
            )}
          </div>
        );
      })}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
