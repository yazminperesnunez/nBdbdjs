'use client';

import { useState } from 'react';
import { formatCents, formatCentsShort, formatDuration } from '@/lib/money';
import type { Participant, Vaquita } from '@/lib/types';
import { DuckMark } from './Logo';

/** Tarjeta final: personas, total, tiempo y botón para compartir (ideal para el video del demo). */
export default function CompleteCard({ vaquita, participants, isAdmin }: { vaquita: Vaquita; participants: Participant[]; isAdmin: boolean }) {
  const [copied, setCopied] = useState(false);
  const people = vaquita.mode === 'restaurant' ? participants.filter((p) => (p.amount_cents ?? 0) > 0).length : participants.length;
  const total = vaquita.total_cents;
  const duration = vaquita.completed_at
    ? formatDuration(new Date(vaquita.completed_at).getTime() - new Date(vaquita.created_at).getTime())
    : null;
  const collectedFromFriends = participants.filter((p) => !p.is_organizer).reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  const text = `Dividimos ${formatCentsShort(total)} entre ${people} personas${duration ? ` en ${duration}` : ''} con QuackPay y CoDi, nadie se hizo pato 🦆`;

  async function share() {
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    if (navigator.share) {
      try { await navigator.share({ text, url }); return; } catch { /* cancelado: probamos copiar */ }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* sin portapapeles */ }
  }

  return (
    <div className="card center stack">
      <DuckMark size={96} className="duck-pop" />
      <h2>{vaquita.mode === 'restaurant' ? '¡Mesa pagada!' : '¡Cuenta saldada! Nadie se hizo pato'}</h2>

      <div className="summary">
        <div><div className="summary-n">{people}</div><div className="small muted">personas</div></div>
        <div><div className="summary-n">{formatCentsShort(total)}</div><div className="small muted">total</div></div>
        {duration && <div><div className="summary-n">{duration}</div><div className="small muted">cerrada en</div></div>}
      </div>

      {vaquita.mode === 'restaurant' ? (
        <p className={isAdmin ? 'success' : 'muted'} style={isAdmin ? { fontSize: '1.2rem' } : undefined}>
          {isAdmin ? `✅ La mesa ${vaquita.table_label ?? ''} quedó pagada: ${formatCents(total)} en tu cuenta.` : '¡Gracias por tu visita! Tu pago ya llegó al restaurante.'}
        </p>
      ) : isAdmin && vaquita.organizer_pays === 'after' ? (
        <p className="success" style={{ fontSize: '1.25rem' }}>✅ Ya juntaste {formatCents(collectedFromFriends)}. Ya puedes pagar con tu tarjeta</p>
      ) : (
        <p className="muted">Todos pagaron su parte. {isAdmin ? 'El dinero ya está en tu cuenta.' : 'Gracias por pagar a tiempo.'}</p>
      )}

      <button className="btn secondary" onClick={share}>{copied ? '¡Copiado!' : 'Compartir'}</button>
    </div>
  );
}
