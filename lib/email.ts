import 'server-only';
import { env } from './env';

/** Correo válido sencillo (sin espacios, con @ y dominio con punto). */
export const isValidEmail = (e: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e) && e.length <= 254;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Plantilla con la marca: índigo, ámbar, texto claro. Sin imágenes externas (los correos las bloquean). */
function layout(title: string, body: string, cta?: { label: string; url: string }) {
  return `<!doctype html><html lang="es"><body style="margin:0;background:#F7F9FC;font-family:Inter,Arial,sans-serif;color:#1E293B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:#141E46;padding:20px 24px;font-size:20px;font-weight:800;color:#ffffff">Quack<span style="color:#FFB800">Pay</span></td></tr>
<tr><td style="padding:28px 24px 8px"><h1 style="margin:0 0 12px;font-size:22px;color:#141E46">${esc(title)}</h1>
<div style="font-size:15px;line-height:1.55;color:#334155">${body}</div></td></tr>
${cta ? `<tr><td style="padding:16px 24px 8px"><a href="${esc(cta.url)}" style="display:inline-block;background:#FFB800;color:#141E46;text-decoration:none;font-weight:800;padding:12px 20px;border-radius:12px">${esc(cta.label)}</a></td></tr>` : ''}
<tr><td style="padding:20px 24px 24px;font-size:12px;color:#64748B">Recibes este correo porque es el de avisos de tu cuenta de anfitrión en QuackPay. Pagos con CoDi®.</td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * Manda un correo con Resend. Si no hay llave o falla, NO rompe el flujo (el aviso queda en la app) y devuelve false.
 */
export async function sendEmail(to: string | null | undefined, subject: string, title: string, bodyHtml: string, cta?: { label: string; url: string }): Promise<boolean> {
  if (!to || !isValidEmail(to) || !env.resendApiKey || !env.emailFrom) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.emailFrom, to: [to], subject, html: layout(title, bodyHtml, cta) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.warn('correo: Resend respondió', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) {
    console.warn('correo: no se pudo enviar', String(e));
    return false;
  }
}

export const emailTemplates = {
  phoneVerified: (name: string, last4: string) => ({
    subject: 'Tu celular quedó verificado en QuackPay',
    title: `¡Listo, ${esc(name)}! Tu celular está verificado`,
    body: `Aprobaste el cobro CoDi de $0.01 desde la app de tu banco, así que confirmamos que el celular terminado en <b>${esc(last4)}</b> es tuyo y tiene CoDi activo.<br><br>Siguiente paso: guarda tu CLABE para empezar a recibir pagos.`,
  }),
  codiActive: (name: string, last4: string | null) => ({
    subject: 'Tu cuenta ya está activa ante Banxico',
    title: 'Tu cuenta quedó activa en CoDi',
    body: `Hola ${esc(name)}: Banxico activó tu cuenta CLABE${last4 ? ` terminada en <b>${esc(last4)}</b>` : ''} para recibir cobros CoDi. Desde ahora el dinero de tus cuentas llega directo a ella.`,
  }),
  clabeChangeRequested: (name: string, from: string | null, to: string | null) => ({
    subject: 'Aviso de seguridad: se pidió cambiar tu CLABE',
    title: 'Alguien pidió cambiar tu CLABE',
    body: `Hola ${esc(name)}: se pidió cambiar la CLABE de tu cuenta${from ? ` de ···${esc(from)}` : ''}${to ? ` a ···${esc(to)}` : ''}. Por seguridad, el cambio se aplica en 24 horas y mientras tanto los pagos siguen llegando a tu CLABE actual.<br><br><b>¿No fuiste tú?</b> Entra a tu cuenta, toca "No fui yo" y cambia tu PIN.`,
  }),
  pinChanged: (name: string) => ({
    subject: 'Aviso de seguridad: cambiaste tu PIN',
    title: 'Tu PIN cambió',
    body: `Hola ${esc(name)}: el PIN de tu cuenta de anfitrión acaba de cambiar y cerramos tu sesión en los demás celulares. Si no fuiste tú, entra cuanto antes y vuelve a cambiarlo.`,
  }),
  emailChanged: (name: string, newEmail: string) => ({
    subject: 'Aviso de seguridad: cambió tu correo de avisos',
    title: 'Tu correo de avisos cambió',
    body: `Hola ${esc(name)}: los avisos de tu cuenta ahora llegarán a <b>${esc(newEmail)}</b>. Si no fuiste tú, entra a tu cuenta y cambia tu PIN.`,
  }),
};
