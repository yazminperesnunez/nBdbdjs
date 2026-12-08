'use client';

import Link from 'next/link';
import { useHost } from '@/lib/host-client';
import Icon, { Avatar } from './Icon';

/** En las pantallas de crear: con qué cuenta cobras (o que falta entrar). */
export default function HostBanner() {
  const host = useHost();
  if (host === undefined) return <div className="skeleton" style={{ height: 52, borderRadius: 16, margin: '6px 0 14px' }} />;
  // Sin cuenta o sin CLABE, HostGate ya explica qué hacer: aquí no repetimos el aviso.
  if (!host || !host.canReceive) return null;
  if (!host) {
    return (
      <div className="host-strip guest">
        <Icon name="users" size={20} />
        <span className="small">¿Tú vas a recibir el dinero? <b>Entra como anfitrión</b> (es una sola vez).</span>
        <Link href="/anfitrion" className="small">Entrar</Link>
      </div>
    );
  }
  if (!host.canReceive) {
    return (
      <div className="host-strip warn">
        <Avatar name={host.name} size={30} />
        <span className="small">Entraste como <b>{host.name.split(' ')[0]}</b>, pero falta {host.phoneVerified === false ? 'verificar tu celular y ' : ''}guardar tu CLABE.</span>
        <Link href="/anfitrion" className="small">Completar</Link>
      </div>
    );
  }
  return (
    <div className="host-strip ok">
      <Avatar name={host.name} size={30} />
      <span className="small">Cobras como <b>{host.name.split(' ')[0]}</b> · el dinero llega a {host.clabeLast4 ? <b>CLABE ···{host.clabeLast4}</b> : 'tu cuenta'}</span>
      <Icon name="shield" size={18} />
    </div>
  );
}
