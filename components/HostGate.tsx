'use client';

import Link from 'next/link';
import { useHost } from '@/lib/host-client';
import Duck3D from './Duck3D';
import Icon from './Icon';

/**
 * Antes de crear un cobro: quien recibe el dinero necesita su cuenta con CLABE.
 * Así nadie llega al final con la mesa sin poder pagar. Muestra el contenido solo cuando ya puede cobrar.
 */
export default function HostGate({ back, children }: { back: string; children?: React.ReactNode }) {
  const host = useHost();
  if (host === undefined) return <div className="skeleton" style={{ height: 220, borderRadius: 20, marginTop: 12 }} />;
  if (host && host.canReceive) return <>{children}</>;
  const next = `/anfitrion?volver=${encodeURIComponent(back)}`;
  return (
    <div className="card stack center rise" style={{ marginTop: 12 }}>
      <Duck3D mood="idle" size={150} />
      {!host ? (
        <>
          <h2 style={{ margin: 0 }}>Primero, ¿a dónde te llega el dinero?</h2>
          <p className="muted" style={{ margin: 0 }}>Crea tu cuenta una sola vez: tu nombre, tu celular y un PIN. Tarda un minuto y es gratis.</p>
          <Link href={next} className="btn">Crear mi cuenta o entrar <Icon name="arrow" /></Link>
          <p className="small muted" style={{ margin: 0 }}>¿Solo vas a pagar tu parte? No necesitas cuenta: abre la liga o el QR que te compartieron.</p>
        </>
      ) : (
        <>
          <h2 style={{ margin: 0 }}>Te falta un paso, {host.name.split(' ')[0]}</h2>
          <p className="muted" style={{ margin: 0 }}>{host.phoneVerified === false ? 'Verifica tu celular y guarda tu CLABE' : 'Guarda tu CLABE'} para que el dinero te llegue directo.</p>
          <Link href={next} className="btn">Completar mi cuenta <Icon name="arrow" /></Link>
        </>
      )}
    </div>
  );
}
