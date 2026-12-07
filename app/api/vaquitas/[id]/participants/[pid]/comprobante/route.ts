import { db } from '@/lib/supabase-server';
import { handle, HttpError, json } from '@/lib/http';
import { buildComprobante } from '@/lib/comprobante';
import { getSecrets, getVaquita } from '@/lib/vaquitas';
import { requireParticipant } from '@/lib/participant-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string; pid: string }> };

/** Comprobante del pago CoDi de un participante: monto, fecha y clave de rastreo SPEI. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  const [vaquita, participant] = await Promise.all([getVaquita(id), requireParticipant(req, id, pid, { allowAdmin: true })]);
  if (participant.status !== 'paid' || participant.is_organizer) throw new HttpError(404, 'Todavía no hay un pago registrado.');

  const { data: tx, error } = await db().from('pey_transactions')
    .select('pey_transaction_id, charge_id, amount_cents, tracking_key, paid_at, raw')
    .eq('participant_id', participant.id).order('paid_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!tx) throw new HttpError(404, 'Todavía no hay un pago registrado.');

  const [{ data: charge }, secrets] = await Promise.all([
    tx.charge_id ? db().from('charges').select('num_ref').eq('id', tx.charge_id).maybeSingle() : Promise.resolve({ data: null }),
    getSecrets(id),
  ]);

  return json(buildComprobante({
    tx,
    numRef: (charge as { num_ref?: string } | null)?.num_ref ?? null,
    participantName: participant.name,
    organizerName: vaquita.organizer_name,
    vaquita: { title: vaquita.title, kind: vaquita.kind, period: (vaquita as { period?: string | null }).period ?? null },
    receiverAccountLast4: secrets.clabe_last4,
  }));
});
