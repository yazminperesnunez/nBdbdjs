import { env } from '@/lib/env';
import { handle, json, readJson } from '@/lib/http';
import { checkLatestCharge } from '@/lib/payments';
import { requireParticipant } from '@/lib/participant-auth';
import { db } from '@/lib/supabase-server';
import { HttpError } from '@/lib/http';
import { isUuid } from '@/lib/bills';
import type { Participant } from '@/lib/types';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/**
 * "Ya pagué": consulta a pey directamente. Sirve de respaldo si el webhook no llegó
 * (por ejemplo, corriendo en local sin túnel durante el hackatón).
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { participantId, forId } = await readJson<{ participantId?: string; forId?: string }>(req);
  let participant = await requireParticipant(req, id, participantId, { allowAdmin: true });
  // "Yo pago lo de Manuel": quien pagó consulta el cobro de la parte que cubrió.
  if (forId && forId !== participant.id) participant = await sameTable(id, forId);
  if (participant.status === 'paid') return json({ paid: true });
  if (env.demoMode) return json({ paid: false });
  return json({ paid: await checkLatestCharge(participant.id) });
});

async function sameTable(billId: string, pid: string): Promise<Participant> {
  if (!isUuid(pid)) throw new HttpError(404, 'No encontramos a esa persona.');
  const { data } = await db().from('participants').select('*').eq('id', pid).eq('bill_id', billId).maybeSingle();
  if (!data) throw new HttpError(404, 'No encontramos a esa persona.');
  return data as Participant;
}
