import { handle, readJson } from '@/lib/http';
import { registerHost, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Hazte anfitrión (persona o restaurante): nombre + celular + PIN de 6 dígitos. */
export const POST = handle(async (req: Request) => {
  const body = await readJson<{ name?: string; phone?: string; pin?: string; kind?: 'person' | 'restaurant'; taxId?: string; email?: string }>(req);
  const { host, cookie } = await registerHost(req, {
    name: body.name ?? '', phone: body.phone ?? '', pin: String(body.pin ?? ''), kind: body.kind, taxId: body.taxId, email: body.email,
  });
  return Response.json({ host: toPublic(host) }, { headers: { 'Set-Cookie': cookie } });
});
