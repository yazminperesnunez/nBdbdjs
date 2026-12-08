import { handle, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';
import { simulatePhoneVerification } from '@/lib/phone-verify';

export const runtime = 'nodejs';

/** Solo en modo demo: simula que el banco aprobó el centavo. */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  return json({ verified: await simulatePhoneVerification(host) });
});
