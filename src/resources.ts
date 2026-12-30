import type { HttpClient } from "./http.js";
import { buildQuery, encodePathSegment } from "./signing.js";
import { omitNullishKeys, toWire } from "./wire.js";
import type {
  Balance,
  Catalog,
  ConfirmPaymentParams,
  CreateInvoiceParams,
  CreatePaymentChannelParams,
  CreateWithdrawalParams,
  CursorPage,
  EstimateWithdrawalParams,
  GetRatesParams,
  Invoice,
  InvoiceListItem,
  InvoiceProduct,
  ListInvoicesParams,
  ListPaymentChannelsParams,
  ListRefundsParams,
  ListWithdrawalsParams,
  PaymentChannel,
  PaymentChannelDeposit,
  PaymentChannelDepositFeedPage,
  ProjectPaymentMethods,
  Rates,
  ReadPaymentChannelDepositsParams,
  Refund,
  RefundListPage,
  RefundMode,
  SimulateDepositParams,
  Withdrawal,
  WithdrawalEstimate,
  WithdrawalListItem,
  WithdrawalOptions,
} from "./types.js";

export class InvoicesResource {
  constructor(private readonly http: HttpClient) {}

  create(params: CreateInvoiceParams): Promise<Invoice> {
    const payload = Array.isArray(params.products)
      ? { ...params, products: params.products.map(normalizeInvoiceProduct) }
      : params;
    return this.http.request("POST", "/v1/invoices", payload);
  }

  get(invoiceId: string): Promise<Invoice> {
    return this.http.request("GET", `/v1/invoices/${assertId(invoiceId, "invoiceId")}`);
  }

  list(params: ListInvoicesParams = {}): Promise<CursorPage<InvoiceListItem>> {
    return this.http.request("GET", "/v1/invoices", undefined, buildQuery(toWire(params) as Record<string, unknown>));
  }

  async *iterate(params: ListInvoicesParams = {}, maxPages = 100): AsyncGenerator<InvoiceListItem> {
    assertMaxPages(maxPages);
    let cursor = params.cursor;
    const seen = new Set<string>(cursor ? [cursor] : []);
    for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {
      const page = await this.list(cursor === undefined ? params : { ...params, cursor });
      yield* page.items;
      const next = page.nextCursor || undefined;
      if (next === undefined) return;
      if (seen.has(next)) throw new Error("Paymos API returned the same pagination cursor twice.");
      seen.add(next);
      cursor = next;
    }
  }

  cancel(invoiceId: string, reason: string): Promise<Invoice> {
    const encodedId = assertId(invoiceId, "invoiceId");
    assertReason(reason);
    return this.http.request("POST", `/v1/invoices/${encodedId}/cancel`, { reason });
  }

  confirmPayment(invoiceId: string, params: ConfirmPaymentParams): Promise<Invoice> {
    return this.http.request("POST", `/v1/invoices/${assertId(invoiceId, "invoiceId")}/confirm-payment`, params);
  }

  simulatePayment(invoiceId: string, stage: "paid" | "overpaid" | "underpay" | "cancel" | "paid_late"): Promise<Invoice> {
    return this.http.request("POST", `/v1/sandbox/invoices/${assertId(invoiceId, "invoiceId")}/simulate-payment`, {
      stage,
    });
  }
}

export class WithdrawalsResource {
  constructor(private readonly http: HttpClient) {}

  options(): Promise<WithdrawalOptions> {
    return this.http.request("GET", "/v1/withdrawals/options");
  }

  estimate(params: EstimateWithdrawalParams): Promise<WithdrawalEstimate> {
    return this.http.request(
      "POST",
      "/v1/withdrawals/estimate",
      omitNullishKeys(params, ["destinationAddress", "amount"]),
    );
  }

  create(params: CreateWithdrawalParams): Promise<Withdrawal> {
    return this.http.request("POST", "/v1/withdrawals", omitNullishKeys(params, ["maxFee"]));
  }

  get(withdrawalId: string): Promise<Withdrawal> {
    return this.http.request("GET", `/v1/withdrawals/${assertId(withdrawalId, "withdrawalId")}`);
  }

  list(params: ListWithdrawalsParams = {}): Promise<CursorPage<WithdrawalListItem>> {
    return this.http.request("GET", "/v1/withdrawals", undefined, buildQuery(toWire(params) as Record<string, unknown>));
  }

  async *iterate(params: ListWithdrawalsParams = {}, maxPages = 100): AsyncGenerator<WithdrawalListItem> {
    assertMaxPages(maxPages);
    let cursor = params.cursor;
    const seen = new Set<string>(cursor ? [cursor] : []);
    for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {
      const page = await this.list(cursor === undefined ? params : { ...params, cursor });
      yield* page.items;
      const next = page.nextCursor || undefined;
      if (next === undefined) return;
      if (seen.has(next)) throw new Error("Paymos API returned the same pagination cursor twice.");
      seen.add(next);
      cursor = next;
    }
  }

  cancel(withdrawalId: string, reason: string): Promise<Withdrawal> {
    const encodedId = assertId(withdrawalId, "withdrawalId");
    assertReason(reason);
    return this.http.request("POST", `/v1/withdrawals/${encodedId}/cancel`, { reason });
  }

  simulateCompletion(withdrawalId: string): Promise<Withdrawal> {
    return this.http.request(
      "POST",
      `/v1/sandbox/withdrawals/${assertId(withdrawalId, "withdrawalId")}/simulate-completion`,
    );
  }
}

export class RefundsResource {
  constructor(private readonly http: HttpClient) {}

  create(invoiceId: string, mode: RefundMode, externalOrderId: string): Promise<Refund> {
    return this.http.request("POST", "/v1/refunds", { invoiceId, mode, externalOrderId });
  }

  get(refundId: string): Promise<Refund> {
    return this.http.request("GET", `/v1/refunds/${assertId(refundId, "refundId")}`);
  }

  simulate(refundId: string, status: string): Promise<Refund> {
    const encodedId = assertId(refundId, "refundId");
    if (!["completed", "failed", "cancelled"].includes(status)) throw new TypeError("Invalid terminal refund status.");
    return this.http.request("POST", `/v1/sandbox/refunds/${encodedId}/simulate`, { status });
  }

  list(params: ListRefundsParams = {}): Promise<RefundListPage> {
    return this.http.request("GET", "/v1/refunds", undefined, buildQuery(toWire(params) as Record<string, unknown>));
  }
}

export class PaymentChannelsResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Create — or fetch. The same project plus external id answers 200 with the channel that
   * already exists instead of 201 with a duplicate; both are a channel, so a caller never
   * inspects the status. Safe to call on every checkout.
   */
  create(params: CreatePaymentChannelParams): Promise<PaymentChannel> {
    return this.http.request("POST", "/v1/payment-channels", params);
  }

  get(paymentChannelId: string): Promise<PaymentChannel> {
    return this.http.request("GET", `/v1/payment-channels/${assertId(paymentChannelId, "paymentChannelId")}`);
  }

  list(params: ListPaymentChannelsParams = {}): Promise<CursorPage<PaymentChannel>> {
    return this.http.request(
      "GET",
      "/v1/payment-channels",
      undefined,
      buildQuery(toWire(params) as Record<string, unknown>),
    );
  }

  /** An ordinary keyset list: its cursor is null on the last page, so this terminates. */
  async *iterate(params: ListPaymentChannelsParams = {}, maxPages = 100): AsyncGenerator<PaymentChannel> {
    assertMaxPages(maxPages);
    let cursor = params.cursor;
    const seen = new Set<string>(cursor ? [cursor] : []);
    for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {
      const page = await this.list(cursor === undefined ? params : { ...params, cursor });
      yield* page.items;
      const next = page.nextCursor || undefined;
      if (next === undefined) return;
      if (seen.has(next)) throw new Error("Paymos API returned the same pagination cursor twice.");
      seen.add(next);
      cursor = next;
    }
  }

  /** Returns the updated channel — block is not a void call. */
  block(paymentChannelId: string): Promise<PaymentChannel> {
    return this.http.request("POST", `/v1/payment-channels/${assertId(paymentChannelId, "paymentChannelId")}/block`);
  }

  unblock(paymentChannelId: string): Promise<PaymentChannel> {
    return this.http.request("POST", `/v1/payment-channels/${assertId(paymentChannelId, "paymentChannelId")}/unblock`);
  }

  /** Sandbox only — a production credential gets an error, not a deposit. */
  simulateDeposit(paymentChannelId: string, params: SimulateDepositParams): Promise<PaymentChannelDeposit> {
    return this.http.request(
      "POST",
      `/v1/sandbox/payment-channels/${assertId(paymentChannelId, "paymentChannelId")}/simulate-deposit`,
      params,
    );
  }
}

export class PaymentChannelDepositsResource {
  constructor(private readonly http: HttpClient) {}

  get(depositId: string): Promise<PaymentChannelDeposit> {
    return this.http.request("GET", `/v1/payment-channel-deposits/${assertId(depositId, "depositId")}`);
  }

  /**
   * Reads ONE page of the confirmed-deposit feed. Deliberately not called `list` and
   * deliberately without an auto-iterator: the feed has no end, and a helper that looped until
   * the cursor was empty would either loop forever or, worse, stop on the first quiet page and
   * leave the merchant's reconciliation silently behind. Store `nextCursor` and poll again.
   */
  read(params: ReadPaymentChannelDepositsParams = {}): Promise<PaymentChannelDepositFeedPage> {
    return this.http.request(
      "GET",
      "/v1/payment-channel-deposits",
      undefined,
      buildQuery(toWire(params) as Record<string, unknown>),
    );
  }
}

export class BalancesResource {
  constructor(private readonly http: HttpClient) {}

  get(): Promise<Balance[]> {
    return this.http.request("GET", "/v1/balances");
  }
}

export class SystemResource {
  constructor(private readonly http: HttpClient) {}

  /** Fetch server time anonymously without HMAC signing headers. */
  time(): Promise<{ serverTime: number }> {
    return this.http.request("GET", "/v1/time", undefined, "", false);
  }
}

export class CatalogResource {
  constructor(private readonly http: HttpClient) {}

  /** Fetch the public asset catalog anonymously without HMAC signing headers. */
  get(): Promise<Catalog> {
    return this.http.request("GET", "/v1/catalog", undefined, "", false);
  }
}

export class RatesResource {
  constructor(private readonly http: HttpClient) {}

  get(params: GetRatesParams = {}): Promise<Rates> {
    return this.http.request("GET", "/v1/rates", undefined, buildQuery(toWire(params) as Record<string, unknown>));
  }
}

export class ProjectsResource {
  constructor(private readonly http: HttpClient) {}

  paymentMethods(projectId: string): Promise<ProjectPaymentMethods> {
    return this.http.request("GET", `/v1/projects/${assertId(projectId, "projectId")}/payment-methods`);
  }
}

function assertId(value: string, name: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${name} must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    throw new TypeError(`${name} must be a non-empty string.`);
  }
  if (trimmed === "." || trimmed === "..") {
    throw new TypeError(`${name} must not be a dot path segment.`);
  }
  return encodePathSegment(value);
}

function assertReason(reason: string): void {
  if (typeof reason !== "string" || reason.trim() === "" || reason.length > 500) {
    throw new TypeError("Cancellation reason must contain 1 to 500 characters.");
  }
}

function assertMaxPages(maxPages: number): void {
  if (!Number.isSafeInteger(maxPages) || maxPages < 1) {
    throw new TypeError("maxPages must be a positive integer.");
  }
}

function normalizeInvoiceProduct(product: InvoiceProduct): InvoiceProduct {
  if (product === null || typeof product !== "object") return product;
  const normalized = { ...product } as InvoiceProduct & Record<string, unknown>;
  if (normalized.description == null) delete normalized.description;
  delete normalized.imageUrl;
  delete normalized.image_url;
  return normalized;
}
