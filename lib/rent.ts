import 'server-only';
import { db } from './supabase-server';
import { HttpError } from './http';
import { shortId } from './ids';
import { createCodiCharge } from './charges';
import { PeyError } from './pey';
import { monthLabel, nextPeriod, periodOf } from './rent-dates';

// Renta que se cobra sola: cada mes se crea la vaquita del mes con los mismos roomies y montos,
// y a quien aceptó el cobro automático le llega el Mensaje de Cobro CoDi (push) a su app del banco.

const RENT_PUSH_EXPIRATION = 24 * 60 * 60; // el push mensual dura un día para que alcance a aprobarlo

export interface RentSchedule {
  id: string;
  source_vaquita_id: string;
  day_of_month: number;
  active: boolean;
  last_period: string | null;
}

export interface RentMember {
  schedule_id: string;
  name: string;
  is_organizer: boolean;
  amount_cents: number;
  phone: string | null;
  auto_consent_at: string | null;
  position: number;
}

/** Al crear una renta con "cobrar cada mes": guarda el calendario y a los roomies con su monto. */
export async function createRentSchedule(
  vaquitaId: string,
  dayOfMonth: number,
  people: Array<{ name: string; isOrganizer: boolean; amountCents: number }>,
): Promise<string> {
  const day = Math.min(28, Math.max(1, Math.floor(dayOfMonth)));
  const period = periodOf();
  const { data: sched, error } = await db().from('rent_schedules')
    .insert({ source_vaquita_id: vaquitaId, day_of_month: day, last_period: period }).select('id').single();
  if (error) throw error;
  const { error: e2 } = await db().from('rent_members').insert(people.map((p, position) => ({
    schedule_id: sched.id, name: p.name, is_organizer: p.isOrganizer, amount_cents: p.amountCents, position,
  })));
  if (e2) throw e2;
  const { error: e3 } = await db().from('vaquitas').update({ series_id: sched.id, period }).eq('id', vaquitaId);
  if (e3) throw e3;
  return sched.id as string;
}

/** El roomie aceptó: "cóbrame automático cada mes a este número". */
export async function saveAutoConsent(scheduleId: string, name: string, phone: string) {
  const { error } = await db().from('rent_members')
    .update({ phone, auto_consent_at: new Date().toISOString() })
    .eq('schedule_id', scheduleId).eq('name', name).eq('is_organizer', false);
  if (error) throw error;
}

export async function revokeAutoConsent(scheduleId: string, name: string) {
  const { error } = await db().from('rent_members')
    .update({ phone: null, auto_consent_at: null }).eq('schedule_id', scheduleId).eq('name', name);
  if (error) throw error;
}

export async function getSchedule(scheduleId: string): Promise<RentSchedule> {
  const { data, error } = await db().from('rent_schedules').select('*').eq('id', scheduleId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'Esta renta no tiene cobro automático.');
  return data as RentSchedule;
}

export async function getMembers(scheduleId: string): Promise<RentMember[]> {
  const { data, error } = await db().from('rent_members').select('*').eq('schedule_id', scheduleId).order('position');
  if (error) throw error;
  return (data ?? []) as RentMember[];
}

export interface PeriodResult {
  vaquitaId: string | null;
  period: string;
  skipped?: 'already_charged' | 'paused';
  sent: string[];        // nombres a los que se les mandó el push CoDi
  failed: string[];      // push rechazado (p. ej. número sin CoDi): pagarán con la liga
  withoutAuto: string[]; // no aceptaron cobro automático: pagarán con la liga
}

/**
 * Crea la vaquita del mes y manda los cobros CoDi automáticos.
 * Idempotente por periodo: el UPDATE condicional de last_period "aparta" el mes, así dos corridas
 * simultáneas del cron nunca cobran dos veces (además hay un índice único series_id + period).
 */
export async function runRentPeriod(scheduleId: string, period: string, opts: { force?: boolean } = {}): Promise<PeriodResult> {
  const sched = await getSchedule(scheduleId);
  const empty = { vaquitaId: null, period, sent: [], failed: [], withoutAuto: [] };
  if (!sched.active && !opts.force) return { ...empty, skipped: 'paused' };

  const { data: claimed, error: claimErr } = await db().from('rent_schedules')
    .update({ last_period: period }).eq('id', scheduleId)
    .or(sched.last_period ? `last_period.is.null,last_period.lt.${period}` : 'last_period.is.null')
    .select('id');
  if (claimErr) throw claimErr;
  if (!claimed || claimed.length === 0) return { ...empty, skipped: 'already_charged' };

  let newId: string | null = null;
  try {
    const [{ data: source, error: e1 }, { data: secrets, error: e2 }, members] = await Promise.all([
      db().from('vaquitas').select('*').eq('id', sched.source_vaquita_id).single(),
      db().from('vaquita_secrets').select('*').eq('vaquita_id', sched.source_vaquita_id).single(),
      getMembers(scheduleId),
    ]);
    if (e1 || e2) throw e1 ?? e2;

    newId = shortId();
    const now = new Date().toISOString();
    const title = `Renta de ${monthLabel(period)}`;
    const total = members.reduce((a, m) => a + m.amount_cents, 0);
    const { error: e3 } = await db().from('vaquitas').insert({
      id: newId, kind: 'renta', title, organizer_name: source.organizer_name, status: 'collecting',
      total_cents: total, closed_at: now, series_id: scheduleId, period, organizer_pays: source.organizer_pays ?? 'before',
    });
    if (e3) throw e3;
    // Mismo token de organizador y misma cuenta para recibir que la renta original.
    const { error: e4 } = await db().from('vaquita_secrets').insert({
      vaquita_id: newId, admin_token: secrets.admin_token, bank_account_id: secrets.bank_account_id, clabe_last4: secrets.clabe_last4,
      host_id: secrets.host_id ?? null,
    });
    if (e4) throw e4;
    const { data: participants, error: e5 } = await db().from('participants').insert(members.map((m) => {
      const paid = m.is_organizer || m.amount_cents === 0;
      return { vaquita_id: newId, name: m.name, is_organizer: m.is_organizer, amount_cents: m.amount_cents, status: paid ? 'paid' : 'pending', paid_at: paid ? now : null };
    })).select('id, name, is_organizer, amount_cents');
    if (e5) throw e5;

    const result: PeriodResult = { vaquitaId: newId, period, sent: [], failed: [], withoutAuto: [] };
    for (const m of members) {
      if (m.is_organizer || m.amount_cents === 0) continue;
      const p = (participants ?? []).find((x) => x.name === m.name);
      if (!p) continue;
      if (!m.phone || !m.auto_consent_at) { result.withoutAuto.push(m.name); continue; }
      const charge = (expirationSec?: number) => createCodiCharge({
        vaquitaId: newId!, vaquitaTitle: title, participantId: p.id, amountCents: m.amount_cents,
        method: 'pn', phone: m.phone!, expirationSec,
      });
      try {
        try {
          await charge(RENT_PUSH_EXPIRATION);
        } catch (e) {
          // Si pey no acepta una vigencia tan larga, reintentamos con la vigencia normal.
          if (e instanceof PeyError && (e.type === 'INVALID_PARAMETER' || e.type === 'INVALID_EXPIRATION')) await charge();
          else throw e;
        }
        result.sent.push(m.name);
      } catch (e) {
        // Un roomie sin CoDi no detiene a los demás: él paga con la liga o QR.
        console.error('renta: no se pudo mandar el cobro', { name: m.name, type: e instanceof PeyError ? e.type : String(e) });
        await db().from('participants').update({ status: 'pending' }).eq('id', p.id);
        result.failed.push(m.name);
      }
    }
    return result;
  } catch (e) {
    // Liberamos el mes para poder reintentar.
    if (newId) await db().from('vaquitas').delete().eq('id', newId);
    await db().from('rent_schedules').update({ last_period: sched.last_period }).eq('id', scheduleId).eq('last_period', period);
    throw e;
  }
}

/** Para el botón "Cobrar el siguiente mes ahora" (y para el demo): el mes después del último cobrado. */
export function periodAfter(lastPeriod: string | null): string {
  return lastPeriod ? nextPeriod(lastPeriod) : periodOf();
}
