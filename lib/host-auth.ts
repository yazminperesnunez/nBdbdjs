// Credenciales del anfitrión: celular + PIN de 6 dígitos (hash scrypt) y sesión con token aleatorio
// guardado solo como hash. Sin dependencias: node:crypto.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const HOST_COOKIE = 'quackpay_host';
export const SESSION_DAYS = 30; // también vence del lado del servidor (host_sessions.expires_at)
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export const isValidPhone = (s: string) => /^[0-9]{10}$/.test(s);
export const isValidPin = (s: string) => /^[0-9]{6}$/.test(s) && !/^(\d)\1{5}$/.test(s) && !['123456', '654321', '012345'].includes(s);

/** Hash fijo para comparar aunque el celular no exista (mismo tiempo de respuesta: no revela cuentas). */
export const DUMMY_PIN_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [alg, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const got = scryptSync(pin, Buffer.from(saltB64, 'base64url'), expected.length, { N: 16384, r: 8, p: 1 });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export const newSessionToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

/** Lee la cookie de sesión del header Cookie. */
export function readCookie(header: string | null, name = HOST_COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${HOST_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

export const clearSessionCookie = (secure: boolean) => `${HOST_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
