import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { getVaquita } from '@/lib/vaquitas';
import { newParticipantToken } from '@/lib/participant-auth';
import { HOUR, clientIpHash, enforce } from '@/lib/rate-limit';
import { assertSafeText } from '@/lib/abuse';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Un amigo se une a la vaquita con su nombre (solo mientras se eligen platillos). Recibe su token secreto. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { name } = await readJson<{ name?: string }>(req);
  const clean = (name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) throw new HttpError(400, 'Escribe tu nombre.');
  assertSafeText(clean, 'Tu nombre');
  await enforce([{ key: `join:ip:${clientIpHash(req)}`, max: 30, windowSec: HOUR }]);

  const vaquita = await getVaquita(id);
  if (vaquita.status !== 'selecting') throw new HttpError(409, 'Esta cuenta ya se cerró. Pide al organizador que te agregue.');

  const { count } = await db().from('participants').select('id', { count: 'exact', head: true }).eq('vaquita_id', id);
  if ((count ?? 0) >= 30) throw new HttpError(400, 'Este cobro ya está lleno (máximo 30 personas).');

  const { token, hash } = newParticipantToken();
  const { data, error } = await db().from('participants').insert({ vaquita_id: id, name: clean, secret_hash: hash }).select('id').single();
  if (error) throw error;
  return json({ participantId: data.id, participantToken: token });
});
