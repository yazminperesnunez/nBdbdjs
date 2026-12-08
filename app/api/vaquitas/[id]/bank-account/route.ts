import { handle, HttpError, json } from '@/lib/http';
import { pey } from '@/lib/pey';
import { assertAdmin } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Estado de la cuenta para recibir del organizador. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const token = req.headers.get('x-admin-token');
  const secrets = await assertAdmin(id, token);
  if (!secrets.bank_account_id) return json({ registered: false });
  const account = await pey().getBankAccount(secrets.bank_account_id);
  return json({ registered: true, status: account.codiStatus, last4: secrets.clabe_last4, error: account.errorMessage ?? null });
});

/**
 * Versión anterior: registrar una CLABE directo en una vaquita, sin cuenta de anfitrión ni celular verificado.
 * Se cerró: permitía cobrar sin verificar quién recibe y llenar pey de cuentas. Ahora la CLABE vive en la cuenta
 * de anfitrión (con PIN, celular verificado con CoDi y aviso de cambios).
 */
export const POST = handle(async () => {
  throw new HttpError(410, 'Para recibir dinero entra como anfitrión y guarda tu CLABE en tu cuenta.');
});
