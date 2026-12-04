import bcrypt from 'bcryptjs';

// Demo accounts, one per role, for local development and demos.
// Runs after the cinema setup seed (file names are applied in order) because
// staff and managers belong to the demo cinema.
const DEMO_CINEMA_SLUG = 'cinema-demo-sao-mai';
const BCRYPT_ROUNDS = 10;

export const demoUsers = [
  { email: 'admin@cinema.local', full_name: 'Quản trị viên mẫu', role: 'admin' },
  { email: 'manager.saomai@cinema.local', full_name: 'Quản lý rạp mẫu', role: 'manager', cinema: DEMO_CINEMA_SLUG },
  { email: 'staff.saomai@cinema.local', full_name: 'Nhân viên mẫu', role: 'staff', cinema: DEMO_CINEMA_SLUG },
  { email: 'customer@cinema.local', full_name: 'Khách hàng mẫu', role: 'customer', phone: '0900000001' },
  // Not verified yet: for testing the email verification flow.
  { email: 'customer.unverified@cinema.local', full_name: 'Khách hàng chưa xác thực', role: 'customer', verified: false },
];

export async function seed(knex) {
  // Development-only default; override with SEED_USER_PASSWORD when seeding a shared/demo database.
  const password = process.env.SEED_USER_PASSWORD || 'Cinema@123';
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  await knex.transaction(async (trx) => {
    const cinema = await trx('cinemas').where({ slug: DEMO_CINEMA_SLUG }).first('id');
    if (!cinema) {
      throw new Error(`Seed cinema "${DEMO_CINEMA_SLUG}" not found; run the cinema setup seed first.`);
    }

    const rows = demoUsers.map(({ cinema: slug, verified = true, ...user }) => ({
      ...user,
      password_hash: passwordHash,
      cinema_id: slug ? cinema.id : null,
      email_verified_at: verified ? trx.fn.now() : null,
    }));

    // Idempotent: existing accounts (and passwords changed during testing) are kept.
    await trx('users').insert(rows).onConflict('email').ignore();
  });
}
