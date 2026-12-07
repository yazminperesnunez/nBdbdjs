import { handle, json, readJson } from '@/lib/http';
import { requireHost, saveHostClabe, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Guarda la CLABE del anfitrión (una sola vez; sirve para todas sus vaquitas). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ clabe?: string; holder?: string }>(req);
  const updated = await saveHostClabe(host, { clabe: body.clabe ?? '', holder: body.holder ?? '' });
  return json({ host: toPublic(updated) });
});
