import { handle, readJson } from '@/lib/http';
import { loginHost, loginHostWithPassword, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Entrar como anfitrión: persona con celular + PIN; restaurante con usuario + contraseña. */
export const POST = handle(async (req: Request) => {
  const body = await readJson<{ phone?: string; pin?: string; username?: string; password?: string }>(req);
  const { host, cookie } = body.username !== undefined
    ? await loginHostWithPassword(req, { username: String(body.username), password: String(body.password ?? '') })
    : await loginHost(req, { phone: body.phone ?? '', pin: String(body.pin ?? '') });
  return Response.json({ host: toPublic(host) }, { headers: { 'Set-Cookie': cookie } });
});
