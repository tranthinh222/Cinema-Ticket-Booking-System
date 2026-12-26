import { randomUUID } from "node:crypto";
import knex from "knex";

/** Connects to the Core database of the local Docker stack, never to a remote one. */
export function connectLocalDatabase() {
  const connection = process.env.E2E_DATABASE_URL;
  if (!connection) throw new Error("Set E2E_DATABASE_URL to the local Docker cinema_api database.");
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(connection).hostname)) {
    throw new Error("E2E fixtures only run against a local database.");
  }
  return knex({ client: "pg", connection, pool: { min: 0, max: 2 } });
}

/** A new customer that no other run uses, under the reserved example.test domain. */
export function newCustomer(label) {
  const id = randomUUID().slice(0, 8);
  return {
    fullName: `Khách E2E ${label} ${id}`,
    email: `e2e-register-${label}-${id}@example.test`,
    phone: `09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
    password: `Rap-${id}-2026!`,
  };
}

/** Removes the accounts made by a test, with their sessions and email tokens. */
export async function deleteAccounts(database, emails) {
  if (!database || emails.length === 0) return;
  await database.transaction(async (trx) => {
    const ids = (await trx("users").whereIn("email", emails).select("id")).map(({ id }) => id);
    if (ids.length === 0) return;
    await trx("refresh_tokens").whereIn("user_id", ids).del();
    await trx("user_tokens").whereIn("user_id", ids).del();
    await trx("users").whereIn("id", ids).del();
  });
}
