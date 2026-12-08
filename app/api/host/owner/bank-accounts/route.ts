import { handle, HttpError, json, readJson } from '@/lib/http';
import { requireHost } from '@/lib/hosts';
import { pey } from '@/lib/pey';

export const runtime = 'nodejs';

/**
 * Solo la dueña de la plataforma: consulta en pey cuentas CLABE ya registradas (nombre, tipo, últimos 4 dígitos
 * y estado ante Banxico) para ligarlas a un anfitrión sin volver a darlas de alta. Nunca regresa la CLABE completa.
 */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  if (!host.is_owner) throw new HttpError(403, 'Solo la dueña de la plataforma.');
  const { ids } = await readJson<{ ids?: string[] }>(req);
  const list = (ids ?? []).filter((x) => typeof x === 'string' && /^[0-9A-Z]{26}$/.test(x)).slice(0, 10);
  const out: Array<Record<string, unknown>> = [];
  for (const id of list) {
    try {
      const a = await pey().getBankAccount(id);
      out.push({ id, name: a.name, entity: a.entity, clabeLast4: a.clabe?.slice(-4) ?? null, codiStatus: a.codiStatus });
    } catch (e) { out.push({ id, error: String((e as Error).message ?? e).slice(0, 120) }); }
  }
  return json({ accounts: out });
});
