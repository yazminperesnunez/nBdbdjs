// Variables de entorno del servidor. Nunca importes este archivo desde un componente 'use client'.

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name} (revisa .env.local)`);
  return v;
}

export const env = {
  get demoMode() { return process.env.DEMO_MODE === 'true'; },
  get appUrl() { return (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, ''); },
  get supabaseUrl() { return required('NEXT_PUBLIC_SUPABASE_URL'); },
  get supabaseServiceKey() { return required('SUPABASE_SERVICE_ROLE_KEY'); },
  get peyApiKey() { return required('PEY_API_KEY'); },
  get peyWebhookSecret() { return required('PEY_WEBHOOK_SECRET'); },
  get peyBaseUrl() { return process.env.PEY_BASE_URL ?? 'https://api.pey.mx'; },
  /** Cuenta CLABE por defecto (p. ej. la de prueba de pey) si el organizador no registró la suya. */
  get peyDefaultBankAccountId() { return process.env.PEY_DEFAULT_BANK_ACCOUNT_ID || undefined; },
  get peyChargeExpiration() { return Number(process.env.PEY_CHARGE_EXPIRATION ?? 900); },
  /** Vercel Cron manda "Authorization: Bearer <CRON_SECRET>" a /api/cron/rent. */
  get cronSecret() { return process.env.CRON_SECRET || undefined; },
  /** Correos de aviso con Resend (opcional): sin estas dos variables, los avisos quedan solo dentro de la app. */
  get resendApiKey() { return process.env.RESEND_API_KEY || undefined; },
  get emailFrom() { return process.env.EMAIL_FROM || undefined; },
  get anthropicKey() { return process.env.ANTHROPIC_API_KEY || undefined; },
  get anthropicModel() { return process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5'; },
};
