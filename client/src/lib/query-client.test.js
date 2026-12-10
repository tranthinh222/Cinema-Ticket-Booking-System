import { describe, expect, it } from "vitest";
import { ApiError } from "./api-client";
import { createQueryClient } from "./query-client";

describe("Query retry policy", () => {
  it("does not replay client errors, cancellations or mutations", () => {
    const client = createQueryClient();
    const { queries, mutations } = client.getDefaultOptions();
    expect(queries.retry(0, new ApiError(401, null))).toBe(false);
    expect(queries.retry(0, new ApiError(429, null))).toBe(false);
    expect(
      queries.retry(0, new DOMException("Aborted", "AbortError")),
    ).toBe(false);
    expect(mutations.retry).toBe(false);
    client.clear();
  });

  it("retries transient failures once", () => {
    const client = createQueryClient();
    const { retry } = client.getDefaultOptions().queries;
    expect(retry(0, new ApiError(503, null))).toBe(true);
    expect(retry(1, new ApiError(503, null))).toBe(false);
    expect(retry(0, new TypeError("Network error"))).toBe(true);
    client.clear();
  });
});
