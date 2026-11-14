// División de la cuenta. Todo en centavos enteros para no perder ni un centavo al redondear.

export interface SplitItem {
  id: string;
  lineTotalCents: number; // precio total de la línea del ticket (cantidad x precio unitario)
}

export interface SplitClaim {
  participantId: string;
  itemId: string;
  weight: number; // 1 = "me comí una parte". 2 = "me tocó el doble" (p. ej. 2 de 3 tacos)
}

export type UnclaimedPolicy = 'split_equally' | 'organizer';

export interface SplitInput {
  items: SplitItem[];
  claims: SplitClaim[];
  participantIds: string[];
  tipPercent: number; // 0-100. En México la propina es voluntaria: la decide el grupo
  unclaimedPolicy?: UnclaimedPolicy;
  organizerId?: string; // requerido si unclaimedPolicy = 'organizer'
}

export interface ParticipantShare {
  participantId: string;
  subtotalCents: number;
  tipCents: number;
  totalCents: number;
}

export interface SplitResult {
  shares: ParticipantShare[];
  unclaimedCents: number; // lo que nadie marcó (antes de aplicar la política)
  billSubtotalCents: number;
  tipCents: number;
  totalCents: number;
}

/**
 * Reparte `amount` en partes proporcionales a `weights` con el método del residuo mayor:
 * la suma de las partes siempre es exactamente `amount`.
 */
export function allocate(amount: number, weights: number[]): number[] {
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`amount must be a non-negative integer, got ${amount}`);
  const totalWeight = weights.reduce((a, w) => a + w, 0);
  if (weights.length === 0) return [];
  if (totalWeight <= 0) {
    // sin pesos: reparte parejo
    return allocate(amount, weights.map(() => 1));
  }
  const raw = weights.map((w) => (amount * w) / totalWeight);
  const floors = raw.map(Math.floor);
  let remainder = amount - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) floors[order[k].i] += 1;
  return floors;
}

export function splitBill(input: SplitInput): SplitResult {
  const { items, claims, participantIds, tipPercent } = input;
  const policy = input.unclaimedPolicy ?? 'split_equally';
  if (tipPercent < 0 || tipPercent > 100) throw new RangeError('tipPercent must be between 0 and 100');
  if (policy === 'organizer' && (!input.organizerId || !participantIds.includes(input.organizerId))) {
    throw new Error('organizerId must be one of participantIds when unclaimedPolicy is "organizer"');
  }

  const index = new Map(participantIds.map((id, i) => [id, i]));
  const subtotals = participantIds.map(() => 0);
  let unclaimedCents = 0;
  let billSubtotalCents = 0;

  for (const item of items) {
    billSubtotalCents += item.lineTotalCents;
    const itemClaims = claims.filter((c) => c.itemId === item.id && c.weight > 0 && index.has(c.participantId));
    if (itemClaims.length === 0) {
      unclaimedCents += item.lineTotalCents;
      continue;
    }
    const parts = allocate(item.lineTotalCents, itemClaims.map((c) => c.weight));
    itemClaims.forEach((c, k) => { subtotals[index.get(c.participantId)!] += parts[k]; });
  }

  if (unclaimedCents > 0 && participantIds.length > 0) {
    if (policy === 'organizer') {
      subtotals[index.get(input.organizerId!)!] += unclaimedCents;
    } else {
      allocate(unclaimedCents, participantIds.map(() => 1)).forEach((p, i) => { subtotals[i] += p; });
    }
  }

  // La propina se calcula sobre la cuenta completa y se reparte proporcional a lo que consumió cada quien.
  const tipCents = Math.round((billSubtotalCents * tipPercent) / 100);
  const tips = allocate(tipCents, subtotals);

  const shares = participantIds.map((participantId, i) => ({
    participantId,
    subtotalCents: subtotals[i],
    tipCents: tips[i] ?? 0,
    totalCents: subtotals[i] + (tips[i] ?? 0),
  }));

  return { shares, unclaimedCents, billSubtotalCents, tipCents, totalCents: billSubtotalCents + tipCents };
}

/** División pareja (renta o "parejo entre todos"). */
export function splitEqually(totalCents: number, participantIds: string[]): ParticipantShare[] {
  return allocate(totalCents, participantIds.map(() => 1)).map((c, i) => ({
    participantId: participantIds[i], subtotalCents: c, tipCents: 0, totalCents: c,
  }));
}
