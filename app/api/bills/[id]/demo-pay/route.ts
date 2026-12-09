import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { completeRestaurantIfCovered, isUuid, recordPayment } from '@/lib/bills';
import { requireParticipant } from '@/lib/participant-auth';
import { markCoveredBy } from '@/lib/payments';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Solo con DEMO_MODE=true: simula que el banco confirmó el pago CoDi. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  if (!env.demoMode) throw new HttpError(404, 'No disponible.');
  const { id } = await params;
  const { participantId, forId } = await readJson<{ participantId?: string; forId?: string }>(req);
  let participant = await requireParticipant(req, id, participantId);
  if (forId && forId !== participant.id) {
    if (!isUuid(forId)) throw new HttpError(404, 'No encontramos a esa persona.');
    const { data: t } = await db().from('participants').select('*').eq('id', forId).eq('bill_id', id).maybeSingle();
    if (!t) throw new HttpError(404, 'No encontramos a esa persona.');
    participant = t as typeof participant;
  }
  if (participant.status === 'paid') return json({ ok: true });

  const { data: charge } = await db().from('charges').select('id, amount_cents, covered_by')
    .eq('participant_id', participant.id).eq('kind', 'demo')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  const amount = charge?.amount_cents ?? participant.amount_cents ?? 0;

  await recordPayment({
    transactionId: `demo_${charge?.id ?? participant.id}`,
    participantId: participant.id,
    chargeId: charge?.id ?? null,
    amountCents: amount, baseCents: amount, tipCents: 0, feeCents: 0,
    paidAtSec: Math.floor(Date.now() / 1000),
    raw: { demo: true },
  });
  if (charge?.covered_by) await markCoveredBy(participant.id, charge.covered_by, id);
  await completeRestaurantIfCovered(id);
  return json({ ok: true });
});
