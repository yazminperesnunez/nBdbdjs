// Adaptado de pey-skill-codi (MIT, Dante Robles) — https://github.com/danterobles/pey-skill-codi
import type {
  BankAccount, CreatePaymentLinkInput, CreatePushInput, CreatePushResponse, CreateQrInput,
  CreateQrResponse, Page, PaymentLink, RegisterBankAccountInput, Transaction,
} from './types';

export class PeyError extends Error {
  readonly type: string;
  readonly requestId: string | null;
  readonly status: number;
  constructor(message: string, type: string, requestId: string | null, status: number) {
    super(message);
    this.name = 'PeyError';
    this.type = type;
    this.requestId = requestId;
    this.status = status;
  }
}

export interface PeyClientOptions {
  apiKey: string;
  baseUrl?: string;          // default https://api.pey.mx
  timeoutMs?: number;        // default 20000
  fetch?: typeof fetch;      // inyectable para pruebas
  defaultQrExpiration?: number; // default 900 s. Se usa cuando createQr no recibe `expiration` (omitirlo crearía un QR que nunca expira)
}

// pey exige >= 360 s cuando se fija una expiración. 0 significa "no expira" y solo se permite si lo pides explícitamente.
const MIN_EXPIRATION = 360;
function assertExpiration(seconds: number): void {
  if (!Number.isInteger(seconds) || seconds < 0 || (seconds > 0 && seconds < MIN_EXPIRATION)) {
    throw new RangeError(`expiration must be 0 (never expires) or an integer >= ${MIN_EXPIRATION}, got ${seconds}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PeyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultQrExpiration: number;

  constructor(opts: PeyClientOptions) {
    if (!opts.apiKey) throw new Error('PEY_API_KEY is required');
    this.defaultQrExpiration = opts.defaultQrExpiration ?? 900;
    assertExpiration(this.defaultQrExpiration);
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? 'https://api.pey.mx').replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.fetchImpl = opts.fetch ?? fetch;
  }

  private async send<T>(method: 'GET' | 'POST', path: string, body?: unknown, query?: Record<string, string | undefined>): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v) url.searchParams.set(k, v);
    const res = await this.fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    // Un 502/504 de un gateway puede traer HTML: no lo parseamos a ciegas para no perder el status ni el sobre de error.
    let json: Record<string, any> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      if (res.ok) throw new PeyError('pey returned a non-JSON response', 'INVALID_RESPONSE', null, res.status);
    }
    if (res.ok) return json as T;
    const err = json?.error ?? {};
    throw new PeyError(err.message ?? `pey request failed (${res.status})`, err.type ?? 'UNKNOWN', err.requestId ?? null, res.status);
  }

  // GET: reintenta ante 5xx o error de red, con backoff exponencial.
  private async get<T>(path: string, query?: Record<string, string | undefined>, attempts = 3): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await this.send<T>('GET', path, undefined, query);
      } catch (e) {
        const retryable = !(e instanceof PeyError) || e.status >= 500;
        if (!retryable || i >= attempts) throw e;
        await sleep(200 * 2 ** i);
      }
    }
  }

  // POST: SIN reintento automático. La API no tiene idempotency key.
  private post<T>(path: string, body: unknown): Promise<T> {
    return this.send<T>('POST', path, body);
  }

  async createQr(input: CreateQrInput) {
    // Sin `expiration` pey crea un QR que NUNCA expira y acepta varios pagos: aplicamos el default del cliente.
    const expiration = input.expiration ?? this.defaultQrExpiration;
    assertExpiration(expiration);
    return this.post<CreateQrResponse>('/codi/qr', { ...input, amount: round2(input.amount), expiration });
  }
  async createPushNotification(input: CreatePushInput) {
    const expiration = input.expiration ?? MIN_EXPIRATION;
    if (!Number.isInteger(expiration) || expiration < MIN_EXPIRATION) {
      throw new RangeError(`push expiration must be an integer >= ${MIN_EXPIRATION}, got ${expiration}`);
    }
    return this.post<CreatePushResponse>('/codi/pn', { ...input, amount: round2(input.amount), expiration });
  }
  registerBankAccount(input: RegisterBankAccountInput) {
    return this.post<{ id: string; codiStatus: BankAccount['codiStatus'] }>('/bank-account', input);
  }
  getBankAccount(id: string) {
    return this.get<BankAccount>(`/bank-account/${encodeURIComponent(id)}`);
  }
  createPaymentLink(input: CreatePaymentLinkInput) {
    return this.post<{ id: string; url: string }>('/payment-link/create', { ...input, amount: round2(input.amount) });
  }
  updatePaymentLinkAmount(paymentLinkId: string, amount: number) {
    return this.post<{ id: string; amount: number }>('/payment-link/update', { paymentLinkId, amount: round2(amount) });
  }
  getPaymentLink(id: string) {
    return this.get<PaymentLink>(`/payment-link/${encodeURIComponent(id)}`);
  }
  getTransaction(id: string) {
    return this.get<Transaction>(`/transaction/${encodeURIComponent(id)}`);
  }

  // Uso: for await (const tx of client.paginate('/transaction/api-key')) { ... }
  // Rutas: /transaction/api-key, /transaction/bank-account/{id}, /transaction/codi/qr/{idc}
  async *paginate(path: string): AsyncGenerator<Transaction> {
    let nextToken: string | null = null;
    do {
      const page: Page<Transaction> = await this.get<Page<Transaction>>(path, { nextToken: nextToken ?? undefined });
      yield* page.items;
      nextToken = page.nextToken;
    } while (nextToken);
  }
}

// La API recibe pesos con 2 decimales. Guarda centavos enteros y convierte al enviar.
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const centsToPesos = (cents: number) => round2(cents / 100);
export const pesosToCents = (pesos: number) => Math.round(pesos * 100);
