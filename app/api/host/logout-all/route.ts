import { handle } from '@/lib/http';
import { closeSessions, logoutHost, requireHost } from '@/lib/hosts';
import { db } from '@/lib/supabase-server';

export const runtime = 'nodejs';

/** Cerrar sesión en TODOS los celulares (también en este). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  await closeSessions(host.id);
  await db().from('host_events').insert({ host_id: host.id, kind: 'logout_all' });
  const cookie = await logoutHost(req);
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie } });
});
