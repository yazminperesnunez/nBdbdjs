import 'server-only';
import { db } from './supabase-server';
import { env } from './env';
import { HttpError } from './http';
import { numRef } from './ids';
import { pey } from './pey';
import { HOUR, enforce } from './rate-limit';
import { emailTemplates, sendEmail } from './email';
import type { Host } from './hosts';
import type { Transaction } from './pey/types';

/**
 * Verificación del celular con CoDi: mandamos un cobro push de $0.01 a ese número. Solo le llega a la app del banco
 * ligada a ese celular, así que si lo aprueba, el número es suyo (y además tiene CoDi activo, que es lo que necesita
 * para recibir). El centavo cae en la cuenta principal de la app (PEY_DEFAULT_BANK_ACCOUNT_ID).
 */
export const VERIFY_AMOUNT_CENTS = 1;
const VERIFY_EXPIRATION_SEC = 600;

export async function startPhoneVerification(host: Host): Promise<{ verificationId: string; demo: boolean; phoneLast4: string }> {
  if (host.phone_verified_at) throw new HttpError(409, 'Tu celular ya está verificado.');
  await enforce([
    { key: `verify:host:${host.id}`, max: 3, windowSec: HOUR },
    { key: `verify:phone:${host.phone}`, max: 3, windowSec: HOUR },
  ], 'Ya te mandamos varios cobros de verificación. Espera un rato e intenta de nuevo.');

  const { data: ver, error } = await db().from('phone_verifications').insert({ host_id: host.id, phone: host.phone }).select('id').single();
  if (error) throw error;

  if (env.demoMode) return { verificationId: ver.id, demo: true, phoneLast4: host.phone.slice(-4) };

  const bankAccountId = await platformAccount();
  if (!bankAccountId) throw new HttpError(503, 'La verificación con CoDi no está disponible en este momento.');
  const r = await pey().createPushNotification({
    amount: VERIFY_AMOUNT_CENTS / 100, phoneNumber: host.phone, concept: 'QuackPay verificar celular',
    numRef: numRef(), bankAccountId, expiration: VERIFY_EXPIRATION_SEC,
    metadata: { kind: 'phone_verify', verificationId: ver.id, hostId: host.id },
  });
  await db().from('phone_verifications').update({ pey_id: r.transactionId }).eq('id', ver.id);
  return { verificationId: ver.id, demo: false, phoneLast4: host.phone.slice(-4) };
}

/**
 * Cuenta que recibe los centavos de verificación: la CLABE activa de la dueña de la plataforma
 * (una cuenta real ante Banxico). La cuenta por defecto del entorno queda solo como respaldo.
 */
export async function platformAccount(): Promise<string | null> {
  const { data } = await db().from('hosts').select('bank_account_id').eq('is_owner', true)
    .eq('codi_status', 'ACTIVE').not('bank_account_id', 'is', null).limit(1).maybeSingle();
  return data?.bank_account_id ?? env.peyDefaultBankAccountId ?? null;
}

/** Marca verificado (idempotente) y avisa por correo. Devuelve true si este llamado fue el que verificó. */
async function confirm(verificationId: string, phone: string): Promise<boolean> {
  const { data, error } = await db().rpc('confirm_phone_verification', { p_id: verificationId, p_phone: phone });
  if (error) throw error;
  if (data !== true) return false;
  const { data: host } = await db().from('hosts').select('id, name, phone, email').eq('phone', phone).maybeSingle();
  if (host) {
    await db().from('host_events').insert({ host_id: host.id, kind: 'phone_verified', detail: `···${phone.slice(-4)}` });
    const t = emailTemplates.phoneVerified(host.name, phone.slice(-4));
    await sendEmail(host.email, t.subject, t.title, t.body, { label: 'Guardar mi CLABE', url: `${env.appUrl}/anfitrion` });
  }
  return true;
}

/** El webhook (o la consulta manual) trae una transacción PAID con metadata kind=phone_verify. */
export async function applyPhoneVerificationTx(tx: Transaction, meta: Record<string, string>): Promise<boolean> {
  if (tx.status !== 'PAID' || Math.round((tx.amount ?? 0) * 100) < VERIFY_AMOUNT_CENTS) return false;
  const { data: ver } = await db().from('phone_verifications').select('id, phone, pey_id').eq('id', meta.verificationId).maybeSingle();
  if (!ver || (ver.pey_id && ver.pey_id !== tx.id)) return false;
  return confirm(ver.id, ver.phone);
}

/** Respaldo del webhook: el anfitrión toca "Ya lo aprobé" y consultamos a pey. */
export async function checkPhoneVerification(host: Host): Promise<boolean> {
  if (host.phone_verified_at) return true;
  const { data: ver } = await db().from('phone_verifications').select('id, phone, pey_id, status')
    .eq('host_id', host.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!ver?.pey_id) return false;
  const tx = await pey().getTransaction(ver.pey_id);
  if (tx.status !== 'PAID') return false;
  await applyPhoneVerificationTx(tx, { verificationId: ver.id });
  return true;
}

/** Modo demo: simula que el banco aprobó el centavo. */
export async function simulatePhoneVerification(host: Host): Promise<boolean> {
  if (!env.demoMode) throw new HttpError(403, 'Solo en modo demo.');
  const { data: ver } = await db().from('phone_verifications').select('id, phone')
    .eq('host_id', host.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!ver) throw new HttpError(404, 'No hay verificación pendiente.');
  return confirm(ver.id, ver.phone);
}
