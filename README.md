# Sweety — Blood Glucose Tracker

Full-stack blood glucose tracker built with **React**, **Node.js + Express**, **PostgreSQL** (`pg` + canonical `db/schema.sql`), and **Recharts**.

> **Environment note / assumption:** In local or Docker deployments (`DATABASE_URL` configured), Sweety connects directly to **PostgreSQL**. In environments where no external PostgreSQL server is running (such as the live preview container), the database layer (`src/server/db.ts`) seamlessly falls back to an embedded persistent **SQLite** database (`./data/sweety.db` via Node's built-in `node:sqlite`) enforcing the exact same schema, foreign keys, `UNIQUE (user_id, reading_date, slot)` constraint, and `CHECK (value BETWEEN 40 AND 600)` constraint.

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
- **Docker**: `Dockerfile` and `docker-compose.yml` launching PostgreSQL 16 (`postgres:16-alpine`) and the Sweety app.
- **Report Caching**: `src/server/cache.ts` caches computed report payloads keyed by `(userId, selectedDate)` and invalidates automatically on every create, update, or delete for that user (swappable to Redis via `REDIS_URL`).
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

## Running with Docker & PostgreSQL

```bash
docker compose up --build
```

Optional sample data seed (after PostgreSQL is up):

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/sweety npx tsx scripts/seed.ts
```

## Running Tests

```bash
npm test
```

## Assumptions
- All glucose values are stored as integers in `mg/dl`.
- Target reference range highlighted on charts (`70–140 mg/dl`) is visual guidance paired with explicit text labels (`Low`, `In range`, `Elevated`, `High`) for accessibility.
- Dates are evaluated as calendar dates (`YYYY-MM-DD`) and compared against the user's local date (capped server-side to avoid future-date spoofing).
- Deleting a reading shows an in-app confirmation modal rather than browser `window.confirm`.
