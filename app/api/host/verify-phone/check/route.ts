import { handle, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';
import { checkPhoneVerification } from '@/lib/phone-verify';
import { MIN, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

/** ¿Ya aprobó el centavo? (respaldo del webhook; la pantalla lo consulta cada pocos segundos). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  await enforce([{ key: `verify-check:${host.id}`, max: 30, windowSec: MIN }]);
  return json({ verified: await checkPhoneVerification(host) });
});
