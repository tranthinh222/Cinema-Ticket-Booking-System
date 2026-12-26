# Users API: profiles and user administration

Signed-in users edit their own profile and password. Admins list accounts, assign
roles, put staff and managers in a cinema, and disable accounts. The code lives in
`services/api/src/users/`; sign-in and sessions are described in [auth-api.md](auth-api.md).

Every endpoint needs `Authorization: Bearer <access token>` and answers with
`Cache-Control: no-store`. Request bodies reject unknown fields.

## Profile

### `PATCH /api/users/me`

```json
{ "full_name": "Nguyễn Lan", "phone": "0912345678" }
```

Send one or both fields. `phone` is 10 digits starting with 0; `""` or `null`
removes it. Email, role and cinema cannot be changed here. Returns the account in
the admin shape below. A disabled account gets `403 ACCOUNT_DISABLED`.

### `PUT /api/users/me/password`

```json
{ "current_password": "…", "new_password": "at least 8 characters" }
```

A wrong current password is `400 INVALID_CURRENT_PASSWORD` (not 401: the session is
still valid). The new password must differ from the current one. On success every
refresh token of the user is revoked, this session included, and the answer is
`{ "message": "…", "sessions_revoked": true }`. The client signs out and asks the user
to sign in with the new password.

## Administration (admin only)

Other roles get `403 FORBIDDEN`, guests `401`.

### `GET /api/admin/users`

| Query | Meaning |
| --- | --- |
| `q` | Part of the email or full name, case-insensitive (`%` and `_` match literally) |
| `role` | `customer`, `staff`, `manager` or `admin` |
| `status` | `active` or `disabled` |
| `cinema_id` | Staff and managers of one cinema |
| `page`, `limit` | Pagination, `limit` up to 100 (default 20) |

Newest accounts first. Returns `{ data: [user], pagination }`, where a user is:

```json
{
  "id": 3, "email": "staff@cinema.local", "full_name": "Nhân viên", "phone": null,
  "role": "staff", "cinema_id": 1, "cinema_name": "Rạp mẫu Sao Mai",
  "email_verified": true, "disabled": false, "locked": false,
  "created_at": "2026-12-04T10:00:00.000Z"
}
```

`locked` is the temporary lock after five wrong passwords; `disabled` is set by an admin.
No password hash or token data is ever returned.

### `GET /api/admin/users/{id}`

One user, or `404 NOT_FOUND`.

### `PATCH /api/admin/users/{id}`

```json
{ "role": "manager", "cinema_id": 2 }
{ "disabled": true }
```

Send any of `role`, `cinema_id`, `disabled`. The rules match the `users_cinema_by_role`
check in the database:

| Situation | Answer |
| --- | --- |
| Staff or manager without a cinema | `400 CINEMA_REQUIRED` |
| Cinema that does not exist | `400 CINEMA_NOT_FOUND` |
| `cinema_id` for a customer or admin | `400 CINEMA_NOT_ALLOWED` |
| Becoming a customer or admin | the cinema is cleared |
| An admin demoting or disabling themselves | `409 CANNOT_CHANGE_OWN_ACCESS` |

The row is locked while the change is checked and written, so two admins cannot
apply conflicting changes. Changing the role or cinema, or disabling the account,
revokes every refresh token of that user: their next refresh fails and they sign in
again with the new access. Access tokens already issued expire within 15 minutes.
Enabling the account again does not restore old sessions.

## Client

| URL | Page |
| --- | --- |
| `/profile` | Any signed-in user: name, phone and password (`src/pages/profile.jsx`) |
| `/admin/users` | Admins: search, filters, role, cinema and status (`src/pages/admin/users.jsx`) |

## Tests

```bash
npm test -w services/api -- test/users.test.js   # HTTP rules with an in-memory store
npm test -w client -- src/pages/profile.test.jsx src/pages/admin/users.test.jsx
# Over HTTP on PostgreSQL (see the integration testing guide)
AUTH_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cinema_test npm run test:auth -w @cinema/api
```

The PostgreSQL suites and the status codes they check are listed in [integration tests](api-integration-testing.md#auth-and-users).
