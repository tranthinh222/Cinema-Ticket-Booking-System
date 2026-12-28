const defaultBaseUrl = import.meta.env?.VITE_API_BASE_URL || "/api";

function assertSafeApiPath(path) {
  // Keep requests inside the configured API; reject external URLs and traversal.
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    /(^|\/)\.\.?(\/|$)/.test(path.split("?")[0]) ||
    /%2e|%2f|%5c/i.test(path.split("?")[0])
  ) {
    throw new TypeError(
      "API paths must start with a single slash and stay inside the API.",
    );
  }
}

export function buildApiUrl(path, baseUrl = defaultBaseUrl) {
  assertSafeApiPath(path);
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

export function buildWsUrl(path, baseUrl = defaultBaseUrl) {
  const httpUrl = buildApiUrl(path, baseUrl);
  if (/^https?:\/\//i.test(httpUrl)) {
    return httpUrl.replace(/^http/i, "ws");
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${httpUrl}`;
}

export class ApiError extends Error {
  constructor(status, data) {
    super(`Yêu cầu không thành công (HTTP ${status}).`);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/** JSON-only API client. Tokens are supplied per request and never persisted. */
export function createApiClient(baseUrl = defaultBaseUrl) {
  const base = baseUrl.replace(/\/+$/, "");

  return async function request(
    path,
    {
      method = "GET",
      body,
      headers,
      signal,
      token,
      credentials = "omit",
    } = {},
  ) {
    assertSafeApiPath(path);
    const requestHeaders = new Headers(headers);
    requestHeaders.set("Accept", "application/json");
    if (body !== undefined)
      requestHeaders.set("Content-Type", "application/json");
    if (token) requestHeaders.set("Authorization", `Bearer ${token}`);

    const response = await fetch(`${base}${path}`, {
      method,
      headers: requestHeaders,
      signal,
      credentials,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    if (
      text &&
      /(?:application\/json|\+json)/i.test(
        response.headers.get("content-type") || "",
      )
    ) {
      try {
        data = JSON.parse(text);
      } catch {
        if (response.ok)
          throw new Error("Phản hồi từ máy chủ không hợp lệ.");
      }
    }
    if (!response.ok) throw new ApiError(response.status, data);
    if (
      text &&
      data === null &&
      !/json/i.test(response.headers.get("content-type") || "")
    ) {
      throw new Error(
        "Máy chủ chưa trả về dữ liệu JSON. Vui lòng thử lại sau.",
      );
    }
    return data;
  };
}

export const api = createApiClient();
