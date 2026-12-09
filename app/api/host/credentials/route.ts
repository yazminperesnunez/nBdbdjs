import { handle, json, readJson } from '@/lib/http';
import { requireHost, setHostCredentials, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Restaurante que entraba con PIN: crea su usuario y contraseña (pide el PIN actual). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ username?: string; password?: string; pin?: string }>(req);
  const updated = await setHostCredentials(req, host, { username: String(body.username ?? ''), password: String(body.password ?? ''), pin: String(body.pin ?? '') });
  return json({ host: toPublic(updated) });
});
