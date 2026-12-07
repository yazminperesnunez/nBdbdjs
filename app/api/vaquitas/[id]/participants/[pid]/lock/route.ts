import { handle, json, readJson } from '@/lib/http';
import { lockParticipant } from '@/lib/vaquitas';
import { requireParticipant } from '@/lib/participant-auth';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

/** "Ya terminé, pagar mi parte": congela la parte del participante sin esperar a que el organizador cierre. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  const body = await readJson<{ tipPercent?: number }>(req).catch(() => ({} as { tipPercent?: number }));
  await requireParticipant(req, id, pid);
  const share = await lockParticipant(id, pid, body.tipPercent);
  return json(share);
});
