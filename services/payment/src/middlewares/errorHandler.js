export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

export function errorHandler(err, req, res, _next) {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON body' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
  }

  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 600) {
    const defaultCode = err.status === 503 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_ERROR';
    return res.status(err.status).json({
      error: {
        code: typeof err.code === 'string' && err.code ? err.code : defaultCode,
        message: err.message || 'Request failed',
      },
    });
  }

  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
}
