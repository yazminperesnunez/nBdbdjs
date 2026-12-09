import 'server-only';
import { createHmac } from 'node:crypto';
import { db } from './supabase-server';
import { env } from './env';
import { HttpError } from './http';
import { pey } from './pey';
import { clabeLast4, isValidClabe } from './clabe';
import { shortId } from './ids';
import {
  DUMMY_PIN_HASH, LOCK_MINUTES, MAX_FAILED_LOGINS, SESSION_DAYS, clearSessionCookie, hashPin, hashToken, isValidPhone, isValidPin,
  newSessionToken, readCookie, sessionCookie, verifyPin,
  DISABLED_PIN, hashPassword, isValidUsername, normalizeUsername, passwordProblem, verifyPassword,
} from './host-auth';
import { DAY, HOUR, MIN, clientIpHash, enforce } from './rate-limit';
import { assertSafeText } from './abuse';
import { emailTemplates, isValidEmail, sendEmail } from './email';

// Anfitrión = quien organiza cobros y recibe el dinero. Se registra una vez con su celular y un PIN,
// y su CLABE queda guardada (registrada en pey) para todas sus cobros.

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
  pending_bank_account_id: string | null;
  pending_clabe_last4: string | null;
  pending_account_holder: string | null;
  pending_since: string | null;
  phone_verified_at: string | null;
  email: string | null;
  codi_notified_at: string | null;
  username: string | null;
  password_hash: string | null;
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
  pendingClabe: { last4: string | null; appliesAt: string } | null; // cambio de CLABE en espera de 24 h
  phoneVerified: boolean;    // aprobó el cobro CoDi de $0.01 a su número
  email: string | null;      // correo de avisos (solo lo ve el propio anfitrión)
  username: string | null;   // restaurantes: entran con usuario y contraseña
  usesPassword: boolean;     // true: las confirmaciones piden contraseña (no PIN)
}

const secure = () => env.appUrl.startsWith('https://');

export function toPublic(h: Host): PublicHost {
  return {
    id: h.id, name: h.name, phoneLast4: h.phone.slice(-4), clabeLast4: h.clabe_last4, accountHolder: h.account_holder,
    codiStatus: h.codi_status, canReceive: Boolean(h.bank_account_id) || (h.is_owner && Boolean(env.peyDefaultBankAccountId)),
    kind: h.kind ?? 'person', slug: h.slug ?? null, tablesCount: h.tables_count ?? 0,
    pendingClabe: h.pending_bank_account_id && h.pending_since
      ? { last4: h.pending_clabe_last4, appliesAt: new Date(new Date(h.pending_since).getTime() + CLABE_CHANGE_DELAY_MS).toISOString() }
      : null,
    phoneVerified: Boolean(h.phone_verified_at),
    email: h.email ?? null,
    username: h.username ?? null,
    usesPassword: Boolean(h.password_hash),
  };
}

/** Anfitrión de la sesión actual (cookie httpOnly, sesión vigente) o null. */
export async function currentHost(req: Request): Promise<Host | null> {
  const token = readCookie(req.headers.get('cookie'));
  if (!token) return null;
  const { data: session } = await db().from('host_sessions').select('host_id, expires_at')
    .eq('token_hash', hashToken(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (!session) return null;
  const { data: host } = await db().from('hosts').select('*').eq('id', session.host_id).maybeSingle();
  return host ? applyPendingClabe(host as Host) : null;
}

export async function requireHost(req: Request): Promise<Host> {
  const host = await currentHost(req);
  if (!host) throw new HttpError(401, 'Entra a tu cuenta de anfitrión.');
  return host;
}

async function startSession(hostId: string): Promise<string> {
  const token = newSessionToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  const { error } = await db().from('host_sessions').insert({ token_hash: hashToken(token), host_id: hostId, expires_at: expires });
  if (error) throw error;
  // Limpieza: sesiones vencidas de este anfitrión
  await db().from('host_sessions').delete().eq('host_id', hostId).lt('expires_at', new Date().toISOString());
  return sessionCookie(token, secure());
}

async function logEvent(hostId: string, kind: string, detail?: string) {
  await db().from('host_events').insert({ host_id: hostId, kind, detail: detail ?? null });
}

/** Cierra todas las sesiones del anfitrión (opcionalmente menos la actual). */
export async function closeSessions(hostId: string, exceptReq?: Request) {
  const keep = exceptReq ? readCookie(exceptReq.headers.get('cookie')) : null;
  let q = db().from('host_sessions').delete().eq('host_id', hostId);
  if (keep) q = q.neq('token_hash', hashToken(keep));
  const { error } = await q;
  if (error) throw error;
}

/** "Tacos El Güero" → "tacos-el-guero-x7k2" (para el QR fijo de las mesas). */
export function slugify(name: string, suffix: string): string {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  return `${base || 'restaurante'}-${suffix}`;
}

/** RFC: 12 caracteres = persona moral, 13 = persona física. */
export const isValidRfc = (rfc: string) => /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc);

export async function registerHost(req: Request, input: { name: string; phone: string; pin: string; kind?: 'person' | 'restaurant'; taxId?: string; email?: string; username?: string; password?: string }): Promise<{ host: Host; cookie: string }> {
  // Límite por IP: nadie llena la base de cuentas falsas.
  const ip = clientIpHash(req);
  await enforce([{ key: `register:ip:${ip}`, max: 5, windowSec: HOUR }, { key: `register:ip-day:${ip}`, max: 15, windowSec: DAY }]);

  const kind = input.kind === 'restaurant' ? 'restaurant' : 'person';
  const taxId = (input.taxId ?? '').trim().toUpperCase();
  if (taxId && !isValidRfc(taxId)) throw new HttpError(400, 'El RFC no es válido (12 o 13 caracteres).');
  const name = input.name.trim().slice(0, kind === 'restaurant' ? 60 : 40);
  const phone = input.phone.replace(/\D/g, '').slice(-10);
  if (!name) throw new HttpError(400, 'Escribe tu nombre.');
  assertSafeText(name, kind === 'restaurant' ? 'El nombre del restaurante' : 'Tu nombre');
  if (!isValidPhone(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');
  // Restaurante: usuario + contraseña fuerte. Persona: PIN de 6 dígitos.
  const username = kind === 'restaurant' ? normalizeUsername(input.username ?? '') : '';
  let secretHash: { pin_hash: string; password_hash: string | null; username: string | null };
  if (kind === 'restaurant') {
    if (!isValidUsername(username)) throw new HttpError(400, 'El usuario debe tener de 4 a 60 letras o números (puede ser tu correo), sin espacios.');
    const problem = passwordProblem(input.password ?? '', username, name);
    if (problem) throw new HttpError(400, problem);
    secretHash = { pin_hash: DISABLED_PIN, password_hash: hashPassword(input.password ?? ''), username };
  } else {
    if (!isValidPin(input.pin)) throw new HttpError(400, 'Elige un PIN de 6 dígitos que no sea fácil de adivinar (nada de 123456 o 111111).');
    secretHash = { pin_hash: hashPin(input.pin), password_hash: null, username: null };
  }
  const email = (input.email ?? '').trim().toLowerCase();
  if (email && !isValidEmail(email)) throw new HttpError(400, 'Ese correo no parece válido.');

  const { data, error } = await db().from('hosts').insert({
    name, phone, ...secretHash, kind, tax_id: taxId || null, email: email || null,
    slug: kind === 'restaurant' ? slugify(name, shortId(4)) : null,
    tables_count: kind === 'restaurant' ? 10 : 0,
  }).select('*').single();
  if (error) {
    // Mensaje genérico: no confirmamos si un celular ya está registrado.
    if (String(error.code) === '23505') {
      if (String(error.message ?? '').includes('username')) throw new HttpError(400, 'Ese usuario ya está ocupado. Elige otro.');
      throw new HttpError(400, 'No pudimos crear la cuenta con esos datos. Si ya tienes una, entra con tus datos.');
    }
    throw error;
  }
  return { host: data as Host, cookie: await startSession(data.id) };
}

const WRONG_LOGIN = 'Celular o PIN incorrectos.';

export async function loginHost(req: Request, input: { phone: string; pin: string }): Promise<{ host: Host; cookie: string }> {
  const phone = input.phone.replace(/\D/g, '').slice(-10);
  // Límite atómico por IP y por celular ANTES de buscar la cuenta: igual para celulares que existen y que no.
  const ip = clientIpHash(req);
  await enforce([
    { key: `login:ip:${ip}`, max: 20, windowSec: 15 * MIN },
    { key: `login:phone:${phone}`, max: MAX_FAILED_LOGINS + 3, windowSec: LOCK_MINUTES * MIN },
  ], `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);

  const { data } = await db().from('hosts').select('*').eq('phone', phone).maybeSingle();
  const host = data as Host | null;
  // Siempre se calcula un scrypt (aunque el celular no exista) para no revelar cuentas por el tiempo de respuesta.
  const pinOk = verifyPin(String(input.pin ?? ''), host?.pin_hash ?? DUMMY_PIN_HASH);
  if (!host) throw new HttpError(401, WRONG_LOGIN);
  if (host.locked_until && new Date(host.locked_until) > new Date()) {
    throw new HttpError(429, `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);
  }
  if (!pinOk) {
    await db().rpc('register_failed_login', { p_host: host.id, p_max: MAX_FAILED_LOGINS, p_lock_minutes: LOCK_MINUTES });
    throw new HttpError(401, WRONG_LOGIN);
  }
  await db().from('hosts').update({ failed_logins: 0, locked_until: null }).eq('id', host.id);
  return { host: await applyPendingClabe(host), cookie: await startSession(host.id) };
}

const WRONG_USER_LOGIN = 'Usuario o contraseña incorrectos.';

/** Restaurantes: entrar con usuario y contraseña. Mismos frenos que el PIN (por IP, por usuario y bloqueo de la cuenta). */
export async function loginHostWithPassword(req: Request, input: { username: string; password: string }): Promise<{ host: Host; cookie: string }> {
  const username = normalizeUsername(input.username ?? '').slice(0, 60);
  const ip = clientIpHash(req);
  await enforce([
    { key: `login:ip:${ip}`, max: 20, windowSec: 15 * MIN },
    { key: `login:user:${username}`, max: MAX_FAILED_LOGINS + 3, windowSec: LOCK_MINUTES * MIN },
  ], `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);

  const { data } = isValidUsername(username)
    ? await db().from('hosts').select('*').eq('username', username).maybeSingle()
    : { data: null };
  const host = data as Host | null;
  // Siempre se calcula el scrypt (aunque el usuario no exista) para no revelar cuentas por el tiempo de respuesta.
  const ok = verifyPassword(String(input.password ?? '').slice(0, 128), host?.password_hash);
  if (!host || !host.password_hash) throw new HttpError(401, WRONG_USER_LOGIN);
  if (host.locked_until && new Date(host.locked_until) > new Date()) {
    throw new HttpError(429, `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);
  }
  if (!ok) {
    await db().rpc('register_failed_login', { p_host: host.id, p_max: MAX_FAILED_LOGINS, p_lock_minutes: LOCK_MINUTES });
    throw new HttpError(401, WRONG_USER_LOGIN);
  }
  await db().from('hosts').update({ failed_logins: 0, locked_until: null }).eq('id', host.id);
  return { host: await applyPendingClabe(host), cookie: await startSession(host.id) };
}

/**
 * Restaurante que entraba con celular + PIN: crea su usuario y contraseña (pide el PIN actual).
 * Desde ese momento el PIN deja de servir y se cierran las demás sesiones.
 */
export async function setHostCredentials(req: Request, host: Host, input: { username: string; password: string; pin: string }): Promise<Host> {
  if (host.kind !== 'restaurant') throw new HttpError(400, 'El usuario y contraseña son para restaurantes.');
  await confirmPin(req, host, input.pin);
  const username = normalizeUsername(input.username ?? '');
  if (!isValidUsername(username)) throw new HttpError(400, 'El usuario debe tener de 4 a 60 letras o números (puede ser tu correo), sin espacios.');
  const problem = passwordProblem(input.password ?? '', username, host.name);
  if (problem) throw new HttpError(400, problem);
  const { data, error } = await db().from('hosts')
    .update({ username, password_hash: hashPassword(input.password), pin_hash: DISABLED_PIN }).eq('id', host.id).select('*').single();
  if (error) {
    if (String(error.code) === '23505') throw new HttpError(400, 'Ese usuario ya está ocupado. Elige otro.');
    throw error;
  }
  await closeSessions(host.id, req);
  await logEvent(host.id, 'credentials_set', username);
  const t = emailTemplates.pinChanged(host.name);
  await sendEmail(host.email, t.subject, t.title, t.body, { label: 'Abrir mi cuenta', url: `${env.appUrl}/anfitrion` });
  return data as Host;
}

/** Pide el PIN otra vez antes de una acción sensible (cambiar CLABE o PIN). Con límite propio. */
async function confirmPin(req: Request, host: Host, pin: unknown) {
  await enforce([{ key: `confirm-pin:${host.id}`, max: 5, windowSec: LOCK_MINUTES * MIN }, { key: `confirm-pin:ip:${clientIpHash(req)}`, max: 15, windowSec: LOCK_MINUTES * MIN }],
    `Demasiados intentos. Espera ${LOCK_MINUTES} minutos e intenta de nuevo.`);
  // Restaurantes con contraseña: se confirma con la contraseña; los demás, con su PIN.
  const ok = host.password_hash ? verifyPassword(String(pin ?? '').slice(0, 128), host.password_hash) : verifyPin(String(pin ?? ''), host.pin_hash);
  if (!ok) {
    await db().rpc('register_failed_login', { p_host: host.id, p_max: MAX_FAILED_LOGINS, p_lock_minutes: LOCK_MINUTES });
    throw new HttpError(401, host.password_hash ? 'Contraseña incorrecta.' : 'PIN incorrecto.');
  }
}

export async function changePin(req: Request, host: Host, input: { currentPin: string; newPin: string }) {
  await confirmPin(req, host, input.currentPin);
  let update: Record<string, string>;
  if (host.password_hash) {
    const problem = passwordProblem(input.newPin ?? '', host.username ?? '', host.name);
    if (problem) throw new HttpError(400, problem);
    update = { password_hash: hashPassword(input.newPin) };
  } else {
    if (!isValidPin(input.newPin)) throw new HttpError(400, 'Elige un PIN de 6 dígitos que no sea fácil de adivinar.');
    update = { pin_hash: hashPin(input.newPin) };
  }
  const { error } = await db().from('hosts').update(update).eq('id', host.id);
  if (error) throw error;
  await closeSessions(host.id, req); // cierra los demás celulares
  await logEvent(host.id, 'pin_changed');
  const t = emailTemplates.pinChanged(host.name);
  await sendEmail(host.email, t.subject, t.title, t.body, { label: 'Abrir mi cuenta', url: `${env.appUrl}/anfitrion` });
}

export async function logoutHost(req: Request): Promise<string> {
  const token = readCookie(req.headers.get('cookie'));
  if (token) await db().from('host_sessions').delete().eq('token_hash', hashToken(token));
  return clearSessionCookie(secure());
}

/** HMAC de la CLABE para reconocerla sin guardarla en claro. */
const clabeHash = (clabe: string) => createHmac('sha256', `clabe:${env.peyApiKey}`).update(clabe).digest('base64url');

/**
 * Registra la CLABE en pey solo si nunca se había registrado. Si ya existe (otra cuenta o un intento anterior),
 * reutiliza la misma: no se duplica en pey ni vuelve a esperar días la validación de Banxico.
 */
async function registerOnce(clabe: string, holder: string, entity: 'BUSINESS' | 'PERSON', hostId: string): Promise<{ id: string; codiStatus: string }> {
  const hash = clabeHash(clabe);
  const { data: known } = await db().from('bank_accounts').select('pey_id').eq('clabe_hash', hash).maybeSingle();
  if (known) {
    try {
      const a = await pey().getBankAccount(known.pey_id);
      if (a.codiStatus !== 'ERROR') return { id: known.pey_id, codiStatus: a.codiStatus };
    } catch { /* ya no existe en pey: se registra de nuevo */ }
  }
  const account = await pey().registerBankAccount({ alias: `anfitrion-${hostId}`, name: holder, clabe, entity });
  await db().from('bank_accounts').upsert({ clabe_hash: hash, pey_id: account.id, clabe_last4: clabe.slice(-4), holder });
  return account;
}

export const CLABE_CHANGE_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * Registra la CLABE del anfitrión en pey (pide el PIN otra vez).
 * - Primera CLABE: queda activa al momento.
 * - Cambio de CLABE: queda EN ESPERA 24 h (los cobros siguen llegando a la CLABE anterior), se cierran
 *   las demás sesiones y se muestra un aviso en la cuenta para cancelarlo si no fue el dueño.
 */
export async function saveHostClabe(req: Request, host: Host, input: { clabe: string; holder: string; pin: string }): Promise<Host> {
  if (!host.phone_verified_at) throw new HttpError(403, 'Primero verifica tu celular con el cobro CoDi de $0.01. Así sabemos que la cuenta es tuya.');
  await confirmPin(req, host, input.pin);
  const clabe = input.clabe.replace(/\D/g, '');
  const holder = input.holder.trim().slice(0, 80);
  if (!isValidClabe(clabe)) throw new HttpError(400, 'La CLABE no es válida. Revisa los 18 dígitos.');
  if (!holder) throw new HttpError(400, 'Escribe el nombre del titular de la cuenta.');
  // Restaurante con RFC de persona moral (12) → cuenta de empresa; si no, persona física.
  const business = host.kind === 'restaurant' && host.tax_id?.length === 12;
  // (El POST de pey no acepta RFC en la spec actual: solo se guarda en nuestra base.)
  const account = await registerOnce(clabe, holder, business ? 'BUSINESS' : 'PERSON', host.id);

  if (!host.bank_account_id) {
    const { data, error } = await db().from('hosts').update({
      bank_account_id: account.id, clabe_last4: clabeLast4(clabe), account_holder: holder, codi_status: account.codiStatus,
    }).eq('id', host.id).select('*').single();
    if (error) throw error;
    await logEvent(host.id, 'clabe_set', `···${clabeLast4(clabe)}`);
    return data as Host;
  }

  const { data, error } = await db().from('hosts').update({
    pending_bank_account_id: account.id, pending_clabe_last4: clabeLast4(clabe), pending_account_holder: holder,
    pending_since: new Date().toISOString(),
  }).eq('id', host.id).select('*').single();
  if (error) throw error;
  await closeSessions(host.id, req);
  await logEvent(host.id, 'clabe_change_requested', `···${host.clabe_last4} → ···${clabeLast4(clabe)}`);
  const t = emailTemplates.clabeChangeRequested(host.name, host.clabe_last4, clabeLast4(clabe));
  await sendEmail(host.email, t.subject, t.title, t.body, { label: 'Revisar mi cuenta', url: `${env.appUrl}/anfitrion` });
  return data as Host;
}

/** "No fui yo": cancela el cambio de CLABE en espera (pide PIN). */
export async function cancelPendingClabe(req: Request, host: Host, pin: string): Promise<Host> {
  await confirmPin(req, host, pin);
  const { data, error } = await db().from('hosts').update({
    pending_bank_account_id: null, pending_clabe_last4: null, pending_account_holder: null, pending_since: null,
  }).eq('id', host.id).select('*').single();
  if (error) throw error;
  await logEvent(host.id, 'clabe_change_cancelled');
  return data as Host;
}

/** Si ya pasaron 24 h desde que se pidió el cambio de CLABE, se aplica. */
export async function applyPendingClabe(host: Host): Promise<Host> {
  if (!host.pending_bank_account_id || !host.pending_since) return host;
  if (Date.now() - new Date(host.pending_since).getTime() < CLABE_CHANGE_DELAY_MS) return host;
  const { data, error } = await db().from('hosts').update({
    bank_account_id: host.pending_bank_account_id, clabe_last4: host.pending_clabe_last4, account_holder: host.pending_account_holder,
    codi_status: null, codi_notified_at: null, pending_bank_account_id: null, pending_clabe_last4: null, pending_account_holder: null, pending_since: null,
  }).eq('id', host.id).eq('pending_bank_account_id', host.pending_bank_account_id).select('*').maybeSingle();
  if (error) throw error;
  if (data) await logEvent(host.id, 'clabe_change_applied', `···${host.pending_clabe_last4}`);
  return (data as Host) ?? host;
}

/**
 * Banxico activó la CLABE del anfitrión: aviso UNA sola vez (en la app y por correo).
 * Atómico: el webhook y la consulta de la pantalla pueden llegar al mismo tiempo.
 */
export async function notifyCodiActive(hostId: string) {
  const { data } = await db().from('hosts').update({ codi_notified_at: new Date().toISOString() })
    .eq('id', hostId).is('codi_notified_at', null).select('id, name, email, clabe_last4');
  const h = data?.[0];
  if (!h) return;
  await logEvent(h.id, 'codi_active', h.clabe_last4 ? `···${h.clabe_last4}` : undefined);
  const t = emailTemplates.codiActive(h.name, h.clabe_last4);
  await sendEmail(h.email, t.subject, t.title, t.body, { label: 'Ver mi cuenta', url: `${env.appUrl}/anfitrion` });
}

/** Cambiar el correo de avisos (pide PIN; avisa al correo anterior para que nadie lo cambie a escondidas). */
export async function setHostEmail(req: Request, host: Host, input: { email: string; pin: string }): Promise<Host> {
  await confirmPin(req, host, input.pin);
  const email = input.email.trim().toLowerCase();
  if (email && !isValidEmail(email)) throw new HttpError(400, 'Ese correo no parece válido.');
  const { data, error } = await db().from('hosts').update({ email: email || null }).eq('id', host.id).select('*').single();
  if (error) throw error;
  await logEvent(host.id, 'email_changed', email ? email.replace(/^(.).*(@.*)$/, '$1···$2') : 'sin correo');
  if (host.email && host.email !== email) {
    const t = emailTemplates.emailChanged(host.name, email || 'ningún correo');
    await sendEmail(host.email, t.subject, t.title, t.body);
  }
  return data as Host;
}

/** Avisos recientes de la cuenta (últimos 7 días): cambios de CLABE, de PIN, cierres de sesión. */
export async function recentEvents(hostId: string) {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const { data } = await db().from('host_events').select('kind, detail, created_at').eq('host_id', hostId)
    .gte('created_at', since).order('created_at', { ascending: false }).limit(10);
  return data ?? [];
}

/** Actualiza el estado de activación (Banxico) consultando a pey. */
export async function refreshHostStatus(host: Host): Promise<Host> {
  if (!host.bank_account_id) return host;
  try {
    const account = await pey().getBankAccount(host.bank_account_id);
    if (account.codiStatus !== host.codi_status) {
      await db().from('hosts').update({ codi_status: account.codiStatus }).eq('id', host.id);
      if (account.codiStatus === 'ACTIVE') await notifyCodiActive(host.id);
      return { ...host, codi_status: account.codiStatus };
    }
  } catch (e) {
    console.warn('pey: no se pudo consultar la cuenta del anfitrión', String(e));
  }
  return host;
}

/**
 * ¿A qué cuenta cobra un cobro? Solo a la CLABE propia de quien organiza.
 * La cuenta por defecto (PEY_DEFAULT_BANK_ACCOUNT_ID) solo la usa el anfitrión marcado como dueño (is_owner).
 */
export async function receivingAccountFor(secrets: { bank_account_id: string | null; host_id?: string | null }): Promise<string | null> {
  if (secrets.bank_account_id) return secrets.bank_account_id; // CLABE registrada directo en ese cobro (versión anterior)
  if (!secrets.host_id) return null;
  const { data } = await db().from('hosts').select('*').eq('id', secrets.host_id).maybeSingle();
  if (!data) return null;
  const host = await applyPendingClabe(data as Host); // durante las 24 h de espera se sigue cobrando a la CLABE anterior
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
