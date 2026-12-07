import 'server-only';
import { db } from './supabase-server';
import { env } from './env';
import { HttpError } from './http';
import { pey } from './pey';
import { clabeLast4, isValidClabe } from './clabe';
import { shortId } from './ids';
import {
  LOCK_MINUTES, MAX_FAILED_LOGINS, clearSessionCookie, hashPin, hashToken, isValidPhone, isValidPin,
  newSessionToken, readCookie, sessionCookie, verifyPin,
} from './host-auth';

// Anfitrión = quien organiza vaquitas y recibe el dinero. Se registra una vez con su celular y un PIN,
// y su CLABE queda guardada (registrada en pey) para todas sus vaquitas.

export interface Host {
  id: string;
  name: string;
  phone: string;
  pin_hash: string;
  bank_account_id: string | null;
  clabe_last4: string | null;
  account_holder: string | null;
  codi_status: string | null;
  is_owner: boolean;
  kind: 'person' | 'restaurant';
  slug: string | null;
  tax_id: string | null;
  tables_count: number;
  failed_logins: number;
  locked_until: string | null;
}

export interface PublicHost {
  id: string;
  name: string;
  phoneLast4: string;
  clabeLast4: string | null;
  accountHolder: string | null;
  codiStatus: string | null; // PENDING | PROCESSING | ACTIVE | ERROR | null (sin CLABE)
  canReceive: boolean;       // tiene una cuenta con la que se puede cobrar
  kind: 'person' | 'restaurant';
  slug: string | null;
  tablesCount: number;
}

const secure = () => env.appUrl.startsWith('https://');

export function toPublic(h: Host): PublicHost {
  return {
    id: h.id, name: h.name, phoneLast4: h.phone.slice(-4), clabeLast4: h.clabe_last4, accountHolder: h.account_holder,
    codiStatus: h.codi_status, canReceive: Boolean(h.bank_account_id) || (h.is_owner && Boolean(env.peyDefaultBankAccountId)),
    kind: h.kind ?? 'person', slug: h.slug ?? null, tablesCount: h.tables_count ?? 0,
  };
}

/** Anfitrión de la sesión actual (cookie httpOnly) o null. */
export async function currentHost(req: Request): Promise<Host | null> {
  const token = readCookie(req.headers.get('cookie'));
  if (!token) return null;
  const { data: session } = await db().from('host_sessions').select('host_id').eq('token_hash', hashToken(token)).maybeSingle();
  if (!session) return null;
  const { data: host } = await db().from('hosts').select('*').eq('id', session.host_id).maybeSingle();
  return (host as Host) ?? null;
}

export async function requireHost(req: Request): Promise<Host> {
  const host = await currentHost(req);
  if (!host) throw new HttpError(401, 'Entra a tu cuenta de anfitrión.');
  return host;
}

async function startSession(hostId: string): Promise<string> {
  const token = newSessionToken();
  const { error } = await db().from('host_sessions').insert({ token_hash: hashToken(token), host_id: hostId });
  if (error) throw error;
  return sessionCookie(token, secure());
}

/** "Tacos El Güero" → "tacos-el-guero-x7k2" (para el QR fijo de las mesas). */
export function slugify(name: string, suffix: string): string {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  return `${base || 'restaurante'}-${suffix}`;
}

/** RFC: 12 caracteres = persona moral, 13 = persona física. */
export const isValidRfc = (rfc: string) => /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc);

export async function registerHost(input: { name: string; phone: string; pin: string; kind?: 'person' | 'restaurant'; taxId?: string }): Promise<{ host: Host; cookie: string }> {
  const kind = input.kind === 'restaurant' ? 'restaurant' : 'person';
  const taxId = (input.taxId ?? '').trim().toUpperCase();
  if (taxId && !isValidRfc(taxId)) throw new HttpError(400, 'El RFC no es válido (12 o 13 caracteres).');
  const name = input.name.trim().slice(0, kind === 'restaurant' ? 60 : 40);
  const phone = input.phone.replace(/\D/g, '').slice(-10);
  if (!name) throw new HttpError(400, 'Escribe tu nombre.');
  if (!isValidPhone(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');
  if (!isValidPin(input.pin)) throw new HttpError(400, 'Elige un PIN de 6 dígitos que no sea fácil de adivinar (nada de 123456 o 111111).');

  const { data, error } = await db().from('hosts').insert({
    name, phone, pin_hash: hashPin(input.pin), kind, tax_id: taxId || null,
    slug: kind === 'restaurant' ? slugify(name, shortId(4)) : null,
    tables_count: kind === 'restaurant' ? 10 : 0,
  }).select('*').single();
  if (error) {
    if (String(error.code) === '23505') throw new HttpError(409, 'Ese celular ya tiene cuenta. Entra con tu PIN.');
    throw error;
  }
  return { host: data as Host, cookie: await startSession(data.id) };
}

export async function loginHost(input: { phone: string; pin: string }): Promise<{ host: Host; cookie: string }> {
  const phone = input.phone.replace(/\D/g, '').slice(-10);
  const { data } = await db().from('hosts').select('*').eq('phone', phone).maybeSingle();
  const host = data as Host | null;
  const wrong = new HttpError(401, 'Celular o PIN incorrectos.');
  if (!host) throw wrong;
  if (host.locked_until && new Date(host.locked_until) > new Date()) {
    throw new HttpError(429, `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);
  }
  if (!verifyPin(input.pin, host.pin_hash)) {
    const failed = host.failed_logins + 1;
    await db().from('hosts').update({
      failed_logins: failed >= MAX_FAILED_LOGINS ? 0 : failed,
      locked_until: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
    }).eq('id', host.id);
    throw wrong;
  }
  await db().from('hosts').update({ failed_logins: 0, locked_until: null }).eq('id', host.id);
  return { host, cookie: await startSession(host.id) };
}

export async function logoutHost(req: Request): Promise<string> {
  const token = readCookie(req.headers.get('cookie'));
  if (token) await db().from('host_sessions').delete().eq('token_hash', hashToken(token));
  return clearSessionCookie(secure());
}

/** Registra (o cambia) la CLABE del anfitrión en pey. Queda guardada para todas sus vaquitas. */
export async function saveHostClabe(host: Host, input: { clabe: string; holder: string }): Promise<Host> {
  const clabe = input.clabe.replace(/\D/g, '');
  const holder = input.holder.trim().slice(0, 80);
  if (!isValidClabe(clabe)) throw new HttpError(400, 'La CLABE no es válida. Revisa los 18 dígitos.');
  if (!holder) throw new HttpError(400, 'Escribe el nombre del titular de la cuenta.');
  // Restaurante con RFC de persona moral (12) → cuenta de empresa; si no, persona física.
  const business = host.kind === 'restaurant' && host.tax_id?.length === 12;
  // (El POST de pey no acepta RFC en la spec actual: solo se guarda en nuestra base.)
  const account = await pey().registerBankAccount({ alias: `anfitrion-${host.id}`, name: holder, clabe, entity: business ? 'BUSINESS' : 'PERSON' });
  const { data, error } = await db().from('hosts').update({
    bank_account_id: account.id, clabe_last4: clabeLast4(clabe), account_holder: holder, codi_status: account.codiStatus,
  }).eq('id', host.id).select('*').single();
  if (error) throw error;
  return data as Host;
}

/** Actualiza el estado de activación (Banxico) consultando a pey. */
export async function refreshHostStatus(host: Host): Promise<Host> {
  if (!host.bank_account_id) return host;
  try {
    const account = await pey().getBankAccount(host.bank_account_id);
    if (account.codiStatus !== host.codi_status) {
      await db().from('hosts').update({ codi_status: account.codiStatus }).eq('id', host.id);
      return { ...host, codi_status: account.codiStatus };
    }
  } catch (e) {
    console.warn('pey: no se pudo consultar la cuenta del anfitrión', String(e));
  }
  return host;
}

/**
 * ¿A qué cuenta cobra una vaquita? Solo a la CLABE propia de quien organiza.
 * La cuenta por defecto (PEY_DEFAULT_BANK_ACCOUNT_ID) solo la usa el anfitrión marcado como dueño (is_owner).
 */
export async function receivingAccountFor(secrets: { bank_account_id: string | null; host_id?: string | null }): Promise<string | null> {
  if (secrets.bank_account_id) return secrets.bank_account_id; // CLABE registrada directo en esa vaquita (versión anterior)
  if (!secrets.host_id) return null;
  const { data: host } = await db().from('hosts').select('bank_account_id, is_owner').eq('id', secrets.host_id).maybeSingle();
  if (!host) return null;
  return host.bank_account_id ?? (host.is_owner ? env.peyDefaultBankAccountId ?? null : null);
}

/** Restaurante: cuántas mesas tiene (para imprimir sus QR fijos). */
export async function setTables(host: Host, count: number): Promise<Host> {
  if (host.kind !== 'restaurant') throw new HttpError(400, 'Solo los restaurantes tienen mesas.');
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 1 || n > 200) throw new HttpError(400, 'Escribe un número de mesas entre 1 y 200.');
  const { data, error } = await db().from('hosts').update({ tables_count: n }).eq('id', host.id).select('*').single();
  if (error) throw error;
  return data as Host;
}
