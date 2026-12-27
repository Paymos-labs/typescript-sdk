# Paymos TypeScript SDK — официальный серверный SDK

[English](../README.md) | [简体中文](README.zh-CN.md) | **Русский** | [Español](README.es.md) | [Deutsch](README.de.md) | [Türkçe](README.tr.md)

Официальный серверный SDK на TypeScript и JavaScript для [Paymos Merchant API](https://paymos.io/ru/docs/server-sdks): счета, выводы, балансы, а также постоянные кошельки для каждого клиента с лентой подтверждённых пополнений.

> Не используйте секретный API-ключ в браузерном или мобильном коде. Пакет предназначен для доверенных бэкендов на Node.js и serverless-сред с поддержкой Node.js `crypto`.

[![Видео: быстрый старт с Paymos API за 10 минут — от песочницы до подписанных вебхуков](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **Видеообзор (1:22, субтитры на 6 языках):** [Смотреть на YouTube](https://www.youtube.com/watch?v=aHQfHszuRBo)

## Установка

```bash
npm install @paymos/sdk
```

Требуется Node.js 22.12 или новее. Пакет поставляется в форматах ESM и CommonJS с типами TypeScript и без runtime-зависимостей.

## Быстрый старт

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

Передавайте суммы десятичными строками и никогда не приводите суммы из API к JavaScript `number`.

### Позиции заказа (`products[]`)

Передайте необязательный массив `products` (от 1 до 50 объектов `InvoiceProduct`), чтобы показать состав покупки на странице Hosted Checkout. Пропустите `products` или передайте `null`, чтобы выставить счёт только на общую сумму (`amount-only`).

Для каждой позиции нужны `title` (до 200 скалярных значений Unicode), положительный int32 `quantity` и десятичная строка `unitAmount` в валюте счёта; `description` (обычный текст, до 2000 скаляров) необязателен и допускает `null`. SDK сам переводит ключи в `snake_case` (`unit_amount`) и не отправляет по сети `description`, если переданы `null` или `undefined`.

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

- **Итоговая сумма берётся из `amount`:** `amount` задаёт точную сумму заказа (с учётом скидок, налогов и доставки) и никогда не пересчитывается из `sum(quantity * unitAmount)`.
- **Повторный запрос после первого успеха:** первый успешный вызов `create` фиксирует `order.products` на счёте. Повтор с тем же `externalOrderId` и неизменными `(amount, currency, network)` вернёт HTTP 200 с исходным `invoice` и исходным `order.products`, даже если `products[]` изменился. Смена `(amount, currency, network)` вернёт `409 Conflict` (`invoice_idempotency_conflict`). У старых счетов и счетов `amount-only` поле `order.products` отсутствует (`undefined`).
- **Вебхуки:** подписанные вебхуки по счетам не включают `products` — структура объекта `order` остаётся прежней.

## Идемпотентность

`invoices.create` и `withdrawals.create` используют `externalOrderId` запроса как ключ идемпотентности; `paymentChannels.create` опирается на пару (`projectId`, `externalId`). В `withdrawals.create` параметры при повторе проверяются строго: повтор с тем же `externalOrderId` и совпадающими параметрами вернёт HTTP `200` с заголовком `Idempotent-Replayed: true` и исходный вывод, а расхождение параметров выбросит `ConflictError` (`409 withdrawal_idempotency_conflict`) с `error.existingWithdrawalId` и `error.conflictingFields`. SDK не повторяет такие POST-запросы сам, поэтому при неопределённом исходе — таймауте, обрыве связи или падении процесса после отправки — повторите вызов с **тем же** `externalOrderId`.

Создайте ключ один раз на логический заказ с помощью `externalOrderId(prefix)`, сохраните его до первого запроса и переиспользуйте на всём сроке жизни заказа. Новый ключ при повторе того же заказа обойдёт идемпотентность и создаст вторую операцию — для вывода это означает повторную отправку средств.

## Списки и курсорная итерация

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

API использует непрозрачные однонаправленные курсоры. Второй аргумент `iterate` ограничивает максимальное число страниц на стороне клиента.

## Платёжные каналы

Платёжный канал — персональный набор многоразовых адресов пополнения для одного плательщика. Создайте канал, прочитайте его сети, а затем опрашивайте ленту подтверждённых пополнений и сохраняйте возвращённый курсор:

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

Лента и вебхук сообщают об одних и тех же пополнениях, поэтому оба потока должны идти через одну функцию `creditDeposit` с ключом по собственному `id` пополнения (`pcd_...`). Пример с SQL-хранилищем (`credited_deposits.deposit_id` — первичный ключ, синтаксис PostgreSQL):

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

Четыре детали, на которых спотыкаются, если действовать наугад:

- Повторный вызов с тем же `externalId` возвращает **тот же** канал — код `200` вместо `201`, и в обоих ответах лежит объект канала. Вызывайте метод на каждой оплате: повтор не создаёт дубль и не считается ошибкой.
- Поле `address` у сети **отсутствует, пока сеть не завершит выпуск адреса**, а после появления уже не меняется. Отсутствие адреса значит «ещё готовится», а не «адреса нет» — показывайте плательщику только те сети, где адрес уже есть.
- Отсутствующий `minimumDeposit` означает «сейчас нельзя рассчитать минимум», а не «минимума нет». Если принять его за ноль, клиент сможет отправить пополнение ниже актуального минимума, и оно не зачислится.
- `nextCursor` **никогда** не пустой, даже на странице без элементов. Сохраните его и продолжайте опрос с него. Не крутите цикл до `null`, как в `invoices.iterate`: такой цикл либо зависнет навечно, либо оборвётся на первой пустой странице и незаметно остановит сверку. Параметр `confirmedFrom` задаёт нижнюю границу только первого запроса — дальше продолжение идёт исключительно по сохранённому курсору.

## Каталог, курсы и методы оплаты

```ts
// Публичный каталог активов и сетей — GET /v1/catalog (без API-ключа и HMAC-заголовков)
const catalog = await paymos.catalog.get();

// Актуальные курсы — GET /v1/rates (ключ pk_ или rk_)
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// Методы оплаты проекта и paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods (ключ pk_)
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## Выводы и балансы

```ts
import { ConflictError } from "@paymos/sdk";

// Доступные сети, минимумы, комиссии и лимиты (ключ выплат rk_)
const options = await paymos.withdrawals.options();

// Предварительная оценка комиссии, состояния адреса (warm/cold) и блокеров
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
    maxFee: "2.00", // необязательный потолок комиссии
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

// После отправки транзакции элементы списка содержат txHash и explorerUrl
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

Для выводов нужен ключ выплат (`rk_test_...` или `rk_live_...`). Для рабочего ключа (`rk_live_*`) обязателен список IP, пока опциональный белый список адресов в «Балансе» выключен (после его включения адрес должен быть в белом списке). Поле `maxFee` защищает от роста комиссии (`409 withdrawal_fee_exceeded` с `error.actualFee` и `error.maxFee`).

## Вебхуки

Всегда проверяйте подпись по точному сырому телу запроса до разбора JSON:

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

Поле `eventId` определяет конкретную доставку, а не сам платёж. Paymos создаёт отдельное событие со своим `eventId` для каждого подписанного эндпоинта, и каждое следующее событие по тому же счёту или пополнению тоже получает новый `eventId`. Сохраняйте `eventId`, чтобы отсекать повторные доставки, но зачисление и выдачу заказа привязывайте к бизнес-идентификатору: счёту/заказу для событий счетов и `id` пополнения для событий каналов. Записывайте этот ключ в одной транзакции БД с изменением заказа или баланса.

`WebhookVerifier` принимает несколько подписей `v1` во время ротации секрета, сравнивает их за постоянное время и отклоняет метки времени вне допуска 5 минут по умолчанию.

### События пополнений платёжного канала

Все три события `payment_channel.deposit.*` несут в теле полный объект `PaymentChannelDeposit`, поэтому передавайте его параметром типа:

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**События `confirming` и `reorged` носят информационный характер и могут приходить не по порядку.** `confirming` способен прийти позже `confirmed` по тому же пополнению, а после `reorged` может прийти новый `confirmed`. Зачисляйте баланс только по `payment_channel.deposit.confirmed` при `isFinal === true` и не позволяйте информационным событиям откатывать статус уже подтверждённого пополнения. Если выдать товар на `confirming`, реорганизация блокчейна ещё может отменить транзакцию.

## Ошибки и повторные попытки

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

### 401 и 403 — разные проблемы

`AuthenticationError` (401) означает, что ключ отсутствует, повреждён или подпись не сходится — проверьте ключ или часы на сервере и остановите повторы. `PermissionError` (403) означает, что ключ принят, но запрос отклонён по другой причине, и охватывает две разные ситуации:

- **ключ не подходит для этого метода** — `payout_key_required`, `payment_key_required`, `forbidden`;
- **ключ верный, но отказывает состояние аккаунта или проекта** — `whitelist_required`, `merchant_suspended`, `widget_inactive`, `terminal_not_enabled`, `not_sandbox`.

Если пользователь указал адрес вывода, которого ещё нет в белом списке, это второй случай: с ключами всё в порядке, и будить дежурного инженера алертом не нужно. Всегда разбирайте `error.code`, прежде чем решать, как реагировать.

`PermissionError` наследует `AuthenticationError`, так что код, написанный до этого разделения, продолжит ловить 403 как раньше.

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

SDK повторяет ответы `429`, а ответы `5xx` — только для идемпотентных методов. Он никогда не повторяет вслепую POST-запрос с побочным эффектом после серверной ошибки.

## Ссылки

- [Документация API](https://paymos.io/ru/docs/server-sdks)
- [Счета](https://paymos.io/ru/docs/invoices/create)
- [Платёжные каналы](https://paymos.io/ru/docs/payment-channels/create)
- [Лента пополнений](https://paymos.io/ru/docs/payment-channel-deposits/list)
- [Выводы](https://paymos.io/ru/docs/withdrawals/create)
- [Вебхуки](https://paymos.io/ru/docs/webhooks)
- [Issues на GitHub](https://github.com/Paymos-labs/typescript-sdk/issues)

## Лицензия

MIT
