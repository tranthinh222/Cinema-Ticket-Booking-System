// A client error with a stable machine-readable code, e.g.
//   throw new HttpError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });
// The error handler sends { error, code } and any extra response headers.
export class HttpError extends Error {
  constructor(status, message, { code, headers } = {}) {
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new TypeError(`HttpError status must be 400-599: ${status}`);
    }
    super(message);
    this.name = 'HttpError';
    this.status = status;
    if (code !== undefined) this.code = code;
    if (headers !== undefined) this.headers = headers;
  }
}
