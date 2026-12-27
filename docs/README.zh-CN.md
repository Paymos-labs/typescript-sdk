# Paymos TypeScript SDK（官方服务端 SDK）

[English](../README.md) | **简体中文** | [Русский](README.ru.md) | [Español](README.es.md) | [Deutsch](README.de.md) | [Türkçe](README.tr.md)

[Paymos 商户稳定币支付 API](https://paymos.io/zh-hans/docs/server-sdks) 的官方服务端 TypeScript 与 JavaScript SDK — 涵盖发票收款、提现、余额查询，以及按客户分配的静态钱包（支付通道）与其已确认充值流。

> 切勿在浏览器前端或移动端代码中使用 API 密钥。本包仅面向具备 Node.js `crypto` 支持的可信 Node.js 后端与无服务器（Serverless）运行时。

[![观看视频：10 分钟 Paymos API 快速入门 — 从沙盒到签名 Webhook](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **视频演示（1:22，提供 6 种语言字幕）：** [在 YouTube 上观看](https://www.youtube.com/watch?v=aHQfHszuRBo)

## 安装

```bash
npm install @paymos/sdk
```

需要 Node.js 22.12 及以上版本。本包同时提供 ESM、CommonJS 产物及完整 TypeScript 类型声明，且零运行时依赖。

## 快速开始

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

所有金额一律使用十进制字符串表示。切勿将 API 金额转换为 JavaScript `number`。

### 商品明细行（`products[]`）

可通过可选参数 `products`（1 至 50 个 `InvoiceProduct` 条目）在托管收银台上展示商品明细；省略 `products` 或传入 `null` 即可创建兼容的纯金额（`amount-only`）发票。

每个条目必须包含 `title`（不超过 200 个 Unicode 标量值）、正 int32 整数 `quantity` 以及十进制字符串 `unitAmount`（采用发票计价币种）；`description`（纯文本，不超过 2000 个标量值）为可选且可空字段。SDK 会自动将键名转换为 `snake_case`（如 `unit_amount`），并在网络传输时省略值为 `null`/`undefined` 的 `description`。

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

- **以 `amount` 为权威总额：** `amount` 即为订单精确应付总额（含折扣、税费或运费），服务端绝不会根据 `sum(quantity * unitAmount)` 重新计算。
- **首次成功重放机制：** 首次创建成功即会冻结发票上的 `order.products`。使用相同 `externalOrderId` 且保持 `(amount, currency, network)` 不变再次调用时，即使重试中的 `products[]` 不同，接口仍会返回 HTTP 200 及原始 `invoice` 与原始 `order.products`。若修改了 `(amount, currency, network)`，则返回 `409 Conflict`（`invoice_idempotency_conflict`）。历史发票或纯金额发票不含 `order.products`（值为 `undefined`）。
- **Webhook：** 签名后的发票 Webhook 不包含 `products`（`order` 保持原有字段结构）。

## 幂等性

`invoices.create` 和 `withdrawals.create` 使用请求中的 `externalOrderId` 作为幂等键；`paymentChannels.create` 则使用 `(projectId, externalId)` 作为幂等键。对于 `withdrawals.create`，重放时会严格校验参数：使用相同的 `externalOrderId` 且参数完全一致时返回 HTTP `200`、`Idempotent-Replayed: true` 响应头以及原提现记录；若参数不一致则抛出 `ConflictError`（`409 withdrawal_idempotency_conflict`），可通过 `error.existingWithdrawalId` 和 `error.conflictingFields` 获取详情。SDK 绝不会替你自动重试这类 POST 请求，因此遇到结果未知的故障（超时、连接中断、发送后进程崩溃）时，应使用**同一个** `externalOrderId` 重新发起调用。

请为每笔逻辑订单使用 `externalOrderId(prefix)` 生成一次幂等键，在首次调用前将其持久化，并在该订单的整个生命周期中始终复用。若在重试同一订单时重新生成新键，会绕过幂等保护并创建第二笔操作——对于提现而言，这将导致重复出款。

## 分页列表与迭代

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

API 采用不透明的单向前进游标。`iterate` 的第二个参数用于设定客户端最大拉取页数上限。

## 支付通道（Payment channels）

支付通道是单个付款人专属的可复用充值地址集合。先创建通道并读取其各网络状态，再轮询已确认充值流并持久化返回的游标：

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

充值流与充值 Webhook 报告的是同一批充值记录，因此两条路径必须汇总到同一个按充值自身 `id`（`pcd_...`）去重的 `creditDeposit` 函数中。以下给出基于 SQL 数据库的参考实现（`credited_deposits.deposit_id` 为主键，PostgreSQL 语法）：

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

接入时容易因想当然而踩坑的四个细节：

- 重复传入相同的 `externalId` 会返回**同一个**通道——状态码为 `200` 而非 `201`，两次响应体都是通道对象。完全可以在每次结账时直接调用，重复调用既不会产生重复通道，也不是错误。
- 在某条网络完成地址分配之前，该网络的 `address` 字段**为空/缺失**；一旦生成便永不改变。缺失代表“尚未分配完成”，而不是“没有地址”——只应向付款人展示已生成地址的网络。
- `minimumDeposit` 缺失表示“当前暂时无法报价最小充值额”，绝不等于“没有最小额度”。将缺失当作 0 处理会导致商户放行低于实时最小额的充值，从而无法入账。
- `nextCursor` **永远**不为空，即便当前页没有任何记录也是如此。请保存该游标并在下次轮询时传入。切勿像 `invoices.iterate` 那样循环直到游标为 `null`：这种写法要么陷入死循环，要么在遇到第一个空页时就停下，导致商户对账悄悄滞后。`confirmedFrom` 仅用于首次轮询的下界；此后恢复进度一律依赖持久化保存的游标。

## 目录查询、汇率与项目支付方式

```ts
// 公开资产与网络目录 — GET /v1/catalog（不发送 API 密钥或 HMAC 请求头）
const catalog = await paymos.catalog.get();

// 实时汇率 — GET /v1/rates（支持 pk_ 或 rk_ 密钥）
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// 项目支付方式与 paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods（需要 pk_ 密钥）
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## 提现与余额

```ts
import { ConflictError } from "@paymos/sdk";

// 查询可用提现网络、最低限额、手续费与账户限额（需要出款密钥 rk_）
const options = await paymos.withdrawals.options();

// 提现前无状态预估手续费、warm/cold 地址状态与阻断项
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
    maxFee: "2.00", // 可选手续费上限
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

// 广播上链后，提现列表条目包含可选的 txHash 与 explorerUrl
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

提现必须使用出款密钥（Payout key，`rk_test_...` 或 `rk_live_...`）。在「余额」页的可选地址白名单关闭期间，正式环境 `rk_live_*` 密钥须配置 IP 白名单（开启地址白名单后，目标地址须已在白名单中）。传入 `maxFee` 可防止手续费超限（`409 withdrawal_fee_exceeded`，携带 `error.actualFee` 与 `error.maxFee`）。

## Webhook 签名验证

解析 JSON 之前，务必先使用精确的原始请求体（raw body）校验 HMAC-SHA256 签名：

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

`eventId` 标识的是**单次投递**，而不是单笔支付。对于订阅同一事件的每个 Webhook 端点，Paymos 都会生成独立事件和各自的 `eventId`，同一笔发票或充值的后续状态变更也各有新的 `eventId`。你可以保存 `eventId` 来跳过重复投递，但资金入账与订单履约必须以业务主键为准：发票事件按发票/订单号，充值事件按充值 `id`，并且将该业务键写入与订单更新或余额变动同一个数据库事务中。

校验器在密钥轮换期间支持多个 `v1` 签名，采用常量时间比较，并拒绝超出默认 5 分钟时间容差的请求。

### 支付通道充值事件

三种 `payment_channel.deposit.*` 事件的载荷均为完整的 `PaymentChannelDeposit`，可直接通过泛型参数指定类型：

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**`confirming` 与 `reorged` 仅作状态提示，且可能乱序到达。** 同一笔充值的 `confirming` 可能晚于 `confirmed` 到达，而 `reorged` 也可能被后续的 `confirmed` 覆盖。务必仅在收到 `payment_channel.deposit.confirmed` 且 `isFinal` 为 `true` 时入账，绝不要让提示性事件回退已确认的充值状态。若在 `confirming` 阶段就入账发货，一旦发生链重组（reorg），已发出的商品将面临资金回滚风险。

## 错误处理与重试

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

### 401 与 403 代表截然不同的问题

`AuthenticationError`（401）意味着凭证缺失、格式错误或无法验签——请修复密钥或服务器签名时钟，并立即停止重试。`PermissionError`（403）则表示凭证本身已通过校验，但因其他策略被拒，且涵盖两类完全不同的场景：

- **密钥类型与接口不匹配** — `payout_key_required`、`payment_key_required`、`forbidden`；
- **密钥无误，但账户或项目状态拒绝该操作** — `whitelist_required`、`merchant_suspended`、`widget_inactive`、`terminal_not_enabled`、`not_sandbox`。

客户填写了尚未加入白名单的提现地址即属于第二类：此时你的 API 凭证完全正常，为此触发值班告警是错误的做法。请务必先按 `error.code` 分支判断，再决定处理策略。

`PermissionError` 继承自 `AuthenticationError`，因此在此拆分之前编写的 403 捕获代码仍可保持兼容。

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

SDK 会自动重试 `429` 限流响应，但仅对幂等 HTTP 方法重试 `5xx` 服务端错误，绝不会在服务端报错后盲目重试带副作用的 POST 请求。

## 相关链接

- [API 文档](https://paymos.io/zh-hans/docs/server-sdks)
- [创建发票](https://paymos.io/zh-hans/docs/invoices/create)
- [创建支付通道](https://paymos.io/zh-hans/docs/payment-channels/create)
- [充值流列表](https://paymos.io/zh-hans/docs/payment-channel-deposits/list)
- [发起提现](https://paymos.io/zh-hans/docs/withdrawals/create)
- [Webhooks 指南](https://paymos.io/zh-hans/docs/webhooks)
- [问题反馈（Issues）](https://github.com/Paymos-labs/typescript-sdk/issues)

## 许可证

MIT
