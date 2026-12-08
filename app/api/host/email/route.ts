import { handle, json, readJson } from '@/lib/http';
import { requireHost, setHostEmail, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Correo para avisos (verificación, cuenta activa ante Banxico, cambios de seguridad). Pide PIN. */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ email?: string; pin?: string }>(req);
  return json({ host: toPublic(await setHostEmail(req, host, { email: body.email ?? '', pin: String(body.pin ?? '') })) });
});
