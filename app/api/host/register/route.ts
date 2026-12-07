import { handle, readJson } from '@/lib/http';
import { registerHost, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Hazte anfitrión: nombre + celular + PIN de 6 dígitos. */
export const POST = handle(async (req: Request) => {
  const body = await readJson<{ name?: string; phone?: string; pin?: string }>(req);
  const { host, cookie } = await registerHost({ name: body.name ?? '', phone: body.phone ?? '', pin: String(body.pin ?? '') });
  return Response.json({ host: toPublic(host) }, { headers: { 'Set-Cookie': cookie } });
});
