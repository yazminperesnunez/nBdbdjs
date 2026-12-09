import 'server-only';
import { db } from './supabase-server';
import { pey } from './pey';
import { completeRestaurantIfCovered, recordPartialPayment, recordPayment } from './bills';
import type { Transaction } from './pey/types';
import { applyPhoneVerificationTx } from './phone-verify';

const toCents = (pesos: number | undefined) => Math.round((pesos ?? 0) * 100);

/**
 * Aplica una transacción CoDi confirmada por la API de pey.
 * El webhook solo avisa: aquí siempre llega una transacción leída de GET /transaction (fuente de verdad).
 * Devuelve true si quedó registrada como pagada.
 */
export async function applyTransaction(tx: Transaction): Promise<boolean> {
  if (tx.status !== 'PAID') return false;
  const meta = tx.metadata?.externalMetadata ?? {}; // pey regresa todos los valores como string
  // Cobro de $0.01 para verificar el celular de un anfitrión (no es pago de ningun cobro)
  if (meta.kind === 'phone_verify') return applyPhoneVerificationTx(tx, meta);
  const participantId = meta.participantId;
  const billId = meta.billId;
  if (!participantId || !billId) {
    console.warn('pey: transacción sin participantId en metadata', { id: tx.id });
    return false;
  }

  const { data: participant } = await db().from('participants').select('id, bill_id, amount_cents, paid_cents, status')
    .eq('id', participantId).maybeSingle();
  if (!participant || participant.bill_id !== billId) {
    console.warn('pey: la transacción no corresponde a ningún participante', { id: tx.id });
    return false;
  }

  const baseCents = toCents(tx.amountBreakdown?.base ?? tx.amount);
  const payment = {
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
  };

  const expected = participant.amount_cents ?? 0;
  const before = participant.paid_cents ?? 0;
  if (participant.status !== 'paid' && expected > 0 && before + baseCents < expected) {
    // Pago incompleto: se registra lo que llegó, pero la persona NO queda como pagada; se le cobra lo que falta.
    console.warn('pey: pago incompleto', { id: tx.id, baseCents, before, expected });
    await recordPartialPayment(payment);
    return false;
  }

  await recordPayment(payment);
  if (meta.coveredBy) await markCoveredBy(participantId, meta.coveredBy, billId);
  await completeRestaurantIfCovered(billId);
  return true;
}

/** "Yo pago lo de Manuel": deja escrito quién pagó por esta persona (se ve en la lista y en el comprobante). */
export async function markCoveredBy(participantId: string, payerId: string, billId: string) {
  const { data: payer } = await db().from('participants').select('name, bill_id').eq('id', payerId).maybeSingle();
  if (!payer || payer.bill_id !== billId) return;
  await db().from('participants').update({ covered_by_name: payer.name }).eq('id', participantId);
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
