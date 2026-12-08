# 🦆 QuackPay: divide y cobra con CoDi

**Divide la cuenta. Sin hacerte pato.** Le tomas foto al ticket, cada quien toca lo que pidió y paga su parte con CoDi desde su celular. El dinero llega directo a la cuenta de quien pagó. El restaurante no cambia nada y los amigos no instalan nada.

También sirve para **cobrar la renta a los roomies**: cada quien paga su parte con CoDi y tú ves la barra llenarse.

> Proyecto de hackatón. Web app (PWA) en Next.js + Supabase + [pey](https://pey.mx/api-codi) (API de CoDi®). En vivo en [quackpay.vercel.app](https://quackpay.vercel.app).
>
> QuackPay antes se llamaba «Vaquita». Por compatibilidad, las rutas de la API (`/api/vaquitas`), las tablas de la base de datos y algunos nombres internos del código conservan ese nombre.

---

## Cómo funciona

```
Organizador paga la cuenta → 📸 foto del ticket → la IA lee los platillos
        → comparte QR / WhatsApp → cada amigo marca lo suyo (en vivo)
        → organizador cierra la cuenta → cada amigo paga con CoDi (push a su app del banco)
        → webhook de pey → barra de progreso se llena sola → 🎉
```

| Pieza | Qué hace |
|---|---|
| `lib/split.ts` | División por platillo, compartidos con pesos ("2 de 3 tacos"), propina proporcional y parejo. En centavos, sin perder ni uno al redondear. |
| `lib/ocr.ts` + `lib/ocr-parse.ts` | **Lector propio de tickets**: OCR con Tesseract.js en el celular (gratis, sin API, la foto no sale del teléfono) + limpieza de la imagen + reglas para tickets mexicanos. |
| `lib/receipt.ts` | Respaldo opcional con IA de visión (solo si configuras `ANTHROPIC_API_KEY`). |
| `lib/pey/` | Cliente de pey, tipos y verificador de webhooks (adaptado de [pey-skill-codi](https://github.com/danterobles/pey-skill-codi), MIT). |
| `app/api/vaquitas/[id]/pay` | Crea el cobro CoDi por **push** (al celular) o **QR**, con `bankAccountId` del organizador. |
| `app/api/webhooks/pey` | Verifica firma (Standard Webhooks), deduplica, confirma contra la API y registra el pago. |
| `supabase/schema.sql` | Tablas, seguridad (RLS), función atómica `record_payment` y tiempo real. |

**Decisión clave:** la app **no custodia dinero**. Cada cobro CoDi se crea con la cuenta CLABE del organizador (modelo A de pey), así el dinero va de la cuenta del amigo a la del organizador. No usamos links de pago porque esos liquidan a la cuenta de la plataforma.

---

## Mejoras de diciembre (Opción A)

| Mejora | Qué hace |
|---|---|
| Teléfono sin CoDi | Si pey responde que el número no está registrado en Banxico, la app lo explica y ofrece **Pagar con QR** o **Ya lo activé, reintentar**. |
| **Ya terminé, pagar mi parte** | Cada persona congela y paga su parte sin esperar al organizador. La función SQL `lock_participant` lo aplica con un lock por cobro y una huella (`lockSnapshot`) para que dos personas congelando el mismo platillo nunca cobren de más. |
| Platillos sin dueño | Al cerrar, el organizador elige: repartir entre los que faltan, quedárselo o asignarlo a alguien. |
| Organizador paga antes o después | `organizer_pays`: "pago con mi tarjeta y cobro después" o "espero a juntar todo". |
| Avisos en vivo | "💸 Ana te pagó $412" con sonido (Web Audio) y vibración. |
| Resumen final | Personas, total y tiempo ("cerrada en 6 min") + botón Compartir. |

**Invariante:** la suma de lo que paga cada quien = cuenta + propina, exacto al centavo. Está cubierta por pruebas (incluida una con montos aleatorios y las 3 políticas).

**Migración:** `supabase/migrations/20261202_opcion_a.sql` (idempotente). Aplícala en Supabase → SQL Editor **antes** de desplegar este código. `supabase/schema.sql` ya incluye todo para proyectos nuevos.

## Para la gente, no para la empresa

| Función | Qué hace |
|---|---|
| **Comprobante con clave de rastreo** | Cada pago tiene su comprobante: monto, fecha, clave de rastreo SPEI y referencia. Se puede copiar, compartir por WhatsApp y verificar en el [CEP de Banxico](https://www.banxico.org.mx/cep/). Se acabó el "¿sí me pagaste?". |
| **Renta que se cobra sola** | Al crear la renta eliges el día de cobro. Cada mes se crea el cobro del mes con los mismos roomies y montos, y a quien aceptó "cóbrame automático" le llega el Mensaje de Cobro CoDi a su app del banco: solo lo aprueba. Lo puede apagar cuando quiera. |

- Cron diario de Vercel (`vercel.json`) → `GET /api/cron/rent`, protegido con `CRON_SECRET`.
- Botón **"Cobrar el siguiente mes ahora"** para el organizador (y para grabar el demo sin esperar al día 1).
- Migración: `supabase/migrations/20261203_renta_recurrente.sql`.

## Cuentas de anfitrión (para que cualquiera la use)

- Cualquiera se registra en **/anfitrion** con su **celular y un PIN de 6 dígitos** (el PIN se guarda con hash scrypt; 5 intentos fallidos bloquean 15 min). Sesión en cookie httpOnly.
- Guarda su **CLABE una sola vez**: se registra en pey y sirve para todos sus cobros (y para todos los meses de su renta). Banxico la activa en hasta 5 días hábiles; el aviso `bank.account.updated` actualiza su estado.
- Los cobros que crea con sesión llegan a su CLABE. Un cobro sin anfitrión puede dividir, pero **no cobra** hasta que su organizador lo conecte a su cuenta.
- La cuenta por defecto (`PEY_DEFAULT_BANK_ACCOUNT_ID`) solo la usa el anfitrión marcado `is_owner = true`: el dinero de un desconocido nunca llega a otra persona.
- Desde cualquier celular, el anfitrión ve y administra **Mis cobros**.
- Migración: `supabase/migrations/20261207_anfitriones.sql`.

## Modo restaurante (convive con el de amigos)

- Al registrarse en **/anfitrion**, el anfitrión elige **Persona** o **Restaurante** (RFC opcional; con RFC de persona moral la cuenta se registra como empresa).
- El restaurante abre la **cuenta de una mesa** (foto del ticket o captura). El restaurante **no es participante ni paga nada**.
- Cada comensal escanea el **QR fijo de su mesa** (`/mesa/<slug>/<mesa>`, hoja imprimible en `/anfitrion/mesas`), marca lo suyo, **elige su propina (voluntaria)** y paga con CoDi **directo a la CLABE del restaurante**.
- Cuando entre todos cubren la cuenta, **la mesa se cierra sola**. Si alguien no pagó, el mesero cierra y lo que falta se reparte entre quienes no han pagado.
- El mesero ve en vivo quién marcó y quién pagó cada platillo, con aviso "💸 Ana te pagó".
- Migración: `supabase/migrations/20261207_restaurantes.sql`.

## Ponerlo a correr (15 minutos)

### 1. Requisitos
- Node.js 22.6 o superior
- Cuenta gratis en [Supabase](https://supabase.com)
- Para cobros reales: cuenta en [pey](https://portal.mipey.mx) (si no, usa el modo demo)

### 2. Instalar
```bash
npm install
cp .env.example .env.local
```

### 3. Supabase
1. Crea un proyecto nuevo.
2. Ve a **SQL Editor**, pega todo `supabase/schema.sql` y dale **Run**.
3. En **Project Settings → API** copia la URL, la `anon key` y la `service_role key` a `.env.local`.

### 4. Modo demo (sin pey)
Deja `DEMO_MODE=true` y corre:
```bash
npm run dev
```
Abre http://localhost:3000. Al pagar aparece el botón **"Simular que el banco aprobó"**. Para probar desde tu celular en la misma red, usa la IP de tu compu (`http://192.168.x.x:3000`) o despliega en Vercel.

### 5. Cobros CoDi reales con pey
1. En [portal.mipey.mx/developers](https://portal.mipey.mx/developers) crea una **API key** ligada a una cuenta de pago `codi`.
2. Usa la **cuenta CLABE de prueba** de pey (se activa al instante; guía "Crear una API key" en docs.pey.mx) y pon su ID en `PEY_DEFAULT_BANK_ACCOUNT_ID`. Una CLABE real tarda hasta 5 días hábiles con Banxico.
3. En el engrane de la key → **Crear Webhook** con la URL `https://TU-DOMINIO/api/webhooks/pey` y copia el secreto a `PEY_WEBHOOK_SECRET`. En local usa un túnel (`ngrok http 3000`).
4. Pon `DEMO_MODE=false`.
5. Prueba con montos de **$0.01** (pey no tiene sandbox: todo es producción).

Si el webhook no llega, el botón **"Ya lo aprobé"** consulta a pey directamente (`/api/vaquitas/[id]/check`).

### 6. Desplegar en Vercel
```bash
npx vercel
```
Agrega las mismas variables de entorno en el dashboard de Vercel y actualiza `NEXT_PUBLIC_APP_URL` y la URL del webhook en pey.

### 7. Pruebas
```bash
npm test         # división, CLABE, montos, lectura de ticket y firma de webhooks
npm run typecheck
```

---

## Guion del demo (2 minutos)

1. **El problema (20 s):** "¿Quién ha pagado la cuenta y luego tuvo que andar cobrando por WhatsApp? Casi la mitad de los millennials prefiere pagar todo antes que cobrar."
2. **Foto (20 s):** pagas, le tomas foto al ticket y los platillos aparecen solos.
3. **La mesa (30 s):** dos compañeros escanean el QR desde su celular y tocan lo que pidieron. Todos ven en vivo quién marcó qué.
4. **Cobro (30 s):** cierras la cuenta. Un compañero pone su celular, le llega el cobro CoDi a su app del banco, lo aprueba (**$0.01 real**) y la barra se llena sola.
5. **Cierre (20 s):** "CoDi tiene millones de usuarios pero casi nadie lo usa: le faltaba un momento cotidiano. Nosotros se lo damos. Y el mismo motor sirve para renta, tandas y préstamos entre familia."

**Tip:** ten un cobro ya creado en otra pestaña por si el internet del lugar falla.

---

## Siguientes pasos (fuera del MVP)
- Token por participante, para que nadie pague o marque "a nombre de otro".
- Cola para webhooks (BullMQ, Inngest o QStash) y conciliación programada (`reconcile` del skill de pey).
- Recordatorios automáticos y renta recurrente cada mes.
- Tanda digital (revisar antes el tema legal y fiscal).
- Login del organizador para guardar su CLABE una sola vez.

## Créditos
- Integración con pey basada en [pey-skill-codi](https://github.com/danterobles/pey-skill-codi) de Dante Robles (MIT).
- CoDi® es una marca de Banco de México.
