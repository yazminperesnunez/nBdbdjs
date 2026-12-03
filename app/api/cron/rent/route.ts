import { timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { runRentPeriod, type PeriodResult, type RentSchedule } from '@/lib/rent';
import { isDue, periodOf } from '@/lib/rent-dates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Cron diario (vercel.json): cobra las rentas a las que les toca hoy.
 * Vercel manda "Authorization: Bearer <CRON_SECRET>"; sin ese header no hace nada.
 */
export async function GET(req: Request): Promise<Response> {
  const secret = env.cronSecret;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret ?? ''}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) return new Response(null, { status: 401 });

  const { data, error } = await db().from('rent_schedules').select('*').eq('active', true);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const period = periodOf();
  const results: Array<PeriodResult | { scheduleId: string; error: string }> = [];
  for (const s of (data ?? []) as RentSchedule[]) {
    if (!isDue(s.day_of_month, s.last_period)) continue;
    try {
      results.push(await runRentPeriod(s.id, period));
    } catch (e) {
      console.error('cron renta', s.id, e);
      results.push({ scheduleId: s.id, error: String(e) });
    }
  }
  return Response.json({ period, ran: results.length, results });
}
