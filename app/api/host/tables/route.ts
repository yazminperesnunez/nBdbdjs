import { handle, json, readJson } from '@/lib/http';
import { requireHost, setTables, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';

/** Restaurante: número de mesas (para generar sus QR fijos). */
export const POST = handle(async (req: Request) => {
  const host = await requireHost(req);
  const { count } = await readJson<{ count?: number }>(req);
  return json({ host: toPublic(await setTables(host, Number(count))) });
});
