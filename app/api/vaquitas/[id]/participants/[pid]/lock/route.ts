import { handle, json } from '@/lib/http';
import { lockParticipant } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

/** "Ya terminé, pagar mi parte": congela la parte del participante sin esperar a que el organizador cierre. */
export const POST = handle(async (_req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  const share = await lockParticipant(id, pid);
  return json(share);
});
