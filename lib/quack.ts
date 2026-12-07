// Lógica pura de QuackPay (sin React ni servidor): progreso de la mesa, propinas de la mesa, Pato Puntual.

export interface PLite { id: string; is_organizer: boolean; status: string; amount_cents: number | null; locked_at?: string | null; paid_at?: string | null }
export interface CLite { participant_id: string; locked_cents?: number | null }

/** Minutos para considerar "Pato Puntual" a quien paga después de recibir el cobro. */
export const PUNCTUAL_MINUTES = 10;

/**
 * Cuánto de la cuenta ya está cubierto (para la barra de arriba).
 * Restaurante: se compara contra el consumo (la propina es personal). Amigos: contra el total del cobro.
 */
export function tableProgress(input: {
  mode: string; status: string; totalCents: number; billCents: number; tipPercent: number;
  participants: PLite[]; claims: CLite[];
}): { coveredCents: number; totalCents: number; pct: number; pendingPeople: number } {
  const paid = new Set(input.participants.filter((p) => p.status === 'paid').map((p) => p.id));
  let total: number; let covered: number;
  if (input.mode === 'restaurant') {
    total = input.billCents;
    covered = input.status === 'complete' ? total : input.claims.filter((c) => paid.has(c.participant_id)).reduce((a, c) => a + (c.locked_cents ?? 0), 0);
  } else if (input.status === 'selecting') {
    total = input.billCents + Math.round((input.billCents * input.tipPercent) / 100);
    covered = input.participants.filter((p) => p.locked_at && p.status === 'paid').reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  } else {
    total = input.totalCents;
    covered = input.participants.filter((p) => p.status === 'paid').reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  }
  covered = Math.min(covered, total);
  const pct = total > 0 ? Math.min(100, Math.floor((covered / total) * 100)) : 0;
  const pendingPeople = input.participants.filter((p) => !p.is_organizer && p.status !== 'paid').length;
  return { coveredCents: covered, totalCents: total, pct, pendingPeople };
}

/** Frase de la barra: "75% de la cuenta cubierto — falta 1 persona". */
export function progressLabel(pct: number, pendingPeople: number): string {
  if (pct >= 100) return '¡Cuenta cubierta! Nadie se hizo pato 🦆';
  const who = pendingPeople === 0 ? '' : ` — falta${pendingPeople === 1 ? '' : 'n'} ${pendingPeople} ${pendingPeople === 1 ? 'persona' : 'personas'}`;
  return `${pct}% de la cuenta cubierto${who}`;
}

/**
 * Propinas que ya dejó la mesa (restaurante): % de cada quien que congeló/pagó = (lo que paga − su consumo) / consumo.
 * Solo porcentajes, nunca montos. Devuelve el más común y cuántos lo eligieron.
 */
export function tableTips(participants: PLite[], claims: CLite[]): { counts: Record<number, number>; top: number | null; people: number } {
  const counts: Record<number, number> = {};
  let people = 0;
  for (const p of participants) {
    if (!p.locked_at || p.is_organizer) continue;
    const base = claims.filter((c) => c.participant_id === p.id).reduce((a, c) => a + (c.locked_cents ?? 0), 0);
    if (base <= 0 || p.amount_cents === null) continue;
    const pct = Math.round(((p.amount_cents - base) / base) * 100);
    if (pct < 0 || pct > 30) continue;
    counts[pct] = (counts[pct] ?? 0) + 1;
    people++;
  }
  let top: number | null = null;
  for (const [k, v] of Object.entries(counts)) if (top === null || v > counts[top] || (v === counts[top] && Number(k) > top)) top = Number(k);
  return { counts, top, people };
}

/** ¿Pagó en menos de 10 minutos desde que le llegó el cobro (cierre de la cuenta o congelar su parte)? */
export function isPunctual(p: PLite, closedAt: string | null): boolean {
  if (p.is_organizer || p.status !== 'paid' || !p.paid_at) return false;
  const from = p.locked_at ?? closedAt;
  if (!from) return false;
  const mins = (new Date(p.paid_at).getTime() - new Date(from).getTime()) / 60000;
  return mins >= 0 && mins <= PUNCTUAL_MINUTES;
}
