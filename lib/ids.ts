import { randomBytes, randomInt } from 'node:crypto';

// Sin 0/O/1/l/I para que el código se pueda dictar.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function shortId(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export const adminToken = () => randomBytes(24).toString('base64url');

/** numRef de pey: string numérico de 1 a 7 dígitos. */
export const numRef = () => String(randomInt(1, 10_000_000));
