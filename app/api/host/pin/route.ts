import { handle, json, readJson } from '@/lib/http';
import { changePin, requireHost } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Cambiar PIN (cierra la sesión en los demás celulares). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const body = await readJson<{ currentPin?: string; newPin?: string }>(req);
  await changePin(req, host, { currentPin: String(body.currentPin ?? ''), newPin: String(body.newPin ?? '') });
  return json({ ok: true });
});
