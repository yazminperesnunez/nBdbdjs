import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { getVaquita } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Un amigo se une a la vaquita con su nombre (solo mientras se eligen platillos). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { name } = await readJson<{ name?: string }>(req);
  const clean = (name ?? '').trim().slice(0, 40);
  if (!clean) throw new HttpError(400, 'Escribe tu nombre.');

  const vaquita = await getVaquita(id);
  if (vaquita.status !== 'selecting') throw new HttpError(409, 'Esta cuenta ya se cerró. Pide al organizador que te agregue.');

  const { count } = await db().from('participants').select('id', { count: 'exact', head: true }).eq('vaquita_id', id);
  if ((count ?? 0) >= 30) throw new HttpError(400, 'La vaquita ya está llena.');

  const { data, error } = await db().from('participants').insert({ vaquita_id: id, name: clean }).select().single();
  if (error) throw error;
  return json({ participantId: data.id });
});
