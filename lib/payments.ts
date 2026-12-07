import 'server-only';
import { db } from './supabase-server';
import { pey } from './pey';
import { completeRestaurantIfCovered, recordPayment } from './vaquitas';
import type { Transaction } from './pey/types';

const toCents = (pesos: number | undefined) => Math.round((pesos ?? 0) * 100);

/**
 * Aplica una transacción CoDi confirmada por la API de pey.
 * El webhook solo avisa: aquí siempre llega una transacción leída de GET /transaction (fuente de verdad).
 * Devuelve true si quedó registrada como pagada.
 */
export async function applyTransaction(tx: Transaction): Promise<boolean> {
  if (tx.status !== 'PAID') return false;
  const meta = tx.metadata?.externalMetadata ?? {}; // pey regresa todos los valores como string
  const participantId = meta.participantId;
  const vaquitaId = meta.vaquitaId;
  if (!participantId || !vaquitaId) {
    console.warn('pey: transacción sin participantId en metadata', { id: tx.id });
    return false;
  }

  const { data: participant } = await db().from('participants').select('id, vaquita_id, amount_cents')
    .eq('id', participantId).maybeSingle();
  if (!participant || participant.vaquita_id !== vaquitaId) {
    console.warn('pey: la transacción no corresponde a ningún participante', { id: tx.id });
    return false;
  }

  const baseCents = toCents(tx.amountBreakdown?.base ?? tx.amount);
  if (participant.amount_cents !== null && baseCents < participant.amount_cents) {
    // Pago incompleto: lo registramos pero lo dejamos visible en logs para aclararlo.
    console.warn('pey: pago menor al esperado', { id: tx.id, baseCents, expected: participant.amount_cents });
  }

  await recordPayment({
    transactionId: tx.id,
    participantId,
    chargeId: meta.chargeId ?? null,
    amountCents: toCents(tx.amount),
    baseCents,
    tipCents: toCents(tx.amountBreakdown?.tip),
    feeCents: toCents(tx.amountBreakdown?.fee),
    trackingKey: tx.metadata?.trackingKey,
    paidAtSec: tx.datePaid ?? Math.floor(Date.now() / 1000),
    raw: tx,
  });
  await completeRestaurantIfCovered(vaquitaId);
  return true;
}

/** Respaldo del webhook: consulta a pey el último cobro de un participante. */
export async function checkLatestCharge(participantId: string): Promise<boolean> {
  const { data: charge } = await db().from('charges').select('*')
    .eq('participant_id', participantId).in('kind', ['pn', 'qr'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!charge?.pey_id) return false;

  if (charge.kind === 'pn') {
    return applyTransaction(await pey().getTransaction(charge.pey_id));
  }
  for await (const tx of pey().paginate(`/transaction/codi/qr/${encodeURIComponent(charge.pey_id)}`)) {
    if (tx.status === 'PAID') return applyTransaction(tx);
  }
  return false;
}
