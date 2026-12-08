/** Ayuda en palabras sencillas que se abre al tocarla (sin JavaScript: funciona en cualquier celular). */
export default function HelpTip({ q, children }: { q: string; children?: React.ReactNode }) {
  return (
    <details className="help">
      <summary><span aria-hidden className="help-q">?</span>{q}</summary>
      <div className="help-a">{children}</div>
    </details>
  );
}
