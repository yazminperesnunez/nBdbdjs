import { db } from '@/lib/supabase-server';
import { env } from '@/lib/env';
import { pey } from '@/lib/pey';
import { applyTransaction } from '@/lib/payments';
import { notifyCodiActive } from '@/lib/hosts';
import { InvalidWebhookError, readWebhookHeaders, verifyPeyWebhook } from '@/lib/pey/webhook';
import type { PeyWebhookEvent } from '@/lib/pey/types';

export const runtime = 'nodejs'; // node:crypto no existe en Edge
export const dynamic = 'force-dynamic';

/**
 * Webhook de pey (Standard Webhooks).
 * Pipeline del skill: verificar firma sobre el cuerpo crudo → deduplicar por webhook-id →
 * procesar (confirmando contra la API) → 200. Si algo falla, 5xx para que pey reintente.
 * Para el hackatón procesamos en la misma petición (es corto e idempotente); en producción, encolar.
 */
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text(); // NO usar req.json() antes de verificar
  const headers = readWebhookHeaders(req.headers);

  let event: PeyWebhookEvent;
  try {
    event = verifyPeyWebhook(raw, headers, env.peyWebhookSecret);
  } catch (e) {
    if (e instanceof InvalidWebhookError) return new Response(null, { status: 401 });
    throw e;
  }
  const webhookId = headers.id!;

  // Dedupe por "¿ya se procesó?", no por "¿ya existía?"
  const { error: insErr } = await db().from('pey_webhook_events')
    .upsert({ webhook_id: webhookId, type: event.type, payload: event }, { onConflict: 'webhook_id', ignoreDuplicates: true });
  if (insErr) return new Response(null, { status: 500 });
  const { data: stored } = await db().from('pey_webhook_events').select('processed_at').eq('webhook_id', webhookId).single();
  if (stored?.processed_at) return new Response(null, { status: 200 });

  try {
    switch (event.type) {
      case 'codi.qr.payment_received':
      case 'codi.pn.payment_received': {
        const tx = await pey().getTransaction(event.transactionId); // la API es la fuente de verdad
        if (tx.status !== 'PAID') throw new Error(`Transacción ${tx.id} todavía no está PAID`);
        await applyTransaction(tx);
        break;
      }
      case 'bank.account.updated':
        // Banxico activó (o rechazó) la CLABE de un anfitrión.
        {
          const { data: updated } = await db().from('hosts').update({ codi_status: event.codiStatus })
            .eq('bank_account_id', event.bankAccountId).select('id');
          // Aviso (una vez) de que la cuenta quedó activa ante Banxico
          if (event.codiStatus === 'ACTIVE') for (const h of updated ?? []) await notifyCodiActive(h.id);
        }
        break;
      case 'payment_link.status_updated':
        // No usamos links de pago (no aceptan bankAccountId); la activación de cuenta se consulta en la UI.
        break;
    }
    await db().from('pey_webhook_events').update({ processed_at: new Date().toISOString(), error: null }).eq('webhook_id', webhookId);
    return new Response(null, { status: 200 });
  } catch (e) {
    await db().from('pey_webhook_events').update({ error: String(e) }).eq('webhook_id', webhookId);
    console.error('pey webhook', e);
    return new Response(null, { status: 500 });
  }
}
