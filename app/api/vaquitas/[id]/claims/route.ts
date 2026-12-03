import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { getParticipant, getVaquita } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Marca o desmarca un platillo. weight 0 = desmarcar. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { participantId, itemId, weight } = await readJson<{ participantId?: string; itemId?: string; weight?: number }>(req);

  const vaquita = await getVaquita(id);
  if (vaquita.status !== 'selecting') throw new HttpError(409, 'La cuenta ya se cerró.');
  const participant = await getParticipant(id, participantId);
  if (participant.locked_at) throw new HttpError(409, 'Ya congelaste tu parte: ya no puedes cambiar tus platillos.');
  if (typeof itemId !== 'string') throw new HttpError(400, 'Falta el platillo.');

  const { data: item } = await db().from('items').select('id').eq('id', itemId).eq('vaquita_id', id).maybeSingle();
  if (!item) throw new HttpError(404, 'Ese platillo no está en la cuenta.');

  const w = Number(weight ?? 1);
  if (!Number.isFinite(w) || w < 0 || w > 20) throw new HttpError(400, 'Cantidad inválida.');

  if (w === 0) {
    const { error } = await db().from('claims').delete().eq('participant_id', participant.id).eq('item_id', itemId);
    if (error) throw error;
  } else {
    const { error } = await db().from('claims').upsert(
      { participant_id: participant.id, item_id: itemId, vaquita_id: id, weight: w },
      { onConflict: 'participant_id,item_id' },
    );
    if (error) throw error;
  }
  return json({ ok: true });
});
