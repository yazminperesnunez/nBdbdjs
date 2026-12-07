import { handle, readJson } from '@/lib/http';
import { loginHost, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Entrar como anfitrión desde cualquier celular: celular + PIN. */
export const POST = handle(async (req: Request) => {
  const body = await readJson<{ phone?: string; pin?: string }>(req);
  const { host, cookie } = await loginHost(req, { phone: body.phone ?? '', pin: String(body.pin ?? '') });
  return Response.json({ host: toPublic(host) }, { headers: { 'Set-Cookie': cookie } });
});
