'use client';

import { useState } from 'react';
import { creds, post } from '@/lib/client';
import { formatCents } from '@/lib/money';
import Icon, { AvatarStack } from './Icon';
import type { Claim, Item, Participant } from '@/lib/types';

export default function ItemPicker({ vaquitaId, items, participants, claims, me, onChange, readOnly = false }: {
  vaquitaId: string; items: Item[]; participants: Participant[]; claims: Claim[]; me: Participant; onChange: () => void;
  readOnly?: boolean; // ya congeló: ve los platillos pero no puede cambiarlos
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => participants.find((p) => p.id === id)?.name ?? '¿?';
  const statusOf = (id: string) => participants.find((p) => p.id === id)?.status;
  const joinNames = (names: string[]) => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;

  async function setWeight(itemId: string, weight: number) {
    setPending(itemId); setError(null);
    try {
      await post(`/api/vaquitas/${vaquitaId}/claims`, { participantId: me.id, itemId, weight }, creds(vaquitaId));
      onChange();
    } catch (e) { setError((e as Error).message); } finally { setPending(null); }
  }

  return (
    <div className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>{readOnly ? 'Lo que marcaste' : 'Toca lo que pediste'}</h2>
        <span className="small muted">{items.filter((i) => claims.some((c) => c.item_id === i.id && c.participant_id === me.id)).length} de {items.length}</span></div>
      {!readOnly && <p className="small muted" style={{ margin: '4px 0 8px' }}>¿Lo compartieron? Márquenlo varios y se divide solo.</p>}
      {items.map((item) => {
        const itemClaims = claims.filter((c) => c.item_id === item.id);
        const myClaim = itemClaims.find((c) => c.participant_id === me.id);
        const weight = myClaim ? Number(myClaim.weight) : 0;
        const lockedClaims = itemClaims.filter((c) => c.locked_cents !== null && c.locked_cents !== undefined);
        const paidNames = lockedClaims.filter((c) => statusOf(c.participant_id) === 'paid').map((c) => nameOf(c.participant_id));
        const frozenNames = lockedClaims.filter((c) => statusOf(c.participant_id) !== 'paid').map((c) => nameOf(c.participant_id));
        return (
          <div key={item.id}>
            <button
              className={`item${myClaim ? ' mine' : ''}`}
              disabled={pending === item.id || readOnly}
              onClick={() => setWeight(item.id, myClaim ? 0 : 1)}
              aria-pressed={Boolean(myClaim)}
            >
              <span className="check" aria-hidden>{myClaim ? <Icon name="check" size={16} stroke={3} /> : null}</span>
              <span className="grow">
                <span style={{ display: 'block', fontWeight: 600 }}>{item.quantity > 1 ? `${item.quantity}× ` : ''}{item.name}</span>
                {paidNames.length > 0 && (
                  <span className="who" style={{ display: 'block' }}>✓ {joinNames(paidNames)} ya {paidNames.length > 1 ? 'pagaron' : 'pagó'} su parte</span>
                )}
                {frozenNames.length > 0 && (
                  <span className="who" style={{ display: 'block' }}>🔒 {joinNames(frozenNames)} ya {frozenNames.length > 1 ? 'apartaron' : 'apartó'} su parte</span>
                )}
                {itemClaims.length > 0 && (
                  <span className="who row" style={{ gap: 6, marginTop: 4 }}>
                    <AvatarStack names={itemClaims.map((c) => nameOf(c.participant_id))} size={20} max={4} />
                    <span>{itemClaims.map((c) => `${nameOf(c.participant_id).split(' ')[0]}${Number(c.weight) > 1 ? ` ×${c.weight}` : ''}`).join(', ')}</span>
                  </span>
                )}
                {myClaim && itemClaims.length > 1 && (
                  <span className="who" style={{ display: 'block' }}>
                    Tu parte: ~{formatCents(Math.round(item.line_total_cents * weight / itemClaims.reduce((a, c) => a + Number(c.weight), 0)))}
                  </span>
                )}
              </span>
              <strong>{formatCents(item.line_total_cents)}</strong>
            </button>
            {myClaim && item.quantity > 1 && !readOnly && (
              <div className="row small muted" style={{ justifyContent: 'flex-end', margin: '-4px 4px 8px' }}>
                <span>¿Cuántos fueron tuyos?</span>
                <button className="icon-btn" aria-label="Menos" disabled={weight <= 1} onClick={() => setWeight(item.id, weight - 1)}><Icon name="minus" size={16} /></button>
                <strong>{weight}</strong>
                <button className="icon-btn" aria-label="Más" disabled={weight >= item.quantity} onClick={() => setWeight(item.id, weight + 1)}><Icon name="plus" size={16} /></button>
              </div>
            )}
          </div>
        );
      })}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
