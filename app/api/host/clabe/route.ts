import { handle, json, readJson } from '@/lib/http';
import { cancelPendingClabe, requireHost, saveHostClabe, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Guarda la CLABE del anfitrión (pide el PIN otra vez; un cambio de CLABE espera 24 h). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ clabe?: string; holder?: string; pin?: string }>(req);
  const updated = await saveHostClabe(req, host, { clabe: body.clabe ?? '', holder: body.holder ?? '', pin: String(body.pin ?? '') });
  return json({ host: toPublic(updated) });
});

/** "No fui yo": cancela un cambio de CLABE en espera. */
export const DELETE = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ pin?: string }>(req);
  return json({ host: toPublic(await cancelPendingClabe(req, host, String(body.pin ?? ''))) });
});
