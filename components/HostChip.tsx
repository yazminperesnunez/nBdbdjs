'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { announceHost, useHost } from '@/lib/host-client';
import Icon, { Avatar } from './Icon';

const CODI: Record<string, string> = { ACTIVE: 'Activa ante Banxico', PENDING: 'En validación', PROCESSING: 'En validación', ERROR: 'Rechazada' };

/** En el encabezado: se ve de inmediato si entraste como anfitrión (y con qué cuenta cobras). */
export default function HostChip() {
  const host = useHost();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  if (host === undefined) return <span className="host-chip ghost" aria-hidden style={{ width: 92 }} />;
  if (!host) {
    return <Link href="/anfitrion" className="host-chip login"><Icon name="users" size={16} /> Entrar</Link>;
  }

  const first = host.name.split(' ')[0];
  const ok = host.canReceive && host.phoneVerified !== false;
  async function logout() {
    await fetch('/api/host/logout', { method: 'POST' }).catch(() => {});
    announceHost(null); setOpen(false);
    if (location.pathname.startsWith('/anfitrion')) location.reload();
  }

  return (
    <div className="host-menu" ref={box}>
      <button className="host-chip on" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}
        aria-label={`Sesión de ${host.name}, ${host.kind === 'restaurant' ? 'restaurante' : 'anfitrión'}`}>
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <Avatar name={host.name} size={26} />
          <span className={`status-dot ${ok ? 'ok' : 'warn'}`} aria-hidden />
        </span>
        <span className="who">{first}<small>{host.kind === 'restaurant' ? 'Restaurante' : 'Anfitrión'}</small></span>
      </button>
      {open && (
        <div className="host-pop" role="menu">
          <div className="row" style={{ gap: 12, marginBottom: 12 }}>
            <Avatar name={host.name} size={44} />
            <span style={{ minWidth: 0 }}>
              <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{host.name}</b>
              <span className="small muted">Sesión iniciada · ···{host.phoneLast4}</span>
            </span>
          </div>
          <div className="stack" style={{ gap: 6, marginBottom: 12 }}>
            <span className={`pill ${host.phoneVerified ? 'ok' : 'warn'}`}><Icon name={host.phoneVerified ? 'shield' : 'phone'} size={14} /> {host.phoneVerified ? 'Celular verificado' : 'Celular sin verificar'}</span>
            <span className={`pill ${host.codiStatus === 'ACTIVE' || (host.canReceive && !host.clabeLast4) ? 'ok' : 'warn'}`}>
              <Icon name="bank" size={14} /> {host.clabeLast4 ? `CLABE ···${host.clabeLast4} · ${CODI[host.codiStatus ?? ''] ?? 'Registrada'}` : host.canReceive ? 'Cuenta principal' : 'Falta tu CLABE'}
            </span>
          </div>
          {host.kind === 'restaurant' && <Link role="menuitem" className="menu-item" href="/restaurante" onClick={() => setOpen(false)}><Icon name="table" size={18} /> <b>Panel de mesas</b></Link>}
          <Link role="menuitem" className="menu-item" href="/anfitrion" onClick={() => setOpen(false)}><Icon name="users" size={18} /> Mi cuenta</Link>
          <Link role="menuitem" className="menu-item" href="/nueva" onClick={() => setOpen(false)}><Icon name="receipt" size={18} /> {host.kind === 'restaurant' ? 'Abrir una mesa' : 'Nueva cuenta'}</Link>
          {host.kind === 'restaurant'
            ? <Link role="menuitem" className="menu-item" href="/anfitrion/mesas" onClick={() => setOpen(false)}><Icon name="qr" size={18} /> QR de mesas</Link>
            : <Link role="menuitem" className="menu-item" href="/renta" onClick={() => setOpen(false)}><Icon name="home" size={18} /> Nueva renta</Link>}
          <button role="menuitem" className="menu-item" onClick={logout}><Icon name="back" size={18} /> Salir</button>
        </div>
      )}
    </div>
  );
}
