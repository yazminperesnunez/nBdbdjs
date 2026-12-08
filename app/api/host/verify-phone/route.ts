import { handle, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';
import { startPhoneVerification } from '@/lib/phone-verify';

export const runtime = 'nodejs';

/** Manda el cobro CoDi de $0.01 al celular del anfitrión para verificar que es suyo. */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  return json(await startPhoneVerification(host));
});
