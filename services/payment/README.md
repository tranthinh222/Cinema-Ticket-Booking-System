# Payment Service (`@cinema/payment`)

Mock payment service for the Cinema Ticket Booking System.

## Scripts

Run from the repository root:

```bash
npm run dev -w @cinema/payment     # Start with --watch
npm start -w @cinema/payment       # Start production server
npm test -w @cinema/payment        # Run unit tests
```

## Endpoints

- `GET /health` — Returns `{ "status": "ok", "service": "payment" }` (or `503` if a database handle is provided and unreachable).

## Docker

Build from the repository root:

```bash
docker build -f services/payment/Dockerfile -t cinema-payment .
docker run --rm -p 3001:3001 cinema-payment
```
