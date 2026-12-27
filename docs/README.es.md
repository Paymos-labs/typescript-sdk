# SDK de Paymos para TypeScript

[English](../README.md) | [简体中文](README.zh-CN.md) | [Русский](README.ru.md) | **Español** | [Deutsch](README.de.md) | [Türkçe](README.tr.md)

SDK oficial del lado del servidor en TypeScript y JavaScript para la [Paymos Merchant API](https://paymos.io/es/docs/server-sdks): facturas, retiros, saldos y billeteras estáticas por cliente con su feed de depósitos confirmados.

> No utilices un secreto de API en código de navegador ni móvil. Este paquete está diseñado para backends Node.js de confianza y entornos serverless con soporte de `crypto` de Node.js.

[![Ver vídeo: Inicio rápido de la API de Paymos en 10 minutos — Del Sandbox a los webhooks firmados](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **Recorrido en vídeo (1:22, subtítulos en 6 idiomas):** [Ver en YouTube](https://www.youtube.com/watch?v=aHQfHszuRBo)

## Instalación

```bash
npm install @paymos/sdk
```

Requiere Node.js 22.12 o superior. El paquete incluye ESM, CommonJS y declaraciones de tipos TypeScript, sin dependencias en tiempo de ejecución.

## Inicio rápido

```ts
import { Paymos, externalOrderId, type InvoiceProduct } from "@paymos/sdk";

const paymos = new Paymos({
  apiKey: process.env.PAYMOS_API_KEY!,
  apiSecret: process.env.PAYMOS_API_SECRET!,
});

// Mint the idempotency key once per logical order and persist it BEFORE
// the first call; every retry of this order must reuse the same value.
const orderId = externalOrderId("order");
await persistOrderKey(orderId);

// Compatible amount-only call (products omitted or null)
const invoice = await paymos.invoices.create({
  projectId: "prj_xxxxxxxxxxxx",
  amount: "49.95",
  currency: "USD",
  externalOrderId: orderId,
});

console.log(invoice.paymentUrl);
```

Usa cadenas decimales para importes monetarios. Nunca conviertas importes de la API al tipo `number` de JavaScript.

### Líneas de producto (`products[]`)

Pasa un array opcional `products` (de 1 a 50 elementos `InvoiceProduct`) para mostrar el detalle de compra en el checkout alojado. Omite `products` o pasa `null` para crear una factura solo por importe (`amount-only`).

Cada artículo requiere `title` (<= 200 valores escalares Unicode), un int32 positivo `quantity` y una cadena decimal `unitAmount` (en la divisa de la factura); `description` (texto plano, <= 2000 escalares) es opcional y admite `null`. El SDK convierte las claves a `snake_case` (`unit_amount`) y omite en la transmisión las descripciones `null`/`undefined`.

```ts
// 1-item invoice with optional description
const singleProduct: InvoiceProduct = {
  title: "Studio Pro",
  description: "One-month access",
  quantity: 2,
  unitAmount: "24.50",
};

const singleInvoice = await paymos.invoices.create({
  projectId: "prj_xxxxxxxxxxxx",
  amount: "47.00",
  currency: "USD",
  externalOrderId: externalOrderId("order"),
  products: [singleProduct],
});

// Multi-item cart including a minimal 3-field item (no description)
const cartInvoice = await paymos.invoices.create({
  projectId: "prj_xxxxxxxxxxxx",
  amount: "59.00",
  currency: "USD",
  externalOrderId: externalOrderId("order"),
  products: [
    singleProduct,
    {
      title: "Priority Support",
      quantity: 1,
      unitAmount: "12.00",
    },
  ],
});

for (const item of cartInvoice.order.products ?? []) {
  console.log(item.title, item.quantity, item.unitAmount);
}
```

- **`amount` autoritativo:** `amount` es el total exacto del pedido (incluidos descuentos, impuestos o envío) y nunca se recalcula a partir de `sum(quantity * unitAmount)`.
- **Reproducción del primer éxito:** la primera creación exitosa congela `order.products` en la factura. Repetir el mismo `externalOrderId` manteniendo `(amount, currency, network)` sin cambios devuelve HTTP 200 con la `invoice` original y los `order.products` originales, incluso si `products[]` varía en el reintento. Cambiar `(amount, currency, network)` devuelve `409 Conflict` (`invoice_idempotency_conflict`). Las facturas antiguas o `amount-only` omiten `order.products` (`undefined`).
- **Webhooks:** los webhooks firmados de facturas omiten `products` (`order` conserva su estructura previa).

## Idempotencia

`invoices.create` y `withdrawals.create` utilizan `externalOrderId` de la solicitud como clave de idempotencia; `paymentChannels.create` usa (`projectId`, `externalId`) del mismo modo. En `withdrawals.create`, la repetición valida estrictamente los parámetros: repetir el mismo `externalOrderId` con parámetros idénticos devuelve HTTP `200` con `Idempotent-Replayed: true` y el retiro existente, mientras que cambiar parámetros bajo el mismo `externalOrderId` lanza `ConflictError` (`409 withdrawal_idempotency_conflict`) con `error.existingWithdrawalId` y `error.conflictingFields`. El SDK nunca reintenta estos POST automáticamente, por lo que ante un resultado incierto —tiempo de espera agotado, caída de conexión o fallo tras el envío— debes volver a llamar con el **mismo** `externalOrderId`.

Genera una clave una sola vez por pedido lógico con `externalOrderId(prefix)`, persístela antes de la primera llamada y reutilízala durante todo el ciclo de vida del pedido. Generar una clave nueva al reintentar el mismo pedido elude la idempotencia y crea una segunda operación —en retiros, un segundo desembolso—.

## Listar e iterar

```ts
const page = await paymos.invoices.list({
  projectId: "prj_xxxxxxxxxxxx",
  status: ["paid", "paid_over"],
  limit: 50,
});

for await (const invoice of paymos.invoices.iterate({ status: ["paid"] }, 10)) {
  console.log(invoice.invoiceId);
}
```

La API utiliza cursores opacos de avance unidireccional. El segundo argumento de `iterate` fija un límite máximo de páginas en el cliente.

## Canales de pago

Un canal es el conjunto reutilizable de direcciones de depósito propio de un pagador. Créalo, lee sus redes y luego sondea el feed de depósitos confirmados persistiendo el cursor devuelto:

```ts
const channel = await paymos.paymentChannels.create({
  projectId: "prj_xxxxxxxxxxxx",
  externalId: "customer_42",
});

for (const rail of channel.networks) {
  console.log(rail.network, rail.status, rail.address ?? "not provisioned yet");
  for (const token of rail.tokens) {
    console.log(token.symbol, token.minimumDeposit ?? "minimum unavailable");
  }
}

const feed = await paymos.paymentChannelDeposits.read({ cursor: savedCursor, limit: 100 });
for (const deposit of feed.items) await creditDeposit(deposit); // one credit per deposit.id, see below
await saveCursor(feed.nextCursor);
```

El feed y el webhook de depósitos informan de los mismos depósitos, así que ambos deben pasar por una única función `creditDeposit` indexada por el propio `id` del depósito (`pcd_...`). Ejemplo con almacenamiento SQL (`credited_deposits.deposit_id` como clave primaria; sintaxis PostgreSQL):

```ts
async function creditDeposit(deposit: PaymentChannelDeposit): Promise<void> {
  if (!deposit.isFinal || deposit.projectId !== MY_PROJECT_ID || deposit.isTest !== MY_IS_TEST) return;
  await db.transaction(async (tx) => {
    // The insert and the balance update commit together or not at all. A second
    // delivery, a second endpoint's copy, or a re-read feed page inserts nothing.
    const inserted = await tx.query(
      "INSERT INTO credited_deposits (deposit_id, payer, amount) VALUES ($1, $2, $3::numeric) ON CONFLICT (deposit_id) DO NOTHING",
      [deposit.id, deposit.paymentChannelExternalId, deposit.net],
    );
    if (inserted.rowCount === 1) {
      await tx.query("UPDATE balances SET amount = amount + $1::numeric WHERE payer = $2", [
        deposit.net,
        deposit.paymentChannelExternalId,
      ]);
    }
  });
}
```

Cuatro detalles que suelen causar problemas a quien asume sin comprobar:

- Repetir el mismo `externalId` devuelve el **mismo** canal — `200` en lugar de `201`, y ambos cuerpos son un canal. Puedes llamarlo en cada checkout; repetir no crea un duplicado ni es un error.
- El campo `address` de una red está **ausente hasta que esa red completa su aprovisionamiento**, y no vuelve a cambiar una vez aparece. Ausente significa "todavía no", no "sin dirección": ofrece al pagador únicamente las redes que ya tengan dirección.
- Un `minimumDeposit` ausente significa "no podemos cotizar un mínimo en este momento", nunca "no hay mínimo". Tratar su ausencia como cero hace que el comercio acepte un depósito por debajo del mínimo activo que nunca se acreditará.
- `nextCursor` **nunca** está vacío, ni siquiera en una página sin elementos. Guárdalo y reanuda desde ahí en el siguiente sondeo. No hagas un bucle hasta que sea `null` como con `invoices.iterate`: ese bucle o gira indefinidamente o se detiene en la primera página vacía dejando la conciliación atrasada en silencio. `confirmedFrom` es únicamente el límite inferior del primer sondeo; después, el cursor guardado es el mecanismo de reanudación.

## Catálogo, tipos de cambio y métodos de pago

```ts
// Catálogo público de activos y redes — GET /v1/catalog (sin clave API ni cabeceras HMAC)
const catalog = await paymos.catalog.get();

// Tipos de cambio — GET /v1/rates (clave Payment pk_ o Payout rk_)
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// Métodos de pago del proyecto y paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods (clave pk_)
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## Retiros y saldos

```ts
import { ConflictError } from "@paymos/sdk";

// Consultar redes disponibles, mínimos, comisiones y límites (clave Payout rk_)
const options = await paymos.withdrawals.options();

// Estimación sin estado de comisión, destino warm/cold y bloqueos antes de retirar
const estimate = await paymos.withdrawals.estimate({
  currency: "USDT",
  network: "TRC20",
  destinationAddress: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
  amount: "50.00",
});
console.log(estimate.fee, estimate.destinationState, estimate.totalDebit, estimate.blockers);

// Same rule as invoices: one stable key per payout, persisted before the call.
const payoutId = externalOrderId("payout");
await persistPayoutKey(payoutId);

try {
  const withdrawal = await paymos.withdrawals.create({
    destinationAddress: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
    network: "TRC20",
    currency: "USDT",
    amount: "50.00",
    externalOrderId: payoutId,
    maxFee: "2.00", // límite máximo de comisión opcional
  });
  console.log(withdrawal.withdrawalId);
} catch (error) {
  if (error instanceof ConflictError) {
    if (error.code === "withdrawal_fee_exceeded") {
      console.error(error.actualFee, error.maxFee);
    } else if (error.code === "withdrawal_idempotency_conflict") {
      console.error(error.existingWithdrawalId, error.conflictingFields);
    }
  }
  throw error;
}

// Los elementos de withdrawals.list incluyen txHash y explorerUrl opcionales al difundirse
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

Usa una clave Payout (`rk_test_...` o `rk_live_...`) para retiros. Las claves Live (`rk_live_*`) exigen lista de IP permitidas mientras la lista blanca opcional de Saldo esté desactivada (si la activas, los destinos deben estar en la lista blanca). `maxFee` protege frente a subidas de comisión (`409 withdrawal_fee_exceeded` con `error.actualFee` y `error.maxFee`).

## Webhooks

Verifica siempre el cuerpo exacto sin procesar de la solicitud antes de analizar el JSON:

```ts
import { WebhookVerifier } from "@paymos/sdk";

const verifier = new WebhookVerifier(process.env.PAYMOS_WEBHOOK_SECRET!);
const event = verifier.constructEvent(
  request.headers.get("x-webhook-signature") ?? "",
  rawBody,
);

switch (event.eventType) {
  case "invoice.paid":
  case "invoice.paid_over":
    // Fulfil the order you stored for this invoice (event.data.order.externalId),
    // as a guarded state change: only an unpaid order moves to paid.
    break;
}
```

`eventId` identifica una entrega, no un pago. Paymos crea un evento independiente, con su propio `eventId`, para cada endpoint webhook suscrito al evento, y cada evento posterior sobre la misma factura o depósito también tiene su propio `eventId`. Guarda `eventId` para omitir reentregas, pero vincula el dinero y el cumplimiento de pedidos a la identidad de negocio: la factura/pedido en eventos de factura y el `id` del depósito en eventos de depósito. Registra esa clave en la misma transacción de base de datos que el cambio de pedido o saldo.

El verificador acepta múltiples firmas `v1` durante la rotación de secretos, realiza comparaciones en tiempo constante y rechaza marcas de tiempo fuera de la tolerancia predeterminada de cinco minutos.

### Eventos de depósito en canales de pago

Cada uno de los tres eventos `payment_channel.deposit.*` transporta un `PaymentChannelDeposit` completo como carga útil, así que pásalo como argumento de tipo:

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**`confirming` y `reorged` son informativos y pueden llegar desordenados.** Un `confirming` puede llegar después del `confirmed` del mismo depósito, y un `reorged` puede quedar superado por un `confirmed` posterior. Acredita únicamente en `payment_channel.deposit.confirmed` con `isFinal` en `true`, y nunca permitas que un evento informativo haga retroceder un depósito que ya sabes confirmado. Acreditar en `confirming` entrega mercancía contra fondos que una reorganización todavía puede revertir.

## Errores y reintentos

```ts
import { RateLimitError, ValidationError } from "@paymos/sdk";

try {
  await paymos.balances.get();
} catch (error) {
  if (error instanceof ValidationError) console.error(error.code, error.field, error.errors);
  if (error instanceof RateLimitError) console.error(error.retryAfterSeconds);
  throw error;
}
```

### 401 y 403 son problemas distintos

`AuthenticationError` (401) indica que la credencial falta, está mal formada o no puede verificarse: corrige la clave o el reloj de firma y deja de reintentar. `PermissionError` (403) significa que la credencial fue aceptada pero algo más rechazó la petición, y cubre dos situaciones muy distintas:

- **la clave no corresponde a esta llamada** — `payout_key_required`, `payment_key_required`, `forbidden`;
- **la clave es correcta, pero el estado de la cuenta o del proyecto dice que no** — `whitelist_required`, `merchant_suspended`, `widget_inactive`, `terminal_not_enabled`, `not_sandbox`.

Un cliente que introduce una dirección de retiro aún no incluida en la lista blanca pertenece al segundo caso: tus credenciales no tienen ningún problema y avisar al ingeniero de guardia por ellas es la reacción equivocada. Evalúa siempre `error.code` antes de decidir qué hacer.

`PermissionError` extiende `AuthenticationError`, por lo que el código escrito antes de esta separación sigue capturando errores 403 exactamente igual que antes.

```ts
import { PermissionError } from "@paymos/sdk";

try {
  await paymos.withdrawals.create(payload);
} catch (error) {
  if (error instanceof PermissionError) {
    if (error.code === "whitelist_required") return askCustomerToWhitelist();
    return alertOncall(error.code); // wrong key type, blocked IP, suspended merchant
  }
  throw error;
}
```

El SDK reintenta las respuestas `429` y solo reintenta errores `5xx` en métodos idempotentes. Nunca reintenta a ciegas un POST con efectos secundarios tras un error del servidor.

## Enlaces

- [Documentación de la API](https://paymos.io/es/docs/server-sdks)
- [Facturas](https://paymos.io/es/docs/invoices/create)
- [Canales de pago](https://paymos.io/es/docs/payment-channels/create)
- [Feed de depósitos](https://paymos.io/es/docs/payment-channel-deposits/list)
- [Retiros](https://paymos.io/es/docs/withdrawals/create)
- [Webhooks](https://paymos.io/es/docs/webhooks)
- [Incidencias (Issues)](https://github.com/Paymos-labs/typescript-sdk/issues)

## Licencia

MIT
