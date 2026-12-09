'use client';

import Icon, { Avatar } from '@/components/Icon';
import { announceHost, type HostSummary } from '@/lib/host-client';
import VerifyPhoneCard from '@/components/VerifyPhoneCard';
import HelpTip from '@/components/HelpTip';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { adminKey, post, store } from '@/lib/client';
import { isValidClabe } from '@/lib/clabe';
import { formatCents } from '@/lib/money';

interface Host {
  id: string; name: string; phoneLast4: string; clabeLast4: string | null; accountHolder: string | null;
  pendingClabe?: { last4: string | null; appliesAt: string } | null;
  codiStatus: string | null; canReceive: boolean; kind: 'person' | 'restaurant'; slug: string | null; tablesCount: number;
  phoneVerified?: boolean; email?: string | null;
}
interface MyBill { id: string; title: string; kind: string; mode?: string; table_label?: string | null; status: string; total_cents: number; created_at: string; adminToken: string }

const STATUS: Record<string, { text: string; ok: boolean }> = {
  ACTIVE: { text: '✓ Activa ante Banxico: ya puedes recibir pagos CoDi', ok: true },
  PENDING: { text: 'En validación con Banxico (hasta 5 días hábiles). Te avisamos aquí y por correo cuando quede activa.', ok: false },
  PROCESSING: { text: 'En validación con Banxico (hasta 5 días hábiles). Te avisamos aquí y por correo cuando quede activa.', ok: false },
  ERROR: { text: 'Banxico la rechazó: revisa la CLABE y el titular', ok: false },
};
const V_STATUS: Record<string, string> = { selecting: 'eligiendo', collecting: 'cobrando', complete: '✓ completa' };

export default function Anfitrion() {
  const router = useRouter();
  const [host, setHost] = useState<Host | null | undefined>(undefined);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [kind, setKind] = useState<'person' | 'restaurant'>('person');
  const [taxId, setTaxId] = useState('');
  const [tables, setTables] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [clabe, setClabe] = useState('');
  const [holder, setHolder] = useState('');
  const [bills, setBills] = useState<MyBill[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [confirmPin, setConfirmPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [events, setEvents] = useState<HostEvent[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [back, setBack] = useState<string | null>(null);

  const loadBills = useCallback(() => {
    fetch('/api/host/bills').then((r) => (r.ok ? r.json() : { bills: [] })).then((j) => setBills(j.bills ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setLinkId(q.get('vincular'));
    const v = q.get('volver');
    if (v === '/nueva' || v === '/renta' || v === '/restaurante') setBack(v); // solo rutas propias (nada de redirecciones a otros sitios)
    if (q.get('tipo') === 'restaurante') setKind('restaurant');
    fetch('/api/host/me').then((r) => r.json()).then((j) => { setHost(j.host ?? null); setEvents(j.events ?? []); }).catch(() => setHost(null));
  }, []);
  /** Vuelve a leer la cuenta (al verificar el celular, o mientras Banxico activa la CLABE). */
  const refresh = useCallback(() => {
    fetch('/api/host/me').then((r) => r.json()).then((j) => { if (j.host) { setHost(j.host); setEvents(j.events ?? []); } }).catch(() => {});
  }, []);
  const waitingBanxico = Boolean(host && host.clabeLast4 && host.codiStatus !== 'ACTIVE');
  useEffect(() => {
    if (!waitingBanxico) return;
    const t = setInterval(refresh, 20_000); // al activarse, el servidor manda el aviso (en la app y por correo)
    return () => clearInterval(t);
  }, [waitingBanxico, refresh]);

  async function saveEmail() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ host: Host }>('/api/host/email', { email, pin: confirmPin });
      setHost(r.host); setConfirmPin(''); setNotice(email.trim() ? `Listo: los avisos llegarán a ${email.trim()}.` : 'Quitamos tu correo de avisos.');
      refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { if (host) loadBills(); }, [host, loadBills]);
  // El encabezado y los banners de toda la app se enteran al instante de que entraste, saliste o cambiaste algo
  useEffect(() => { if (host !== undefined) announceHost(host as HostSummary | null); }, [host]);

  async function auth() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ host: Host }>(mode === 'register' ? '/api/host/register' : '/api/host/login', { name, phone, pin, kind, taxId: taxId || undefined, email: email.trim() || undefined });
      setHost(r.host); setPin('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function saveClabe() {
    setBusy(true); setError(null);
    try {
      const hadClabe = !!host?.clabeLast4;
      const r = await post<{ host: Host }>('/api/host/clabe', { clabe, holder, pin: confirmPin });
      setHost(r.host); setClabe(''); setConfirmPin('');
      if (hadClabe) setNotice('Cambio registrado. Por seguridad se aplica en 24 horas; mientras, sigues recibiendo en tu CLABE actual. Cerramos tu sesión en los demás celulares.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function linkBill() {
    if (!linkId) return;
    const token = store.get(adminKey(linkId));
    if (!token) { setError('Abre esta página desde el celular donde creaste el cobro.'); return; }
    setBusy(true); setError(null);
    try {
      await post(`/api/bills/${linkId}/receiving`, { adminToken: token });
      setLinked(true); loadBills();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function saveTables() {
    setBusy(true); setError(null);
    try { const r = await post<{ host: Host }>('/api/host/tables', { count: Number(tables) }); setHost(r.host); setTables(''); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function cancelChange() {
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/host/clabe', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: confirmPin }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'No se pudo cancelar.');
      setHost(j.host); setConfirmPin(''); setNotice('Cancelado: tu CLABE no cambia. Si no fuiste tú, cambia tu PIN ahora.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function changePin() {
    setBusy(true); setError(null);
    try {
      await post('/api/host/pin', { currentPin: confirmPin, newPin });
      setConfirmPin(''); setNewPin(''); setNotice('PIN cambiado. Cerramos tu sesión en los demás celulares.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function logoutAll() {
    await post('/api/host/logout-all', {}).catch(() => {});
    setHost(null); setBills([]);
  }

  async function logout() {
    await post('/api/host/logout', {}).catch(() => {});
    setHost(null); setBills([]);
  }

  function openBill(v: MyBill) {
    // Desde cualquier celular: guardamos el token de organizador que nos dio el servidor.
    if (v.adminToken) store.set(adminKey(v.id), v.adminToken);
    router.push(`/v/${v.id}`);
  }

  if (host === undefined) return <main className="center muted" style={{ paddingTop: 80 }}>Cargando…</main>;

  if (!host) {
    return (
      <main>
        <div className="hero center">
          <span className="ico-chip" style={{ width: 64, height: 64, borderRadius: 20, margin: '0 auto' }}><Icon name="users" size={30} /></span>
          <h1>Cuenta de anfitrión</h1>
          <p className="muted">Organiza cuentas y rentas, y recibe el dinero directo en tu banco. Tu CLABE se guarda una sola vez.</p>
        </div>
        <div className="chips" style={{ justifyContent: 'center' }}>
          <button className="chip" aria-pressed={mode === 'register'} onClick={() => setMode('register')}>Soy nuevo</button>
          <button className="chip" aria-pressed={mode === 'login'} onClick={() => setMode('login')}>Ya tengo cuenta</button>
        </div>
        <div className="card stack">
          {mode === 'register' && (
            <>
              <div className="chips" role="radiogroup" aria-label="Tipo de anfitrión">
                <button className="chip" aria-pressed={kind === 'person'} onClick={() => setKind('person')}>Persona</button>
                <button className="chip" aria-pressed={kind === 'restaurant'} onClick={() => setKind('restaurant')}>Restaurante</button>
              </div>
              <p className="small muted" style={{ margin: 0 }}>
                {kind === 'restaurant'
                  ? 'Abres la cuenta de cada mesa y cada comensal paga su parte con CoDi directo a tu cuenta. Sin terminal y sin comisión por transacción.'
                  : 'Organizas cuentas con amigos y rentas; el dinero te llega a ti.'}
              </p>
              <div><label htmlFor="n">{kind === 'restaurant' ? 'Nombre del restaurante' : 'Tu nombre'}</label>
                <input id="n" placeholder={kind === 'restaurant' ? 'Tacos El Güero' : 'Yazmin'} value={name} onChange={(e) => setName(e.target.value)} /></div>
              {kind === 'restaurant' && (
                <div><label htmlFor="rfc">RFC (opcional)</label>
                  <input id="rfc" placeholder="XAXX010101000" value={taxId} onChange={(e) => setTaxId(e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 13))} /></div>
              )}
            </>
          )}
          <div><label htmlFor="p">Celular</label>
            <input id="p" inputMode="numeric" autoComplete="tel-national" placeholder="81 1234 5678" value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} /></div>
          {mode === 'register' && (
            <div><label htmlFor="em">Correo para avisos <span className="muted" style={{ fontWeight: 500 }}>(opcional)</span></label>
              <input id="em" type="email" inputMode="email" autoComplete="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value.slice(0, 254))} />
              <p className="small muted" style={{ margin: '4px 0 0' }}>Te avisamos cuando tu celular quede verificado, cuando Banxico active tu cuenta y si alguien intenta cambiar tu CLABE.</p></div>
          )}
          <div><label htmlFor="pin">{mode === 'register' ? 'Crea un PIN de 6 dígitos' : 'Tu PIN'}</label>
            <input id="pin" type="password" inputMode="numeric" autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              placeholder="••••••" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} /></div>
          <button className="btn" disabled={busy || phone.length !== 10 || pin.length !== 6 || (mode === 'register' && !name.trim())} onClick={auth}>
            {busy ? 'Un momento…' : mode === 'register' ? 'Crear mi cuenta' : 'Entrar'}
          </button>
          {mode === 'register' && (
            <p className="notice small" style={{ margin: 0 }}>
              <strong>Paso 1 de 3.</strong> Después confirmas tu celular con un aviso CoDi de $0.01 (es un candado de seguridad, no un pago por usar la app) y guardas tu <strong>CLABE</strong> (18 dígitos, viene en tu app del banco)
              para que el dinero {kind === 'restaurant' ? 'de cada mesa' : ''} llegue directo a tu cuenta. Con tu celular y PIN entras desde cualquier teléfono.
            </p>
          )}
          {error && <p className="error">{error}</p>}
        </div>
        <p className="center small"><Link href="/">← Volver</Link></p>
      </main>
    );
  }

  const st = host.codiStatus ? STATUS[host.codiStatus] ?? { text: host.codiStatus, ok: false } : null;
  const isRestaurant = host.kind === 'restaurant';
  return (
    <main>
      <div className="card rise" style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 4 }}>
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <Avatar name={host.name} size={56} />
          <span className={`status-dot ${host.phoneVerified && host.canReceive ? 'ok' : 'warn'}`} style={{ width: 16, height: 16, boxShadow: '0 0 0 3px var(--card)' }} aria-hidden />
        </span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="steps-label" style={{ display: 'block', color: 'var(--ok-ink)' }}>● Sesión iniciada</span>
          <span style={{ display: 'block', fontFamily: 'var(--font-title)', fontWeight: 800, fontSize: '1.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{host.name}</span>
          <span className="small muted">{isRestaurant ? 'Restaurante' : 'Anfitrión'} · celular ···{host.phoneLast4}</span>
        </span>
        <button className="btn ghost small" onClick={logout}>Salir</button>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '0 0 12px' }}>
        <span className={`pill ${host.phoneVerified ? 'ok' : 'warn'}`}><Icon name={host.phoneVerified ? 'shield' : 'phone'} size={14} /> {host.phoneVerified ? 'Celular confirmado' : host.canReceive ? 'Celular por confirmar' : 'Celular sin confirmar'}</span>
        <span className={`pill ${host.codiStatus === 'ACTIVE' ? 'ok' : 'warn'}`}><Icon name="bank" size={14} /> {host.clabeLast4 ? `CLABE ···${host.clabeLast4} · ${host.codiStatus === 'ACTIVE' ? 'activa ante Banxico' : 'en validación'}` : host.canReceive ? 'Cuenta principal' : 'Falta tu CLABE'}</span>
      </div>
      {back && host.canReceive && (
        <Link href={back} className="btn rise" style={{ marginBottom: 12 }}>
          {back === '/renta' ? 'Listo: seguir con el cobro de la renta' : back === '/restaurante' ? 'Ir al panel de mesas' : 'Listo: seguir con la cuenta'} <Icon name="arrow" />
        </Link>
      )}
      {isRestaurant && !back && (
        <Link href="/restaurante" className="action primary rise" style={{ marginBottom: 12 }}>
          <span className="ico-wrap"><Icon name="table" size={24} /></span>
          <span><span className="t">Panel de mesas</span><span className="d">Mesas abiertas, quién debe y el historial de lo cobrado. Ideal en la computadora de la caja.</span></span>
          <Icon name="chevron" className="go" />
        </Link>
      )}
      {!host.phoneVerified && !host.canReceive && <VerifyPhoneCard phoneLast4={host.phoneLast4} onVerified={refresh} restaurant={isRestaurant} />}

      {linkId && !linked && (
        <div className="card stack">
          <h2>¿Recibir el dinero de este cobro en tu cuenta?</h2>
          <button className="btn" disabled={busy} onClick={linkBill}>Sí, recibir en mi cuenta</button>
        </div>
      )}
      {linked && linkId && (
        <div className="card stack center">
          <p className="success" style={{ margin: 0 }}>✓ Listo: ese cobro llega a tu cuenta.</p>
          <Link className="btn secondary" href={`/v/${linkId}`}>Volver al cobro</Link>
        </div>
      )}

      {host.pendingClabe && (
        <div className="card stack" role="alert" style={{ borderColor: 'var(--warn, #d97706)' }}>
          <h2>⚠️ Cambio de CLABE pendiente</h2>
          <p className="small" style={{ margin: 0 }}>
            Alguien con tu PIN pidió cambiar tu CLABE a la terminada en <strong>···{host.pendingClabe.last4}</strong>.
            Se aplica el {new Date(host.pendingClabe.appliesAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}.
            Mientras, los pagos siguen llegando a ···{host.clabeLast4}.
          </p>
          <input type="password" inputMode="numeric" placeholder="Tu PIN" value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button className="btn secondary" disabled={busy || confirmPin.length !== 6} onClick={cancelChange}>No fui yo: cancelar el cambio</button>
        </div>
      )}
      {notice && <p className="notice small">{notice}</p>}

      <div className="card stack" style={!host.clabeLast4 && !host.canReceive ? { borderColor: 'var(--accent)', borderWidth: 2 } : undefined}>
        <h2>{!host.clabeLast4 && !host.canReceive ? 'Paso 3 de 3: tu CLABE para recibir' : 'Tu cuenta para recibir'}</h2>
        {!host.phoneVerified && !host.clabeLast4 && <p className="small muted row" style={{ margin: 0, gap: 6 }}><Icon name="lock" size={15} /> Se desbloquea al verificar tu celular.</p>}
        {host.clabeLast4 ? (
          <>
            <p style={{ margin: 0 }}><strong>CLABE ···· {host.clabeLast4}</strong>{host.accountHolder ? ` · ${host.accountHolder}` : ''}</p>
            {st && <p className={st.ok ? 'success small' : 'notice small'} style={{ margin: 0 }}>{st.text}</p>}
            <details>
              <summary className="small muted" style={{ cursor: 'pointer' }}>Cambiar CLABE</summary>
              <ClabeForm clabe={clabe} holder={holder} pin={confirmPin} setClabe={setClabe} setHolder={setHolder} setPin={setConfirmPin} busy={busy} onSave={saveClabe} change={!!host.clabeLast4} />
            </details>
          </>
        ) : host.canReceive ? (
          <p className="success small" style={{ margin: 0 }}>Recibes en la cuenta principal de QuackPay.</p>
        ) : (
          host.phoneVerified && <>
            <p className="small muted" style={{ margin: 0 }}>Guárdala una sola vez. Los pagos CoDi de tus cobros llegan directo aquí; la app nunca toca tu dinero.</p>
            <ClabeForm clabe={clabe} holder={holder} pin={confirmPin} setClabe={setClabe} setHolder={setHolder} setPin={setConfirmPin} busy={busy} onSave={saveClabe} change={!!host.clabeLast4} />
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {isRestaurant ? (
        <>
          <div className="stack">
            {host.clabeLast4 || host.canReceive
              ? <Link href="/nueva" className="btn"><Icon name="receipt" /> Abrir cuenta de una mesa</Link>
              : <p className="notice small center" style={{ margin: 0 }}>Guarda tu CLABE arriba para poder abrir mesas: ahí llega el dinero.</p>}
          </div>
          <div className="card stack">
            <h2>Mesas y QR fijos</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Imprime un QR por mesa y pégalo. Al pedir la cuenta, los comensales lo escanean y les abre la cuenta de su mesa.
            </p>
            <div className="row">
              <span className="grow">Tienes <strong>{host.tablesCount}</strong> mesas</span>
              <input aria-label="Número de mesas" inputMode="numeric" placeholder="Cambiar" value={tables}
                onChange={(e) => setTables(e.target.value.replace(/\D/g, '').slice(0, 3))} style={{ width: 100 }} />
              <button className="btn secondary" style={{ width: 'auto' }} disabled={busy || !tables} onClick={saveTables}>OK</button>
            </div>
            {host.tablesCount > 0 && <Link className="btn ghost" href="/anfitrion/mesas"><Icon name="qr" size={18} /> Imprimir QR de las mesas</Link>}
          </div>
        </>
      ) : (
        <div className="stack">
          <Link href="/nueva" className="btn"><Icon name="camera" /> Nueva cuenta para dividir</Link>
          <Link href="/renta" className="btn secondary"><Icon name="home" /> Nueva renta</Link>
        </div>
      )}

      {isRestaurant ? (
        bills.length > 0 && (
          <Link href="/restaurante" className="card row between" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span><strong>Mesas abiertas e historial</strong><br /><span className="small muted">{bills.filter((v) => v.status !== 'complete').length} abiertas · {bills.filter((v) => v.status === 'complete').length} cobradas</span></span>
            <Icon name="chevron" />
          </Link>
        )
      ) : (
        <>
          <BillList title="Activos ahora" empty="No tienes cobros pendientes." bills={bills.filter((v) => v.status !== 'complete')} onOpen={openBill} live />
          {bills.some((v) => v.status === 'complete') && (
            <details className="card">
              <summary style={{ cursor: 'pointer' }}><strong>Historial</strong> <span className="small muted">· {bills.filter((v) => v.status === 'complete').length} terminados</span></summary>
              <BillList bills={bills.filter((v) => v.status === 'complete')} onOpen={openBill} bare />
            </details>
          )}
        </>
      )}

      {!host.phoneVerified && host.canReceive && <VerifyPhoneCard phoneLast4={host.phoneLast4} onVerified={refresh} restaurant={isRestaurant} optional />}

      <details className="card">
        <summary style={{ cursor: 'pointer' }}><strong>Seguridad de tu cuenta</strong></summary>
        <div className="stack" style={{ marginTop: 12 }}>
          {events.length > 0 && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {events.map((e, i) => (
                <li key={i}>{EVENT_TEXT[e.kind] ?? e.kind}{e.detail ? ` (${e.detail})` : ''} · {new Date(e.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</li>
              ))}
            </ul>
          )}
          <label className="small" htmlFor="em2">Correo para avisos</label>
          <p className="small muted" style={{ margin: 0 }}>{host.email ? <>Ahora: <b>{host.email}</b></> : 'Sin correo: los avisos solo aparecen aquí.'}</p>
          <input id="em2" type="email" inputMode="email" autoComplete="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value.slice(0, 254))} />
          <input type="password" inputMode="numeric" placeholder="Tu PIN para confirmar" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button className="btn secondary" disabled={busy || confirmPin.length !== 6} onClick={saveEmail}>Guardar correo</button>
          <label className="small">Cambiar PIN</label>
          <input type="password" inputMode="numeric" placeholder="PIN actual" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <input type="password" inputMode="numeric" placeholder="PIN nuevo" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button className="btn secondary" disabled={busy || confirmPin.length !== 6 || newPin.length !== 6} onClick={changePin}>Cambiar PIN</button>
          <button className="btn ghost" onClick={logoutAll}>Cerrar sesión en todos los celulares</button>
        </div>
      </details>

      <p className="center"><button className="btn ghost small" onClick={logout}>Salir</button></p>
    </main>
  );
}

function ClabeForm({ clabe, holder, pin, setClabe, setHolder, setPin, busy, onSave, change }: {
  clabe: string; holder: string; pin: string; setClabe: (v: string) => void; setHolder: (v: string) => void; setPin: (v: string) => void;
  busy: boolean; onSave: () => void; change: boolean;
}) {
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <HelpTip q="¿Qué es la CLABE y dónde la encuentro?">
        Es el número de 18 dígitos de tu cuenta de banco para recibir transferencias. Lo ves en la app de tu banco,
        en los datos de tu cuenta (a veces dice «CLABE interbancaria»). Con ella el dinero te llega directo; QuackPay nunca lo toca.
      </HelpTip>
      <input inputMode="numeric" placeholder="CLABE (18 dígitos)" value={clabe} onChange={(e) => setClabe(e.target.value.replace(/\D/g, '').slice(0, 18))} />
      {clabe.length === 18 && !isValidClabe(clabe) && <p className="error" style={{ margin: 0 }}>Esa CLABE no es válida.</p>}
      <input placeholder="Nombre del titular (como aparece en tu banco)" value={holder} onChange={(e) => setHolder(e.target.value)} />
      <input type="password" inputMode="numeric" autoComplete="current-password" placeholder="Tu PIN para confirmar" value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      {change && <p className="small muted" style={{ margin: 0 }}>Por seguridad, un cambio de CLABE se aplica 24 horas después.</p>}
      <button className="btn" disabled={busy || !isValidClabe(clabe) || !holder.trim() || pin.length !== 6} onClick={onSave}>{busy ? 'Guardando…' : 'Guardar mi CLABE'}</button>
    </div>
  );
}

interface HostEvent { kind: string; detail: string | null; created_at: string }
const EVENT_TEXT: Record<string, string> = {
  clabe_set: 'CLABE registrada', clabe_change_requested: 'Se pidió cambiar la CLABE', clabe_change_applied: 'CLABE cambiada',
  clabe_change_cancelled: 'Cambio de CLABE cancelado', pin_changed: 'PIN cambiado', logout_all: 'Sesión cerrada en todos los celulares',
  phone_verified: 'Celular verificado con CoDi', codi_active: 'Cuenta activa ante Banxico', email_changed: 'Correo de avisos cambiado',
};

function BillList({ title, empty, bills, onOpen, live, bare }: {
  title?: string; empty?: string; bills: MyBill[]; onOpen: (v: MyBill) => void; live?: boolean; bare?: boolean;
}) {
  if (bills.length === 0 && !empty) return null;
  const list = (
    <ul className="people" style={bare ? { marginTop: 10 } : undefined}>
      {bills.map((v) => (
        <li key={v.id}>
          <button className="btn ghost" style={{ padding: 0, minHeight: 0, textAlign: 'left', width: 'auto' }} onClick={() => onOpen(v)}>
            <span className="row" style={{ gap: 8 }}><Icon name={v.mode === 'restaurant' ? 'store' : v.kind === 'renta' ? 'home' : 'receipt'} size={18} /> {v.title}</span>
          </button>
          <span className="row small">
            {v.total_cents > 0 && <span>{formatCents(v.total_cents)}</span>}
            <span className={`badge ${v.status === 'complete' ? 'paid' : 'charging'}`}>{V_STATUS[v.status] ?? v.status}</span>
          </span>
        </li>
      ))}
    </ul>
  );
  if (bare) return list;
  return (
    <div className="card">
      <h2 className="row" style={{ gap: 8 }}>{live && <span className="tab" style={{ padding: 0, minHeight: 0, border: 0 }}><span className="live" aria-hidden /></span>}{title}</h2>
      {bills.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{empty}</p> : list}
    </div>
  );
}
