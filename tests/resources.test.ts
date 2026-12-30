import { readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { Paymos, type CreateInvoiceParams, type InvoiceProduct, type Order } from "../src/index.js";

const contract = JSON.parse(
  readFileSync(new URL("../conformance/contract.json", import.meta.url), "utf8"),
) as {
  vectors: {
    invoices: {
      create_single_product: {
        body: Record<string, unknown>;
        response: Record<string, unknown>;
      };
      create_multi_product: {
        body: Record<string, unknown>;
        response: Record<string, unknown>;
      };
      legacy_without_products: {
        body: Record<string, unknown>;
        response: Record<string, unknown>;
      };
      null_products: {
        body: Record<string, unknown>;
        response: Record<string, unknown>;
      };
    };
  };
};

describe("resource routes", () => {
  it("maps every Merchant API operation to the expected method, path, and body", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) =>
      new Response(String(input).endsWith("/v1/time") ? '{"server_time":1700000000}' : "{}", { status: 200 }));
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    await client.invoices.create({
      projectId: "prj_1",
      amount: "10.00",
      currency: "USD",
      externalOrderId: "order_1",
    });
    await client.invoices.get("inv/1");
    await client.invoices.list({ limit: 1 });
    await client.invoices.cancel("inv_1", "customer request");
    await client.invoices.confirmPayment("inv_1", { currency: "USDT", network: "tron" });
    await client.invoices.simulatePayment("inv_1", "paid");
    await client.withdrawals.create({
      destinationAddress: "address",
      network: "tron",
      currency: "USDT",
      amount: "5.00",
      externalOrderId: "payout_1",
    });
    await client.withdrawals.get("wdr_1");
    await client.withdrawals.list({ limit: 1 });
    await client.withdrawals.cancel("wdr_1", "merchant request");
    await client.withdrawals.simulateCompletion("wdr_1");
    await client.balances.get();
    const serverTime = await client.system.time();
    expect(serverTime.serverTime).toBe(1700000000);

    expect(fetchMock.mock.calls.map(([url, init]) => [init?.method, url, init?.body ?? null])).toEqual([
      ["POST", "https://api.paymos.io/v1/invoices", JSON.stringify({ project_id: "prj_1", amount: "10.00", currency: "USD", external_order_id: "order_1" })],
      ["GET", "https://api.paymos.io/v1/invoices/inv%2F1", null],
      ["GET", "https://api.paymos.io/v1/invoices?limit=1", null],
      ["POST", "https://api.paymos.io/v1/invoices/inv_1/cancel", JSON.stringify({ reason: "customer request" })],
      ["POST", "https://api.paymos.io/v1/invoices/inv_1/confirm-payment", JSON.stringify({ currency: "USDT", network: "tron" })],
      ["POST", "https://api.paymos.io/v1/sandbox/invoices/inv_1/simulate-payment", JSON.stringify({ stage: "paid" })],
      ["POST", "https://api.paymos.io/v1/withdrawals", JSON.stringify({ destination_address: "address", network: "tron", currency: "USDT", amount: "5.00", external_order_id: "payout_1" })],
      ["GET", "https://api.paymos.io/v1/withdrawals/wdr_1", null],
      ["GET", "https://api.paymos.io/v1/withdrawals?limit=1", null],
      ["POST", "https://api.paymos.io/v1/withdrawals/wdr_1/cancel", JSON.stringify({ reason: "merchant request" })],
      ["POST", "https://api.paymos.io/v1/sandbox/withdrawals/wdr_1/simulate-completion", null],
      ["GET", "https://api.paymos.io/v1/balances", null],
      ["GET", "https://api.paymos.io/v1/time", null],
    ]);

    // C8-07: GET /v1/time must be sent anonymously without HMAC signing headers.
    const timeInit = fetchMock.mock.calls.at(-1)?.[1];
    const timeHeaders = new Headers(timeInit?.headers);
    expect(timeHeaders.get("authorization")).toBeNull();
    expect(timeHeaders.get("x-request-timestamp")).toBeNull();
    expect(timeHeaders.get("accept")).toBe("application/json");
  });

  it("rejects empty or whitespace IDs before sending any HTTP request (C8-02)", () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Paymos({ apiKey: "pk_test_key", apiSecret: "sk_test_secret", fetch: fetchMock });

    for (const blank of ["", "   ", "\t\n"]) {
      expect(() => client.invoices.get(blank)).toThrow(TypeError);
      expect(() => client.invoices.cancel(blank, "reason")).toThrow(TypeError);
      expect(() => client.invoices.confirmPayment(blank, { currency: "USDT", network: "TRC20" })).toThrow(TypeError);
      expect(() => client.invoices.simulatePayment(blank, "paid")).toThrow(TypeError);
      expect(() => client.withdrawals.get(blank)).toThrow(TypeError);
      expect(() => client.withdrawals.cancel(blank, "reason")).toThrow(TypeError);
      expect(() => client.withdrawals.simulateCompletion(blank)).toThrow(TypeError);
      expect(() => client.refunds.get(blank)).toThrow(TypeError);
      expect(() => client.refunds.simulate(blank, "completed")).toThrow(TypeError);
      expect(() => client.paymentChannels.get(blank)).toThrow(TypeError);
      expect(() => client.paymentChannels.block(blank)).toThrow(TypeError);
      expect(() => client.paymentChannels.unblock(blank)).toThrow(TypeError);
      expect(() =>
        client.paymentChannels.simulateDeposit(blank, { amount: "10.00", currency: "USDT", network: "TRC20" }),
      ).toThrow(TypeError);
      expect(() => client.paymentChannelDeposits.get(blank)).toThrow(TypeError);
      expect(() => client.projects.paymentMethods(blank)).toThrow(TypeError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects '.' and '..' dot-segment IDs before sending any HTTP request (R9-A4-05)", () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Paymos({ apiKey: "pk_test_key", apiSecret: "sk_test_secret", fetch: fetchMock });

    for (const dotId of [".", "..", " . ", " .. ", "\t..\n"]) {
      expect(() => client.invoices.get(dotId)).toThrow(TypeError);
      expect(() => client.invoices.cancel(dotId, "reason")).toThrow(TypeError);
      expect(() => client.invoices.confirmPayment(dotId, { currency: "USDT", network: "TRC20" })).toThrow(TypeError);
      expect(() => client.invoices.simulatePayment(dotId, "paid")).toThrow(TypeError);
      expect(() => client.withdrawals.get(dotId)).toThrow(TypeError);
      expect(() => client.withdrawals.cancel(dotId, "reason")).toThrow(TypeError);
      expect(() => client.withdrawals.simulateCompletion(dotId)).toThrow(TypeError);
      expect(() => client.refunds.get(dotId)).toThrow(TypeError);
      expect(() => client.refunds.simulate(dotId, "completed")).toThrow(TypeError);
      expect(() => client.paymentChannels.get(dotId)).toThrow(TypeError);
      expect(() => client.paymentChannels.block(dotId)).toThrow(TypeError);
      expect(() => client.paymentChannels.unblock(dotId)).toThrow(TypeError);
      expect(() =>
        client.paymentChannels.simulateDeposit(dotId, { amount: "10.00", currency: "USDT", network: "TRC20" }),
      ).toThrow(TypeError);
      expect(() => client.paymentChannelDeposits.get(dotId)).toThrow(TypeError);
      expect(() => client.projects.paymentMethods(dotId)).toThrow(TypeError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects invalid local guards before sending a request", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Paymos({ apiKey: "pk_test_key", apiSecret: "sk_test_secret", fetch: fetchMock });

    expect(() => client.invoices.cancel("inv_1", " ")).toThrow("1 to 500");
    await expect(client.invoices.iterate({}, 0).next()).rejects.toThrow("positive integer");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serializes optional invoice products in snake_case without null optional keys and decodes Order.products", async () => {
    const vectors = contract.vectors.invoices;
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(vectors.create_single_product.response), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(vectors.create_multi_product.response), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(vectors.create_multi_product.response), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(vectors.legacy_without_products.response), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(vectors.null_products.response), { status: 201 }));
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const singleProduct: InvoiceProduct = {
      title: "Studio Pro",
      description: "One-month access",
      quantity: 2,
      unitAmount: "24.50",
    };
    const singleInvoice = await client.invoices.create({
      projectId: "prj_1",
      amount: "47.00",
      currency: "USD",
      externalOrderId: "order-product-single",
      products: [singleProduct],
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual(vectors.create_single_product.body);
    expect(singleInvoice.order.products).toEqual([singleProduct]);

    const multiProducts: InvoiceProduct[] = [
      singleProduct,
      {
        title: "Priority Support",
        quantity: 1,
        unitAmount: "12.00",
      },
    ];
    const multiInvoice = await client.invoices.create({
      projectId: "prj_1",
      amount: "59.00",
      currency: "USD",
      externalOrderId: "order-product-multi",
      products: multiProducts,
    });
    const multiBodyText = String(fetchMock.mock.calls[1]?.[1]?.body);
    expect(JSON.parse(multiBodyText)).toEqual(vectors.create_multi_product.body);
    expect(multiBodyText).not.toContain("unitAmount");
    expect(multiBodyText).not.toContain("image_url");
    expect(multiInvoice.order.products).toEqual([
      singleProduct,
      { title: "Priority Support", quantity: 1, unitAmount: "12.00" },
    ]);

    const nullableMinimal: InvoiceProduct = {
      title: "Priority Support",
      description: null,
      quantity: 1,
      unitAmount: "12.00",
    };
    await client.invoices.create({
      projectId: "prj_1",
      amount: "59.00",
      currency: "USD",
      externalOrderId: "order-product-multi",
      products: [singleProduct, nullableMinimal],
    });
    const strippedWire = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as {
      products: Array<Record<string, unknown>>;
    };
    expect(strippedWire).toEqual(vectors.create_multi_product.body);
    expect(Object.keys(strippedWire.products[1]!).sort()).toEqual(["quantity", "title", "unit_amount"]);
    // Caller objects remain unmutated.
    expect(nullableMinimal.description).toBeNull();

    const legacyInvoice = await client.invoices.create({
      projectId: "prj_1",
      amount: "30.00",
      currency: "USD",
      externalOrderId: "order-legacy-1",
    });
    const legacyWire = JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body)) as Record<string, unknown>;
    expect(legacyWire).toEqual(vectors.legacy_without_products.body);
    expect(Object.hasOwn(legacyWire, "products")).toBe(false);
    expect(legacyInvoice.order.products).toBeUndefined();

    const nullProductsInvoice = await client.invoices.create({
      projectId: "prj_1",
      amount: "30.00",
      currency: "USD",
      externalOrderId: "order-null-products-1",
      products: null,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body))).toEqual(vectors.null_products.body);
    expect(nullProductsInvoice.order.products).toBeUndefined();

    expectTypeOf<CreateInvoiceParams["products"]>().toEqualTypeOf<InvoiceProduct[] | null | undefined>();
    expectTypeOf<Order["products"]>().toEqualTypeOf<InvoiceProduct[] | undefined>();
    expectTypeOf<keyof InvoiceProduct>().toEqualTypeOf<"title" | "description" | "quantity" | "unitAmount">();
  });

  it("strips retired imageUrl/image_url keys from dynamic invoice products without mutating caller objects or stripping extra keys (BUG-1394)", async () => {
    const vectors = contract.vectors.invoices;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify(vectors.create_multi_product.response), { status: 201 }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const dynamicProductA = {
      title: "Studio Pro",
      description: "One-month access",
      quantity: 2,
      unitAmount: "24.50",
      imageUrl: "https://cdn.example/retired.png",
      sku: "SKU-001",
    };
    const dynamicProductB = {
      title: "Priority Support",
      description: null,
      quantity: 1,
      unitAmount: "12.00",
      image_url: null,
      imageUrl: "https://cdn.example/retired-2.png",
      customTag: "keep-me",
    };
    const snapshotA = JSON.stringify(dynamicProductA);
    const snapshotB = JSON.stringify(dynamicProductB);

    await client.invoices.create({
      projectId: "prj_1",
      amount: "59.00",
      currency: "USD",
      externalOrderId: "order-legacy-image-strip",
      products: [dynamicProductA as unknown as InvoiceProduct, dynamicProductB as unknown as InvoiceProduct],
    });

    const wireBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      products: Array<Record<string, unknown>>;
    };
    expect(wireBody.products).toEqual([
      {
        title: "Studio Pro",
        description: "One-month access",
        quantity: 2,
        unit_amount: "24.50",
        sku: "SKU-001",
      },
      {
        title: "Priority Support",
        quantity: 1,
        unit_amount: "12.00",
        custom_tag: "keep-me",
      },
    ]);
    for (const product of wireBody.products) {
      expect(Object.hasOwn(product, "image_url")).toBe(false);
      expect(Object.hasOwn(product, "imageUrl")).toBe(false);
    }
    // Caller objects remain byte-for-byte unmutated.
    expect(JSON.stringify(dynamicProductA)).toBe(snapshotA);
    expect(JSON.stringify(dynamicProductB)).toBe(snapshotB);
  });

  it("rejects non-adjacent A -> B -> A pagination cursor cycles", async () => {
    const pages = [
      { items: [{ invoice_id: "inv_1" }], next_cursor: "cur_a" },
      { items: [{ invoice_id: "inv_2" }], next_cursor: "cur_b" },
      { items: [{ invoice_id: "inv_3" }], next_cursor: "cur_a" },
    ];
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      const page = pages[calls++];
      return new Response(JSON.stringify(page), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    await expect(async () => {
      for await (const _ of client.invoices.iterate({}, 10)) {
        // consume until cycle error
      }
    }).rejects.toThrow(/pagination cursor/i);
    expect(calls).toBe(3);
  });
});
