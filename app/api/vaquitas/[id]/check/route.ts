import { env } from '@/lib/env';
import { handle, json, readJson } from '@/lib/http';
import { checkLatestCharge } from '@/lib/payments';
import { requireParticipant } from '@/lib/participant-auth';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/**
 * "Ya pagué": consulta a pey directamente. Sirve de respaldo si el webhook no llegó
 * (por ejemplo, corriendo en local sin túnel durante el hackatón).
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { participantId } = await readJson<{ participantId?: string }>(req);
  const participant = await requireParticipant(req, id, participantId, { allowAdmin: true });
  if (participant.status === 'paid') return json({ paid: true });
  if (env.demoMode) return json({ paid: false });
  return json({ paid: await checkLatestCharge(participant.id) });
});
