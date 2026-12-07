/**
 * Isotipo de QuackPay: pato geométrico ámbar sobre índigo, con un "check" de pago aprobado en el ala.
 * Diseño original (formas simples), sin parecerse a ningún personaje.
 */
export function DuckMark({ size = 36, bg = true, className }: { size?: number; bg?: boolean; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="QuackPay">
      {bg && <rect width="512" height="512" rx="120" fill="#141E46" />}
      {/* cuerpo */}
      <path d="M96 318c0-58 52-96 128-96h96c62 0 104 30 118 70l26-26c6 70-40 140-150 140H214C142 406 96 372 96 318z" fill="#FFB800" />
      {/* cabeza */}
      <circle cx="190" cy="178" r="78" fill="#FFB800" />
      {/* pico */}
      <path d="M252 168c30-6 62-2 82 10 6 4 6 12 0 16-20 12-52 16-82 10z" fill="#FF8A00" />
      {/* ojo */}
      <circle cx="200" cy="160" r="14" fill="#141E46" />
      {/* ala = check de pago aprobado */}
      <path d="M200 316l42 38 86-84" fill="none" stroke="#141E46" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark() {
  return <span className="brand-name">Quack<b>Pay</b></span>;
}
