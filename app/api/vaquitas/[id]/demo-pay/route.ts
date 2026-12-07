import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { completeRestaurantIfCovered, recordPayment } from '@/lib/vaquitas';
import { requireParticipant } from '@/lib/participant-auth';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Solo con DEMO_MODE=true: simula que el banco confirmó el pago CoDi. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  if (!env.demoMode) throw new HttpError(404, 'No disponible.');
  const { id } = await params;
  const { participantId } = await readJson<{ participantId?: string }>(req);
  const participant = await requireParticipant(req, id, participantId);
  if (participant.status === 'paid') return json({ ok: true });

  const { data: charge } = await db().from('charges').select('id, amount_cents')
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
  await completeRestaurantIfCovered(id);
  return json({ ok: true });
});
