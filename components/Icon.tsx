/** Íconos de línea de QuackPay (24×24, trazo 2). Reemplazan a los emojis para un look consistente. */
const P: Record<string, string> = {
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6 M9 16h3',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-6h4v6',
  store: 'M4 9l1.5-5h13L20 9 M4 9h16 M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0 M5 11v9h14v-9 M10 20v-5h4v5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5 M16 4.3a3.5 3.5 0 0 1 0 6.4 M18 14.8c2 .7 3.2 2.5 3.5 5.2',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 14h2 M14 18h2v2 M18 18h2v2h-2',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M11 18h2',
  bank: 'M3 9l9-5 9 5 M4 9h16 M6 9v8 M10 9v8 M14 9v8 M18 9v8 M3 20h18',
  share: 'M12 4v11 M7 9l5-5 5 5 M5 14v5h14v-5',
  chat: 'M4 5h16v11H9l-5 4z M8 10h8',
  lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  spark: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5L18 18 M6 18l2.5-2.5 M15.5 8.5L18 6',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12 M18 6L6 18',
  edit: 'M4 20h4l11-11-4-4L4 16z M13.5 6.5l4 4',
  chevron: 'M9 6l6 6-6 6',
  card: 'M3 6h18v12H3z M3 10h18',
  coins: 'M9 14a6 3 0 1 0 0-.1z M3 11v3c0 1.7 2.7 3 6 3s6-1.3 6-3v-3 M15 8.2c3.4.3 6 1.6 6 2.8v3c0 1.7-2.7 3-6 3',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M8.5 12l2.5 2.5 4.5-5',
  repeat: 'M4 12a8 8 0 0 1 14-5.3L20 9 M20 4v5h-5 M20 12a8 8 0 0 1-14 5.3L4 15 M4 20v-5h5',
  table: 'M3 9h18 M6 9v10 M18 9v10 M8 5h8',
};

export type IconName = keyof typeof P;

export default function Icon({ name, size = 20, stroke = 2, className, style }: {
  name: IconName; size?: number; stroke?: number; className?: string; style?: React.CSSProperties;
}) {
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <path d={P[name]} />
    </svg>
  );
}

/** Avatar de iniciales con color estable por nombre. */
const AV = ['#4F5BD5', '#00A57A', '#E08A00', '#D9467A', '#2B8FD8', '#7A55D9', '#C2513A', '#1C9C9C'];
export function Avatar({ name, size = 32, ring = false }: { name: string; size?: number; ring?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: AV[h % AV.length], boxShadow: ring ? '0 0 0 2px var(--card)' : undefined }}
      aria-hidden>{initials}</span>
  );
}

export function AvatarStack({ names, size = 30, max = 5 }: { names: string[]; size?: number; max?: number }) {
  const shown = names.slice(0, max);
  return (
    <span className="avatar-stack">
      {shown.map((n, i) => <Avatar key={`${n}-${i}`} name={n} size={size} ring />)}
      {names.length > max && <span className="avatar more" style={{ width: size, height: size, fontSize: size * 0.36 }}>+{names.length - max}</span>}
    </span>
  );
}
