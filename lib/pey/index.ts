import 'server-only';
import { PeyClient } from './client';
import { env } from '../env';

let client: PeyClient | null = null;

/** Modelo A del skill: una API key de la plataforma y una cuenta CLABE por organizador (bankAccountId). */
export function pey(): PeyClient {
  if (!client) client = new PeyClient({ apiKey: env.peyApiKey, baseUrl: env.peyBaseUrl });
  return client;
}

export { PeyError } from './client';
