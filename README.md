# Paymos TypeScript SDK

**English** | [简体中文](docs/README.zh-CN.md) | [Русский](docs/README.ru.md) | [Español](docs/README.es.md) | [Deutsch](docs/README.de.md) | [Türkçe](docs/README.tr.md)

Official server-side TypeScript and JavaScript SDK for the [Paymos Merchant API](https://paymos.io/docs/server-sdks) — invoices, withdrawals, balances, and static per-customer wallets with their confirmed-deposit feed.

> Do not use an API secret in browser or mobile code. This package targets trusted Node.js backends and serverless runtimes with Node.js crypto support.

[![Watch: Paymos API Quickstart in 10 Minutes — Sandbox to Signed Webhooks](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **Video walkthrough (1:22, subtitles in 6 languages):** [Watch on YouTube](https://www.youtube.com/watch?v=aHQfHszuRBo)

## Install

```bash
npm install @paymos/sdk
```

Node.js 22.12 or newer is required. The package ships ESM, CommonJS, and TypeScript declarations and has no runtime dependencies.

## Quick start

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

Use decimal strings for money. Never convert API amounts to JavaScript `number`.

### Product line items (`products[]`)

Pass an optional `products` array (1 to 50 `InvoiceProduct` items) to display purchase context on hosted checkout. Omit `products` or pass `null` for an `amount-only` invoice.

Each item requires `title` (<= 200 Unicode scalar values), positive int32 `quantity`, and decimal string `unitAmount` (in the invoice currency); `description` (plain text, <= 2000 scalars) is optional and nullable. The SDK converts keys to `snake_case` (`unit_amount`) and omits `null`/`undefined` descriptions on the wire.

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

- **Authoritative `amount`:** `amount` is the exact order total (including discounts, tax, or shipping) and is never recomputed from `sum(quantity * unitAmount)`.
- **First-success replay:** the first successful create freezes `order.products` on the invoice. Replaying the same `externalOrderId` with unchanged `(amount, currency, network)` returns HTTP 200 with the original `invoice` and original `order.products`, even if `products[]` differs on the retry. Changing `(amount, currency, network)` returns `409 Conflict` (`invoice_idempotency_conflict`). Legacy or `amount-only` invoices omit `order.products` (`undefined`).
- **Webhooks:** signed invoice webhooks omit `products` (`order` keeps its pre-existing shape).

## Idempotency

`invoices.create` and `withdrawals.create` use the request's `externalOrderId` as the
idempotency key; `paymentChannels.create` uses (`projectId`, `externalId`) the same way.
For `withdrawals.create`, parameters are strictly validated on replay: repeating the
same `externalOrderId` with identical parameters returns HTTP `200` with
`Idempotent-Replayed: true` and the existing withdrawal, whereas changing parameters under
the same `externalOrderId` throws `ConflictError` (`409 withdrawal_idempotency_conflict`)
with `error.existingWithdrawalId` and `error.conflictingFields`. The SDK never retries
these POSTs for you, so an unknown outcome — timeout, dropped connection, crash after
send — is resolved by calling again with the **same** `externalOrderId`.

Mint a key once per logical order with `externalOrderId(prefix)`, persist it before the
first call, and reuse it for that order's lifetime. Generating a fresh key for a rerun of
the same order bypasses idempotency and creates a second operation — for withdrawals, a
second payout.

## List and iterate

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

The API uses opaque forward-only cursors. The second `iterate` argument is a client-side maximum page count.

## Payment channels

A channel is one payer's own reusable set of deposit addresses. Create it, read its rails, then poll the confirmed-deposit feed and persist the cursor you get back:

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

The feed and the deposit webhook report the same deposits, so both must go through one
`creditDeposit` keyed by the deposit's own `id` (`pcd_...`). A sketch with a SQL store
(`credited_deposits.deposit_id` is the primary key; PostgreSQL syntax):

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

Four things that bite an integrator who guesses:

- Repeating the same `externalId` returns the **same** channel — `200` instead of `201`, and both bodies are a channel. Call it on every checkout; a repeat is not a duplicate and not an error.
- A rail's `address` is **absent until that rail finishes provisioning**, and never changes once it appears. Absent means "not yet", not "no address" — offer the payer only the rails that already have one.
- An absent `minimumDeposit` means "we cannot quote a minimum right now", not "there is no minimum". Treating absent as zero is how a merchant accepts a deposit that lands below the live minimum and is never credited.
- `nextCursor` is **never** empty, not even on a page with no items. Store it and resume from it on the next poll. Do not loop until it is null the way you would with `invoices.iterate`: that loop either spins forever or, worse, stops on the first quiet page and leaves the merchant's reconciliation silently behind. `confirmedFrom` is only the first poll's lower bound — after that the stored cursor is the resume mechanism.

## Discovery and exchange rates

```ts
// Public asset and network catalog — GET /v1/catalog (no API key / HMAC headers sent)
const catalog = await paymos.catalog.get();

// Exchange rates — GET /v1/rates (Payment pk_ or Payout rk_ key)
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// Project payment methods and paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods (pk_ key)
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## Withdrawals and balances

```ts
import { ConflictError } from "@paymos/sdk";

// Inspect available networks, minimums, fees, and limits (Payout rk_ key)
const options = await paymos.withdrawals.options();

// Stateless fee and warm/cold destination estimate before creating a payout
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
    maxFee: "2.00", // optional fee ceiling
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

// Withdrawal list items include optional txHash and explorerUrl once broadcast
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

Use a Payout key (`rk_test_...` or `rk_live_...`) for withdrawals. Live `rk_live_*` keys require an IP allowlist while the optional Balance withdrawal whitelist is off (once enabled on Balance, destinations must already be whitelisted). Passing `maxFee` guards against fee spikes (`409 withdrawal_fee_exceeded` with `error.actualFee` and `error.maxFee`).

## Webhooks

Always verify the exact raw request body before parsing JSON:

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

`eventId` identifies one delivery, not one payment. Paymos creates a separate event, with
its own `eventId`, for every webhook endpoint subscribed to the event, and every later
event about the same invoice or deposit has its own `eventId` too. Store
`eventId` to skip a redelivered request, but key money and fulfilment on the business
identity: the invoice/order for invoice events, the deposit `id` for deposit events.
Write that key in the same database transaction as the order or balance change.

The verifier accepts multiple `v1` signatures during secret rotation, uses constant-time comparison, and rejects timestamps outside the default five-minute tolerance.

### Payment-channel deposit events

The three `payment_channel.deposit.*` events each carry a full `PaymentChannelDeposit` as
their payload, so pass it as the type argument:

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**`confirming` and `reorged` are advisory and may arrive out of order.** A `confirming`
can land after the `confirmed` for the same deposit, and a `reorged` can be superseded by
a later `confirmed`. Credit only on `payment_channel.deposit.confirmed` with `isFinal`
true, and never let an advisory event regress a deposit you already know is confirmed.
Crediting on `confirming` releases goods against money a reorg can still take back.

## Errors and retries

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


### 401 and 403 are different problems

`AuthenticationError` (401) means the credential is absent, malformed or unverifiable — fix the
key or the signing clock, and stop retrying. `PermissionError` (403) means the credential was
accepted and something else refused, and it covers two very different situations:

- **the key is wrong for this call** — `payout_key_required`, `payment_key_required`,
  `forbidden`;
- **the key is fine, the account or project state says no** — `whitelist_required`,
  `merchant_suspended`, `widget_inactive`, `terminal_not_enabled`, `not_sandbox`.

A customer entering a payout address that is not whitelisted yet is the second kind: nothing is
wrong with your credentials, and paging the on-call engineer about them is the wrong move. Always
switch on `error.code` before deciding what to do.

`PermissionError` extends `AuthenticationError`, so code written before this split keeps catching
403 exactly as it did.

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

The SDK retries `429` responses and retries `5xx` only for idempotent methods. It never blindly retries a side-effecting POST after a server error.

## Links

- [API documentation](https://paymos.io/docs/server-sdks)
- [Invoices](https://paymos.io/docs/invoices/create)
- [Payment channels](https://paymos.io/docs/payment-channels/create)
- [Deposit feed](https://paymos.io/docs/payment-channel-deposits/list)
- [Withdrawals](https://paymos.io/docs/withdrawals/create)
- [Webhooks](https://paymos.io/docs/webhooks)
- [Issues](https://github.com/Paymos-labs/typescript-sdk/issues)

## License

MIT
