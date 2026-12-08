import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { db } from './supabase-server';
import { HttpError } from './http';
import { closeShares, computeLockShare, isBillCovered, lockSnapshot, type LockShare, type UnclaimedPolicy } from './split';
import type { Claim, Item, Participant, Vaquita } from './types';

/** Forma válida de un id de vaquita / de participante: lo raro ni llega a la base (404 directo). */
export const isVaquitaId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9]{4,32}$/i.test(id);
export const isUuid = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export async function getVaquita(id: string): Promise<Vaquita> {
  if (!isVaquitaId(id)) throw new HttpError(404, 'No encontramos esa vaquita.');
  const { data, error } = await db().from('vaquitas').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'No encontramos esa vaquita.');
  return data as Vaquita;
}

export async function getSecrets(id: string) {
  if (!isVaquitaId(id)) throw new HttpError(404, 'No encontramos esa vaquita.');
  const { data, error } = await db().from('vaquita_secrets').select('*').eq('vaquita_id', id).single();
  if (error) throw error;
  return data as { vaquita_id: string; admin_token: string; bank_account_id: string | null; clabe_last4: string | null; host_id: string | null };
}

export async function assertAdmin(id: string, token: unknown) {
  const secrets = await getSecrets(id);
  const a = Buffer.from(String(token ?? ''));
  const b = Buffer.from(secrets.admin_token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, 'Solo quien organiza puede hacer esto.');
  return secrets;
}

export async function getParticipant(vaquitaId: string, participantId: unknown): Promise<Participant> {
  if (typeof participantId !== 'string') throw new HttpError(400, 'Falta participantId.');
  const { data, error } = await db().from('participants').select('*')
    .eq('id', participantId).eq('vaquita_id', vaquitaId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'No encontramos a esa persona en la vaquita.');
  return data as Participant;
}

export type CloseMode = 'items' | 'equal';

const toSplitClaims = (claims: Claim[]) => claims.map((c) => ({
  participantId: c.participant_id, itemId: c.item_id, weight: Number(c.weight), lockedCents: c.locked_cents ?? null,
}));
const toSplitItems = (items: Item[]) => items.map((i) => ({ id: i.id, lineTotalCents: i.line_total_cents }));

async function loadVaquitaData(id: string) {
  const [{ data: items, error: e1 }, { data: participants, error: e2 }, { data: claims, error: e3 }] = await Promise.all([
    db().from('items').select('*').eq('vaquita_id', id),
    db().from('participants').select('*').eq('vaquita_id', id).order('created_at'),
    db().from('claims').select('*').eq('vaquita_id', id),
  ]);
  if (e1 || e2 || e3) throw e1 ?? e2 ?? e3;
  return { items: (items ?? []) as Item[], participants: (participants ?? []) as Participant[], claims: (claims ?? []) as Claim[] };
}

/**
 * Cierra la selección y fija cuánto paga cada quien.
 * - Quien ya congeló su parte conserva su monto (y su estado de pago).
 * - El organizador ya pagó (o pagará) la cuenta en el restaurante: su parte queda como pagada.
 */
export async function closeVaquita(id: string, mode: CloseMode, unclaimedPolicy: UnclaimedPolicy, assignTo?: string) {
  const vaquita = await getVaquita(id);
  if (vaquita.status !== 'selecting') throw new HttpError(409, 'Esta vaquita ya está cerrada.');

  const pre = await loadVaquitaData(id);
  const restaurant = vaquita.mode === 'restaurant';
  if (restaurant ? pre.participants.length < 1 : pre.participants.length < 2) {
    throw new HttpError(400, restaurant ? 'Todavía no se une nadie de la mesa.' : 'Se necesitan al menos 2 personas para dividir.');
  }
  if (unclaimedPolicy === 'assign') {
    const target = pre.participants.find((p) => p.id === assignTo);
    if (!target) throw new HttpError(400, 'Elige a quién asignarle los platillos sin dueño.');
    if (target.locked_at) throw new HttpError(400, `${target.name} ya pagó su parte: elige a alguien que no haya terminado.`);
  }

  // 1) Cambio atómico de estado: desde aquí nadie más puede congelar (lock_participant exige 'selecting'
  //    y bloquea la fila de la vaquita, así que este UPDATE espera a cualquier congelado en curso).
  const now = new Date().toISOString();
  const { data: flipped, error: flipErr } = await db().from('vaquitas')
    .update({ status: 'collecting', closed_at: now }).eq('id', id).eq('status', 'selecting').select('id');
  if (flipErr) throw flipErr;
  if (!flipped || flipped.length === 0) throw new HttpError(409, 'Esta vaquita ya está cerrada.');

  try {
    // 2) Leemos el estado definitivo (con los congelados que hayan entrado justo antes) y calculamos.
    const { items, participants: ps, claims } = await loadVaquitaData(id);
    const { shares, totalCents, uncoveredCents } = closeShares({
      items: toSplitItems(items),
      claims: toSplitClaims(claims),
      participants: ps.map((p) => ({ id: p.id, isOrganizer: p.is_organizer, lockedAmountCents: p.locked_at ? p.amount_cents ?? 0 : null })),
      tipPercent: Number(vaquita.tip_percent),
      mode,
      unclaimedPolicy,
      assignTo,
      tipMode: restaurant ? 'personal' : 'shared',
    });
    if (uncoveredCents > 0) {
      throw new HttpError(409, `Quedan ${(uncoveredCents / 100).toFixed(2)} pesos sin dueño y ya todos pagaron. Agrega a la persona que falta o cóbralo aparte.`);
    }

    for (const s of shares) {
      if (s.locked) continue; // ya congeló: no se toca su monto ni su pago
      const p = ps.find((x) => x.id === s.participantId)!;
      const paid = p.is_organizer || s.totalCents === 0;
      const { error } = await db().from('participants').update({
        amount_cents: s.totalCents,
        status: paid ? 'paid' : 'pending',
        paid_at: paid ? now : null,
      }).eq('id', s.participantId);
      if (error) throw error;
    }

    const { error: totErr } = await db().from('vaquitas').update({ total_cents: totalCents }).eq('id', id);
    if (totErr) throw totErr;

    // 3) Si ya no queda nadie por pagar (p. ej. todos congelaron y pagaron), se completa.
    await completeIfAllPaid(id);
    return { shares, totalCents };
  } catch (e) {
    // Regresamos a 'selecting' para poder reintentar el cierre.
    await db().from('vaquitas').update({ status: 'selecting', closed_at: null }).eq('id', id).eq('status', 'collecting');
    throw e;
  }
}

async function completeIfAllPaid(id: string) {
  const { data: pending, error } = await db().from('participants').select('id').eq('vaquita_id', id).neq('status', 'paid').limit(1);
  if (error) throw error;
  if (!pending || pending.length === 0) {
    const { error: e2 } = await db().from('vaquitas').update({ status: 'complete', completed_at: new Date().toISOString() }).eq('id', id).eq('status', 'collecting');
    if (e2) throw e2;
  }
}

/**
 * "Ya terminé, pagar mi parte": congela la parte de un participante mientras los demás siguen eligiendo.
 * El cálculo vive en lib/split.ts (computeLockShare); la función SQL lock_participant lo aplica dentro de un
 * lock de la vaquita y lo rechaza si el estado cambió en medio (LOCK_CONFLICT) → recalculamos y reintentamos.
 */
export async function lockParticipant(vaquitaId: string, participantId: string, personalTipPercent?: number): Promise<LockShare> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const vaquita = await getVaquita(vaquitaId);
    if (vaquita.status !== 'selecting') throw new HttpError(409, 'La cuenta ya se cerró: tu parte ya está calculada.');
    const { items, participants, claims } = await loadVaquitaData(vaquitaId);
    const me = participants.find((p) => p.id === participantId);
    if (!me) throw new HttpError(404, 'No encontramos a esa persona en la vaquita.');
    if (me.is_organizer) throw new HttpError(400, 'Quien organiza paga al final.');
    if (me.locked_at) throw new HttpError(409, 'Ya congelaste tu parte.');

    const input = {
      items: toSplitItems(items),
      claims: toSplitClaims(claims),
      participantId,
      // Restaurante: cada quien elige su propina al pagar (voluntaria). Amigos: la propina del grupo.
      tipPercent: vaquita.mode === 'restaurant' ? clampTip(personalTipPercent) : Number(vaquita.tip_percent),
      lockedParticipantIds: participants.filter((p) => p.locked_at).map((p) => p.id),
    };
    const share = computeLockShare(input);
    if (share.portions.length === 0) throw new HttpError(400, 'Marca al menos un platillo antes de pagar.');
    if (share.totalCents === 0) throw new HttpError(400, 'Tu parte quedó en $0: no tienes nada que pagar.');

    const { error } = await db().rpc('lock_participant', {
      p_participant_id: participantId,
      p_portions: share.portions.map((p) => ({ item_id: p.itemId, cents: p.cents })),
      p_amount_cents: share.totalCents,
      p_snapshot: lockSnapshot(input),
    });
    if (!error) return share;
    const msg = String(error.message ?? '');
    if (msg.includes('LOCK_CONFLICT')) continue; // alguien congeló o marcó en medio: recalcular
    if (msg.includes('NOT_SELECTING')) throw new HttpError(409, 'La cuenta ya se cerró: tu parte ya está calculada.');
    if (msg.includes('ALREADY_LOCKED')) throw new HttpError(409, 'Ya congelaste tu parte.');
    if (msg.includes('ORGANIZER_CANNOT_LOCK')) throw new HttpError(400, 'Quien organiza paga al final.');
    throw error;
  }
  throw new HttpError(409, 'Varias personas estaban pagando al mismo tiempo. Intenta de nuevo.');
}

/** Registra un pago confirmado (idempotente: transactionId único en la función SQL). */
export async function recordPayment(p: {
  transactionId: string; participantId: string; chargeId: string | null;
  amountCents: number; baseCents: number; tipCents: number; feeCents: number;
  trackingKey?: string; paidAtSec: number; raw: unknown;
}) {
  const { error } = await db().rpc('record_payment', {
    p_transaction_id: p.transactionId,
    p_participant_id: p.participantId,
    p_charge_id: p.chargeId,
    p_amount_cents: p.amountCents,
    p_base_cents: p.baseCents,
    p_tip_cents: p.tipCents,
    p_fee_cents: p.feeCents,
    p_tracking_key: p.trackingKey ?? null,
    p_paid_at: new Date(p.paidAtSec * 1000).toISOString(),
    p_raw: p.raw as object,
  });
  if (error) throw error;
}

/** Pago que llegó incompleto: suma a paid_cents sin marcar a la persona como pagada (idempotente por transacción). */
export async function recordPartialPayment(p: Parameters<typeof recordPayment>[0]) {
  const { error } = await db().rpc('record_partial_payment', {
    p_transaction_id: p.transactionId, p_participant_id: p.participantId, p_charge_id: p.chargeId,
    p_amount_cents: p.amountCents, p_base_cents: p.baseCents, p_tip_cents: p.tipCents, p_fee_cents: p.feeCents,
    p_tracking_key: p.trackingKey ?? null, p_paid_at: new Date(p.paidAtSec * 1000).toISOString(), p_raw: p.raw as object,
  });
  if (error) throw error;
}

const clampTip = (t: unknown) => {
  const n = Number(t ?? 0);
  return Number.isFinite(n) ? Math.min(30, Math.max(0, n)) : 0;
};

/**
 * Restaurante: cuando los comensales ya congelaron y pagaron toda la cuenta de la mesa, se completa sola
 * (sin que el mesero tenga que cerrar). Quien se unió pero no marcó nada queda en $0.
 */
export async function completeRestaurantIfCovered(vaquitaId: string): Promise<boolean> {
  const vaquita = await getVaquita(vaquitaId);
  if (vaquita.mode !== 'restaurant' || vaquita.status !== 'selecting') return false;
  const { items, participants, claims } = await loadVaquitaData(vaquitaId);
  if (!isBillCovered(toSplitItems(items), toSplitClaims(claims))) return false;
  const payers = participants.filter((p) => p.locked_at);
  if (payers.length === 0 || payers.some((p) => p.status !== 'paid')) return false;
  const now = new Date().toISOString();
  const idle = participants.filter((p) => !p.locked_at).map((p) => p.id);
  if (idle.length) await db().from('participants').update({ amount_cents: 0, status: 'paid', paid_at: now }).in('id', idle);
  const total = payers.reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  const { error } = await db().from('vaquitas').update({ status: 'complete', total_cents: total, closed_at: now, completed_at: now })
    .eq('id', vaquitaId).eq('status', 'selecting');
  if (error) throw error;
  return true;
}
