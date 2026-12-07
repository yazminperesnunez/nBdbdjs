import Link from 'next/link';
import { DuckMark } from '@/components/Logo';
import RecentTables from '@/components/RecentTables';

export default function Home() {
  return (
    <main>
      <div className="hero-band">
        <DuckMark size={84} className="duck-pop" />
        <h1>Divide la cuenta sin hacerte pato</h1>
        <p style={{ margin: 0 }}>Escanea, marca lo tuyo y paga tu parte con CoDi en segundos. Sin instalar nada, sin importar tu banco.</p>
      </div>

      <div className="stack">
        <Link href="/nueva" className="btn">📸 Dividir una cuenta</Link>
        <Link href="/renta" className="btn secondary">🏠 Cobrar la renta a mis roomies</Link>
      </div>

      <RecentTables />

      <div className="card small">
        <h2>¿Cómo funciona?</h2>
        <ol className="muted" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Tú pagas la cuenta como siempre (o escaneas el QR de tu mesa).</li>
          <li>Le tomas foto al ticket y compartes el QR con la mesa.</li>
          <li>Cada quien toca lo que pidió y paga con CoDi desde su celular.</li>
          <li>El dinero llega directo a tu cuenta: QuackPay nunca lo toca.</li>
        </ol>
      </div>
      <p className="center small muted">🔒 Pagas desde la app de tu banco. Aquí nunca escribes tarjetas ni contraseñas.</p>
      <p className="center small"><Link href="/anfitrion">🏠 Soy anfitrión: mi cuenta y mis cuentas</Link></p>
      <p className="center small"><Link href="/anfitrion?tipo=restaurante">🍽️ Tengo un restaurante: que me paguen por mesa con CoDi</Link></p>
    </main>
  );
}
