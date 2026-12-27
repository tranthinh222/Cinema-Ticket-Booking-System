// Prints a new Ed25519 key pair for service tokens, one line each, ready for .env:
//   SERVICE_TOKEN_PRIVATE_KEY goes to the api service (it signs),
//   SERVICE_TOKEN_PUBLIC_KEYS goes to the notification service (it verifies).
// Generate a separate pair for every environment and never commit the private key.
import { generateServiceKeyPair } from '@cinema/shared/security';

const { privateKeyPem, publicKeyPem } = await generateServiceKeyPair();
const oneLine = (pem) => pem.trim().replaceAll('\n', '\\n');

console.log(`SERVICE_TOKEN_PRIVATE_KEY="${oneLine(privateKeyPem)}"`);
console.log(`SERVICE_TOKEN_PUBLIC_KEYS="${oneLine(publicKeyPem)}"`);
