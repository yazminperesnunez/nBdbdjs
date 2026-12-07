// División de la cuenta. Todo en centavos enteros para no perder ni un centavo al redondear.
//
// Invariante: la suma de lo que paga cada quien = total de la cuenta + propina, exacto al centavo.
//
// "Opción A": un participante puede CONGELAR su parte antes de que el organizador cierre.
// Al congelar, de cada platillo que marcó se lleva una porción de lo que aún no está congelado
// (restante = total de la línea − porciones ya congeladas), repartida entre los que aún no congelan.
// Esa porción queda fija en `lockedCents` y su total (subtotal + propina) en `lockedAmounts`.

export interface SplitItem {
  id: string;
  lineTotalCents: number; // precio total de la línea del ticket (cantidad x precio unitario)
}

export interface SplitClaim {
  participantId: string;
  itemId: string;
  weight: number; // 1 = "me comí una parte". 2 = "me tocó el doble" (p. ej. 2 de 3 tacos)
  lockedCents?: number | null; // porción congelada (solo para quien ya congeló)
}

/** Qué hacer con lo que nadie (sin congelar) marcó: repartir entre los que faltan, el organizador, o asignarlo a alguien. */
export type UnclaimedPolicy = 'split_equally' | 'organizer' | 'assign';

export interface SplitInput {
  items: SplitItem[];
  claims: SplitClaim[];
  participantIds: string[];
  tipPercent: number; // 0-100. En México la propina es voluntaria: la decide el grupo
  unclaimedPolicy?: UnclaimedPolicy;
  organizerId?: string; // requerido si unclaimedPolicy = 'organizer'; recibe los centavos de redondeo de la propina
  assignTo?: string;    // requerido si unclaimedPolicy = 'assign': alguien sin congelar (o el organizador)
  /** Quienes ya congelaron: participantId → amount_cents fijado (subtotal + propina). No reciben nada más. */
  lockedAmounts?: Record<string, number>;
}

export interface ParticipantShare {
  participantId: string;
  subtotalCents: number;
  tipCents: number;
  totalCents: number;
  locked: boolean;
}

export interface SplitResult {
  shares: ParticipantShare[];
  unclaimedCents: number; // lo que ningún participante sin congelar marcó (antes de aplicar la política)
  unclaimedItems: Array<{ itemId: string; cents: number }>;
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

const byParticipant = (a: SplitClaim, b: SplitClaim) => (a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0);
const tipOf = (subtotalCents: number, tipPercent: number) => Math.round((subtotalCents * tipPercent) / 100);

/** Suma de porciones ya congeladas de un platillo. */
function lockedSumOf(claims: SplitClaim[], itemId: string): number {
  return claims.reduce((a, c) => (c.itemId === itemId && c.lockedCents != null ? a + c.lockedCents : a), 0);
}

/** Claimants de un platillo que todavía NO congelan, en orden estable (por participantId). */
function unlockedClaimantsOf(claims: SplitClaim[], itemId: string, isLocked: (id: string) => boolean, allowed?: Set<string>): SplitClaim[] {
  return claims
    .filter((c) => c.itemId === itemId && c.weight > 0 && !isLocked(c.participantId) && (!allowed || allowed.has(c.participantId)))
    .sort(byParticipant);
}

export function splitBill(input: SplitInput): SplitResult {
  const { items, claims, participantIds, tipPercent } = input;
  const policy = input.unclaimedPolicy ?? 'split_equally';
  if (tipPercent < 0 || tipPercent > 100) throw new RangeError('tipPercent must be between 0 and 100');
  if (policy === 'organizer' && (!input.organizerId || !participantIds.includes(input.organizerId))) {
    throw new Error('organizerId must be one of participantIds when unclaimedPolicy is "organizer"');
  }

  const lockedAmounts = input.lockedAmounts ?? {};
  const isLocked = (id: string) => Object.prototype.hasOwnProperty.call(lockedAmounts, id);
  if (input.organizerId && isLocked(input.organizerId)) throw new Error('organizer cannot be locked');

  if (policy === 'assign' && (!input.assignTo || !participantIds.includes(input.assignTo) || isLocked(input.assignTo))) {
    throw new Error('assignTo must be an unlocked participant when unclaimedPolicy is "assign"');
  }

  const allowed = new Set(participantIds);
  const unlockedIds = participantIds.filter((id) => !isLocked(id));
  const subtotals = new Map(unlockedIds.map((id) => [id, 0]));
  const unclaimedItems: Array<{ itemId: string; cents: number }> = [];
  let unclaimedCents = 0;
  let billSubtotalCents = 0;

  for (const item of items) {
    billSubtotalCents += item.lineTotalCents;
    const remaining = item.lineTotalCents - lockedSumOf(claims, item.id);
    if (remaining < 0) throw new Error(`item ${item.id}: locked portions exceed the line total`);
    const claimants = unlockedClaimantsOf(claims, item.id, isLocked, allowed);
    if (claimants.length === 0) {
      if (remaining > 0) { unclaimedCents += remaining; unclaimedItems.push({ itemId: item.id, cents: remaining }); }
      continue;
    }
    const parts = allocate(remaining, claimants.map((c) => c.weight));
    claimants.forEach((c, k) => subtotals.set(c.participantId, subtotals.get(c.participantId)! + parts[k]));
  }

  // Lo que nadie (sin congelar) marcó: solo entre participantes sin congelar.
  if (unclaimedCents > 0 && unlockedIds.length > 0) {
    if (policy === 'organizer' || policy === 'assign') {
      const who = policy === 'organizer' ? input.organizerId! : input.assignTo!;
      subtotals.set(who, subtotals.get(who)! + unclaimedCents);
    } else {
      allocate(unclaimedCents, unlockedIds.map(() => 1)).forEach((p, i) => subtotals.set(unlockedIds[i], subtotals.get(unlockedIds[i])! + p));
    }
  }

  // Propina: se calcula sobre la cuenta completa. Se resta la que ya pagaron quienes congelaron
  // y el resto se reparte proporcional entre los demás. Los centavos de redondeo van al organizador.
  const tipCents = tipOf(billSubtotalCents, tipPercent);
  const lockedSubtotal = (id: string) => claims.reduce((a, c) => (c.participantId === id && c.lockedCents != null ? a + c.lockedCents : a), 0);
  const lockedTips = participantIds.filter(isLocked).reduce((a, id) => a + (lockedAmounts[id] - lockedSubtotal(id)), 0);
  const remainingTip = tipCents - lockedTips;
  const tips = new Map(unlockedIds.map((id) => [id, 0]));
  const organizerUnlocked = input.organizerId && subtotals.has(input.organizerId) ? input.organizerId : null;
  if (unlockedIds.length > 0) {
    const weights = unlockedIds.map((id) => subtotals.get(id)!);
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    if (remainingTip > 0 && organizerUnlocked && totalWeight > 0) {
      let given = 0;
      unlockedIds.forEach((id, i) => { const t = Math.floor((remainingTip * weights[i]) / totalWeight); tips.set(id, t); given += t; });
      tips.set(organizerUnlocked, tips.get(organizerUnlocked)! + (remainingTip - given));
    } else if (remainingTip > 0) {
      allocate(remainingTip, weights).forEach((t, i) => tips.set(unlockedIds[i], t));
    } else if (remainingTip < 0) {
      // Los congelados redondearon hacia arriba por algún centavo: se le descuenta al organizador (o al primero).
      const who = organizerUnlocked ?? unlockedIds[0];
      tips.set(who, remainingTip);
    }
  }

  const shares: ParticipantShare[] = participantIds.map((participantId) => {
    if (isLocked(participantId)) {
      const sub = lockedSubtotal(participantId);
      return { participantId, subtotalCents: sub, tipCents: lockedAmounts[participantId] - sub, totalCents: lockedAmounts[participantId], locked: true };
    }
    const sub = subtotals.get(participantId)!;
    const tip = tips.get(participantId)!;
    return { participantId, subtotalCents: sub, tipCents: tip, totalCents: sub + tip, locked: false };
  });

  return { shares, unclaimedCents, unclaimedItems, billSubtotalCents, tipCents, totalCents: billSubtotalCents + tipCents };
}

/** División pareja (renta o "parejo entre todos"). */
export function splitEqually(totalCents: number, participantIds: string[]): ParticipantShare[] {
  return allocate(totalCents, participantIds.map(() => 1)).map((c, i) => ({
    participantId: participantIds[i], subtotalCents: c, tipCents: 0, totalCents: c, locked: false,
  }));
}

// ───────────────────────── Congelar mi parte ("Ya terminé, pagar mi parte") ─────────────────────────

export interface LockInput {
  items: SplitItem[];
  claims: SplitClaim[];
  participantId: string;
  tipPercent: number;
  lockedParticipantIds: string[]; // quienes ya congelaron antes
}

export interface LockShare {
  portions: Array<{ itemId: string; cents: number }>;
  subtotalCents: number;
  tipCents: number;
  totalCents: number;
}

/**
 * Lo que paga `participantId` si congela ahora. Por cada platillo que marcó:
 *   restante = total de la línea − porciones ya congeladas
 *   → se reparte con allocate() entre los claimants sin congelar (él incluido), según su weight.
 * Propina = round(subtotal × tip% / 100).
 */
export function computeLockShare(input: LockInput): LockShare {
  const locked = new Set(input.lockedParticipantIds);
  if (locked.has(input.participantId)) throw new Error('participant already locked');
  const isLocked = (id: string) => locked.has(id);
  const lines = new Map(input.items.map((i) => [i.id, i.lineTotalCents]));

  const myItemIds = [...new Set(input.claims.filter((c) => c.participantId === input.participantId && c.weight > 0).map((c) => c.itemId))].sort();
  const portions = myItemIds.map((itemId) => {
    const line = lines.get(itemId);
    if (line === undefined) throw new Error(`unknown item ${itemId}`);
    const remaining = line - lockedSumOf(input.claims, itemId);
    if (remaining < 0) throw new Error(`item ${itemId}: locked portions exceed the line total`);
    const claimants = unlockedClaimantsOf(input.claims, itemId, isLocked);
    const parts = allocate(remaining, claimants.map((c) => c.weight));
    return { itemId, cents: parts[claimants.findIndex((c) => c.participantId === input.participantId)] };
  });

  const subtotalCents = portions.reduce((a, p) => a + p.cents, 0);
  const tipCents = tipOf(subtotalCents, input.tipPercent);
  return { portions, subtotalCents, tipCents, totalCents: subtotalCents + tipCents };
}

/**
 * Huella del estado del que depende computeLockShare. La función SQL `lock_participant` la recalcula
 * dentro de un lock de la vaquita y rechaza (LOCK_CONFLICT) si alguien más congeló o cambió sus platillos
 * en medio: así dos personas congelando el mismo platillo compartido a la vez nunca cobran de más.
 * Formato por platillo (ordenado por itemId): "itemId|sumaCongelada|pid:1.00,pid:2.00" unidos con ";".
 */
export function lockSnapshot(input: Pick<LockInput, 'claims' | 'participantId' | 'lockedParticipantIds'>): string {
  const locked = new Set(input.lockedParticipantIds);
  const isLocked = (id: string) => locked.has(id);
  const myItemIds = [...new Set(input.claims.filter((c) => c.participantId === input.participantId && c.weight > 0).map((c) => c.itemId))].sort();
  return myItemIds.map((itemId) => {
    const claimants = unlockedClaimantsOf(input.claims, itemId, isLocked)
      .map((c) => `${c.participantId}:${Number(c.weight).toFixed(2)}`).join(',');
    return `${itemId}|${lockedSumOf(input.claims, itemId)}|${claimants}`;
  }).join(';');
}

// ───────────────────────── Cerrar la cuenta ─────────────────────────

export interface CloseParticipant {
  id: string;
  isOrganizer: boolean;
  lockedAmountCents: number | null; // amount_cents si ya congeló; null si no
}

export interface CloseInput {
  items: SplitItem[];
  claims: SplitClaim[];
  participants: CloseParticipant[];
  tipPercent: number;
  mode: 'items' | 'equal';
  unclaimedPolicy: UnclaimedPolicy;
  assignTo?: string;
  /**
   * 'shared' (amigos): una propina para toda la cuenta, repartida proporcional.
   * 'personal' (restaurante): cada quien eligió su propina al pagar; a quien no pagó antes se le aplica tipPercent.
   */
  tipMode?: 'shared' | 'personal';
}

/**
 * Montos finales al cerrar. Quien ya congeló conserva su monto; el resto se reparte entre los demás.
 * Garantiza: suma de totalCents = cuenta + propina, exacto al centavo.
 */
export function closeShares(input: CloseInput): { shares: ParticipantShare[]; totalCents: number; unclaimedCents: number; uncoveredCents: number } {
  if (input.tipMode === 'personal') return closeSharesPersonalTip(input);
  const organizer = input.participants.find((p) => p.isOrganizer);
  const lockedAmounts: Record<string, number> = {};
  for (const p of input.participants) if (p.lockedAmountCents !== null) lockedAmounts[p.id] = p.lockedAmountCents;
  const bill = input.items.reduce((a, i) => a + i.lineTotalCents, 0);
  const total = bill + tipOf(bill, input.tipPercent);

  if (input.mode === 'equal') {
    const unlocked = input.participants.filter((p) => p.lockedAmountCents === null).map((p) => p.id);
    const remaining = total - Object.values(lockedAmounts).reduce((a, b) => a + b, 0);
    if (remaining < 0) throw new Error('locked amounts exceed the total');
    const equal = new Map(splitEqually(remaining, unlocked).map((s) => [s.participantId, s]));
    const shares = input.participants.map((p) => p.lockedAmountCents !== null
      ? { participantId: p.id, subtotalCents: p.lockedAmountCents, tipCents: 0, totalCents: p.lockedAmountCents, locked: true }
      : equal.get(p.id)!);
    return { shares, totalCents: total, unclaimedCents: 0, uncoveredCents: 0 };
  }

  const r = splitBill({
    items: input.items,
    claims: input.claims,
    participantIds: input.participants.map((p) => p.id),
    tipPercent: input.tipPercent,
    unclaimedPolicy: organizer || input.unclaimedPolicy === 'assign' ? input.unclaimedPolicy : 'split_equally',
    organizerId: organizer?.id,
    assignTo: input.assignTo,
    lockedAmounts,
  });
  const uncovered = r.totalCents - r.shares.reduce((a, x) => a + x.totalCents, 0);
  return { shares: r.shares, totalCents: r.totalCents, unclaimedCents: r.unclaimedCents, uncoveredCents: Math.max(0, uncovered) };
}

/**
 * Cierre con propina personal (restaurante): la cuenta se reparte igual que siempre, pero la propina
 * no se comparte: quien congeló conserva la que eligió y a los demás se les aplica tipPercent sobre lo suyo.
 * Invariante: suma de lo que paga cada quien = cuenta + suma de propinas, exacto al centavo.
 * uncoveredCents > 0 si quedó cuenta sin nadie a quién cobrarle (todos ya pagaron y sobró algo sin dueño).
 */
function closeSharesPersonalTip(input: CloseInput) {
  const lockedSub = (id: string) => input.claims.reduce((a, c) => (c.participantId === id && c.lockedCents != null ? a + c.lockedCents : a), 0);
  const bill = input.items.reduce((a, i) => a + i.lineTotalCents, 0);
  const locked = input.participants.filter((p) => p.lockedAmountCents !== null);
  const unlocked = input.participants.filter((p) => p.lockedAmountCents === null);

  let subtotals: Map<string, number>;
  let unclaimedCents = 0;
  if (input.mode === 'equal') {
    const rest = bill - locked.reduce((a, p) => a + lockedSub(p.id), 0);
    if (rest < 0) throw new Error('locked portions exceed the bill');
    subtotals = new Map(splitEqually(rest, unlocked.map((p) => p.id)).map((x) => [x.participantId, x.totalCents]));
  } else {
    const strip: Record<string, number> = {};
    for (const p of locked) strip[p.id] = lockedSub(p.id); // sin propina: la propina personal se suma aparte
    const r = splitBill({
      items: input.items, claims: input.claims, participantIds: input.participants.map((p) => p.id), tipPercent: 0,
      unclaimedPolicy: input.unclaimedPolicy === 'assign' ? 'assign' : 'split_equally', assignTo: input.assignTo, lockedAmounts: strip,
    });
    unclaimedCents = r.unclaimedCents;
    subtotals = new Map(r.shares.filter((x) => !x.locked).map((x) => [x.participantId, x.subtotalCents]));
  }

  const shares: ParticipantShare[] = input.participants.map((p) => {
    if (p.lockedAmountCents !== null) {
      const sub = lockedSub(p.id);
      return { participantId: p.id, subtotalCents: sub, tipCents: p.lockedAmountCents - sub, totalCents: p.lockedAmountCents, locked: true };
    }
    const sub = subtotals.get(p.id) ?? 0;
    const tip = tipOf(sub, input.tipPercent);
    return { participantId: p.id, subtotalCents: sub, tipCents: tip, totalCents: sub + tip, locked: false };
  });
  const coveredBill = shares.reduce((a, x) => a + x.subtotalCents, 0);
  const totalCents = shares.reduce((a, x) => a + x.totalCents, 0);
  return { shares, totalCents, unclaimedCents, uncoveredCents: Math.max(0, bill - coveredBill) };
}

/** Restaurante: ¿ya quedó pagada toda la cuenta de la mesa con lo que congelaron los comensales? */
export function isBillCovered(items: SplitItem[], claims: SplitClaim[]): boolean {
  const bill = items.reduce((a, i) => a + i.lineTotalCents, 0);
  const locked = claims.reduce((a, c) => a + (c.lockedCents ?? 0), 0);
  return bill > 0 && locked >= bill;
}
