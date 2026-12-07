import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { requireHost, toPublic, type Host } from '@/lib/hosts';
import { assertAdmin } from '@/lib/vaquitas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** ¿A qué cuenta le llega el dinero de esta vaquita? (solo para quien organiza) */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const secrets = await assertAdmin(id, new URL(req.url).searchParams.get('adminToken'));
  const hostId = (secrets as { host_id?: string | null }).host_id ?? null;
  if (secrets.bank_account_id) return json({ linked: true, legacy: true, clabeLast4: secrets.clabe_last4, canReceive: true });
  if (!hostId) return json({ linked: false, canReceive: false });
  const { data: host } = await db().from('hosts').select('*').eq('id', hostId).maybeSingle();
  if (!host) return json({ linked: false, canReceive: false });
  const pub = toPublic(host as Host);
  return json({ linked: true, hostName: pub.name, clabeLast4: pub.clabeLast4, codiStatus: pub.codiStatus, canReceive: pub.canReceive, usesDefault: !host.bank_account_id && host.is_owner && Boolean(env.peyDefaultBankAccountId) });
});

/** "Recibir en mi cuenta": vincula esta vaquita al anfitrión con sesión. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { adminToken } = await readJson<{ adminToken?: string }>(req);
  const secrets = await assertAdmin(id, adminToken);
  const host = await requireHost(req);
  const current = (secrets as { host_id?: string | null }).host_id;
  if (current && current !== host.id) throw new HttpError(409, 'Esta vaquita ya está ligada a otra cuenta de anfitrión.');
  const { error } = await db().from('vaquita_secrets').update({ host_id: host.id }).eq('vaquita_id', id);
  if (error) throw error;
  // También las demás vaquitas de la misma renta mensual
  const { data: v } = await db().from('vaquitas').select('series_id').eq('id', id).single();
  if (v?.series_id) {
    const { data: months } = await db().from('vaquitas').select('id').eq('series_id', v.series_id);
    const ids = (months ?? []).map((m) => m.id);
    if (ids.length) await db().from('vaquita_secrets').update({ host_id: host.id }).in('vaquita_id', ids).is('host_id', null);
  }
  return json({ linked: true, host: toPublic(host) });
});
