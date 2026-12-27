# Database design

## Scope and sources

This report describes the tables installed by the current PostgreSQL 17 migrations on the documentation branch baseline. It follows the project specification's service boundaries, relational integrity, and film-to-ticket workflow. It reuses the domain groups from the course DBML/ERD supplied outside the Git checkout. The ERD below reflects the deployed-schema model for this checkout. The external DBML/PDF/SVG are design drafts and may show entities and rules that this implementation does not install.

| Database | Owner | Domain | Source |
| --- | --- | --- | --- |
| `cinema_api` | Core API | Catalog and pricing, auth, showtimes and holds, bookings, tickets and payment events | [Core migrations](../services/api/src/db/migrations) |
| `cinema_payment` | Payment Service | Mock transactions and webhook delivery | [Payment migrations](../services/payment/src/db/migrations) |
| `cinema_notification` | Notification Service | Email jobs and delivery history | [Notification migrations](../services/notification/src/db/migrations) |

Docker Compose uses one PostgreSQL instance with three databases. Business tables are in each database's `public` schema. Core uses the `btree_gist`, `citext`, and `pg_trgm` extensions. Knex's own `knex_migrations` and `knex_migrations_lock` tables are operational metadata and are excluded from the business ERD.

## ERD

`PK` and `FK` mark key columns. The FK labels name the child columns, including composite keys, and the dictionary lists their referenced columns. In the crow's-foot notation, a child references one parent or zero-or-one for a nullable FK. A parent can have zero-to-many children unless the foreign key is unique. Solid edges mark relationships tied to the child primary key.

### `cinema_api`

```mermaid
erDiagram
    booking_combos {
        integer booking_id PK, FK
        integer combo_id PK, FK
    }
    booking_seats {
        integer booking_id PK, FK
        integer showtime_id FK
        integer seat_id PK, FK
    }
    bookings {
        integer id PK
        integer user_id FK
        integer showtime_id FK
        integer hold_id FK
    }
    cinemas {
        integer id PK
    }
    combos {
        integer id PK
    }
    genres {
        integer id PK
    }
    movie_genres {
        integer movie_id PK, FK
        integer genre_id PK, FK
    }
    movies {
        integer id PK
    }
    payment_events {
        integer id PK
        integer booking_id FK
    }
    refresh_tokens {
        integer id PK
        integer user_id FK
        text family_id FK
        integer previous_token_id FK
    }
    rooms {
        integer id PK
        integer cinema_id FK
    }
    seat_holds {
        integer id PK
        integer showtime_id FK
        integer user_id FK
    }
    seats {
        integer id PK
        integer room_id FK
    }
    showtime_seats {
        integer showtime_id PK, FK
        integer seat_id PK, FK
        integer room_id FK
        integer hold_id FK
    }
    showtimes {
        integer id PK
        integer movie_id FK
        integer room_id FK
        integer cinema_id FK
    }
    ticket_prices {
        integer id PK
        integer cinema_id FK
    }
    tickets {
        integer id PK
        integer booking_id FK
        integer showtime_id FK
        integer seat_id FK
        integer checked_in_by FK
    }
    user_tokens {
        integer id PK
        integer user_id FK
    }
    users {
        integer id PK
        integer cinema_id FK
    }
    bookings ||--o{ booking_combos : "booking_id"
    combos ||--o{ booking_combos : "combo_id"
    bookings ||..o{ booking_seats : "booking_id, showtime_id"
    showtime_seats ||..o{ booking_seats : "showtime_id, seat_id"
    seat_holds ||..o| bookings : "hold_id"
    showtimes ||..o{ bookings : "showtime_id"
    users |o..o{ bookings : "user_id"
    genres ||--o{ movie_genres : "genre_id"
    movies ||--o{ movie_genres : "movie_id"
    bookings ||..o{ payment_events : "booking_id"
    refresh_tokens |o..o| refresh_tokens : "previous_token_id, user_id, family_id"
    users ||..o{ refresh_tokens : "user_id"
    cinemas ||..o{ rooms : "cinema_id"
    showtimes ||..o{ seat_holds : "showtime_id"
    users |o..o{ seat_holds : "user_id"
    rooms ||..o{ seats : "room_id"
    seat_holds |o..o{ showtime_seats : "hold_id"
    seats ||..o{ showtime_seats : "seat_id, room_id"
    showtimes ||..o{ showtime_seats : "showtime_id, room_id"
    movies ||..o{ showtimes : "movie_id"
    rooms ||..o{ showtimes : "room_id, cinema_id"
    cinemas |o..o{ ticket_prices : "cinema_id"
    booking_seats ||..o{ tickets : "booking_id, showtime_id, seat_id"
    users |o..o{ tickets : "checked_in_by"
    users ||..o{ user_tokens : "user_id"
    cinemas |o..o{ users : "cinema_id"
```

### `cinema_payment`

```mermaid
erDiagram
    payment_transactions {
        integer id PK
    }
    webhook_deliveries {
        integer id PK
        integer transaction_id FK
    }
    payment_transactions ||..o{ webhook_deliveries : "transaction_id"
```

### `cinema_notification`

```mermaid
erDiagram
    notifications {
        integer id PK
    }
```

### Cross-service identifiers

These references are carried in service contracts and independent seed files. PostgreSQL does not enforce them across databases.

| From | Logical target | Purpose |
| --- | --- | --- |
| Payment `payment_transactions.booking_id` | Core `bookings.id` | Identify the order requested by the payment caller |
| Core `bookings.payment_transaction_id` and `payment_events.payment_transaction_id` | Payment `payment_transactions.id` | Link an accepted transaction or incoming event to Payment history |
| Notification `notifications.reference_id` | Core user or booking ID, depending on email type | Correlate delivery with its business context |

`webhook_deliveries.transaction_id` is a foreign key **within** Payment. Core's `payment_events.booking_id` is a foreign key **within** Core. Notification receives caller-supplied template data. A successful email or webhook HTTP delivery does not by itself prove that the downstream booking workflow was completed.

## Design decisions and integrity

- **Cinema, room and seat.** A room belongs to a cinema. A show's `(room_id, cinema_id)` FK must match a single room. The seat layout uses a unique position and a GiST exclusion constraint on overlapping column ranges per room and row. A couple seat occupies two columns. The service checks edits against room dimensions and applicable inventory rules.
- **Showtime snapshot and holds.** `showtime_seats` retains layout coordinates and seat type for a showtime. Its composite FKs bind the seat and showtime to the same room. Showtime scheduling uses a room lock and overlap checks in the service. The hold service locks candidate seats inside a transaction before claiming them and leaves `user_id` NULL for guests. The current schema has no time-range exclusion constraint for showtimes.
- **Pricing and historical amounts.** `ticket_prices` uses `UNIQUE NULLS NOT DISTINCT` on cinema, format, seat category and day category. A NULL cinema supports one chain-wide rule for the same dimensions. Bookings keep the stored seat subtotal and combo subtotal, with a CHECK requiring their sum to equal the total. Line items store the price charged at booking time. Admin Booking reads those values independently of later catalog price changes.
- **Ownership and scope.** Cinema assignment applies to staff and managers. `bookings.user_id` is the account owner, while contact fields record the purchase contact. Guest lookup requires a NULL owner. Admin Booking reads across cinemas for Admin and within the assigned cinema for Manager. The customer history feature can use the owner FK and chronological index when integrated. The route is absent from the reviewed Core app on this baseline.
- **Payment and cancellation.** Core booking status and Payment transaction status are separate enums. The booking record retains its order lifecycle and the transaction keeps its payment result. Applied payment events and active tickets use partial unique indexes for deduplication. Guest cancellation updates booking and ticket state and releases inventory without reversing a completed payment. See the [Core API README](../services/api/README.md) for the running endpoints.
- **Referential actions.** PostgreSQL defaults to `ON DELETE NO ACTION` and `ON UPDATE NO ACTION` when omitted. The dictionary shows explicit exceptions such as cascading token deletion with a user. The application soft-deletes movies through `deleted_at`. Nullable FKs allow an absent reference where the model permits one. The DBML draft's cross-table trigger rules are not installed as business triggers by these migrations.

### Schema after PR #27

Fresh installs use Core booking statuses `pending`, `confirmed`, `cancelled`, `expired` and Payment statuses `pending`, `succeeded`, `failed`, `expired`. The earlier upgrade migrations map legacy refunded rows to `cancelled`/`succeeded` and remove the obsolete refund state and columns. New [Core refund](../services/api/src/db/migrations/20261227000000_add_booking_refunds.js) and [Payment refund](../services/payment/src/db/migrations/20261227000000_add_payment_refunds.js) migrations add `refund_amount` and `refunded_at` again under the current policy; Core also stores `refund_percent` (70 or 100). A refund does not change Payment status or emit another payment outcome webhook. The old cleanup migrations remain unchanged.

Other draft differences include `holidays` and `payment_attempts` tables that are absent from Core migrations. `day_type` still supports a `holiday` pricing category. Showtimes reach cinemas through the composite room FK rather than a second direct FK, and `showtime_seats` has no persisted sold-booking pointer. The key lists below show the actual FK targets.

## Data dictionary

`Required` reflects PostgreSQL NOT NULL. A dash in the default column means no declared default. An identity column uses PostgreSQL's identity sequence. Each constraint is listed with its installed name and PostgreSQL definition. Monetary values are integer VND. `timestamptz` values represent instants, with local display handled in the application.

### Core catalog and pricing

#### `cinemas`

Cinema branches and their public contact details.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `name` | `text` | Yes | — | — | Display name |
| `slug` | `text` | Yes | — | — | URL-friendly unique identifier |
| `city` | `text` | Yes | — | — | Branch city |
| `address` | `text` | Yes | — | — | Branch street address |
| `phone` | `text` | No | — | — | Contact phone |
| `is_active` | `boolean` | Yes | `true` | — | Enabled flag |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `cinemas_pkey` — `PRIMARY KEY (id)`
- `cinemas_slug_key` — `UNIQUE (slug)`

#### `rooms`

Auditoriums, supported projection and layout dimensions.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `cinema_id` | `integer` | Yes | — | FK | Cinema branch; NULL for chain-wide price rules or non-cinema accounts |
| `name` | `text` | Yes | — | — | Display name |
| `screen_type` | `screen_type` | Yes | `'standard'::screen_type` | — | Auditorium screen category |
| `supports_3d` | `boolean` | Yes | `false` | — | Whether the auditorium supports 3D |
| `total_rows` | `integer` | Yes | — | — | Configured row count |
| `total_columns` | `integer` | Yes | — | — | Configured column count |
| `is_active` | `boolean` | Yes | `true` | — | Enabled flag |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `rooms_total_columns_check` — `CHECK ((total_columns > 0))`
- `rooms_total_rows_check` — `CHECK ((total_rows > 0))`
- `rooms_cinema_id_fkey` — `FOREIGN KEY (cinema_id) REFERENCES cinemas(id) DEFERRABLE`
- `rooms_pkey` — `PRIMARY KEY (id)`

#### `seats`

Physical seat positions in an auditorium.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `room_id` | `integer` | Yes | — | FK | Auditorium identifier |
| `row_label` | `text` | Yes | — | — | Seat row label |
| `column_number` | `integer` | Yes | — | — | First occupied column (one-based in the room layout) |
| `seat_type` | `seat_type` | Yes | `'standard'::seat_type` | — | Seat category |
| `span` | `integer` | Yes | `1` | — | Number of layout columns occupied |
| `is_active` | `boolean` | Yes | `true` | — | Enabled flag |

- `seats_check` — `CHECK ((((seat_type = 'couple'::seat_type) AND (span = 2)) OR ((seat_type <> 'couple'::seat_type) AND (span = 1))))`
- `seats_column_number_check` — `CHECK ((column_number >= 1))`
- `seats_room_id_fkey` — `FOREIGN KEY (room_id) REFERENCES rooms(id) DEFERRABLE`
- `seats_pkey` — `PRIMARY KEY (id)`
- `seats_no_overlap` — `EXCLUDE USING gist (room_id WITH =, row_label WITH =, int4range(column_number, (column_number + span)) WITH &&)`

#### `movies`

Catalog metadata and publication state.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `title` | `text` | Yes | — | — | Movie title |
| `slug` | `text` | Yes | — | — | URL-friendly unique identifier |
| `description` | `text` | No | — | — | Display description |
| `duration_minutes` | `integer` | Yes | — | — | Runtime in minutes |
| `age_rating` | `age_rating` | Yes | — | — | Audience classification |
| `release_date` | `date` | No | — | — | Film release date |
| `status` | `movie_status` | Yes | `'coming_soon'::movie_status` | — | Lifecycle state for this table |
| `poster_url` | `text` | No | — | — | Poster URL |
| `trailer_url` | `text` | No | — | — | Trailer URL |
| `director` | `text` | No | — | — | Director credit |
| `cast_members` | `text` | No | — | — | Cast credits |
| `language` | `text` | No | — | — | Movie language |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |
| `deleted_at` | `timestamp with time zone` | No | — | — | Soft-delete timestamp |

- `movies_duration_minutes_check` — `CHECK ((duration_minutes > 0))`
- `movies_pkey` — `PRIMARY KEY (id)`
- `movies_slug_key` — `UNIQUE (slug)`

#### `genres`

Reusable movie categories.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `name` | `text` | Yes | — | — | Display name |
| `slug` | `text` | Yes | — | — | URL-friendly unique identifier |

- `genres_pkey` — `PRIMARY KEY (id)`
- `genres_name_key` — `UNIQUE (name)`
- `genres_slug_key` — `UNIQUE (slug)`

#### `movie_genres`

Many-to-many mapping between movies and genres.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `movie_id` | `integer` | Yes | — | PK, FK | Film identifier |
| `genre_id` | `integer` | Yes | — | PK, FK | Genre identifier |

- `movie_genres_genre_id_fkey` — `FOREIGN KEY (genre_id) REFERENCES genres(id)`
- `movie_genres_movie_id_fkey` — `FOREIGN KEY (movie_id) REFERENCES movies(id)`
- `movie_genres_pkey` — `PRIMARY KEY (movie_id, genre_id)`

#### `ticket_prices`

Rules by cinema scope, format, seat type and day type.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `cinema_id` | `integer` | No | — | FK | Cinema branch; NULL for chain-wide price rules or non-cinema accounts |
| `format` | `movie_format` | Yes | — | — | Screening or pricing format |
| `seat_type` | `seat_type` | Yes | — | — | Seat category |
| `day_type` | `day_type` | Yes | — | — | Pricing day category |
| `price` | `integer` | Yes | — | — | Price in integer VND |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `ticket_prices_price_check` — `CHECK ((price >= 0))`
- `ticket_prices_cinema_id_fkey` — `FOREIGN KEY (cinema_id) REFERENCES cinemas(id) DEFERRABLE`
- `ticket_prices_pkey` — `PRIMARY KEY (id)`
- `ticket_prices_unique` — `UNIQUE NULLS NOT DISTINCT (cinema_id, format, seat_type, day_type)`

#### `combos`

Current concession catalog and price.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `name` | `text` | Yes | — | — | Display name |
| `description` | `text` | No | — | — | Display description |
| `price` | `integer` | Yes | — | — | Price in integer VND |
| `image_url` | `text` | No | — | — | Combo image URL |
| `is_active` | `boolean` | Yes | `true` | — | Enabled flag |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `combos_price_check` — `CHECK ((price >= 0))`
- `combos_pkey` — `PRIMARY KEY (id)`

### Core identity

#### `users`

Accounts, verification, role assignments and login lockout.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `email` | `citext` | Yes | — | — | Account sign-in email |
| `password_hash` | `text` | Yes | — | — | bcrypt hash, never returned by the API |
| `full_name` | `text` | Yes | — | — | Account display name |
| `phone` | `text` | No | — | — | Contact phone |
| `role` | `user_role` | Yes | `'customer'::user_role` | — | Account authorization role |
| `cinema_id` | `integer` | No | — | FK | Cinema branch; NULL for chain-wide price rules or non-cinema accounts |
| `email_verified_at` | `timestamp with time zone` | No | — | — | Email verification timestamp |
| `failed_login_count` | `integer` | Yes | `0` | — | Consecutive failed sign-ins |
| `locked_until` | `timestamp with time zone` | No | — | — | Temporary sign-in lock (too many failed logins, refresh token reuse) |
| `disabled_at` | `timestamp with time zone` | No | — | — | Disabled by an admin; all sessions are revoked |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `users_cinema_by_role` — `CHECK ((((role = ANY (ARRAY['staff'::user_role, 'manager'::user_role])) AND (cinema_id IS NOT NULL)) OR ((role = ANY (ARRAY['customer'::user_role, 'admin'::user_role])) AND (cinema_id IS NULL))))`
- `users_failed_login_count_check` — `CHECK ((failed_login_count >= 0))`
- `users_cinema_id_fkey` — `FOREIGN KEY (cinema_id) REFERENCES cinemas(id)`
- `users_pkey` — `PRIMARY KEY (id)`
- `users_email_key` — `UNIQUE (email)`

#### `refresh_tokens`

Schema support for hashed refresh-token families and rotation lineage.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `user_id` | `integer` | Yes | — | FK | Account identifier; NULL marks a guest on holds or bookings |
| `token_hash` | `text` | Yes | — | — | SHA-256 of the random value stored in the HttpOnly cookie |
| `family_id` | `text` | Yes | — | FK | Refresh-token family identifier |
| `previous_token_id` | `integer` | No | — | FK | Parent token; UNIQUE so each parent is rotated at most once |
| `expires_at` | `timestamp with time zone` | Yes | — | — | Expiry timestamp |
| `revoked_at` | `timestamp with time zone` | No | — | — | Revocation timestamp |
| `user_agent` | `text` | No | — | — | Client user-agent metadata |
| `ip` | `text` | No | — | — | Client IP metadata |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `refresh_tokens_expires_after_created` — `CHECK ((expires_at > created_at))`
- `refresh_tokens_parent_is_older` — `CHECK (((previous_token_id IS NULL) OR (previous_token_id < id)))`
- `refresh_tokens_parent_same_user_family` — `FOREIGN KEY (previous_token_id, user_id, family_id) REFERENCES refresh_tokens(id, user_id, family_id)`
- `refresh_tokens_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- `refresh_tokens_pkey` — `PRIMARY KEY (id)`
- `refresh_tokens_id_user_family_key` — `UNIQUE (id, user_id, family_id)`
- `refresh_tokens_previous_token_id_key` — `UNIQUE (previous_token_id)`
- `refresh_tokens_token_hash_key` — `UNIQUE (token_hash)`

#### `user_tokens`

Hashed, purpose-bound expiring tokens for account operations.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `user_id` | `integer` | Yes | — | FK | Account identifier; NULL marks a guest on holds or bookings |
| `type` | `user_token_type` | Yes | — | — | Purpose or event type |
| `token_hash` | `text` | Yes | — | — | Stored token digest |
| `expires_at` | `timestamp with time zone` | Yes | — | — | Expiry timestamp |
| `used_at` | `timestamp with time zone` | No | — | — | Token consumption timestamp |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `user_tokens_expires_after_created` — `CHECK ((expires_at > created_at))`
- `user_tokens_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- `user_tokens_pkey` — `PRIMARY KEY (id)`
- `user_tokens_token_hash_key` — `UNIQUE (token_hash)`

### Core scheduling and booking

#### `showtimes`

Film screenings in a particular auditorium and cinema.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `movie_id` | `integer` | Yes | — | FK | Film identifier |
| `room_id` | `integer` | Yes | — | FK | Auditorium identifier |
| `cinema_id` | `integer` | Yes | — | FK | Cinema branch; NULL for chain-wide price rules or non-cinema accounts |
| `format` | `movie_format` | Yes | — | — | Screening or pricing format |
| `starts_at` | `timestamp with time zone` | Yes | — | — | Screening start |
| `ends_at` | `timestamp with time zone` | Yes | — | — | Screening end |
| `status` | `showtime_status` | Yes | `'scheduled'::showtime_status` | — | Lifecycle state for this table |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `showtimes_movie_id_fkey` — `FOREIGN KEY (movie_id) REFERENCES movies(id)`
- `showtimes_room_id_cinema_id_fkey` — `FOREIGN KEY (room_id, cinema_id) REFERENCES rooms(id, cinema_id)`
- `showtimes_pkey` — `PRIMARY KEY (id)`
- `showtimes_id_room_id_key` — `UNIQUE (id, room_id)`

#### `showtime_seats`

Seat layout snapshot and inventory for one showtime.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `showtime_id` | `integer` | Yes | — | PK, FK | Screening identifier |
| `seat_id` | `integer` | Yes | — | PK, FK | Physical seat identifier |
| `room_id` | `integer` | Yes | — | FK | Auditorium identifier |
| `row_label` | `text` | Yes | — | — | Seat row label |
| `column_number` | `integer` | Yes | — | — | First occupied column (one-based in the room layout) |
| `span` | `integer` | Yes | — | — | Number of layout columns occupied |
| `seat_type` | `seat_type` | Yes | — | — | Seat category |
| `status` | `showtime_seat_status` | Yes | `'available'::showtime_seat_status` | — | Lifecycle state for this table |
| `hold_id` | `integer` | No | — | FK | Seat claim identifier |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `showtime_seats_hold_id_fkey` — `FOREIGN KEY (hold_id) REFERENCES seat_holds(id)`
- `showtime_seats_seat_id_room_id_fkey` — `FOREIGN KEY (seat_id, room_id) REFERENCES seats(id, room_id)`
- `showtime_seats_showtime_id_room_id_fkey` — `FOREIGN KEY (showtime_id, room_id) REFERENCES showtimes(id, room_id)`
- `showtime_seats_pkey` — `PRIMARY KEY (showtime_id, seat_id)`

#### `seat_holds`

Time-limited claim on one or more seats for a customer or guest.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `showtime_id` | `integer` | Yes | — | FK | Screening identifier |
| `user_id` | `integer` | No | — | FK | Account identifier; NULL marks a guest on holds or bookings |
| `token_hash` | `text` | Yes | — | — | Stored token digest |
| `expires_at` | `timestamp with time zone` | Yes | — | — | Expiry timestamp |
| `released_at` | `timestamp with time zone` | No | — | — | Hold release timestamp |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `seat_holds_showtime_id_fkey` — `FOREIGN KEY (showtime_id) REFERENCES showtimes(id)`
- `seat_holds_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`
- `seat_holds_pkey` — `PRIMARY KEY (id)`
- `seat_holds_token_hash_key` — `UNIQUE (token_hash)`

#### `bookings`

Order ownership, contact snapshot, stored totals and lifecycle.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `code` | `text` | Yes | — | — | Booking reference exposed to the customer |
| `user_id` | `integer` | No | — | FK | Null for guest checkout; populated for signed-in customers |
| `showtime_id` | `integer` | Yes | — | FK | Screening identifier |
| `hold_id` | `integer` | Yes | — | FK | Seat claim identifier |
| `customer_name` | `text` | Yes | — | — | Contact name stored with the booking |
| `customer_email` | `text` | Yes | — | — | Contact email stored with the booking |
| `customer_phone` | `text` | Yes | — | — | Contact phone stored with the booking |
| `status` | `booking_status` | Yes | `'pending'::booking_status` | — | Lifecycle state for this table |
| `seats_amount` | `integer` | Yes | — | — | Booked seat subtotal in VND |
| `combos_amount` | `integer` | Yes | `0` | — | Booked concession subtotal in VND |
| `total_amount` | `integer` | Yes | — | — | Stored order total in VND |
| `payment_transaction_id` | `integer` | No | — | — | Current transaction id in cinema_payment (no cross-service FK) |
| `payment_amount` | `integer` | No | — | — | Recorded transaction amount in VND |
| `confirmed_at` | `timestamp with time zone` | No | — | — | Booking confirmation timestamp |
| `cancelled_at` | `timestamp with time zone` | No | — | — | Booking cancellation timestamp |
| `refund_amount` | `integer` | Yes | `0` | — | Simulated refund in VND, including tickets and combos |
| `refund_percent` | `integer` | No | — | — | Policy tier: 70 or 100 for a paid cancellation |
| `refunded_at` | `timestamp with time zone` | No | — | — | Time of simulated refund |
| `cancel_reason` | `text` | No | — | — | Recorded cancellation reason |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `bookings_check` — `CHECK ((total_amount = (seats_amount + combos_amount)))`
- `bookings_combos_amount_check` — `CHECK ((combos_amount >= 0))`
- `bookings_confirmed_at_when_confirmed` — `CHECK (((status <> 'confirmed'::booking_status) OR (confirmed_at IS NOT NULL)))`
- `bookings_seats_amount_check` — `CHECK ((seats_amount >= 0))`
- `bookings_refund_fields_together` — `CHECK` refund fields are all absent for no refund, or all present on a cancelled booking with `refund_amount <= total_amount`.
- `bookings_hold_id_fkey` — `FOREIGN KEY (hold_id) REFERENCES seat_holds(id)`
- `bookings_showtime_id_fkey` — `FOREIGN KEY (showtime_id) REFERENCES showtimes(id)`
- `bookings_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`
- `bookings_pkey` — `PRIMARY KEY (id)`
- `bookings_code_key` — `UNIQUE (code)`
- `bookings_hold_id_key` — `UNIQUE (hold_id)`
- `bookings_id_showtime_id_key` — `UNIQUE (id, showtime_id)`

#### `booking_seats`

Seats and their captured prices for an order.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `booking_id` | `integer` | Yes | — | PK, FK | Booking identifier; logical Core ID in Payment Service |
| `showtime_id` | `integer` | Yes | — | FK | Screening identifier |
| `seat_id` | `integer` | Yes | — | PK, FK | Physical seat identifier |
| `seat_type` | `seat_type` | Yes | — | — | Seat category |
| `price` | `integer` | Yes | — | — | Price in integer VND |

- `booking_seats_price_check` — `CHECK ((price >= 0))`
- `booking_seats_booking_id_showtime_id_fkey` — `FOREIGN KEY (booking_id, showtime_id) REFERENCES bookings(id, showtime_id)`
- `booking_seats_showtime_id_seat_id_fkey` — `FOREIGN KEY (showtime_id, seat_id) REFERENCES showtime_seats(showtime_id, seat_id)`
- `booking_seats_pkey` — `PRIMARY KEY (booking_id, seat_id)`
- `booking_seats_booking_id_showtime_id_seat_id_key` — `UNIQUE (booking_id, showtime_id, seat_id)`

#### `booking_combos`

Concession quantities and captured unit prices for an order.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `booking_id` | `integer` | Yes | — | PK, FK | Booking identifier; logical Core ID in Payment Service |
| `combo_id` | `integer` | Yes | — | PK, FK | Combo identifier |
| `quantity` | `integer` | Yes | — | — | Ordered combo quantity |
| `unit_price` | `integer` | Yes | — | — | Captured price per combo in VND |

- `booking_combos_quantity_check` — `CHECK ((quantity > 0))`
- `booking_combos_unit_price_check` — `CHECK ((unit_price >= 0))`
- `booking_combos_booking_id_fkey` — `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `booking_combos_combo_id_fkey` — `FOREIGN KEY (combo_id) REFERENCES combos(id)`
- `booking_combos_pkey` — `PRIMARY KEY (booking_id, combo_id)`

#### `tickets`

Ticket records for booked seats, including check-in fields.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `booking_id` | `integer` | Yes | — | FK | Booking identifier; logical Core ID in Payment Service |
| `showtime_id` | `integer` | Yes | — | FK | Screening identifier |
| `seat_id` | `integer` | Yes | — | FK | Physical seat identifier |
| `status` | `ticket_status` | Yes | `'active'::ticket_status` | — | Lifecycle state for this table |
| `qr_token` | `text` | Yes | — | — | Unique ticket QR token |
| `checked_in_at` | `timestamp with time zone` | No | — | — | Ticket check-in timestamp |
| `checked_in_by` | `integer` | No | — | FK | Account that performed check-in |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `tickets_checked_in_pair` — `CHECK (((checked_in_at IS NULL) = (checked_in_by IS NULL)))`
- `tickets_booking_id_showtime_id_seat_id_fkey` — `FOREIGN KEY (booking_id, showtime_id, seat_id) REFERENCES booking_seats(booking_id, showtime_id, seat_id)`
- `tickets_checked_in_by_fkey` — `FOREIGN KEY (checked_in_by) REFERENCES users(id)`
- `tickets_pkey` — `PRIMARY KEY (id)`
- `tickets_qr_token_key` — `UNIQUE (qr_token)`

#### `payment_events`

Core's record of payment event outcomes used for reporting.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `event_id` | `text` | Yes | — | — | Unique event identifier for deduplication |
| `booking_id` | `integer` | Yes | — | FK | Booking identifier; logical Core ID in Payment Service |
| `payment_transaction_id` | `integer` | Yes | — | — | Logical Payment Service transaction ID |
| `amount` | `integer` | Yes | — | — | Transaction or event amount in VND |
| `type` | `text` | Yes | — | — | Purpose or event type |
| `outcome` | `payment_event_outcome` | Yes | — | — | Whether Core applied the event |
| `received_at` | `timestamp with time zone` | Yes | `now()` | — | Time Core received the event |

- `payment_events_booking_id_fkey` — `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `payment_events_pkey` — `PRIMARY KEY (id)`
- `payment_events_event_id_key` — `UNIQUE (event_id)`

### Payment

#### `payment_transactions`

Payment Service's simulated transactions for Core orders.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `booking_id` | `integer` | Yes | — | — | Booking id in core service (no cross-service FK) |
| `amount` | `integer` | Yes | — | — | Transaction or event amount in VND |
| `status` | `payment_status` | Yes | `'pending'::payment_status` | — | Lifecycle state for this table |
| `idempotency_key` | `text` | Yes | — | — | Caller key for deduplication |
| `return_url` | `text` | Yes | — | — | Client redirect URL after mock checkout |
| `paid_at` | `timestamp with time zone` | No | — | — | Successful payment timestamp |
| `refund_amount` | `integer` | Yes | `0` | — | Simulated refunded amount in VND |
| `refunded_at` | `timestamp with time zone` | No | — | — | Time of simulated refund |
| `expires_at` | `timestamp with time zone` | No | — | — | Payment expiry timestamp aligned with the Core seat hold |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |
| `updated_at` | `timestamp with time zone` | Yes | `now()` | — | Last update timestamp |

- `payment_transactions_amount_check` — `CHECK ((amount > 0))`
- `payment_transactions_paid_at_when_succeeded` — `CHECK (((status <> 'succeeded'::payment_status) OR (paid_at IS NOT NULL)))`
- `payment_refund_fields_together` — `CHECK` positive refunds have a timestamp and a successful payment status; zero refunds have no timestamp.
- `payment_transactions_pkey` — `PRIMARY KEY (id)`
- `payment_transactions_idempotency_key_key` — `UNIQUE (idempotency_key)`

#### `webhook_deliveries`

Outgoing payment event delivery and retry records.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `transaction_id` | `integer` | Yes | — | FK | Local Payment transaction identifier |
| `event_id` | `text` | Yes | — | — | Unique event identifier for deduplication |
| `event_type` | `text` | Yes | — | — | Outgoing payment event type |
| `payload` | `jsonb` | Yes | — | — | Stored message data as JSON |
| `attempts` | `integer` | Yes | `0` | — | Number of send attempts |
| `last_status_code` | `integer` | No | — | — | Last webhook HTTP response status |
| `next_retry_at` | `timestamp with time zone` | No | — | — | Next scheduled webhook attempt |
| `delivered_at` | `timestamp with time zone` | No | — | — | Time webhook delivery succeeded |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `webhook_deliveries_attempts_check` — `CHECK ((attempts >= 0))`
- `webhook_deliveries_transaction_id_fkey` — `FOREIGN KEY (transaction_id) REFERENCES payment_transactions(id)`
- `webhook_deliveries_pkey` — `PRIMARY KEY (id)`
- `webhook_deliveries_event_id_key` — `UNIQUE (event_id)`

### Notification

#### `notifications`

Transactional email send records, payload and attempt state.

| Column | PostgreSQL type | Required | Default | Key | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | `integer` | Yes | `GENERATED BY DEFAULT AS IDENTITY` | PK | Row identifier |
| `type` | `notification_type` | Yes | — | — | Purpose or event type |
| `recipient_email` | `text` | Yes | — | — | Email destination |
| `reference_id` | `integer` | No | — | — | Booking or user id in the core service (no cross-service FK) |
| `payload` | `jsonb` | Yes | — | — | Stored message data as JSON |
| `status` | `notification_status` | Yes | `'queued'::notification_status` | — | Lifecycle state for this table |
| `attempts` | `integer` | Yes | `0` | — | Number of send attempts |
| `error` | `text` | No | — | — | Last recorded delivery error |
| `idempotency_key` | `text` | Yes | — | — | Caller key for deduplication |
| `sent_at` | `timestamp with time zone` | No | — | — | Time email delivery succeeded |
| `created_at` | `timestamp with time zone` | Yes | `now()` | — | Creation timestamp |

- `notifications_attempts_check` — `CHECK ((attempts >= 0))`
- `notifications_sent_at_when_sent` — `CHECK (((status <> 'sent'::notification_status) OR (sent_at IS NOT NULL)))`
- `notifications_pkey` — `PRIMARY KEY (id)`
- `notifications_idempotency_key_key` — `UNIQUE (idempotency_key)`

## Indexes

Key or predicate uses PostgreSQL's rendered definition. Constraint-backed indexes enforce their named primary, unique or exclusion constraint. Standalone indexes list the query or integrity rule they support.

### `cinema_api`

| Index | Table | Type | Key and predicate | Purpose |
| --- | --- | --- | --- | --- |
| `booking_combos_pkey` | `booking_combos` | Unique BTREE | `(booking_id, combo_id)` | Enforce `booking_combos_pkey` |
| `booking_seats_booking_id_showtime_id_seat_id_key` | `booking_seats` | Unique BTREE | `(booking_id, showtime_id, seat_id)` | Enforce `booking_seats_booking_id_showtime_id_seat_id_key` |
| `booking_seats_pkey` | `booking_seats` | Unique BTREE | `(booking_id, seat_id)` | Enforce `booking_seats_pkey` |
| `bookings_code_key` | `bookings` | Unique BTREE | `(code)` | Enforce `bookings_code_key` |
| `bookings_hold_id_key` | `bookings` | Unique BTREE | `(hold_id)` | Enforce `bookings_hold_id_key` |
| `bookings_id_showtime_id_key` | `bookings` | Unique BTREE | `(id, showtime_id)` | Enforce `bookings_id_showtime_id_key` |
| `bookings_pkey` | `bookings` | Unique BTREE | `(id)` | Enforce `bookings_pkey` |
| `bookings_showtime_id_idx` | `bookings` | BTREE | `(showtime_id)` | Orders for a screening |
| `bookings_status_idx` | `bookings` | BTREE | `(status)` | Booking status filter |
| `bookings_user_id_created_at_idx` | `bookings` | BTREE | `(user_id, created_at)` | Account ownership and chronological reads |
| `cinemas_city_idx` | `cinemas` | BTREE | `(city)` | City-based cinema filtering |
| `cinemas_pkey` | `cinemas` | Unique BTREE | `(id)` | Enforce `cinemas_pkey` |
| `cinemas_slug_key` | `cinemas` | Unique BTREE | `(slug)` | Enforce `cinemas_slug_key` |
| `combos_pkey` | `combos` | Unique BTREE | `(id)` | Enforce `combos_pkey` |
| `genres_name_key` | `genres` | Unique BTREE | `(name)` | Enforce `genres_name_key` |
| `genres_pkey` | `genres` | Unique BTREE | `(id)` | Enforce `genres_pkey` |
| `genres_slug_key` | `genres` | Unique BTREE | `(slug)` | Enforce `genres_slug_key` |
| `movie_genres_genre_id_idx` | `movie_genres` | BTREE | `(genre_id)` | Film lookup by genre |
| `movie_genres_pkey` | `movie_genres` | Unique BTREE | `(movie_id, genre_id)` | Enforce `movie_genres_pkey` |
| `movies_pkey` | `movies` | Unique BTREE | `(id)` | Enforce `movies_pkey` |
| `movies_slug_key` | `movies` | Unique BTREE | `(slug)` | Enforce `movies_slug_key` |
| `movies_status_release_date_idx` | `movies` | BTREE | `(status, release_date)` | Catalog status and release-date ordering |
| `movies_title_trgm_idx` | `movies` | GIN | `(title gin_trgm_ops)` | Trigram title search |
| `payment_events_applied_once` | `payment_events` | Unique BTREE | `(payment_transaction_id, type) WHERE (outcome = 'applied'::payment_event_outcome)` | Prevent a second applied event of the same type for the same transaction |
| `payment_events_booking_id_idx` | `payment_events` | BTREE | `(booking_id)` | Payment event lookup by order |
| `payment_events_event_id_key` | `payment_events` | Unique BTREE | `(event_id)` | Enforce `payment_events_event_id_key` |
| `payment_events_pkey` | `payment_events` | Unique BTREE | `(id)` | Enforce `payment_events_pkey` |
| `refresh_tokens_family_id_idx` | `refresh_tokens` | BTREE | `(family_id)` | Refresh family lookup |
| `refresh_tokens_id_user_family_key` | `refresh_tokens` | Unique BTREE | `(id, user_id, family_id)` | Enforce `refresh_tokens_id_user_family_key` |
| `refresh_tokens_pkey` | `refresh_tokens` | Unique BTREE | `(id)` | Enforce `refresh_tokens_pkey` |
| `refresh_tokens_previous_token_id_key` | `refresh_tokens` | Unique BTREE | `(previous_token_id)` | Enforce `refresh_tokens_previous_token_id_key` |
| `refresh_tokens_token_hash_key` | `refresh_tokens` | Unique BTREE | `(token_hash)` | Enforce `refresh_tokens_token_hash_key` |
| `refresh_tokens_user_id_idx` | `refresh_tokens` | BTREE | `(user_id)` | Refresh token lookup by account |
| `rooms_cinema_id_name_idx` | `rooms` | Unique BTREE | `(cinema_id, name)` | Distinct room names within a cinema |
| `rooms_id_cinema_id_idx` | `rooms` | Unique BTREE | `(id, cinema_id)` | Composite target for the showtime room/cinema FK |
| `rooms_pkey` | `rooms` | Unique BTREE | `(id)` | Enforce `rooms_pkey` |
| `seat_holds_pkey` | `seat_holds` | Unique BTREE | `(id)` | Enforce `seat_holds_pkey` |
| `seat_holds_token_hash_key` | `seat_holds` | Unique BTREE | `(token_hash)` | Enforce `seat_holds_token_hash_key` |
| `seats_id_room_id_idx` | `seats` | Unique BTREE | `(id, room_id)` | Composite target for the showtime-seat room FK |
| `seats_no_overlap` | `seats` | GIST | `(room_id, row_label, int4range(column_number, (column_number + span)))` | Enforce `seats_no_overlap` |
| `seats_pkey` | `seats` | Unique BTREE | `(id)` | Enforce `seats_pkey` |
| `seats_room_id_row_label_column_number_idx` | `seats` | Unique BTREE | `(room_id, row_label, column_number)` | Unique seat start position and room layout lookup |
| `showtime_seats_pkey` | `showtime_seats` | Unique BTREE | `(showtime_id, seat_id)` | Enforce `showtime_seats_pkey` |
| `showtimes_id_room_id_key` | `showtimes` | Unique BTREE | `(id, room_id)` | Enforce `showtimes_id_room_id_key` |
| `showtimes_pkey` | `showtimes` | Unique BTREE | `(id)` | Enforce `showtimes_pkey` |
| `ticket_prices_pkey` | `ticket_prices` | Unique BTREE | `(id)` | Enforce `ticket_prices_pkey` |
| `ticket_prices_unique` | `ticket_prices` | Unique BTREE | `(cinema_id, format, seat_type, day_type) NULLS NOT DISTINCT` | Enforce `ticket_prices_unique` |
| `tickets_booking_id_idx` | `tickets` | BTREE | `(booking_id)` | Tickets for a booking |
| `tickets_one_active_per_seat` | `tickets` | Unique BTREE | `(showtime_id, seat_id) WHERE (status = 'active'::ticket_status)` | Prevent two active tickets for one showtime seat |
| `tickets_pkey` | `tickets` | Unique BTREE | `(id)` | Enforce `tickets_pkey` |
| `tickets_qr_token_key` | `tickets` | Unique BTREE | `(qr_token)` | Enforce `tickets_qr_token_key` |
| `user_tokens_pkey` | `user_tokens` | Unique BTREE | `(id)` | Enforce `user_tokens_pkey` |
| `user_tokens_token_hash_key` | `user_tokens` | Unique BTREE | `(token_hash)` | Enforce `user_tokens_token_hash_key` |
| `user_tokens_user_id_idx` | `user_tokens` | BTREE | `(user_id)` | Account token lookup |
| `users_cinema_id_idx` | `users` | BTREE | `(cinema_id)` | Accounts assigned to a cinema |
| `users_email_key` | `users` | Unique BTREE | `(email)` | Enforce `users_email_key` |
| `users_pkey` | `users` | Unique BTREE | `(id)` | Enforce `users_pkey` |
| `users_role_idx` | `users` | BTREE | `(role)` | Account lookup by role |

### `cinema_payment`

| Index | Table | Type | Key and predicate | Purpose |
| --- | --- | --- | --- | --- |
| `payment_transactions_booking_id_idx` | `payment_transactions` | BTREE | `(booking_id)` | Transactions associated with a Core booking |
| `payment_transactions_idempotency_key_key` | `payment_transactions` | Unique BTREE | `(idempotency_key)` | Enforce `payment_transactions_idempotency_key_key` |
| `payment_transactions_pending_expires_at_idx` | `payment_transactions` | BTREE | `(expires_at) WHERE (status = 'pending'::payment_status)` | Pending transaction expiration scans |
| `payment_transactions_pkey` | `payment_transactions` | Unique BTREE | `(id)` | Enforce `payment_transactions_pkey` |
| `payment_transactions_status_idx` | `payment_transactions` | BTREE | `(status)` | Transaction state lookup |
| `webhook_deliveries_event_id_key` | `webhook_deliveries` | Unique BTREE | `(event_id)` | Enforce `webhook_deliveries_event_id_key` |
| `webhook_deliveries_pkey` | `webhook_deliveries` | Unique BTREE | `(id)` | Enforce `webhook_deliveries_pkey` |
| `webhook_deliveries_transaction_id_idx` | `webhook_deliveries` | BTREE | `(transaction_id)` | Delivery records for a transaction |

### `cinema_notification`

| Index | Table | Type | Key and predicate | Purpose |
| --- | --- | --- | --- | --- |
| `notifications_idempotency_key_key` | `notifications` | Unique BTREE | `(idempotency_key)` | Enforce `notifications_idempotency_key_key` |
| `notifications_pkey` | `notifications` | Unique BTREE | `(id)` | Enforce `notifications_pkey` |
| `notifications_reference_id_idx` | `notifications` | BTREE | `(reference_id)` | Send records for a logical reference |
| `notifications_status_created_at_idx` | `notifications` | BTREE | `(status, created_at)` | Send history by state and creation time |

## Verification

The inventory below is a historical snapshot from PostgreSQL 17 before the 2026-12-27 refund migrations. Its 22 business tables, 195 columns, 96 named constraints and 69 indexes no longer describe the latest schema counts. PostgreSQL 17 exposes NOT NULL through column metadata. Running the legacy refund upgrade against a populated historical database and measuring query performance are outside this report.

For setup, seeds, API entry points and detached test database instructions, see the [project README](../README.md), [Core API README](../services/api/README.md) and [API integration testing guide](api-integration-testing.md).
