import 'server-only';
import { findBannedWord } from './abuse-words';
import { db } from './supabase-server';
import { env } from './env';
import { HttpError } from './http';
import { numRef } from './ids';
import { pey, PeyError } from './pey';
import { getSecrets } from './bills';
import { receivingAccountFor } from './hosts';

export interface ChargeRequest {
  billId: string;
  billTitle: string;
  participantId: string;
  amountCents: number;
  method: 'pn' | 'qr';
  phone?: string;            // requerido para pn (10 dígitos)
  expirationSec?: number;    // por defecto PEY_CHARGE_EXPIRATION
  coveredBy?: string;        // otra persona de la mesa paga esta parte ("Yo pago lo de Manuel")
}

export interface ChargeResult {
  chargeId: string;
  method: 'pn' | 'qr';
  demo: boolean;
  qrImage?: string | null;
  qrString?: string;
  expiresInSec: number;
}

/**
 * Crea un Mensaje de Cobro CoDi (push o QR) para un participante.
 * El dinero cae directo en la cuenta CLABE del organizador (bankAccountId): la app no custodia fondos.
 * La usan el botón "Pagar" y el cobro automático de la renta.
 */
export async function createCodiCharge(req: ChargeRequest): Promise<ChargeResult> {
  const phone = (req.phone ?? '').replace(/\D/g, '').slice(-10);
  if (req.method === 'pn' && !/^[0-9]{10}$/.test(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');
  // Títulos viejos (de antes del filtro) que parezcan de un banco o autoridad no salen como concepto.
  const concept = (findBannedWord(req.billTitle) ? 'QuackPay' : `QuackPay ${req.billTitle}`).slice(0, 40);
  const ref = numRef();
  const expiration = Math.max(360, req.expirationSec ?? env.peyChargeExpiration);

  // Modo demo: no llama a pey; el botón "Simular pago" confirma.
  if (env.demoMode) {
    const { data: charge, error } = await db().from('charges').insert({
      participant_id: req.participantId, bill_id: req.billId, kind: 'demo', amount_cents: req.amountCents, num_ref: ref, covered_by: req.coveredBy ?? null,
      phone_last4: req.method === 'pn' ? phone.slice(-4) : null,
    }).select().single();
    if (error) throw error;
    await db().from('participants').update({ status: 'charging' }).eq('id', req.participantId);
    return { chargeId: charge.id, method: req.method, demo: true, expiresInSec: expiration };
  }

  // Solo se cobra a la CLABE propia de quien organiza (nunca a la cuenta de otra persona).
  const secrets = await getSecrets(req.billId);
  const bankAccountId = await receivingAccountFor(secrets);
  if (!bankAccountId) throw new HttpError(400, 'Quien organiza todavía no registra su cuenta para recibir. Pídele que entre como anfitrión y guarde su CLABE.');

  const { data: charge, error } = await db().from('charges').insert({
    participant_id: req.participantId, bill_id: req.billId, kind: req.method, amount_cents: req.amountCents, num_ref: ref,
    phone_last4: req.method === 'pn' ? phone.slice(-4) : null, covered_by: req.coveredBy ?? null,
    expires_at: new Date(Date.now() + expiration * 1000).toISOString(),
  }).select().single();
  if (error) throw error;

  const metadata: Record<string, string> = { participantId: req.participantId, billId: req.billId, chargeId: charge.id };
  if (req.coveredBy) metadata.coveredBy = req.coveredBy;
  const amount = req.amountCents / 100;

  try {
    if (req.method === 'pn') {
      const r = await pey().createPushNotification({
        amount, phoneNumber: phone, concept, numRef: ref, bankAccountId, expiration, metadata,
      });
      await db().from('charges').update({ pey_id: r.transactionId }).eq('id', charge.id);
      await db().from('participants').update({ status: 'charging' }).eq('id', req.participantId);
      return { chargeId: charge.id, method: 'pn', demo: false, expiresInSec: expiration };
    }
    const r = await pey().createQr({
      amount, concept, numRef: ref, bankAccountId, expiration, generateImage: true, metadata,
    });
    await db().from('charges').update({ pey_id: r.id, qr_string: r.qrString }).eq('id', charge.id);
    await db().from('participants').update({ status: 'charging' }).eq('id', req.participantId);
    return { chargeId: charge.id, method: 'qr', demo: false, qrImage: r.qrImage, qrString: r.qrString, expiresInSec: expiration };
  } catch (e) {
    // Error de validación de pey: el cobro no existe. Error de red/timeout: no sabemos → 'unknown' y se concilia.
    const status = e instanceof PeyError && e.status < 500 ? 'failed' : 'unknown';
    await db().from('charges').update({
      status,
      error_type: e instanceof PeyError ? e.type : 'NETWORK',
      request_id: e instanceof PeyError ? e.requestId : null,
    }).eq('id', charge.id);
    throw e;
  }
}
