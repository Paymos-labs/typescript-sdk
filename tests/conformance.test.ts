import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  apiErrorFromResponse,
  authorizationHeader,
  buildQuery,
  ConflictError,
  Paymos,
  WebhookVerifier,
} from "../src/index.js";

const contract = JSON.parse(
  readFileSync(new URL("../conformance/contract.json", import.meta.url), "utf8"),
) as {
  resources: Record<string, Array<{ method: string; path: string; operation: string }>>;
  vectors: {
    post_signing: SigningVector & { authorization: string };
    post_empty_body_signing: SigningVector & { authorization: string };
    get_query_signing: SigningVector & { signature: string };
    webhook: { secret: string; header: string; raw_body: string; now: number; tolerance_seconds: number };
    ton_webhooks: {
      secret: string; now: number;
      vectors: Array<{
        name: string; event_id: string; event_type: string; version: number; header: string; raw_body: string;
        expect: Array<{ path: string[]; value: string | boolean | number }>;
      }>;
    };
    problem_details: {
      flat: Record<string, unknown>;
      multi: Record<string, unknown> & { errors: Array<Record<string, unknown>> };
      withdrawal_fee_exceeded: Record<string, unknown>;
      withdrawal_idempotency_conflict: Record<string, unknown>;
    };
    catalog: { get: { method: string; path: string; response: Record<string, unknown> } };
    projects: { payment_methods: { method: string; path: string; response: Record<string, unknown> } };
  };
};

interface SigningVector {
  api_key: string;
  api_secret: string;
  timestamp: string;
  method: string;
  path: string;
  query: string;
  body: string;
}

describe("shared SDK conformance", () => {
  it("matches request signing vectors", () => {
    const post = contract.vectors.post_signing;
    expect(authorizationHeader(post.api_key, post.api_secret, post.timestamp, post.method, post.path, post.query, post.body))
      .toBe(post.authorization);

    const get = contract.vectors.get_query_signing;
    expect(authorizationHeader(get.api_key, get.api_secret, get.timestamp, get.method, get.path, get.query, get.body))
      .toBe(`HMAC-SHA256 ${get.api_key}:${get.signature}`);
    expect(buildQuery({ status: ["paid_over", "paid"], project_id: "prj/a", limit: 50 })).toBe(get.query);

    // An absent body signs an EMPTY last segment, never sha256(""). This vector is a POST, so an
    // SDK that shortcuts on the method ("only GET is empty") fails here.
    const empty = contract.vectors.post_empty_body_signing;
    expect(authorizationHeader(empty.api_key, empty.api_secret, empty.timestamp, empty.method, empty.path, empty.query, empty.body))
      .toBe(empty.authorization);
  });

  it("accepts rotated webhook signatures", () => {
    const vector = contract.vectors.webhook;
    const verifier = new WebhookVerifier(vector.secret, vector.tolerance_seconds);
    expect(verifier.verify(vector.header, vector.raw_body, vector.now)).toBe(true);
  });

  it("verifies literal v1/v2 TON events and preserves all address and amount fields", () => {
    const fixtures = contract.vectors.ton_webhooks;
    expect(fixtures.vectors).toHaveLength(16);
    expect(new Set(fixtures.vectors.map((vector) => vector.name)).size).toBe(16);
    expect([...new Set(fixtures.vectors.map((vector) => vector.version))].sort()).toEqual([1, 2]);
    const verifier = new WebhookVerifier(fixtures.secret);
    for (const vector of fixtures.vectors) {
      expect(verifier.verify(vector.header, vector.raw_body, fixtures.now), vector.name).toBe(true);
      const event = verifier.constructEvent<Record<string, unknown>>(vector.header, vector.raw_body, fixtures.now);
      expect(event.eventId).toBe(vector.event_id);
      expect(event.eventType).toBe(vector.event_type);
      expect(event.version).toBe(vector.version);
      expect(event.occurredAt).toBe(fixtures.now);
      for (const expected of vector.expect) {
        let value: unknown = event.data;
        for (const path of expected.path) {
          const key = path.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
          expect(value).toHaveProperty(key);
          value = (value as Record<string, unknown>)[key];
        }
        expect(value, vector.name).toBe(expected.value);
      }
      expect(verifier.verify(vector.header, vector.raw_body + " ", fixtures.now)).toBe(false);
    }
  });

  it("validates simulator statuses without narrowing the public string signature", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", {
      status: 200, headers: { "content-type": "application/json" },
    }));
    const client = new Paymos({ apiKey: "pk_test", apiSecret: "sk_test", fetch: fetchMock, retry: false });
    const status: string = "completed";
    await client.refunds.simulate("wdr /?", status);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.paymos.io/v1/sandbox/refunds/wdr%20%2F%3F/simulate");
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe('{"status":"completed"}');
    for (const invalid of ["", "created", "COMPLETED"]) {
      expect(() => client.refunds.simulate("wdr_1", invalid)).toThrow(TypeError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("pins the complete operation count", () => {
    expect(Object.values(contract.resources).flat()).toHaveLength(30);
  });

  it("calls GET /v1/catalog anonymously and substitutes {project_id} with URL encoding", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(contract.vectors.catalog.get.response), {
        status: 200,
        headers: { "content-type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify(contract.vectors.projects.payment_methods.response), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    const clock = vi.fn(() => 1_700_000_000_000);
    const client = new Paymos({
      apiKey: "pk_test_key",
      apiSecret: "sk_test_secret",
      fetch: fetchMock,
      clock,
      retry: false,
    });

    const catalog = await client.catalog.get();
    expect(catalog.minInvoiceUsd).toBe("1.00");
    expect(clock).not.toHaveBeenCalled();

    const [catalogUrl, catalogInit] = fetchMock.mock.calls[0]!;
    expect(catalogUrl).toBe("https://api.paymos.io/v1/catalog");
    const catalogHeaders = new Headers(catalogInit?.headers);
    expect(catalogHeaders.get("authorization")).toBeNull();
    expect(catalogHeaders.get("x-request-timestamp")).toBeNull();

    const methods = await client.projects.paymentMethods("prj/a ?");
    expect(methods.projectId).toBe("prj_1");
    expect(clock).toHaveBeenCalledTimes(1);

    const [methodsUrl, methodsInit] = fetchMock.mock.calls[1]!;
    expect(methodsUrl).toBe("https://api.paymos.io/v1/projects/prj%2Fa%20%3F/payment-methods");
    const methodsHeaders = new Headers(methodsInit?.headers);
    expect(methodsHeaders.get("authorization")).toMatch(/^HMAC-SHA256 pk_test_key:/);
    expect(methodsHeaders.get("x-request-timestamp")).toBe("1700000000");
  });

  it("keeps top-level problem code authoritative and surfaces 409 withdrawal extensions", () => {
    const vector = contract.vectors.problem_details.multi;
    const error = apiErrorFromResponse(400, JSON.stringify(vector), new Headers());

    expect(error.problem).toMatchObject({
      type: "about:blank", title: "Bad Request", status: 400,
      detail: "Validation failed.", code: "validation_failed",
    });
    expect(error.code).toBe("validation_failed");
    expect(error.field).toBeNull();
    expect(error.errors[0]?.code).toBe("field_required");
    expect(error.actualFee).toBeNull();
    expect(error.maxFee).toBeNull();
    expect(error.existingWithdrawalId).toBeNull();
    expect(error.conflictingFields).toEqual([]);

    const feeError = apiErrorFromResponse(
      409,
      JSON.stringify(contract.vectors.problem_details.withdrawal_fee_exceeded),
      new Headers(),
    );
    expect(feeError).toBeInstanceOf(ConflictError);
    expect(feeError.code).toBe("withdrawal_fee_exceeded");
    expect(feeError.actualFee).toBe("1.7");
    expect(feeError.maxFee).toBe("1.0");
    expect(feeError.existingWithdrawalId).toBeNull();
    expect(feeError.conflictingFields).toEqual([]);

    const conflictError = apiErrorFromResponse(
      409,
      JSON.stringify(contract.vectors.problem_details.withdrawal_idempotency_conflict),
      new Headers(),
    );
    expect(conflictError).toBeInstanceOf(ConflictError);
    expect(conflictError.code).toBe("withdrawal_idempotency_conflict");
    expect(conflictError.existingWithdrawalId).toBe("wdr_74BPZFhr9qy9Uz2fbRkdJX");
    expect(conflictError.conflictingFields).toEqual(["amount", "network"]);
    expect(conflictError.actualFee).toBeNull();
    expect(conflictError.maxFee).toBeNull();
  });
});
