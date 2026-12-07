import { handle } from '@/lib/http';
import { logoutHost } from '@/lib/hosts';

export const runtime = 'nodejs';

export const POST = handle(async (req: Request) => {
  const cookie = await logoutHost(req);
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie } });
});
