// Adaptado de pey-skill-codi (MIT, Dante Robles) — https://github.com/danterobles/pey-skill-codi
// Tipos del contrato de pey (OpenAPI 2026-10-20). Montos en pesos MXN (decimales), fechas en Unix segundos.

export type Metadata = Record<string, string | number | boolean | null>;

export interface CreateQrInput {
  amount: number;            // >= 0; 0 = monto libre
  concept?: string;
  expiration?: number;       // 0 = no expira (explícito); si se fija, >= 360. Omitido: el cliente usa su default (900)
  numRef?: string;           // ^[0-9]{1,7}$
  generateImage?: boolean;
  bankAccountId?: string;    // ULID de cuenta ACTIVE
  metadata?: Metadata;       // <= 50 pares
}
export interface CreateQrResponse { id: string; qrString: string; qrImage: string | null }

export interface CreatePushInput {
  amount: number;            // > 0 y <= 1,000,000
  phoneNumber: string;       // ^[0-9]{10}$
  concept?: string;
  expiration?: number;       // >= 360, default 360
  numRef?: string;
  bankAccountId?: string;
  metadata?: Metadata;
}
export interface CreatePushResponse { transactionId: string; codiId: string }

export type CodiStatus = 'PENDING' | 'PROCESSING' | 'ACTIVE' | 'ERROR';
export interface RegisterBankAccountInput { alias: string; name: string; clabe: string; entity: 'BUSINESS' | 'PERSON' }
export interface BankAccount {
  id: string; alias: string; name: string; clabe: string; entity: 'BUSINESS' | 'PERSON';
  taxId?: string; codiStatus: CodiStatus; errorMessage?: string; dateCreated: number;
}

export interface CreatePaymentLinkInput {
  amount: number; successUrl: string; backUrl: string;   // URLs HTTPS
  hasTip?: boolean; clientReferenceId?: string; metadata?: Metadata;
}
export interface AmountBreakdown { base: number; tip?: number; fee?: number }
export interface PaymentLinkTransaction {
  transactionId: string; paymentMethod: string; datePaid: number; amount: number;
  amountBreakdown: AmountBreakdown; applicationFee: number | null; metadata?: Record<string, unknown>;
}
export interface PaymentLink {
  id: string; amount: number; status: 'pending' | 'processing' | 'paid' | 'partial';
  successUrl: string; backUrl: string; hasTip: boolean; paymentMethods: string[];
  dateCreated: number; clientReferenceId?: string; metadata?: Record<string, string>;
  transactions: PaymentLinkTransaction[];
}

export interface TransactionMetadata {
  clabe?: string; bankCode?: number; accountType?: number; description?: string; trackingKey?: string;
  externalMetadata?: Record<string, string>; // los valores regresan SIEMPRE como string
}
export interface Transaction {
  id: string; status: 'PENDING' | 'PAID'; amount: number; amountBreakdown: AmountBreakdown;
  currency: string; paymentMethod: 'CARD' | 'CODI';
  payableType?: 'PAYMENT_LINK' | 'API_CODI_QR' | 'API_CODI_PN'; payableId?: string;
  description?: string; applicationFee?: number | null; dateCreated: number; datePaid?: number;
  metadata?: TransactionMetadata;
}
export interface Page<T> { items: T[]; nextToken: string | null }

// Webhooks: unión discriminada por `type`
interface CodiPaymentBase {
  amount: number; apiKeyId: string; bankAccountId?: string; concept: string;
  datePaid: number; metadata: TransactionMetadata; numRef: string; transactionId: string;
}
export type PeyWebhookEvent =
  | (CodiPaymentBase & { type: 'codi.qr.payment_received'; codiQrId: string })
  | (CodiPaymentBase & { type: 'codi.pn.payment_received' })
  | {
      type: 'payment_link.status_updated'; apiKeyId: string; paymentLinkId: string;
      status: 'paid' | 'pending' | 'processing'; clientReferenceId?: string;
      transactions: PaymentLinkTransaction[];
    }
  | {
      type: 'bank.account.updated'; bankAccountId: string; name: string; ownerType: string;
      ownerId: string; taxId?: string; codiStatus: 'ACTIVE'; clabe: string; entity: 'BUSINESS' | 'PERSON';
    };
