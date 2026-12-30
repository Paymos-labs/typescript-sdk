import { describe, expect, it, vi } from "vitest";
import { ApiError, ConfigurationError, Paymos, RateLimitError } from "../src/index.js";

describe("Paymos client", () => {
  it("signs the exact list query and returns a cursor page", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ items: [], next_cursor: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock: () => 1_700_000_000_000,
      retry: false,
    });

    await expect(client.invoices.list({ status: ["paid_over", "paid"], limit: 50 })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.paymos.io/v1/invoices?limit=50&status=paid&status=paid_over");
    expect(new Headers(init?.headers).get("authorization")).toMatch(/^HMAC-SHA256 pk_test_key:/);
  });

  it("maps nested wire response fields to idiomatic camelCase", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        invoice_id: "inv_1",
        payment_url: "https://paymos.io/invoice/inv_1",
        order: { external_id: "order_1", client_id: "customer_1" },
      })),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const invoice = await client.invoices.get("inv_1");

    expect(invoice).toMatchObject({
      invoiceId: "inv_1",
      paymentUrl: "https://paymos.io/invoice/inv_1",
      order: { externalId: "order_1", clientId: "customer_1" },
    });
  });

  it("does not silently overwrite colliding field names", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });
    const params = {
      projectId: "prj_1",
      amount: "10.00",
      currency: "USD",
      externalOrderId: "order_1",
      external_order_id: "collision",
    };

    await expect(client.invoices.create(params)).rejects.toThrow("Duplicate Paymos field");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps RFC 9457 rate limit responses", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        type: "about:blank",
        title: "Too Many Requests",
        status: 429,
        detail: "Retry later.",
        code: "rate_limited",
      }), {
        status: 429,
        headers: { "retry-after": "7" },
      }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const error = await client.balances.get().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).code).toBe("rate_limited");
    expect((error as RateLimitError).retryAfterSeconds).toBe(7);
  });

  it("iterates cursor pages without accepting a repeated cursor", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ invoice_id: "inv_1" }], next_cursor: "next" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ invoice_id: "inv_2" }], next_cursor: null })));
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const ids: string[] = [];
    for await (const invoice of client.invoices.iterate({}, 2)) ids.push(invoice.invoiceId);
    expect(ids).toEqual(["inv_1", "inv_2"]);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.paymos.io/v1/invoices?cursor=next");
  });

  it("disables automatic redirects via redirect: 'manual' and surfaces 3xx as ApiError (C8-03)", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 307,
        headers: { location: "https://evil.example/v1/invoices" },
      }),
    );
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      retry: false,
    });

    const caught = await client.invoices.get("inv_1").catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(307);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });

  it("enforces canonical rust-sdk baseUrl origin validation (R10-A5-06)", async () => {
    const validCases: Array<[string, string]> = [
      ["https://api.paymos.io", "https://api.paymos.io"],
      ["https://api.paymos.io/", "https://api.paymos.io"],
      ["https://sandbox.paymos.io:8443/", "https://sandbox.paymos.io:8443"],
      ["http://localhost:8080", "http://localhost:8080"],
      ["http://localhost:8080/", "http://localhost:8080"],
      ["http://127.0.0.1:8080", "http://127.0.0.1:8080"],
      ["http://127.0.0.1:8080/", "http://127.0.0.1:8080"],
      ["http://[::1]:8080", "http://[::1]:8080"],
      ["http://[::1]:8080/", "http://[::1]:8080"],
    ];

    for (const [input, expectedBase] of validCases) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ server_time: 1_700_000_000 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      const client = new Paymos({
        apiKey: "pk_test_key",
        apiSecret: "sk_test_secret",
        baseUrl: input,
        fetch: fetchMock,
        retry: false,
      });
      await client.system.time();
      expect(fetchMock.mock.calls[0]?.[0]).toBe(`${expectedBase}/v1/time`);
    }

    const invalidUrls = [
      "",
      "   ",
      "http://api.paymos.io",
      "http://example.com:8080",
      "ftp://api.paymos.io",
      "https://",
      "https://:443",
      "https://api.paymos.io:",
      "https:api.paymos.io",
      "https://api.paymos.io/v1",
      "https://api.paymos.io/proxy",
      "https://api.paymos.io//",
      "https://api.paymos.io///",
      "http://127.0.0.1:8080/v1",
      "http://127.0.0.1:8080///",
      "https://api.paymos.io/.",
      "https://api.paymos.io/a/..",
      "https://api.paymos.io?foo=bar",
      "https://api.paymos.io/?foo=bar",
      "https://api.paymos.io?",
      "https://api.paymos.io#frag",
      "https://api.paymos.io/#frag",
      "https://api.paymos.io#",
      "https://user:pass@api.paymos.io",
      "https://user@api.paymos.io",
      "https://:pass@api.paymos.io",
      "https://@api.paymos.io",
      "http://user:pass@127.0.0.1:8080",
      "https://%6c%6f%63%61%6c%68%6f%73%74",
      "http://%6c%6f%63%61%6c%68%6f%73%74:8080",
      "https://api.paymos.io%2e",
      "http://[::1%25eth0]:8080",
      "https://api.paymos.io\\v1",
      "https://api.paymos.io\r\n",
    ];

    for (const badUrl of invalidUrls) {
      expect(
        () =>
          new Paymos({
            apiKey: "pk_test_key",
            apiSecret: "sk_test_secret",
            baseUrl: badUrl,
          }),
        `Expected rejection for ${JSON.stringify(badUrl)}`,
      ).toThrow(ConfigurationError);
    }
  });
});
