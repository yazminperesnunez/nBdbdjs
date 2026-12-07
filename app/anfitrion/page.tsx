'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { adminKey, post, store } from '@/lib/client';
import { isValidClabe } from '@/lib/clabe';
import { formatCents } from '@/lib/money';

interface Host {
  id: string; name: string; phoneLast4: string; clabeLast4: string | null; accountHolder: string | null;
  codiStatus: string | null; canReceive: boolean;
}
interface MyVaquita { id: string; title: string; kind: string; status: string; total_cents: number; created_at: string; adminToken: string }

const STATUS: Record<string, { text: string; ok: boolean }> = {
  ACTIVE: { text: 'Activa: ya puedes recibir pagos CoDi', ok: true },
  PENDING: { text: 'En validación con Banxico (hasta 5 días hábiles)', ok: false },
  PROCESSING: { text: 'En validación con Banxico (hasta 5 días hábiles)', ok: false },
  ERROR: { text: 'Banxico la rechazó: revisa la CLABE y el titular', ok: false },
};
const V_STATUS: Record<string, string> = { selecting: 'eligiendo', collecting: 'cobrando', complete: '✓ completa' };

export default function Anfitrion() {
  const router = useRouter();
  const [host, setHost] = useState<Host | null | undefined>(undefined);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [clabe, setClabe] = useState('');
  const [holder, setHolder] = useState('');
  const [vaquitas, setVaquitas] = useState<MyVaquita[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);

  const loadVaquitas = useCallback(() => {
    fetch('/api/host/vaquitas').then((r) => (r.ok ? r.json() : { vaquitas: [] })).then((j) => setVaquitas(j.vaquitas ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    setLinkId(new URLSearchParams(window.location.search).get('vincular'));
    fetch('/api/host/me').then((r) => r.json()).then((j) => setHost(j.host ?? null)).catch(() => setHost(null));
  }, []);
  useEffect(() => { if (host) loadVaquitas(); }, [host, loadVaquitas]);

  async function auth() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ host: Host }>(mode === 'register' ? '/api/host/register' : '/api/host/login', { name, phone, pin });
      setHost(r.host); setPin('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function saveClabe() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ host: Host }>('/api/host/clabe', { clabe, holder });
      setHost(r.host); setClabe('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function linkVaquita() {
    if (!linkId) return;
    const token = store.get(adminKey(linkId));
    if (!token) { setError('Abre esta página desde el celular donde creaste la vaquita.'); return; }
    setBusy(true); setError(null);
    try {
      await post(`/api/vaquitas/${linkId}/receiving`, { adminToken: token });
      setLinked(true); loadVaquitas();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function logout() {
    await post('/api/host/logout', {}).catch(() => {});
    setHost(null); setVaquitas([]);
  }

  function openVaquita(v: MyVaquita) {
    // Desde cualquier celular: guardamos el token de organizador que nos dio el servidor.
    if (v.adminToken) store.set(adminKey(v.id), v.adminToken);
    router.push(`/v/${v.id}`);
  }

  if (host === undefined) return <main className="center muted" style={{ paddingTop: 80 }}>Cargando…</main>;

  if (!host) {
    return (
      <main>
        <div className="hero center">
          <div className="logo" aria-hidden>🏠</div>
          <h1>Cuenta de anfitrión</h1>
          <p className="muted">Organiza vaquitas y recibe el dinero directo en tu cuenta. Tu CLABE se guarda una sola vez.</p>
        </div>
        <div className="chips" style={{ justifyContent: 'center' }}>
          <button className="chip" aria-pressed={mode === 'register'} onClick={() => setMode('register')}>Soy nuevo</button>
          <button className="chip" aria-pressed={mode === 'login'} onClick={() => setMode('login')}>Ya tengo cuenta</button>
        </div>
        <div className="card stack">
          {mode === 'register' && (
            <div><label htmlFor="n">Tu nombre</label><input id="n" placeholder="Yazmin" value={name} onChange={(e) => setName(e.target.value)} /></div>
          )}
          <div><label htmlFor="p">Celular</label>
            <input id="p" inputMode="numeric" autoComplete="tel-national" placeholder="81 1234 5678" value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} /></div>
          <div><label htmlFor="pin">{mode === 'register' ? 'Crea un PIN de 6 dígitos' : 'Tu PIN'}</label>
            <input id="pin" type="password" inputMode="numeric" autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              placeholder="••••••" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} /></div>
          <button className="btn" disabled={busy || phone.length !== 10 || pin.length !== 6 || (mode === 'register' && !name.trim())} onClick={auth}>
            {busy ? 'Un momento…' : mode === 'register' ? 'Crear mi cuenta' : 'Entrar'}
          </button>
          {mode === 'register' && <p className="small muted" style={{ margin: 0 }}>Con tu celular y PIN entras desde cualquier teléfono.</p>}
          {error && <p className="error">{error}</p>}
        </div>
        <p className="center small"><Link href="/">← Volver</Link></p>
      </main>
    );
  }

  const st = host.codiStatus ? STATUS[host.codiStatus] ?? { text: host.codiStatus, ok: false } : null;
  return (
    <main>
      <p className="small muted" style={{ margin: 0 }}>Anfitrión · ···{host.phoneLast4}</p>
      <h1>Hola, {host.name}</h1>

      {linkId && !linked && (
        <div className="card stack">
          <h2>¿Recibir el dinero de esta vaquita en tu cuenta?</h2>
          <button className="btn" disabled={busy} onClick={linkVaquita}>Sí, recibir en mi cuenta</button>
        </div>
      )}
      {linked && linkId && (
        <div className="card stack center">
          <p className="success" style={{ margin: 0 }}>✓ Listo: esa vaquita cobra a tu cuenta.</p>
          <Link className="btn secondary" href={`/v/${linkId}`}>Volver a la vaquita</Link>
        </div>
      )}

      <div className="card stack">
        <h2>Tu cuenta para recibir</h2>
        {host.clabeLast4 ? (
          <>
            <p style={{ margin: 0 }}><strong>CLABE ···· {host.clabeLast4}</strong>{host.accountHolder ? ` · ${host.accountHolder}` : ''}</p>
            {st && <p className={st.ok ? 'success small' : 'notice small'} style={{ margin: 0 }}>{st.text}</p>}
            <details>
              <summary className="small muted" style={{ cursor: 'pointer' }}>Cambiar CLABE</summary>
              <ClabeForm clabe={clabe} holder={holder} setClabe={setClabe} setHolder={setHolder} busy={busy} onSave={saveClabe} />
            </details>
          </>
        ) : host.canReceive ? (
          <p className="success small" style={{ margin: 0 }}>Recibes en la cuenta principal de Vaquita.</p>
        ) : (
          <>
            <p className="small muted" style={{ margin: 0 }}>Guárdala una sola vez. Los pagos CoDi de tus vaquitas llegan directo aquí; la app nunca toca tu dinero.</p>
            <ClabeForm clabe={clabe} holder={holder} setClabe={setClabe} setHolder={setHolder} busy={busy} onSave={saveClabe} />
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      <div className="stack">
        <Link href="/nueva" className="btn">📸 Nueva cuenta para dividir</Link>
        <Link href="/renta" className="btn secondary">🏠 Nueva renta</Link>
      </div>

      {vaquitas.length > 0 && (
        <div className="card">
          <h2>Mis vaquitas</h2>
          <ul className="people">
            {vaquitas.map((v) => (
              <li key={v.id}>
                <button className="btn ghost" style={{ padding: 0, minHeight: 0, textAlign: 'left' }} onClick={() => openVaquita(v)}>
                  {v.kind === 'renta' ? '🏠' : '🧾'} {v.title}
                </button>
                <span className="row small">
                  {v.total_cents > 0 && <span>{formatCents(v.total_cents)}</span>}
                  <span className={`badge ${v.status === 'complete' ? 'paid' : ''}`}>{V_STATUS[v.status] ?? v.status}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="center"><button className="btn ghost small" onClick={logout}>Salir</button></p>
    </main>
  );
}

function ClabeForm({ clabe, holder, setClabe, setHolder, busy, onSave }: {
  clabe: string; holder: string; setClabe: (v: string) => void; setHolder: (v: string) => void; busy: boolean; onSave: () => void;
}) {
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <input inputMode="numeric" placeholder="CLABE (18 dígitos)" value={clabe} onChange={(e) => setClabe(e.target.value.replace(/\D/g, '').slice(0, 18))} />
      {clabe.length === 18 && !isValidClabe(clabe) && <p className="error" style={{ margin: 0 }}>Esa CLABE no es válida.</p>}
      <input placeholder="Nombre del titular (como aparece en tu banco)" value={holder} onChange={(e) => setHolder(e.target.value)} />
      <button className="btn" disabled={busy || !isValidClabe(clabe) || !holder.trim()} onClick={onSave}>{busy ? 'Guardando…' : 'Guardar mi CLABE'}</button>
      <p className="small muted" style={{ margin: 0 }}>Banxico valida tu cuenta en hasta 5 días hábiles. Mientras tanto ya puedes crear y dividir vaquitas.</p>
    </div>
  );
}
