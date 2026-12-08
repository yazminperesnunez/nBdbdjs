import 'server-only';
import { createHash } from 'node:crypto';
import { db } from './supabase-server';
import { HttpError } from './http';

/** IP del cliente (Vercel pone la real primero en x-forwarded-for). Se guarda con hash, nunca en claro. */
export function clientIpHash(req: Request): string {
  const raw = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'desconocida';
  return createHash('sha256').update(`quackpay:${raw}`).digest('base64url').slice(0, 22);
}

export interface Rule { key: string; max: number; windowSec: number }

/**
 * Cuenta un intento en cada regla (de forma atómica en SQL) y corta con 429 si alguna se pasa.
 * Se cuentan todas las reglas aunque una ya se haya pasado, para que el atacante no "ahorre" intentos.
 */
export async function enforce(rules: Rule[], message = 'Demasiados intentos. Espera unos minutos e intenta de nuevo.') {
  let ok = true;
  for (const r of rules) {
    const { data, error } = await db().rpc('hit_rate_limit', { p_key: r.key, p_limit: r.max, p_window_seconds: r.windowSec });
    if (error) throw error;
    if (data === false) ok = false;
  }
  if (!ok) throw new HttpError(429, message);
}

export const MIN = 60;
export const HOUR = 3600;
export const DAY = 86400;
