import { readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  authorizationHeader,
  ConflictError,
  Paymos,
  type Catalog,
  type CreateWithdrawalParams,
  type ProjectPaymentMethods,
  type Rates,
  type WithdrawalEstimate,
  type WithdrawalListItem,
  type WithdrawalOptions,
} from "../src/index.js";

const contract = JSON.parse(
  readFileSync(new URL("../conformance/contract.json", import.meta.url), "utf8"),
) as {
  vectors: {
    problem_details: {
      withdrawal_fee_exceeded: Record<string, unknown>;
      withdrawal_idempotency_conflict: Record<string, unknown>;
    };
    catalog: { get: { response: Record<string, unknown> } };
    rates: { get: { response: Record<string, unknown> } };
    projects: { payment_methods: { response: Record<string, unknown> } };
    withdrawals: {
      options: { response: Record<string, unknown> };
      estimate: { body: Record<string, unknown>; response: Record<string, unknown> };
      create_controls: { body: Record<string, unknown> };
    };
  };
};

describe("discovery and payout controls", () => {
  it("fetches GET /v1/catalog anonymously and keeps future networks/statuses forward-compatible", async () => {
    const wire = structuredClone(contract.vectors.catalog.get.response) as {
      items: Array<Record<string, unknown>>;
    };
    wire.items.push({
      currency: "EURC",
      network: "FUTURE_L2_NET",
      chain_id: 999999,
      token_decimals: 6,
      withdrawal_amount_precision: 6,
      contract_address: null,
      deposit_status: "future_deposit_status",
      withdrawal_status: "future_withdrawal_status",
      min_deposit: null,
      min_withdrawal: "0.000001",
    });

    const clock = vi.fn(() => 1_700_000_000_000);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify(wire), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
      }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock,
      retry: false,
    });

    const catalog: Catalog = await client.catalog.get();

    expect(clock).not.toHaveBeenCalled();
    expect(catalog.minInvoiceUsd).toBe("1.00");
    expect(catalog.maxInvoiceUsd).toBe("1000000.00");
    expect(catalog.fiatCurrencies).toEqual(["USD", "EUR"]);
    expect(catalog.items[0]).toMatchObject({
      currency: "USDT",
      network: "TRC20",
      chainId: 728126428,
      tokenDecimals: 6,
      withdrawalAmountPrecision: 6,
      contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
      depositStatus: "available",
      withdrawalStatus: "available",
      minDeposit: "1",
      minWithdrawal: "1",
    });
    expect(catalog.items[1]).toMatchObject({
      currency: "EURC",
      network: "FUTURE_L2_NET",
      depositStatus: "future_deposit_status",
      withdrawalStatus: "future_withdrawal_status",
      minWithdrawal: "0.000001",
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.paymos.io/v1/catalog");
    expect(init?.method).toBe("GET");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-request-timestamp")).toBeNull();
    expect(headers.get("accept")).toBe("application/json");
  });

  it("signs GET /v1/rates with sorted repeatable currency and fiat filters", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(contract.vectors.rates.get.response), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(contract.vectors.rates.get.response), { status: 200 }));
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock: () => 1_700_000_000_000,
      retry: false,
    });

    const rates: Rates = await client.rates.get({
      fiat: ["USD", "EUR"],
      currency: ["USDT", "USDC"],
    });
    await client.rates.get();

    expect(rates.items).toEqual([
      { currency: "USDT", fiat: "USD", rate: "1", asOf: 1766700000 },
    ]);

    const expectedQuery = "?currency=USDC&currency=USDT&fiat=EUR&fiat=USD";
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://api.paymos.io/v1/rates${expectedQuery}`);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(
      authorizationHeader("pk_test_key", "sk_test_secret", "1700000000", "GET", "/v1/rates", expectedQuery, ""),
    );
    expect(headers.get("x-request-timestamp")).toBe("1700000000");

    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.paymos.io/v1/rates");
  });

  it("URL-encodes project_id and decodes GET /v1/projects/{project_id}/payment-methods", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify(contract.vectors.projects.payment_methods.response), { status: 200 }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock: () => 1_700_000_000_000,
      retry: false,
    });

    const methods: ProjectPaymentMethods = await client.projects.paymentMethods("prj/a ?#");

    expect(methods).toEqual({
      projectId: "prj_1",
      isTest: false,
      minInvoiceUsd: "1.00",
      maxInvoiceUsd: "1000000.00",
      maxDepositUsd: "50000.00",
      customerFeePercent: 0,
      paymentWindowSeconds: 1800,
      fiatCurrencies: ["USD", "EUR"],
      items: [
        {
          currency: "USDT",
          network: "TRC20",
          chainId: 728126428,
          tokenDecimals: 6,
          contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
          status: "available",
          minDeposit: "1",
        },
      ],
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.paymos.io/v1/projects/prj%2Fa%20%3F%23/payment-methods",
    );
    expect(() => client.projects.paymentMethods("   ")).toThrow(TypeError);
  });

  it("decodes withdrawal options, estimates with forward-compatible blockers, maxFee, and list chain fields", async () => {
    const estimateWire = {
      ...contract.vectors.withdrawals.estimate.response,
      network: "FUTURE_CHAIN",
      destination_state: "future_warmth_state",
      blockers: ["whitelist_required", "future_policy_blocker"],
    };
    const listWire = {
      items: [
        {
          withdrawal_id: "wdr_1",
          external_order_id: "payout-order-1",
          status: "completed",
          is_final: true,
          is_test: false,
          amount: "10",
          fee: "0.85",
          currency: "USDT",
          network: "TRC20",
          destination_address: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
          tx_hash: "0xdeadbeef",
          explorer_url: "https://tronscan.org/#/transaction/0xdeadbeef",
          created_at: 1766700000,
          completed_at: 1766700060,
        },
      ],
      next_cursor: null,
    };

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(contract.vectors.withdrawals.options.response), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(estimateWire), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(estimateWire), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ withdrawal_id: "wdr_1" }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ withdrawal_id: "wdr_2" }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(listWire), { status: 200 }));

    const client = new Paymos({
      apiKey: "rk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock: () => 1_700_000_000_000,
      retry: false,
    });

    const options: WithdrawalOptions = await client.withdrawals.options();
    expect(options.isTest).toBe(false);
    expect(options.items[0]).toMatchObject({
      currency: "USDT",
      network: "TRC20",
      chainId: 728126428,
      tokenDecimals: 6,
      withdrawalAmountPrecision: 6,
      status: "available",
      minAmount: "1",
      fee: "0.85",
      coldDestinationFee: "1.7",
    });
    expect(options.limits).toEqual({
      maxAmountUsd: "50000.00",
      maxActive: 20,
      freeSlots: 19,
      whitelistRequired: false,
    });

    const estimate: WithdrawalEstimate = await client.withdrawals.estimate({
      currency: "USDT",
      network: "TRC20",
      destinationAddress: "TF5sU8ARfUXFwxrdHoQbnU8iEtmkuG8Mpk",
      amount: "10",
    });
    expect(estimate).toMatchObject({
      network: "FUTURE_CHAIN",
      minAmount: "1",
      fee: "1.7",
      coldDestinationFee: "1.7",
      destinationState: "future_warmth_state",
      pricedBlind: false,
      binding: false,
      estimatedAt: 1766700000,
      amount: "10",
      recipientAmount: "10",
      totalDebit: "11.7",
      availableBalance: "240.5",
      sufficientBalance: true,
      blockers: ["whitelist_required", "future_policy_blocker"],
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(
      contract.vectors.withdrawals.estimate.body,
    );

    await client.withdrawals.estimate({
      currency: "USDT",
      network: "TRC20",
      destinationAddress: null,
      amount: null,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      currency: "USDT",
      network: "TRC20",
    });

    const createWithMaxFee: CreateWithdrawalParams = {
      amount: "10",
      currency: "USDT",
      network: "TRC20",
      destinationAddress: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
      externalOrderId: "payout-order-1",
      maxFee: "1.00",
    };
    await client.withdrawals.create(createWithMaxFee);
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual(
      contract.vectors.withdrawals.create_controls.body,
    );

    await client.withdrawals.create({
      amount: "10",
      currency: "USDT",
      network: "TRC20",
      destinationAddress: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
      externalOrderId: "payout-order-2",
      maxFee: null,
    });
    const withoutMaxFeeBody = JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body)) as Record<string, unknown>;
    expect(Object.hasOwn(withoutMaxFeeBody, "max_fee")).toBe(false);

    const page = await client.withdrawals.list();
    const item: WithdrawalListItem | undefined = page.items[0];
    expect(item?.txHash).toBe("0xdeadbeef");
    expect(item?.explorerUrl).toBe("https://tronscan.org/#/transaction/0xdeadbeef");

    expectTypeOf<WithdrawalListItem["txHash"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<WithdrawalListItem["explorerUrl"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<CreateWithdrawalParams["maxFee"]>().toEqualTypeOf<string | null | undefined>();
  });

  it("throws ConflictError with RFC 9457 extension fields on 409 withdrawal conflicts", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(contract.vectors.problem_details.withdrawal_fee_exceeded), { status: 409 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(contract.vectors.problem_details.withdrawal_idempotency_conflict), { status: 409 }),
      );
    const client = new Paymos({
      apiKey: "rk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const baseParams: CreateWithdrawalParams = {
      amount: "10",
      currency: "USDT",
      network: "TRC20",
      destinationAddress: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7",
      externalOrderId: "payout-order-1",
      maxFee: "1.0",
    };

    const feeErr = await client.withdrawals.create(baseParams).catch((caught: unknown) => caught);
    expect(feeErr).toBeInstanceOf(ConflictError);
    expect((feeErr as ConflictError).code).toBe("withdrawal_fee_exceeded");
    expect((feeErr as ConflictError).actualFee).toBe("1.7");
    expect((feeErr as ConflictError).maxFee).toBe("1.0");
    expect((feeErr as ConflictError).existingWithdrawalId).toBeNull();
    expect((feeErr as ConflictError).conflictingFields).toEqual([]);

    const conflictErr = await client.withdrawals.create(baseParams).catch((caught: unknown) => caught);
    expect(conflictErr).toBeInstanceOf(ConflictError);
    expect((conflictErr as ConflictError).code).toBe("withdrawal_idempotency_conflict");
    expect((conflictErr as ConflictError).existingWithdrawalId).toBe("wdr_74BPZFhr9qy9Uz2fbRkdJX");
    expect((conflictErr as ConflictError).conflictingFields).toEqual(["amount", "network"]);
    expect((conflictErr as ConflictError).actualFee).toBeNull();
    expect((conflictErr as ConflictError).maxFee).toBeNull();
  });
});
