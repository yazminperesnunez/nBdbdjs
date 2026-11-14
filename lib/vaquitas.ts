import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { db } from './supabase-server';
import { HttpError } from './http';
import { splitBill, splitEqually, type UnclaimedPolicy } from './split';
import type { Claim, Item, Participant, Vaquita } from './types';

export async function getVaquita(id: string): Promise<Vaquita> {
  const { data, error } = await db().from('vaquitas').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'No encontramos esa vaquita.');
  return data as Vaquita;
}

export async function getSecrets(id: string) {
  const { data, error } = await db().from('vaquita_secrets').select('*').eq('vaquita_id', id).single();
  if (error) throw error;
  return data as { vaquita_id: string; admin_token: string; bank_account_id: string | null; clabe_last4: string | null };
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

/**
 * Cierra la selección y congela cuánto paga cada quien.
 * El organizador ya pagó la cuenta al restaurante, así que su parte queda como pagada.
 */
export async function closeVaquita(id: string, mode: CloseMode, unclaimedPolicy: UnclaimedPolicy) {
  const vaquita = await getVaquita(id);
  if (vaquita.status !== 'selecting') throw new HttpError(409, 'Esta vaquita ya está cerrada.');

  const [{ data: items }, { data: participants }, { data: claims }] = await Promise.all([
    db().from('items').select('*').eq('vaquita_id', id),
    db().from('participants').select('*').eq('vaquita_id', id).order('created_at'),
    db().from('claims').select('*').eq('vaquita_id', id),
  ]);
  const ps = (participants ?? []) as Participant[];
  if (ps.length < 2) throw new HttpError(400, 'Se necesitan al menos 2 personas para dividir.');
  const organizer = ps.find((p) => p.is_organizer);
  const its = (items ?? []) as Item[];
  const billCents = its.reduce((a, i) => a + i.line_total_cents, 0);
  const tipCents = Math.round((billCents * Number(vaquita.tip_percent)) / 100);

  const shares = mode === 'equal'
    ? splitEqually(billCents + tipCents, ps.map((p) => p.id))
    : splitBill({
        items: its.map((i) => ({ id: i.id, lineTotalCents: i.line_total_cents })),
        claims: ((claims ?? []) as Claim[]).map((c) => ({ participantId: c.participant_id, itemId: c.item_id, weight: Number(c.weight) })),
        participantIds: ps.map((p) => p.id),
        tipPercent: Number(vaquita.tip_percent),
        unclaimedPolicy: organizer ? unclaimedPolicy : 'split_equally',
        organizerId: organizer?.id,
      }).shares;

  const now = new Date().toISOString();
  for (const s of shares) {
    const p = ps.find((x) => x.id === s.participantId)!;
    const paid = p.is_organizer || s.totalCents === 0;
    const { error } = await db().from('participants').update({
      amount_cents: s.totalCents,
      status: paid ? 'paid' : 'pending',
      paid_at: paid ? now : null,
    }).eq('id', s.participantId);
    if (error) throw error;
  }

  const allPaid = shares.every((s) => ps.find((p) => p.id === s.participantId)!.is_organizer || s.totalCents === 0);
  const { error } = await db().from('vaquitas').update({
    status: allPaid ? 'complete' : 'collecting',
    total_cents: billCents + tipCents,
    closed_at: now,
  }).eq('id', id);
  if (error) throw error;

  return { shares, totalCents: billCents + tipCents };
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
