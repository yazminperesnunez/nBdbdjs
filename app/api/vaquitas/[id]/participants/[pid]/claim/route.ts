import { handle, json } from '@/lib/http';
import { claimParticipant } from '@/lib/participant-auth';
import { HOUR, clientIpHash, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

/** "Soy yo": reclama un lugar creado por el organizador (renta). Solo una vez; quien organiza puede reasignarlo. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  await enforce([{ key: `claim:ip:${clientIpHash(req)}`, max: 30, windowSec: HOUR }]);
  return json({ participantId: pid, participantToken: await claimParticipant(req, id, pid) });
});
