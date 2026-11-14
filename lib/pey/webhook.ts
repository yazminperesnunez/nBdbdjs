// Adaptado de pey-skill-codi (MIT, Dante Robles) — https://github.com/danterobles/pey-skill-codi
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PeyWebhookEvent } from './types';

export class InvalidWebhookError extends Error {}

export interface WebhookHeaders {
  id: string | null | undefined;          // webhook-id
  timestamp: string | null | undefined;   // webhook-timestamp
  signature: string | null | undefined;   // webhook-signature
}

// Verificación Standard Webhooks sin dependencias. `rawBody` son los bytes EXACTOS recibidos.
export function verifyPeyWebhook(
  rawBody: string | Buffer,
  headers: WebhookHeaders,
  secret: string,
  toleranceSeconds = 300,
): PeyWebhookEvent {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) throw new InvalidWebhookError('Missing webhook headers');
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds) {
    throw new InvalidWebhookError('Timestamp outside tolerance');
  }

  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  if (key.length === 0) throw new InvalidWebhookError('Secret is not valid base64');

  const payload = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest();

  const valid = signature.trim().split(' ').some((part) => {
    const [version, sig] = part.split(',', 2);
    if (version !== 'v1' || !sig) return false;
    const given = Buffer.from(sig, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!valid) throw new InvalidWebhookError('Invalid signature');

  return JSON.parse(payload) as PeyWebhookEvent;
}

// Lee los tres headers de un objeto Headers (fetch/Next.js) o de un record (Express/Nest).
export function readWebhookHeaders(h: Headers | Record<string, string | string[] | undefined>): WebhookHeaders {
  const get = (name: string) => {
    if (typeof (h as Headers).get === 'function') return (h as Headers).get(name);
    const v = (h as Record<string, string | string[] | undefined>)[name];
    return Array.isArray(v) ? v[0] : v;
  };
  return { id: get('webhook-id'), timestamp: get('webhook-timestamp'), signature: get('webhook-signature') };
}
