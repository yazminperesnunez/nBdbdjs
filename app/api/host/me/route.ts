import { handle, json } from '@/lib/http';
import { currentHost, refreshHostStatus, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ¿Hay un anfitrión con sesión en este celular? (con el estado de su CLABE actualizado) */
export const GET = handle(async (req: Request) => {
  const host = await currentHost(req);
  if (!host) return json({ host: null });
  return json({ host: toPublic(await refreshHostStatus(host)) });
});
