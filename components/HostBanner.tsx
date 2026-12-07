'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

/** En las pantallas de crear: ¿a qué cuenta va a llegar el dinero? */
export default function HostBanner() {
  const [host, setHost] = useState<{ name: string; clabeLast4: string | null; canReceive: boolean } | null | undefined>(undefined);
  useEffect(() => {
    fetch('/api/host/me').then((r) => r.json()).then((j) => setHost(j.host ?? null)).catch(() => setHost(null));
  }, []);
  if (host === undefined) return null;
  if (host?.canReceive) {
    return <p className="small muted">💰 Recibes en {host.clabeLast4 ? `tu CLABE ···· ${host.clabeLast4}` : 'tu cuenta'} · <Link href="/anfitrion">{host.name}</Link></p>;
  }
  return (
    <p className="notice small">
      {host ? 'Guarda tu CLABE para poder cobrar. ' : 'Para recibir el dinero entra como anfitrión (se hace una vez). '}
      <Link href="/anfitrion">{host ? 'Guardar CLABE' : 'Entrar o registrarme'}</Link>
    </p>
  );
}
