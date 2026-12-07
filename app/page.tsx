import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <div className="hero center">
        <div className="logo" aria-hidden>🐮</div>
        <h1>Nunca más le cobres a tus amigos</h1>
        <p className="muted">Toma foto del ticket, cada quien marca lo suyo y paga su parte con CoDi en segundos. Sin importar su banco.</p>
      </div>

      <div className="stack">
        <Link href="/nueva" className="btn">📸 Dividir una cuenta</Link>
        <Link href="/renta" className="btn secondary">🏠 Cobrar la renta a mis roomies</Link>
      </div>

      <div className="card small">
        <h2>¿Cómo funciona?</h2>
        <ol className="muted" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Tú pagas la cuenta como siempre.</li>
          <li>Le tomas foto al ticket y compartes el QR con la mesa.</li>
          <li>Cada quien toca lo que pidió y paga con CoDi desde su celular.</li>
          <li>El dinero llega directo a tu cuenta. Tú solo ves la barra llenarse.</li>
        </ol>
      </div>
      <p className="center small muted">Tus amigos no necesitan instalar nada.</p>
      <p className="center small"><Link href="/anfitrion">🏠 Soy anfitrión: mi cuenta y mis vaquitas</Link></p>
      <p className="center small"><Link href="/anfitrion?tipo=restaurante">🍽️ Tengo un restaurante: que me paguen por mesa con CoDi</Link></p>
    </main>
  );
}
