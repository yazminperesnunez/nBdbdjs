import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './supabase-server';
import { HttpError } from './http';
import { getSecrets, isUuid, isVaquitaId } from './vaquitas';
import type { Participant } from './types';

/** Token secreto de cada participante: el id ya NO funciona como contraseña. Se guarda solo su sha256. */
export function newParticipantToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString('base64url');
  return { token, hash: hashParticipantToken(token) };
}
export const hashParticipantToken = (t: string) => createHash('sha256').update(`p:${t}`).digest('base64url');

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** ¿El header x-admin-token es el de esta vaquita? */
export async function isAdminRequest(req: Request, vaquitaId: string): Promise<boolean> {
  const token = req.headers.get('x-admin-token');
  if (!token) return false;
  try {
    const secrets = await getSecrets(vaquitaId);
    return safeEq(token, secrets.admin_token);
  } catch { return false; }
}

export async function requireAdmin(req: Request, vaquitaId: string) {
  if (!(await isAdminRequest(req, vaquitaId))) throw new HttpError(403, 'Solo quien organiza puede hacer esto.');
  return getSecrets(vaquitaId);
}

/**
 * Comprueba que quien llama ES ese participante: header x-participant-token que coincide con su secret_hash.
 * Con allowAdmin, quien organiza (x-admin-token) también puede actuar por él (p. ej. ver un comprobante).
 */
export async function requireParticipant(req: Request, vaquitaId: string, participantId: unknown, opts: { allowAdmin?: boolean } = {}): Promise<Participant> {
  if (typeof participantId !== 'string' || !participantId) throw new HttpError(400, 'Falta participantId.');
  if (!isUuid(participantId) || !isVaquitaId(vaquitaId)) throw new HttpError(404, 'No encontramos a esa persona en la vaquita.');
  const { data, error } = await db().from('participants').select('*').eq('id', participantId).eq('vaquita_id', vaquitaId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'No encontramos a esa persona en la vaquita.');
  const p = data as Participant & { secret_hash: string | null };
  const token = req.headers.get('x-participant-token') ?? '';
  if (token && p.secret_hash && safeEq(hashParticipantToken(token), p.secret_hash)) return p;
  if (opts.allowAdmin && (await isAdminRequest(req, vaquitaId))) return p;
  throw new HttpError(401, 'Este celular no está registrado como esa persona. Vuelve a tocar tu nombre.');
}

/**
 * "Soy yo": un participante creado por el organizador (renta, mes nuevo) se reclama UNA vez desde un celular.
 * Atómico: si dos celulares tocan el mismo nombre a la vez, solo uno gana. Quien organiza puede reasignarlo.
 */
export async function claimParticipant(req: Request, vaquitaId: string, participantId: string): Promise<string> {
  if (!isUuid(participantId) || !isVaquitaId(vaquitaId)) throw new HttpError(404, 'No encontramos a esa persona.');
  const { token, hash } = newParticipantToken();
  const admin = await isAdminRequest(req, vaquitaId);
  let q = db().from('participants').update({ secret_hash: hash }).eq('id', participantId).eq('vaquita_id', vaquitaId);
  if (!admin) q = q.is('secret_hash', null);
  const { data, error } = await q.select('id');
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new HttpError(409, 'Esa persona ya entró desde otro celular. Si eres tú, pide a quien organiza que te dé acceso de nuevo.');
  }
  return token;
}
