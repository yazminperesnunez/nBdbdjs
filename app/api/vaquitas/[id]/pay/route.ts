import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { createCodiCharge } from '@/lib/charges';
import { saveAutoConsent } from '@/lib/rent';
import { getParticipant, getVaquita } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

interface PayBody {
  participantId?: string;
  method?: 'pn' | 'qr';
  phone?: string;
  resend?: boolean;
  autoMonthly?: boolean; // renta: "cóbrame automático cada mes a este número"
}

/**
 * Genera el cobro CoDi de un participante.
 *  - pn: notificación push a su app bancaria (lo más cómodo desde el mismo celular).
 *  - qr: QR CoDi para escanear desde otro dispositivo o desde la galería en la app del banco.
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

  const result = await createCodiCharge({
    vaquitaId: id, vaquitaTitle: vaquita.title, participantId: participant.id, amountCents, method, phone,
  });

  // Renta mensual: si la persona aceptó, guardamos su número para mandarle el cobro CoDi solo cada mes.
  if (body.autoMonthly && method === 'pn' && vaquita.series_id) {
    await saveAutoConsent(vaquita.series_id, participant.name, phone);
  }

  return json({ ...result, autoMonthly: Boolean(body.autoMonthly && method === 'pn' && vaquita.series_id) });
});
