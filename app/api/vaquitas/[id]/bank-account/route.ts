import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { pey } from '@/lib/pey';
import { clabeLast4, isValidClabe } from '@/lib/clabe';
import { assertAdmin } from '@/lib/vaquitas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Estado de la cuenta para recibir del organizador. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const token = new URL(req.url).searchParams.get('adminToken');
  const secrets = await assertAdmin(id, token);
  if (!secrets.bank_account_id) return json({ registered: false });
  const account = await pey().getBankAccount(secrets.bank_account_id);
  return json({ registered: true, status: account.codiStatus, last4: secrets.clabe_last4, error: account.errorMessage ?? null });
});

/**
 * Registra la CLABE del organizador en pey (modelo A): los cobros CoDi caen directo en su cuenta.
 * Banxico tarda hasta 5 días hábiles en activarla; mientras tanto se usa PEY_DEFAULT_BANK_ACCOUNT_ID.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await readJson<{ adminToken?: string; clabe?: string; name?: string }>(req);
  await assertAdmin(id, body.adminToken);
  const clabe = (body.clabe ?? '').replace(/\D/g, '');
  const name = (body.name ?? '').trim();
  if (!isValidClabe(clabe)) throw new HttpError(400, 'La CLABE no es válida. Revisa los 18 dígitos.');
  if (!name) throw new HttpError(400, 'Escribe el nombre del titular de la cuenta.');

  const account = await pey().registerBankAccount({ alias: `vaquita-${id}`, name, clabe, entity: 'PERSON' });
  // Guardamos solo los últimos 4 dígitos: la CLABE completa vive en pey.
  const { error } = await db().from('vaquita_secrets')
    .update({ bank_account_id: account.id, clabe_last4: clabeLast4(clabe) }).eq('vaquita_id', id);
  if (error) throw error;
  return json({ registered: true, status: account.codiStatus, last4: clabeLast4(clabe) });
});
