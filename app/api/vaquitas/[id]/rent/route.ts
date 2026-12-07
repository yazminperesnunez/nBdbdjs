import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { getMembers, getSchedule, periodAfter, revokeAutoConsent, runRentPeriod } from '@/lib/rent';
import { monthLabel, nextChargeLabel } from '@/lib/rent-dates';
import { assertAdmin, getVaquita } from '@/lib/vaquitas';
import { requireParticipant } from '@/lib/participant-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Estado del cobro automático de una renta.
 *  - header x-admin-token          → vista del organizador: roomies, quién tiene cobro automático y los meses.
 *  - ?participantId + x-participant-token → vista del roomie: día de cobro y si tiene el cobro automático.
 *  - sin credenciales               → solo el día de cobro (para ofrecer "cóbrame automático").
 */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const url = new URL(req.url);
  const vaquita = await getVaquita(id);
  if (!vaquita.series_id) throw new HttpError(404, 'Esta renta no tiene cobro automático.');
  const sched = await getSchedule(vaquita.series_id);
  const members = await getMembers(sched.id);
  const base = {
    dayOfMonth: sched.day_of_month,
    active: sched.active,
    nextCharge: sched.active ? nextChargeLabel(sched.day_of_month, sched.last_period) : null,
  };

  const adminToken = req.headers.get('x-admin-token');
  if (adminToken) {
    await assertAdmin(id, adminToken);
    const { data: months, error } = await db().from('vaquitas').select('id, period, status, total_cents, title')
      .eq('series_id', sched.id).order('period', { ascending: false }).limit(24);
    if (error) throw error;
    return json({
      ...base,
      lastPeriod: sched.last_period,
      nextRunLabel: monthLabel(periodAfter(sched.last_period)),
      members: members.map((m) => ({ name: m.name, isOrganizer: m.is_organizer, amountCents: m.amount_cents, auto: Boolean(m.phone && m.auto_consent_at) })),
      months: months ?? [],
    });
  }

  const pid = url.searchParams.get('participantId');
  if (!pid || !req.headers.get('x-participant-token')) return json(base);
  const participant = await requireParticipant(req, id, pid);
  const me = members.find((m) => m.name === participant.name);
  return json({ ...base, myAuto: Boolean(me?.phone && me.auto_consent_at) });
});

interface RentAction {
  action: 'run_next' | 'pause' | 'resume' | 'optout';
  adminToken?: string;
  participantId?: string;
}

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await readJson<RentAction>(req);
  const vaquita = await getVaquita(id);
  if (!vaquita.series_id) throw new HttpError(404, 'Esta renta no tiene cobro automático.');
  const sched = await getSchedule(vaquita.series_id);

  if (body.action === 'optout') {
    // El roomie puede apagar su cobro automático cuando quiera.
    const participant = await requireParticipant(req, id, body.participantId);
    await revokeAutoConsent(sched.id, participant.name);
    return json({ ok: true });
  }

  await assertAdmin(id, body.adminToken);
  if (body.action === 'pause' || body.action === 'resume') {
    const { error } = await db().from('rent_schedules').update({ active: body.action === 'resume' }).eq('id', sched.id);
    if (error) throw error;
    return json({ ok: true, active: body.action === 'resume' });
  }
  if (body.action === 'run_next') {
    // "Cobrar el siguiente mes ahora": adelanta el cobro del próximo mes (también sirve para el demo).
    const result = await runRentPeriod(sched.id, periodAfter(sched.last_period), { force: true });
    if (result.skipped === 'already_charged') throw new HttpError(409, 'Ese mes ya se cobró.');
    return json(result);
  }
  throw new HttpError(400, 'Acción inválida.');
});
