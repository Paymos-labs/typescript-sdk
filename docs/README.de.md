# Paymos-SDK für TypeScript

[English](../README.md) | [简体中文](README.zh-CN.md) | [Русский](README.ru.md) | [Español](README.es.md) | **Deutsch** | [Türkçe](README.tr.md)

Offizielles serverseitiges TypeScript- und JavaScript-SDK für die [Paymos Merchant API](https://paymos.io/de/docs/server-sdks) — Rechnungen, Auszahlungen, Guthaben sowie statische kundenbezogene Wallets samt Feed bestätigter Einzahlungen.

> Verwenden Sie kein API-Secret in Browser- oder Mobile-Code. Dieses Paket richtet sich an vertrauenswürdige Node.js-Backends und Serverless-Laufzeiten mit Node.js-`crypto`-Unterstützung.

[![Video ansehen: Paymos-API-Schnellstart in 10 Minuten — Von der Sandbox bis zu signierten Webhooks](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **Video-Walkthrough (1:22, Untertitel in 6 Sprachen):** [Auf YouTube ansehen](https://www.youtube.com/watch?v=aHQfHszuRBo)

## Installation

```bash
npm install @paymos/sdk
```

Erfordert Node.js 22.12 oder neuer. Das Paket liefert ESM, CommonJS sowie TypeScript-Typdeklarationen und besitzt keine Runtime-Abhängigkeiten.

## Schnellstart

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

Verwenden Sie Dezimal-Strings für Geldbeträge. Konvertieren Sie API-Beträge niemals in JavaScript `number`.

### Produktpositionen (`products[]`)

Übergeben Sie optional ein `products`-Array (1 bis 50 `InvoiceProduct`-Einträge), um Kaufdetails im Hosted Checkout anzuzeigen. Lassen Sie `products` weg oder übergeben Sie `null` für eine reine Betragsrechnung (`amount-only`).

Jeder Eintrag erfordert `title` (<= 200 Unicode-Skalarwerte), einen positiven int32 `quantity` und einen Dezimal-String `unitAmount` (in der Rechnungswährung); `description` (Klartext, <= 2000 Skalarwerte) ist optional und darf `null` sein. Das SDK wandelt Schlüssel in `snake_case` (`unit_amount`) um und lässt `null`/`undefined`-Beschreibungen auf dem Wire weg.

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

- **Maßgebliches `amount`:** `amount` ist die exakte Bestellsumme (inklusive Rabatten, Steuern oder Versand) und wird niemals aus `sum(quantity * unitAmount)` neu berechnet.
- **Replay des ersten Erfolgs:** Das erste erfolgreiche `create` friert `order.products` auf der Rechnung ein. Ein erneuter Aufruf mit derselben `externalOrderId` und unverändertem `(amount, currency, network)` liefert HTTP 200 mit der ursprünglichen `invoice` und den ursprünglichen `order.products` zurück, selbst wenn `products[]` beim erneuten Versuch abweicht. Eine Änderung von `(amount, currency, network)` führt zu `409 Conflict` (`invoice_idempotency_conflict`). Ältere oder `amount-only`-Rechnungen lassen `order.products` weg (`undefined`).
- **Webhooks:** Signierte Rechnungs-Webhooks enthalten kein `products` (`order` behält seine bisherige Struktur).

## Idempotenz

`invoices.create` und `withdrawals.create` verwenden `externalOrderId` der Anfrage als Idempotenzschlüssel; `paymentChannels.create` nutzt (`projectId`, `externalId`) auf dieselbe Weise. Bei `withdrawals.create` prüft der Server die Parameter strikt: Eine Wiederholung mit derselben `externalOrderId` und identischen Parametern liefert HTTP `200` samt `Idempotent-Replayed: true` und die bestehende Auszahlung, während abweichende Parameter `ConflictError` (`409 withdrawal_idempotency_conflict`) mit `error.existingWithdrawalId` und `error.conflictingFields` auslösen. Das SDK wiederholt diese POST-Anfragen niemals automatisch; ein ungewisser Ausgang — Timeout, Verbindungsabbruch, Absturz nach dem Versand — wird gelöst, indem Sie den Aufruf mit **derselben** `externalOrderId` wiederholen.

Erzeugen Sie pro logischer Bestellung genau einmal einen Schlüssel mit `externalOrderId(prefix)`, speichern Sie ihn vor dem ersten Aufruf und verwenden Sie ihn während der gesamten Lebensdauer der Bestellung wieder. Ein neuer Schlüssel für einen Wiederholungsversuch derselben Bestellung umgeht die Idempotenz und erzeugt einen zweiten Vorgang — bei Auszahlungen eine zweite Auszahlung.

## Listen und Iterieren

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

Die API verwendet opake Vorwärts-Cursor. Das zweite Argument von `iterate` legt eine clientseitige Obergrenze für die Seitenanzahl fest.

## Payment Channels

Ein Payment Channel ist der wiederverwendbare Satz eigener Einzahlungsadressen eines Zahlers. Erstellen Sie ihn, lesen Sie seine Netzwerke aus und pollen Sie anschließend den Feed bestätigter Einzahlungen, wobei Sie den zurückgegebenen Cursor speichern:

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

Der Feed und der Einzahlungs-Webhook melden dieselben Einzahlungen; beide müssen daher über eine einzige `creditDeposit`-Funktion laufen, die über die eigene `id` (`pcd_...`) der Einzahlung geschlüsselt ist. Eine Skizze mit SQL-Datenbank (`credited_deposits.deposit_id` als Primärschlüssel; PostgreSQL-Syntax):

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

Vier Punkte, über die man leicht stolpert, wenn man rät:

- Das Wiederholen derselben `externalId` gibt **denselben** Channel zurück — `200` statt `201`, und beide Antworten enthalten den Channel. Rufen Sie die Methode ruhig bei jedem Checkout auf; eine Wiederholung ist weder ein Duplikat noch ein Fehler.
- Das Feld `address` eines Netzwerks fehlt, **bis die Bereitstellung abgeschlossen ist**, und ändert sich danach nie wieder. Fehlen bedeutet „noch nicht“, nicht „keine Adresse“ — bieten Sie dem Zahler nur die Netzwerke an, die bereits eine Adresse haben.
- Ein fehlendes `minimumDeposit` bedeutet „wir können aktuell kein Minimum nennen“, niemals „es gibt kein Minimum“. Wer es als Null interpretiert, nimmt Einzahlungen unterhalb des geltenden Minimums an, die niemals gutgeschrieben werden.
- `nextCursor` ist **niemals** leer, auch nicht auf einer Seite ohne Einträge. Speichern Sie ihn und setzen Sie beim nächsten Poll dort fort. Iterieren Sie nicht bis `null` wie bei `invoices.iterate`: Eine solche Schleife läuft entweder endlos oder bricht bei der ersten ruhigen Seite ab und lässt den Abgleich unbemerkt zurückfallen. `confirmedFrom` ist nur die Untergrenze für den ersten Abruf — danach erfolgt die Fortsetzung ausschließlich über den gespeicherten Cursor.

## Katalog, Wechselkurse und Zahlungsmethoden

```ts
// Öffentlicher Asset- und Netzwerkkatalog — GET /v1/catalog (ohne API-Key und HMAC-Header)
const catalog = await paymos.catalog.get();

// Wechselkurse — GET /v1/rates (Payment-Key pk_ oder Payout-Key rk_)
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// Projekt-Zahlungsmethoden und paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods (pk_-Schlüssel)
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## Auszahlungen und Guthaben

```ts
import { ConflictError } from "@paymos/sdk";

// Verfügbare Netzwerke, Mindestbeträge, Gebühren und Limits prüfen (Payout-Key rk_)
const options = await paymos.withdrawals.options();

// Zustandslose Gebühren- und Warm/Cold-Schätzung vor der Auszahlung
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
    maxFee: "2.00", // optionale Gebührenobergrenze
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

// Nach dem Broadcast enthalten Listeneinträge optional txHash und explorerUrl
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

Verwenden Sie für Auszahlungen einen Payout-Schlüssel (`rk_test_...` oder `rk_live_...`). Live-Schlüssel (`rk_live_*`) benötigen eine IP-Freigabeliste, solange die optionale Adress-Whitelist unter Balance ausgeschaltet ist (einmal aktiviert, müssen Zieladressen auf der Whitelist stehen). `maxFee` schützt vor Gebührensprüngen (`409 withdrawal_fee_exceeded` mit `error.actualFee` und `error.maxFee`).

## Webhooks

Verifizieren Sie stets den exakten unveränderten Raw-Request-Body, bevor Sie JSON parsen:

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

`eventId` identifiziert eine einzelne Zustellung, nicht eine Zahlung. Paymos erzeugt für jeden abonnierten Webhook-Endpunkt ein eigenes Event mit eigener `eventId`, und jedes spätere Event zu derselben Rechnung oder Einzahlung erhält ebenfalls eine eigene `eventId`. Speichern Sie `eventId`, um eine erneute Zustellung zu überspringen, verknüpfen Sie Geldflüsse und Bestellerfüllung aber mit der fachlichen Identität: Rechnung/Bestellung bei Rechnungs-Events, Einzahlungs-`id` bei Einzahlungs-Events. Schreiben Sie diesen Schlüssel in derselben Datenbanktransaktion wie die Bestell- oder Guthabenänderung.

Der Verifier akzeptiert während der Secret-Rotation mehrere `v1`-Signaturen, verwendet zeitkonstante Vergleiche und lehnt Zeitstempel außerhalb der Standardtoleranz von fünf Minuten ab.

### Einzahlungs-Events von Payment Channels

Alle drei `payment_channel.deposit.*`-Events tragen ein vollständiges `PaymentChannelDeposit` als Nutzlast; übergeben Sie es direkt als Typargument:

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**`confirming` und `reorged` sind rein hinweisend und können außerhalb der Reihenfolge eintreffen.** Ein `confirming` kann nach dem `confirmed` derselben Einzahlung ankommen, und ein `reorged` kann durch ein späteres `confirmed` überholt werden. Schreiben Sie ausschließlich bei `payment_channel.deposit.confirmed` mit `isFinal` gleich `true` gut, und lassen Sie niemals ein hinweisendes Event eine bereits bestätigte Einzahlung zurückstufen. Eine Gutschrift bei `confirming` gibt Ware gegen Guthaben frei, das ein Reorg noch rückgängig machen kann.

## Fehler und Wiederholungsversuche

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

### 401 und 403 sind unterschiedliche Probleme

`AuthenticationError` (401) bedeutet, dass Zugangsdaten fehlen, fehlerhaft formatiert sind oder nicht verifiziert werden können — korrigieren Sie den Schlüssel oder die Signatur-Uhrzeit und stellen Sie Wiederholungsversuche ein. `PermissionError` (403) bedeutet, dass der Schlüssel akzeptiert wurde, aber etwas anderes abgelehnt hat, und deckt zwei sehr unterschiedliche Fälle ab:

- **falscher Schlüsseltyp für diesen Aufruf** — `payout_key_required`, `payment_key_required`, `forbidden`;
- **Schlüssel ist gültig, der Konto- oder Projektstatus lehnt ab** — `whitelist_required`, `merchant_suspended`, `widget_inactive`, `terminal_not_enabled`, `not_sandbox`.

Gibt ein Kunde eine Auszahlungsadresse an, die noch nicht auf der Whitelist steht, liegt der zweite Fall vor: Ihre Zugangsdaten sind intakt, und deswegen die Rufbereitschaft zu alarmieren ist falsch. Werten Sie stets `error.code` aus, bevor Sie handeln.

`PermissionError` erbt von `AuthenticationError`, sodass vor dieser Aufteilung geschriebener Code 403 weiterhin wie gewohnt abfängt.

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

Das SDK wiederholt `429`-Antworten und wiederholt `5xx`-Fehler nur bei idempotenten Methoden. Es wiederholt nach einem Serverfehler niemals blind einen POST-Aufruf mit Seiteneffekten.

## Links

- [API-Dokumentation](https://paymos.io/de/docs/server-sdks)
- [Rechnungen](https://paymos.io/de/docs/invoices/create)
- [Payment Channels](https://paymos.io/de/docs/payment-channels/create)
- [Einzahlungs-Feed](https://paymos.io/de/docs/payment-channel-deposits/list)
- [Auszahlungen](https://paymos.io/de/docs/withdrawals/create)
- [Webhooks](https://paymos.io/de/docs/webhooks)
- [Issues](https://github.com/Paymos-labs/typescript-sdk/issues)

## Lizenz

MIT
