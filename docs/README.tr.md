# Paymos TypeScript SDK — Resmi Sunucu Taraflı SDK

[English](../README.md) | [简体中文](README.zh-CN.md) | [Русский](README.ru.md) | [Español](README.es.md) | [Deutsch](README.de.md) | **Türkçe**

[Paymos Merchant API](https://paymos.io/tr/docs/server-sdks) için resmi sunucu taraflı TypeScript ve JavaScript SDK'sı — faturalar, çekimler, bakiyeler ve onaylanmış yatırım akışıyla birlikte müşteri bazlı statik cüzdanlar.

> API gizli anahtarını asla tarayıcı veya mobil uygulama kodunda kullanmayın. Bu paket, Node.js `crypto` desteğine sahip güvenilir Node.js arka uçları ve sunucusuz (*serverless*) çalışma zamanları için tasarlanmıştır.

[![İzle: 10 Dakikada Paymos API Hızlı Başlangıç — Sandbox'tan İmzalı Webhook'lara](https://i.ytimg.com/vi/aHQfHszuRBo/maxresdefault.jpg)](https://www.youtube.com/watch?v=aHQfHszuRBo)

> **Video anlatım (1:22, 6 dilde altyazılı):** [YouTube'da izle](https://www.youtube.com/watch?v=aHQfHszuRBo)

## Kurulum

```bash
npm install @paymos/sdk
```

Node.js 22.12 veya daha yeni bir sürüm gereklidir. Paket ESM, CommonJS ve TypeScript tip bildirimleriyle birlikte gelir ve çalışma zamanı bağımlılığı içermez.

## Hızlı başlangıç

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

Parasal tutarlar için ondalıklı metin (*decimal string*) kullanın. API tutarlarını asla JavaScript `number` türüne dönüştürmeyin.

### Ürün satır öğeleri (`products[]`)

Barındırılan ödeme sayfasında (*hosted checkout*) satın alma ayrıntılarını göstermek için isteğe bağlı bir `products` dizisi (1 ile 50 arasında `InvoiceProduct` öğesi) gönderin. Yalnızca tutar içeren (`amount-only`) bir fatura için `products` alanını eklemeyin veya `null` geçin.

Her öğe `title` (<= 200 Unicode skaler değeri), pozitif int32 `quantity` ve ondalıklı metin `unitAmount` (fatura para biriminde) gerektirir; `description` (düz metin, <= 2000 skaler) isteğe bağlıdır ve `null` olabilir. SDK, anahtarları `snake_case` (`unit_amount`) biçimine dönüştürür ve `null`/`undefined` açıklamaları ağ isteğinde göndermez.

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

- **Yetkili `amount` değeri:** `amount` kesin sipariş toplamıdır (indirimler, vergiler veya kargo dahil) ve hiçbir zaman `sum(quantity * unitAmount)` üzerinden yeniden hesaplanmaz.
- **İlk başarı tekrarı:** İlk başarılı oluşturma, fatura üzerindeki `order.products` alanını dondurur. Aynı `externalOrderId` ile değişmeyen `(amount, currency, network)` değerlerini yeniden göndermek, yeniden denemede `products[]` farklı olsa bile orijinal `invoice` ve orijinal `order.products` ile HTTP 200 döndürür. `(amount, currency, network)` değerlerini değiştirmek `409 Conflict` (`invoice_idempotency_conflict`) hatası verir. Eski veya `amount-only` faturalarda `order.products` bulunmaz (`undefined`).
- **Webhook'lar:** İmzalı fatura webhook'ları `products` alanını içermez (`order` önceki yapısını korur).

## İdempotans (*Idempotency*)

`invoices.create` ve `withdrawals.create` istekteki `externalOrderId` değerini idempotans anahtarı olarak kullanır; `paymentChannels.create` ise (`projectId`, `externalId`) çiftini aynı şekilde kullanır. `withdrawals.create` tekrarda parametreleri sıkı biçimde doğrular: aynı `externalOrderId` ve birebir aynı parametrelerle yapılan tekrar HTTP `200` ile `Idempotent-Replayed: true` başlığı ve mevcut çekimi döndürür; parametreler değişirse `ConflictError` (`409 withdrawal_idempotency_conflict`, `error.existingWithdrawalId` ve `error.conflictingFields`) fırlatılır. SDK bu POST çağrılarını sizin yerinize asla yeniden denemez; dolayısıyla belirsiz bir sonuç — zaman aşımı, kopan bağlantı, gönderim sonrası çökme — **aynı** `externalOrderId` ile tekrar çağrılarak çözülür.

Mantıksal sipariş başına `externalOrderId(prefix)` ile tek bir anahtar üretin, ilk çağrıdan önce kalıcı olarak kaydedin ve siparişin tüm yaşam döngüsü boyunca yeniden kullanın. Aynı siparişin yeniden çalıştırılmasında yeni bir anahtar üretmek idempotansı devre dışı bırakır ve ikinci bir işlem oluşturur — çekimlerde ikinci bir ödeme çıkışı anlamına gelir.

## Listeleme ve yineleme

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

API, yalnızca ileri yönlü opak imleçler (*cursor*) kullanır. `iterate` metodunun ikinci argümanı istemci tarafında azami sayfa sayısını sınırlar.

## Ödeme kanalları (*Payment channels*)

Ödeme kanalı, tek bir ödeyiciye ait yeniden kullanılabilir yatırma adresleri kümesidir. Kanalı oluşturun, ağlarını okuyun, ardından onaylanmış yatırım akışını yoklayın ve dönen imleci kalıcı olarak kaydedin:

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

Akış (*feed*) ve yatırım webhook'u aynı yatırımları bildirir; bu nedenle her ikisi de yatırımın kendi `id` (`pcd_...`) değerini anahtar alan tek bir `creditDeposit` fonksiyonundan geçmelidir. SQL veritabanı ile örnek bir taslak (`credited_deposits.deposit_id` birincil anahtardır; PostgreSQL söz dizimi):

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

Tahmin yürüten geliştiricileri sıkça yanıltan dört ayrıntı:

- Aynı `externalId` değerini tekrarlamak **aynı** kanalı döndürür — `201` yerine `200` döner ve her iki yanıt gövdesi de kanaldır. Her ödeme adımında çağırabilirsiniz; tekrarlamak ne kopya oluşturur ne de hata verir.
- Bir ağın `address` alanı **ilgili ağ tahsis edilene kadar bulunmaz** ve bir kez oluştuktan sonra asla değişmez. Yokluğu "adres yok" değil, "henüz hazır değil" demektir — ödeyiciye yalnızca adresi oluşmuş ağları sunun.
- Eksik bir `minimumDeposit` değeri "minimum yok" değil, "şu anda minimum fiyatlandırılamıyor" anlamına gelir. Bunu sıfır saymak, satıcının güncel minimumun altında kalan ve asla hesaba geçmeyecek bir yatırımı kabul etmesine yol açar.
- `nextCursor` hiçbir öğe içermeyen bir sayfada bile **asla** boş değildir. Değerini saklayın ve sonraki yoklamada buradan devam edin. `invoices.iterate` gibi `null` olana kadar döngü kurmayın: bu döngü ya sonsuza dek döner ya da ilk sessiz sayfada durarak mutabakatın sessizce geride kalmasına yol açar. `confirmedFrom` yalnızca ilk yoklamanın alt sınırıdır — sonrasında devam etme mekanizması saklanan imleçtir.

## Katalog, kurlar ve ödeme yöntemleri

```ts
// Herkese açık varlık ve ağ kataloğu — GET /v1/catalog (API anahtarı / HMAC başlığı olmadan)
const catalog = await paymos.catalog.get();

// Güncel kurlar — GET /v1/rates (Payment pk_ veya Payout rk_ anahtarı)
const rates = await paymos.rates.get({
  currency: ["USDT", "USDC"],
  fiat: ["USD", "EUR"],
});

// Proje ödeme yöntemleri ve paymentWindowSeconds — GET /v1/projects/{project_id}/payment-methods (pk_ anahtarı)
const methods = await paymos.projects.paymentMethods("prj_xxxxxxxxxxxx");
console.log(methods.paymentWindowSeconds, methods.items.length);
```

## Çekimler ve bakiyeler

```ts
import { ConflictError } from "@paymos/sdk";

// Uygun ağları, alt limitleri, komisyonları ve hesap limitlerini inceleyin (Payout rk_ anahtarı)
const options = await paymos.withdrawals.options();

// Çekim oluşturmadan önce durumsuz komisyon, warm/cold hedef ve engelleyici tahmini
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
    maxFee: "2.00", // isteğe bağlı komisyon tavanı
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

// Çekim ağa yayınlandıktan sonra liste öğelerinde txHash ve explorerUrl yer alır
const page = await paymos.withdrawals.list({ status: ["completed"], limit: 20 });
for (const item of page.items) console.log(item.withdrawalId, item.txHash, item.explorerUrl);

const balances = await paymos.balances.get();
```

Çekimler için bir Ödeme Çıkışı (*Payout*) anahtarı (`rk_test_...` veya `rk_live_...`) kullanın. Bakiye’deki isteğe bağlı adres beyaz listesi kapalıyken canlı `rk_live_*` anahtarlarında IP izin listesi zorunludur (açıldıktan sonra hedef adresler beyaz listede olmalıdır). `maxFee` komisyon artışlarına karşı koruma sağlar (`409 withdrawal_fee_exceeded`, `error.actualFee` ve `error.maxFee`).

## Webhook'lar

JSON ayrıştırmadan önce daima isteğin kesin ham gövdesini (*raw body*) doğrulayın:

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

`eventId` tek bir ödemeyi değil, tek bir teslimatı tanımlar. Paymos, olaya abone olan her webhook uç noktası için kendi `eventId` değerine sahip ayrı bir olay oluşturur; aynı fatura veya yatırıma ilişkin sonraki her olayın da kendi `eventId` değeri vardır. Yeniden gönderilen istekleri atlamak için `eventId` saklayın, ancak para ve sipariş teslimini iş kimliğine bağlayın: fatura olayları için fatura/sipariş, yatırım olayları için yatırım `id` değeri. Bu anahtarı sipariş veya bakiye değişikliğiyle aynı veritabanı işlemi (*transaction*) içinde yazın.

Doğrulayıcı, gizli anahtar rotasyonu sırasında birden çok `v1` imzasını kabul eder, sabit zamanlı karşılaştırma kullanır ve varsayılan beş dakikalık tolerans dışındaki zaman damgalarını reddeder.

### Ödeme kanalı yatırım olayları

Üç `payment_channel.deposit.*` olayının her biri yük olarak tam bir `PaymentChannelDeposit` taşır; bunu tip argümanı olarak geçin:

```ts
import type { PaymentChannelDeposit } from "@paymos/sdk";

const event = verifier.constructEvent<PaymentChannelDeposit>(signatureHeader, rawBody);

if (event.eventType === "payment_channel.deposit.confirmed" && event.data.isFinal) {
  await creditDeposit(event.data); // once per event.data.id, shared with the feed
}
```

**`confirming` ve `reorged` bilgilendiricidir ve sıra dışı ulaşabilir.** Aynı yatırım için bir `confirming` olayı `confirmed` olayından sonra gelebilir ve bir `reorged` olayı daha sonraki bir `confirmed` ile geçersiz kılınabilir. Yalnızca `isFinal` değeri `true` olan `payment_channel.deposit.confirmed` olayında bakiye ekleyin ve bilgilendirici bir olayın halihazırda onaylandığını bildiğiniz bir yatırımı geri almasına asla izin vermeyin. `confirming` aşamasında bakiye eklemek, bir zincir yeniden düzenlemesinin (*reorg*) geri alabileceği fonlara karşı ürün teslim etmek demektir.

## Hatalar ve yeniden denemeler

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

### 401 ve 403 farklı sorunlardır

`AuthenticationError` (401), kimlik bilgisinin eksik, bozuk veya doğrulanamaz olduğunu gösterir — anahtarı ya da imzalama saatini düzeltin ve yeniden denemeyi durdurun. `PermissionError` (403) ise kimlik bilgisinin kabul edildiğini ancak başka bir şeyin isteği reddettiğini ifade eder ve çok farklı iki durumu kapsar:

- **bu çağrı için yanlış anahtar türü** — `payout_key_required`, `payment_key_required`, `forbidden`;
- **anahtar doğru, ancak hesap veya proje durumu izin vermiyor** — `whitelist_required`, `merchant_suspended`, `widget_inactive`, `terminal_not_enabled`, `not_sandbox`.

Henüz beyaz listeye alınmamış bir çekim adresi giren müşteri ikinci türe örnektir: kimlik bilgilerinizde sorun yoktur ve bu yüzden nöbetçi mühendise alarm göndermek yanlış adımdır. Ne yapacağınıza karar vermeden önce her zaman `error.code` değerini kontrol edin.

`PermissionError`, `AuthenticationError` sınıfından türediği için bu ayrım öncesinde yazılan kod 403 hatalarını önceki gibi yakalamaya devam eder.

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

SDK, `429` yanıtlarını ve yalnızca idempotent metotlar için `5xx` hatalarını yeniden dener. Sunucu hatasından sonra yan etkili bir POST isteğini asla körü körüne yeniden denemez.

## Bağlantılar

- [API dokümantasyonu](https://paymos.io/tr/docs/server-sdks)
- [Faturalar](https://paymos.io/tr/docs/invoices/create)
- [Ödeme kanalları](https://paymos.io/tr/docs/payment-channels/create)
- [Yatırım akışı](https://paymos.io/tr/docs/payment-channel-deposits/list)
- [Çekimler](https://paymos.io/tr/docs/withdrawals/create)
- [Webhook'lar](https://paymos.io/tr/docs/webhooks)
- [Sorun Bildirimi (Issues)](https://github.com/Paymos-labs/typescript-sdk/issues)

## Lisans

MIT
