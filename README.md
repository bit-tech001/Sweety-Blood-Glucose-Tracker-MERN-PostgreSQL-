# Sweety — Blood Glucose Tracker

Full-stack blood glucose tracker built with **React**, **Node.js + Express**, **PostgreSQL on Neon** (`pg` + canonical `db/schema.sql`), and **Recharts**.

> **Database:** Sweety stores all data in a **Neon PostgreSQL** database. Put your Neon connection string in `.env` (`DATABASE_URL=postgresql://...?sslmode=require`); the schema in `db/schema.sql` is applied automatically on first start. There is no local/SQLite database.

## Features Implemented

### Required
1. **Sign up & Log in**
   - Register with name, email, and password (and optional account role: `patient` or `doctor`).
   - Passwords are hashed using `bcrypt` (`bcryptjs`, 12 salt rounds) — never stored in plain text.
   - Sessions use signed JWTs returned via both an `HttpOnly` cookie and Bearer token; every reading query is strictly scoped to the authenticated user (`user_id = req.user.id`).
2. **Add, view, edit, and delete readings**
   - Fields: `date`, `slot` (`Morning (fasting)`, `After breakfast`, `After lunch`, `After dinner`), `value` (`mg/dl`), and optional `notes`.
   - Client-side and server-side validation enforce all required rules with exact messages:

   | Rule | Error message |
   | --- | --- |
   | Value is required | `Please enter a glucose value.` |
   | Whole number between 40 and 600 | `Value must be between 40 and 600 mg/dl.` |
   | One reading per slot per day | `You already have an {slot} reading for this date.` |
   | Maximum 4 readings per day | `You can add only 4 readings per day.` |
   | Date cannot be in the future | `Date cannot be in the future.` |

3. **Reports**
   - Driven by a selected date (defaults to today).
   - Each report displays **count**, **highest**, **lowest**, and **average (rounded to 1 decimal place)**, with a friendly empty state when no readings exist:
     - **Daily**: Selected date (e.g. `15 Oct 2026`), plus a list of each reading with its time slot.
     - **Month-to-date**: 1st of selected month to selected date (e.g. `1 Oct – 15 Oct 2026`).
     - **Monthly**: Entire previous month (e.g. `1 Sep – 30 Sep 2026`), handling Jan→Dec rollover and leap years.

### Bonus Tasks Included
- **Pagination** on `GET /api/readings?page=1&limit=20` with optional `date`, `slot`, `from`, and `to` filters.
- **Charts** using **Recharts**: interactive month-to-date line chart with target range band (`70–140 mg/dl`) and time-slot filtering.
- **Docker**: `Dockerfile` + `docker-compose.yml` that build and run the Sweety app against the Neon database configured in `.env`.
- **Frontend tests** with **React Testing Library** (Vitest + jsdom) for the reading form — 13 tests covering rendering, exact validation messages, submit payloads, and API error display.
- **Report Caching**: `src/server/cache.ts` caches computed report payloads in an in-memory TTL store keyed by `(userId, selectedDate)` and invalidates all of a user's entries on every create, update, or delete of their readings.
- **Doctor Role**: Doctor accounts can assign registered patients by email (`POST /api/doctor/patients`), list assigned patients, and inspect only their assigned patients' Daily / Month-to-date / Monthly reports and charts.

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create patient or doctor account |
| `POST` | `/api/auth/login` | Authenticate and start session |
| `POST` | `/api/auth/logout` | Clear session cookie |
| `GET` | `/api/auth/me` | Return current authenticated user |
| `GET` | `/api/readings` | Paginated readings (`?page=1&limit=20&date=&slot=&from=&to=`) |
| `POST` | `/api/readings` | Create reading with full validation |
| `PUT` | `/api/readings/:id` | Update owned reading with full validation |
| `DELETE` | `/api/readings/:id` | Delete owned reading |
| `GET` | `/api/reports?date=YYYY-MM-DD` | Daily, Month-to-date, Monthly reports + chart series |
| `GET` | `/api/doctor/patients` | List patients assigned to signed-in doctor |
| `POST` | `/api/doctor/patients` | Assign patient by email |
| `DELETE` | `/api/doctor/patients/:patientId` | Unassign patient |
| `GET` | `/api/doctor/patients/:patientId/reports?date=YYYY-MM-DD` | View assigned patient reports |

## Setup with Neon PostgreSQL

1. Create a free project at [console.neon.tech](https://console.neon.tech).
2. Copy the connection string (Connect → Postgres) into `.env`:

   ```
   DATABASE_URL=postgresql://user:password@ep-xxx.aws.neon.tech/neondb?sslmode=require
   ```

3. Install and run:

   ```bash
   npm install
   npm run dev
   ```

   The schema (`db/schema.sql`) is applied automatically on first start.

## Running with Docker

```bash
docker compose up --build
```

`docker compose` reads `DATABASE_URL` from your `.env` (Neon) and starts only the app container.

Optional sample data seed:

```bash
npx tsx scripts/seed.ts
```

## Running Tests

```bash
npm test              # all suites
npm run test:unit     # logic tests (node:test): validation, report ranges, stats, cache
npm run test:frontend # React Testing Library tests for the reading form (Vitest + jsdom)
npm run test:api      # API tests: exact validation messages from the real Express routes
```

- `tests/frontend/ReadingModal.test.tsx` (13 tests) — reading form rendering, all exact client-side validation messages, submit payloads, and API error display.
- `tests/api/validation.test.ts` (6 tests) — drives the real `POST /api/readings` handler with a mocked database and asserts the **exact** status code and message for every assignment rule, plus a valid-reading control case.

## Notes

### Assumptions
- Glucose values are stored as integers in `mg/dl`; the chart's `70–140 mg/dl` band is visual guidance only, paired with text labels (`Low`, `In range`, `Elevated`, `High`) for accessibility.
- Dates are calendar dates (`YYYY-MM-DD`). "Today" is the user's local date, capped server-side (≤ +1 day) to allow timezone skew without allowing real future dates.
- With exactly 4 slots, a full day always conflicts with an existing slot — so the max-4 check runs first, making both error messages reachable in the right order.
- Deleting a reading uses an in-app confirmation modal instead of `window.confirm`.
- Neon is the only database; `db/schema.sql` is idempotent and applied automatically on startup.
- Reports are cached in-memory per process (single-instance deployment).

### What I'd improve with more time
- **Redis report caching** and a **BullMQ** daily reminder job for users with fewer than 4 readings (both listed as bonuses; caching exists but is in-process only).
- **Race-free writes**: wrap the duplicate-slot check and insert in a transaction (the `UNIQUE (user_id, reading_date, slot)` constraint already backstops it).
- **Integration tests** against a real Postgres in CI (GitHub Actions running `lint` + both test suites), plus a Playwright E2E flow.
- **Security hardening**: rate limiting on auth endpoints, refresh-token rotation, and stricter CSP headers.
- **Performance**: route-level code splitting beyond the chart, and bundle-size budgets in CI.
