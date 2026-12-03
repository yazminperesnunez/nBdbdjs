import { handle, HttpError, json, readJson } from '@/lib/http';
import { assertAdmin, closeVaquita, type CloseMode } from '@/lib/vaquitas';
import type { UnclaimedPolicy } from '@/lib/split';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** El organizador cierra la cuenta: se congelan los montos y empieza el cobro. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await readJson<{ adminToken?: string; mode?: CloseMode; unclaimedPolicy?: UnclaimedPolicy; assignTo?: string }>(req);
  await assertAdmin(id, body.adminToken);

  const mode: CloseMode = body.mode === 'equal' ? 'equal' : 'items';
  const policy: UnclaimedPolicy = body.unclaimedPolicy === 'organizer' || body.unclaimedPolicy === 'assign' ? body.unclaimedPolicy : 'split_equally';
  if (body.mode && body.mode !== 'equal' && body.mode !== 'items') throw new HttpError(400, 'Modo inválido.');

  const result = await closeVaquita(id, mode, policy, policy === 'assign' ? body.assignTo : undefined);
  return json(result);
});
