import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { numRef } from '@/lib/ids';
import { pey, PeyError } from '@/lib/pey';
import { getParticipant, getSecrets, getVaquita } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

interface PayBody {
  participantId?: string;
  method?: 'pn' | 'qr';
  phone?: string;
  resend?: boolean;
}

/**
 * Genera el cobro CoDi de un participante.
 *  - pn: notificación push a su app bancaria (lo más cómodo desde el mismo celular).
 *  - qr: QR CoDi para escanear desde otro dispositivo o desde la galería en la app del banco.
 * El dinero cae directo en la cuenta CLABE del organizador (bankAccountId): la app no custodia fondos.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await readJson<PayBody>(req);
  const vaquita = await getVaquita(id);
  const participant = await getParticipant(id, body.participantId);
  // Se puede pagar cuando el organizador cerró, o antes si la persona ya congeló su parte ("Ya terminé").
  const canPay = vaquita.status === 'collecting' || (vaquita.status === 'selecting' && Boolean(participant.locked_at));
  if (!canPay) throw new HttpError(409, vaquita.status === 'complete' ? 'Esta vaquita ya está completa.' : 'El organizador todavía no cierra la cuenta.');

  if (participant.status === 'paid') throw new HttpError(409, 'Ya pagaste tu parte.');
  const amountCents = participant.amount_cents ?? 0;
  if (amountCents <= 0) throw new HttpError(400, 'No tienes monto por pagar.');

  const method = body.method === 'qr' ? 'qr' : 'pn';
  const phone = (body.phone ?? '').replace(/\D/g, '').slice(-10);
  if (method === 'pn' && !/^[0-9]{10}$/.test(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');

  // Sin idempotency key en pey: evita mandar dos push seguidos por doble toque.
  if (method === 'pn' && !body.resend) {
    const since = new Date(Date.now() - 60_000).toISOString();
    const { data: recent } = await db().from('charges').select('id').eq('participant_id', participant.id)
      .eq('kind', 'pn').eq('status', 'pending').gte('created_at', since).limit(1);
    if (recent && recent.length > 0) throw new HttpError(429, 'Ya te enviamos el cobro. Revisa la app de tu banco.');
  }

  const concept = `Vaquita ${vaquita.title}`.slice(0, 40);
  const ref = numRef();
  const expiration = Math.max(360, env.peyChargeExpiration);

  // Modo demo: no llama a pey; el botón "Simular pago" confirma.
  if (env.demoMode) {
    const { data: charge, error } = await db().from('charges').insert({
      participant_id: participant.id, vaquita_id: id, kind: 'demo', amount_cents: amountCents, num_ref: ref,
      phone_last4: method === 'pn' ? phone.slice(-4) : null,
    }).select().single();
    if (error) throw error;
    await db().from('participants').update({ status: 'charging' }).eq('id', participant.id);
    return json({ demo: true, chargeId: charge.id, method });
  }

  const secrets = await getSecrets(id);
  const bankAccountId = secrets.bank_account_id ?? env.peyDefaultBankAccountId;
  if (!bankAccountId) throw new HttpError(400, 'El organizador todavía no tiene una cuenta para recibir.');

  const { data: charge, error } = await db().from('charges').insert({
    participant_id: participant.id, vaquita_id: id, kind: method, amount_cents: amountCents, num_ref: ref,
    phone_last4: method === 'pn' ? phone.slice(-4) : null,
    expires_at: new Date(Date.now() + expiration * 1000).toISOString(),
  }).select().single();
  if (error) throw error;

  const metadata = { participantId: participant.id, vaquitaId: id, chargeId: charge.id };
  const amount = amountCents / 100;

  try {
    if (method === 'pn') {
      const r = await pey().createPushNotification({
        amount, phoneNumber: phone, concept, numRef: ref, bankAccountId, expiration, metadata,
      });
      await db().from('charges').update({ pey_id: r.transactionId }).eq('id', charge.id);
      await db().from('participants').update({ status: 'charging' }).eq('id', participant.id);
      return json({ method, chargeId: charge.id, expiresInSec: expiration });
    }

    const r = await pey().createQr({
      amount, concept, numRef: ref, bankAccountId, expiration, generateImage: true, metadata,
    });
    await db().from('charges').update({ pey_id: r.id, qr_string: r.qrString }).eq('id', charge.id);
    await db().from('participants').update({ status: 'charging' }).eq('id', participant.id);
    return json({ method, chargeId: charge.id, qrImage: r.qrImage, qrString: r.qrString, expiresInSec: expiration });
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
});
