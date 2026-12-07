import { handle, json } from '@/lib/http';
import { currentHost, recentEvents, refreshHostStatus, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ¿Hay un anfitrión con sesión en este celular? (con el estado de su CLABE y avisos de seguridad) */
export const GET = handle(async (req: Request) => {
  const host = await currentHost(req);
  if (!host) return json({ host: null });
  const [fresh, events] = await Promise.all([refreshHostStatus(host), recentEvents(host.id)]);
  return json({ host: toPublic(fresh), events });
});
