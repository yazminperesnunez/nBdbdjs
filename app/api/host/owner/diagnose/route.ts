import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { handle, HttpError, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';
import { pey } from '@/lib/pey';
import { platformAccount } from '@/lib/phone-verify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Solo la dueña: revisa con pey la cuenta de la plataforma y los últimos cobros de verificación (sin datos completos). */
export const GET = handle(async (req: Request) => {
  const host = await requireHost(req);
  if (!host.is_owner) throw new HttpError(403, 'Solo la dueña de la plataforma.');
  const acct = async (id: string | null | undefined) => {
    if (!id) return null;
    try { const a = await pey().getBankAccount(id); return { name: a.name, last4: a.clabe?.slice(-4), codiStatus: a.codiStatus }; }
    catch (e) { return { error: String((e as Error).message).slice(0, 120) }; }
  };
  const { data: vers } = await db().from('phone_verifications').select('status, pey_id, created_at').order('created_at', { ascending: false }).limit(3);
  const txs: Array<Record<string, unknown>> = [];
  for (const v of vers ?? []) {
    if (!v.pey_id) { txs.push({ status: v.status, pey: null }); continue; }
    try { const t = await pey().getTransaction(v.pey_id); txs.push({ status: v.status, pey: t.status, amount: t.amount, at: v.created_at }); }
    catch (e) { txs.push({ status: v.status, error: String((e as Error).message).slice(0, 120) }); }
  }
  return json({ envDefault: await acct(env.peyDefaultBankAccountId), platform: await acct(await platformAccount()), verifications: txs });
});
