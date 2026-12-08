import type { Metadata } from 'next';
import Link from 'next/link';
import { DuckMark } from '@/components/Logo';
import Icon, { type IconName } from '@/components/Icon';
import HelpTip from '@/components/HelpTip';

export const metadata: Metadata = {
  title: 'Manual de usuario · QuackPay',
  description: 'Cómo dividir una cuenta, pagar tu parte, cobrar la renta y usar QuackPay en tu restaurante, paso a paso.',
};

type Step = { t: string; d: React.ReactNode };
type Section = { id: string; icon: IconName; tone: 'amber' | 'trust' | 'mint'; title: string; lead: string; groups: { label?: string; steps: Step[] }[]; extra?: React.ReactNode };

const SECTIONS: Section[] = [
  {
    id: 'dividir', icon: 'receipt', tone: 'amber', title: 'Dividir una cuenta',
    lead: 'Si organizas: subes el ticket, lo compartes con la mesa y ves en vivo quién ya pagó. El dinero llega directo a tu CLABE.',
    groups: [{ steps: [
      { t: 'Toca «Dividir una cuenta»', d: 'Si todavía no tienes cuenta de anfitrión, la app te pide crearla primero, para que nadie llegue al final sin poder cobrar.' },
      { t: 'Tómale foto al ticket', d: <>Con <b>Tomar foto del ticket</b> o <b>Subir fotos de la galería</b>. La app lee platillos y precios en tu celular; la foto no se sube a ningún lado.</> },
      { t: '¿Ticket largo?', d: 'Tómalo en partes, de arriba hacia abajo, encimando un poco cada foto (hasta 8). La app junta todo y quita lo repetido. También puedes capturarlo a mano.' },
      { t: 'Revisa y ajusta', d: 'Corrige nombres o precios, agrega o quita platillos. Si la suma no coincide con el total impreso, la app te avisa.' },
      { t: 'Tu nombre, la propina y cuándo pagas', d: <>Propina: Ninguna, 10%, 15% (sugerida), 20% u Otra (hasta 30%), repartida según lo que consumió cada quien. Elige <b>Ya pagué</b> (y les cobro después) o <b>Al final</b> (junto todo y pago).</> },
      { t: 'Comparte con la mesa', d: <>Toca <b>Crear y compartir con la mesa</b>. Enseña el QR o manda la liga por WhatsApp. Nadie instala nada.</> },
      { t: 'Mira en vivo', d: 'Ves quién entró y qué marcó cada quien. Cada pago llega con aviso, sonido y vibración: «Ana te pagó $412».' },
      { t: 'Cierra y cobra', d: <>Toca <b>Cerrar y cobrar a cada quien lo suyo</b>. Con los platillos sin dueño eliges: repartir entre los que faltan, me lo quedo yo, asignar a alguien o dividir parejo.</> },
      { t: '¡Cuenta saldada!', d: <>Al pagar todos ves el total, cuántos pagaron y en cuántos minutos se cerró. A quien falte, mándale <b>Recordarle por WhatsApp</b>.</> },
    ] }],
  },
  {
    id: 'pagar', icon: 'phone', tone: 'mint', title: 'Pagar tu parte',
    lead: 'Si te invitaron: escaneas, marcas lo tuyo y apruebas el cobro en la app de tu banco. No necesitas cuenta en QuackPay.',
    groups: [{ steps: [
      { t: 'Abre la liga o el QR', d: 'El que te compartieron en la mesa o por WhatsApp.' },
      { t: 'Escribe tu nombre', d: <>Toca <b>Entrar a la mesa</b>. Si ya habías entrado, elige tu nombre en <b>¿Quién eres?</b></> },
      { t: 'Toca lo que pediste', d: '¿Lo compartieron? Márquenlo varios y se divide solo. Ves cuánto te toca y quién ya pagó.' },
      { t: 'Paga tu parte', d: <>Espera a que cierren la cuenta, o toca <b>Ya terminé, pagar mi parte</b> para pagar de una vez.</> },
      { t: 'Escribe tu celular', d: 'El que tienes en la app de tu banco.' },
      { t: 'Apruébalo en tu banco', d: <>Te llega un aviso con el monto exacto. La pantalla cambia sola; si no, toca <b>Ya lo aprobé</b>.</> },
      { t: 'Listo: tu comprobante', d: 'Con clave de rastreo, para que nadie pregunte «¿sí me pagaste?».' },
    ] }],
    extra: (
      <div className="manual-note mint">
        <b>Otras formas de pagar</b>
        <ul>
          <li><b>Prefiero un QR CoDi</b>: escanéalo con la app de tu banco desde otro celular, o guarda la imagen y ábrela desde la opción CoDi de tu app.</li>
          <li><b>Usar otro número</b>: si el aviso debe llegar a otro celular.</li>
          <li>En restaurantes, además eliges tu <b>propina</b>, que es voluntaria.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'renta', icon: 'home', tone: 'trust', title: 'Cobrar la renta',
    lead: 'La renta se divide parejo entre tú y tus roomies, y puede cobrarse sola el mismo día de cada mes.',
    groups: [
      { label: 'Si cobras la renta', steps: [
        { t: 'Toca «Cobrar la renta»', d: 'Necesitas tu cuenta de anfitrión con CLABE.' },
        { t: 'Escribe los datos', d: 'La renta total, el concepto y tu nombre.' },
        { t: 'Agrega a tus roomies', d: 'La app muestra cuánto paga cada quien, parejo entre todos, tú incluida.' },
        { t: 'Elige el día de cobro', d: <>Deja marcado <b>Que se cobre sola cada mes</b> y elige el día (del 1 al 28).</> },
        { t: 'Comparte', d: <>Toca <b>Crear cobro y compartir</b> y manda la liga o el QR.</> },
        { t: 'Contrólalo cuando quieras', d: <>Puedes <b>pausar</b>, <b>reanudar</b> o <b>cobrar el siguiente mes ahora</b>.</> },
      ] },
      { label: 'Si eres roomie', steps: [
        { t: 'Paga tu parte', d: 'Abre la liga, elige tu nombre y paga con CoDi.' },
        { t: 'Activa el cobro automático', d: <>Al pagar, acepta <b>cóbrame automático cada mes</b>. El día de cobro te llega el aviso a tu banco y solo lo apruebas.</> },
        { t: 'Apágalo si quieres', d: 'Los meses siguientes pagas con la liga.' },
      ] },
    ],
  },
  {
    id: 'restaurante', icon: 'store', tone: 'mint', title: 'Modo restaurante',
    lead: 'Cada mesa tiene un QR fijo. Los comensales pagan su parte con CoDi directo a la cuenta del restaurante, sin terminal y sin comisión por transacción.',
    groups: [
      { label: 'Preparar el restaurante (una vez)', steps: [
        { t: 'Crea tu cuenta como restaurante', d: <>Toca <b>Tengo un restaurante</b> y elige <b>Restaurante</b>: nombre, número de mesas y RFC si quieres.</> },
        { t: 'Verifica tu celular y guarda tu CLABE', d: 'La del restaurante: ahí llega el dinero.' },
        { t: 'Imprime los QR', d: <>Entra a <b>Imprimir QR de las mesas</b> y pega cada QR en su mesa.</> },
      ] },
      { label: 'En el servicio', steps: [
        { t: 'Abre la cuenta de la mesa', d: <>Cuando pidan la cuenta: <b>Abrir cuenta de una mesa</b>, foto del ticket o captura, y el número de mesa.</> },
        { t: 'Los comensales pagan', d: 'Escanean el QR de su mesa, marcan lo suyo, eligen su propina y pagan con CoDi.' },
        { t: 'Se cierra sola', d: 'Ves en vivo quién marcó y quién pagó. Cuando entre todos cubren el consumo, la mesa se cierra sola.' },
        { t: '¿Alguien se fue sin pagar?', d: <>Toca <b>Cerrar mesa y cobrar lo que falta</b>: se reparte entre quienes no han pagado.</> },
      ] },
    ],
  },
  {
    id: 'anfitrion', icon: 'bank', tone: 'amber', title: 'Tu cuenta de anfitrión',
    lead: 'Para quien recibe el dinero. Se crea en 3 pasos, una sola vez, y sirve para todas tus cuentas, rentas y mesas.',
    groups: [{ steps: [
      { t: 'Crea tu cuenta', d: <>Entra por <b>¿Tú recibes el dinero?</b> y toca <b>Soy nuevo</b>. Elige <b>Persona</b> o <b>Restaurante</b>, escribe tu nombre y celular, y crea un PIN de 6 dígitos.</> },
      { t: 'Verifica tu celular', d: <>Toca <b>Mandar cobro de $0.01</b> y apruébalo en tu banco («QuackPay verificar celular»). Así nadie abre una cuenta con tu número.</> },
      { t: 'Guarda tu CLABE', d: <>Los 18 dígitos de tu cuenta (en tu app del banco, como «CLABE interbancaria») y el nombre del titular. Toca <b>Guardar mi CLABE</b>.</> },
    ] }],
    extra: (
      <>
        <p className="section-title" style={{ margin: '18px 0 8px' }}>El estado de tu CLABE</p>
        <div className="manual-status">
          <div className="s-gray"><b>Falta tu CLABE</b>Todavía no la guardas; no puedes cobrar.</div>
          <div className="s-warn"><b>En validación</b>Banxico la revisa (hasta 5 días hábiles). Te avisan aquí y por correo.</div>
          <div className="s-ok"><b>Activa ante Banxico</b>Ya puedes recibir pagos CoDi.</div>
          <div className="s-bad"><b>Banxico la rechazó</b>Revisa la CLABE y el titular, y guárdala de nuevo.</div>
        </div>
        <p className="section-title" style={{ margin: '18px 0 8px' }}>Desde tu cuenta también puedes</p>
        <ul className="manual-checks">
          <li>Ver y administrar <b>Mis vaquitas</b> desde cualquier celular.</li>
          <li>Crear una nueva cuenta, una nueva renta o abrir una mesa.</li>
          <li>Poner un <b>correo para avisos</b>: verificación, activación y cambios de CLABE.</li>
          <li><b>Cambiar tu CLABE</b>: se aplica en 24 horas. ¿No fuiste tú? Toca <b>No fui yo: cancelar el cambio</b>.</li>
          <li><b>Cerrar sesión en todos los celulares</b>.</li>
          <li>Si te equivocas de PIN 5 veces, la cuenta se bloquea 15 minutos.</li>
        </ul>
      </>
    ),
  },
];

const PROBLEMS: [string, React.ReactNode][] = [
  ['No me llegó el aviso del banco', <>Revisa que el número sea el de tu app del banco y que tengas CoDi activado. O toca <b>Prefiero un QR CoDi</b>.</>],
  ['Dice que mi celular no tiene CoDi', <>Actívalo en tu banco (sección CoDi o Cobros digitales) y toca <b>Ya lo activé, reintentar</b>, o paga con QR.</>],
  ['Ya aprobé y la pantalla no cambia', <>Espera unos segundos y toca <b>Ya lo aprobé</b>.</>],
  ['La foto no leyó los platillos', 'Toma otra foto con más luz y el ticket derecho, o captúralos a mano.'],
  ['La suma no coincide con el ticket', 'Revisa si falta o sobra un platillo, o corrige un precio.'],
  ['No llega el cobro de $0.01', <>Toca <b>No me llegó: mandar otro</b> y revisa que tu banco tenga CoDi activo.</>],
  ['No puedo abrir una cuenta para cobrar', <>Te falta verificar tu celular o guardar tu CLABE: toca <b>Completar mi cuenta</b>.</>],
  ['Banxico rechazó mi CLABE', 'Revisa los 18 dígitos y que el nombre del titular sea igual al de tu banco.'],
  ['Escaneé el QR de la mesa y no hay cuenta', 'El restaurante todavía no la abre; vuelve a escanear cuando pidan la cuenta.'],
  ['Alguien de la mesa no paga', <>Si organizas: <b>Recordarle por WhatsApp</b>. Si eres restaurante: <b>Cerrar mesa y cobrar lo que falta</b>.</>],
];

export default function Manual() {
  return (
    <main className="manual">
      <section className="hero-band">
        <DuckMark size={64} bg={false} />
        <h1 style={{ fontSize: '2rem', margin: '10px 0 6px' }}>Manual de usuario</h1>
        <p style={{ margin: '0 auto', maxWidth: 360 }}>Divide la cuenta y cobra la renta con CoDi. Cada quien paga su parte desde la app de su banco y el dinero llega directo a quien cobra.</p>
        <a className="btn" href="/manual-quackpay.pdf" download style={{ marginTop: 16 }}><Icon name="share" /> Descargar en PDF</a>
      </section>

      <p className="section-title">Antes de empezar</p>
      <div className="card stack">
        <div className="manual-who">
          <span className="ico trust"><Icon name="users" size={22} /></span>
          <div><b>Si vas a pagar tu parte</b><span>Necesitas un celular con CoDi activado en la app de tu banco. No necesitas cuenta: abre la liga o el QR que te compartieron.</span></div>
        </div>
        <div className="manual-who">
          <span className="ico amber"><Icon name="bank" size={22} /></span>
          <div><b>Si vas a recibir el dinero</b><span>Necesitas una cuenta de anfitrión: tu nombre, tu celular, un PIN de 6 dígitos y tu CLABE. Se hace una vez y es gratis.</span></div>
        </div>
        <HelpTip q="¿Qué es CoDi?">
          Es la forma de pagar del Banco de México. Viene en la app de casi todos los bancos (BBVA, Banorte, Santander y otros),
          a veces como «CoDi» o «Cobro digital». Al pagar te llega un aviso con el monto exacto y solo lo apruebas.
        </HelpTip>
      </div>

      <p className="section-title">¿Qué quieres aprender?</p>
      <nav className="stack" aria-label="Secciones del manual">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} className={`action ${s.tone === 'amber' ? 'primary' : 'trust'}`}>
            <span className="ico-wrap"><Icon name={s.icon} size={24} /></span>
            <span><span className="t">{s.title}</span><span className="d">{s.lead.split('. ')[0]}.</span></span>
            <Icon name="chevron" className="go" />
          </a>
        ))}
        <a href="#seguridad" className="action trust">
          <span className="ico-wrap"><Icon name="shield" size={24} /></span>
          <span><span className="t">Comprobantes y seguridad</span><span className="d">Clave de rastreo y lo que QuackPay nunca hace.</span></span>
          <Icon name="chevron" className="go" />
        </a>
        <a href="#problemas" className="action trust">
          <span className="ico-wrap"><Icon name="bell" size={24} /></span>
          <span><span className="t">Si algo falla</span><span className="d">Problemas comunes y qué hacer.</span></span>
          <Icon name="chevron" className="go" />
        </a>
      </nav>

      {SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="manual-section">
          <div className="manual-head">
            <span className={`ico ${s.tone}`}><Icon name={s.icon} size={26} /></span>
            <h2>{s.title}</h2>
          </div>
          <p className="muted">{s.lead}</p>
          {s.groups.map((g, gi) => (
            <div key={gi} className="card">
              {g.label && <h3 className="manual-label">{g.label}</h3>}
              <ol className={`manual-steps ${s.tone}`}>
                {g.steps.map((st) => (
                  <li key={st.t}><b>{st.t}</b><span>{st.d}</span></li>
                ))}
              </ol>
            </div>
          ))}
          {s.extra}
        </section>
      ))}

      <section id="seguridad" className="manual-section">
        <div className="manual-head">
          <span className="ico trust"><Icon name="shield" size={26} /></span>
          <h2>Comprobantes y seguridad</h2>
        </div>
        <p className="muted">Cada pago tiene su comprobante con monto, fecha, clave de rastreo SPEI, referencia y cuentas de origen y destino. Puedes copiar la clave, compartirlo o confirmarlo en la página oficial de Banxico (CEP).</p>
        <div className="card">
          <ul className="manual-checks">
            <li><b>Nunca te pide tu tarjeta ni tus contraseñas</b>: pagas en la app de tu banco.</li>
            <li><b>Nunca guarda tu dinero</b>: va directo de quien paga a la CLABE de quien cobra.</li>
            <li><b>Nunca sube las fotos del ticket</b>: se leen en tu celular.</li>
          </ul>
        </div>
      </section>

      <section id="problemas" className="manual-section">
        <div className="manual-head">
          <span className="ico amber"><Icon name="bell" size={26} /></span>
          <h2>Si algo falla</h2>
        </div>
        <div className="card stack">
          {PROBLEMS.map(([q, a]) => (
            <HelpTip key={q} q={q}>{a}</HelpTip>
          ))}
        </div>
      </section>

      <div className="center" style={{ marginTop: 28 }}>
        <a className="btn secondary" href="/manual-quackpay.pdf" download><Icon name="share" /> Descargar el manual en PDF</a>
        <p className="small muted" style={{ marginTop: 14 }}><Link href="/">Volver al inicio</Link></p>
      </div>
    </main>
  );
}
