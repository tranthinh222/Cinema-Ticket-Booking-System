import { STATUS_CODES } from 'node:http';
import { HttpError } from '../errors/httpError.js';
import { ValidationError } from './validationError.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ValidationError) {
    return res.status(400).json({ error: err.message, code: err.code, details: err.details });
  }
  if (err.type === 'entity.parse.failed' && err.status === 400) {
    return res.status(400).json({ error: 'Invalid JSON body', code: 'INVALID_JSON' });
  }
  if (err instanceof HttpError && err.status < 500) {
    if (err.headers) res.set(err.headers);
    return res.status(err.status).json({ error: err.message, ...(err.code && { code: err.code }) });
  }

  const candidate = err.status ?? err.statusCode;
  const status = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
  if (status >= 500) {
    console.error('API request failed', { status });
  }
  const message = status < 500 && typeof err.message === 'string' && err.message
    ? err.message
    : STATUS_CODES[status] || 'Request failed';
  return res.status(status).json({ error: message });
}
