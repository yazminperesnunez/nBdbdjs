/**
 * Isotipo de QuackPay: una moneda partida en dos; la mitad de arriba es la cabeza de un pato.
 * Dividir la cuenta + "no te hagas pato". Diseño original de formas geométricas simples.
 */
export function DuckMark({ size = 36, bg = true, className }: { size?: number; bg?: boolean; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="QuackPay">
      {bg && <rect width="512" height="512" rx="120" fill="#141E46" />}
      <path d="M338 182L458 208Q470 217 458 226L348 240Z" fill="#FF9F0A" />
      <path d="M85 294.1A156 156 0 0 1 391 236.7Z" fill="#FFB800" />
      <path d="M84.6 331L389.5 273.8A156 156 0 0 1 84.6 331Z" fill="#FFB800" />
      <circle cx="294" cy="196" r="19" fill="#141E46" />
    </svg>
  );
}

export function Wordmark() {
  return <span className="brand-name">Quack<b>Pay</b></span>;
}
