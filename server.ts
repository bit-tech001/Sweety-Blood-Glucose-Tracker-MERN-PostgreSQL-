import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MAX_DAILY_READINGS_MESSAGE,
  getDuplicateSlotMessage,
  getTodayDateString,
  hasValidationErrors,
  isValidDateString,
  isValidSlot,
  validateReadingInput,
  type AssignedPatient,
  type UserProfile,
  type UserRole,
} from './src/shared/glucose.ts';
import {
  clearSessionCookie,
  hashPassword,
  requireAuth,
  requireDoctor,
  setSessionCookie,
  signAuthToken,
  verifyPassword,
} from './src/server/auth.ts';
import { reportCache } from './src/server/cache.ts';
import { db } from './src/server/db.ts';
import { realtimeHub } from './src/server/realtime.ts';
import {
  getReportsForUser,
  mapReadingRow,
  normalizeDateStr,
  normalizeIsoStr,
  type DbReadingRow,
} from './src/server/reports.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Please enter your full name (at least 2 characters).')
    .max(120, 'Name must be 120 characters or fewer.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password is too long.'),
  role: z.enum(['patient', 'doctor']).optional().default('patient'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Please enter your password.'),
});

const assignPatientSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid patient email.'),
});

interface DbUserRow {
  [key: string]: unknown;
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string | Date;
}

function mapUserRow(row: DbUserRow): UserProfile {
  return {
    id: Number(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role === 'doctor' ? 'doctor' : 'patient',
    createdAt: normalizeIsoStr(row.created_at),
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '23505' ||
    (typeof e.message === 'string' &&
      (e.message.includes('UNIQUE constraint failed') ||
        e.message.includes('duplicate key value')))
  );
}

function sanitizeNotes(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 280);
}

function getClientTodayDate(req: Request): string {
  const clientDate = req.body?.clientToday;
  if (typeof clientDate === 'string' && isValidDateString(clientDate)) {
    // Allow at most 1 day ahead of server UTC date to handle timezone offsets fairly
    const serverTomorrow = new Date(Date.now() + 36 * 60 * 60 * 1000);
    const maxAllowed = getTodayDateString(serverTomorrow);
    if (clientDate <= maxAllowed) {
      return clientDate;
    }
  }
  return getTodayDateString();
}

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  // Basic security headers (do not set X-Frame-Options so AI Studio iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check for Docker Compose & uptime checks
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await db.init();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  // ---------------- Authentication Routes ----------------

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Invalid registration details.';
      res.status(400).json({ error: firstError });
      return;
    }

    const { name, email, password, role } = parsed.data;
    try {
      const existing = await db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE email = $1',
        [email]
      );
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const inserted = await db.queryOne<DbUserRow>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, password_hash, role, created_at`,
        [name, email, passwordHash, role]
      );

      if (!inserted) {
        res.status(500).json({ error: 'Could not create your account. Please try again.' });
        return;
      }

      const user = mapUserRow(inserted);
      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.status(201).json({ user, token });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('Register error:', err);
      res.status(500).json({ error: 'Unable to complete registration. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Invalid login details.';
      res.status(400).json({ error: firstError });
      return;
    }

    const { email, password } = parsed.data;
    try {
      const userRow = await db.queryOne<DbUserRow>(
        `SELECT id, name, email, password_hash, role, created_at
         FROM users
         WHERE email = $1`,
        [email]
      );

      if (!userRow) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const matches = await verifyPassword(password, userRow.password_hash);
      if (!matches) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const user = mapUserRow(userRow);
      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({ user, token });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, async (req: Request, res: Response) => {
    try {
      const row = await db.queryOne<DbUserRow>(
        `SELECT id, name, email, password_hash, role, created_at
         FROM users
         WHERE id = $1`,
        [req.user!.id]
      );
      if (!row) {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Account not found. Please sign in again.' });
        return;
      }
      res.json({ user: mapUserRow(row) });
    } catch (err) {
      console.error('Me error:', err);
      res.status(500).json({ error: 'Unable to load your profile.' });
    }
  });

  // ---------------- Readings CRUD Routes ----------------

  app.get('/api/readings', requireAuth, async (req: Request, res: Response) => {
    try {
      const rawPage = Number(req.query.page ?? 1);
      const rawLimit = Number(req.query.limit ?? 20);
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const limit =
        Number.isFinite(rawLimit) && rawLimit >= 1
          ? Math.min(Math.floor(rawLimit), 100)
          : 20;
      const offset = (page - 1) * limit;

      const conditions: string[] = ['user_id = $1'];
      const params: unknown[] = [req.user!.id];

      const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      if (dateFilter) {
        if (!isValidDateString(dateFilter)) {
          res.status(400).json({ error: 'Invalid date filter.' });
          return;
        }
        params.push(dateFilter);
        conditions.push(`reading_date = $${params.length}`);
      }

      const fromFilter = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      if (fromFilter) {
        if (!isValidDateString(fromFilter)) {
          res.status(400).json({ error: 'Invalid start date filter.' });
          return;
        }
        params.push(fromFilter);
        conditions.push(`reading_date >= $${params.length}`);
      }

      const toFilter = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      if (toFilter) {
        if (!isValidDateString(toFilter)) {
          res.status(400).json({ error: 'Invalid end date filter.' });
          return;
        }
        params.push(toFilter);
        conditions.push(`reading_date <= $${params.length}`);
      }

      const slotFilter = typeof req.query.slot === 'string' ? req.query.slot.trim() : '';
      if (slotFilter) {
        if (!isValidSlot(slotFilter)) {
          res.status(400).json({ error: 'Invalid slot filter.' });
          return;
        }
        params.push(slotFilter);
        conditions.push(`slot = $${params.length}`);
      }

      const whereClause = conditions.join(' AND ');

      const countRow = await db.queryOne<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM readings WHERE ${whereClause}`,
        params
      );
      const total = Number(countRow?.total ?? 0);

      const listParams = [...params, limit, offset];
      const rows = await db.query<DbReadingRow>(
        `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
         FROM readings
         WHERE ${whereClause}
         ORDER BY reading_date DESC,
           CASE slot
             WHEN 'After dinner' THEN 4
             WHEN 'After lunch' THEN 3
             WHEN 'After breakfast' THEN 2
             WHEN 'Morning (fasting)' THEN 1
             ELSE 0
           END DESC,
           id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        listParams
      );

      const totalPages = Math.max(1, Math.ceil(total / limit));
      res.json({
        data: rows.map(mapReadingRow),
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1,
        },
      });
    } catch (err) {
      console.error('List readings error:', err);
      res.status(500).json({ error: 'Unable to load readings right now.' });
    }
  });

  app.get('/api/readings/:id', requireAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid reading ID.' });
      return;
    }

    try {
      const row = await db.queryOne<DbReadingRow>(
        `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
         FROM readings
         WHERE id = $1 AND user_id = $2`,
        [id, req.user!.id]
      );
      if (!row) {
        res.status(404).json({ error: 'Reading not found.' });
        return;
      }
      res.json({ reading: mapReadingRow(row) });
    } catch (err) {
      console.error('Get reading error:', err);
      res.status(500).json({ error: 'Unable to load reading.' });
    }
  });

  app.post('/api/readings', requireAuth, async (req: Request, res: Response) => {
    const readingDate = String(req.body?.readingDate ?? req.body?.date ?? '').trim();
    const slot = String(req.body?.slot ?? '').trim();
    const rawValue = req.body?.value;
    const notes = sanitizeNotes(req.body?.notes);
    const todayStr = getClientTodayDate(req);

    const errors = validateReadingInput({ readingDate, slot, value: rawValue }, todayStr);
    if (hasValidationErrors(errors) || !isValidSlot(slot)) {
      const message =
        errors.value || errors.readingDate || errors.slot || 'Please check your reading details.';
      res.status(400).json({ error: message, errors });
      return;
    }

    const numericValue = Number(String(rawValue).trim());

    try {
      // Check existing readings for the user on this date
      const sameDayRows = await db.query<{ id: number; slot: string }>(
        `SELECT id, slot FROM readings WHERE user_id = $1 AND reading_date = $2`,
        [req.user!.id, readingDate]
      );

      if (sameDayRows.some((r) => r.slot === slot)) {
        const message = getDuplicateSlotMessage(slot);
        res.status(409).json({ error: message, errors: { slot: message } });
        return;
      }

      if (sameDayRows.length >= 4) {
        res.status(409).json({
          error: MAX_DAILY_READINGS_MESSAGE,
          errors: { general: MAX_DAILY_READINGS_MESSAGE },
        });
        return;
      }

      const inserted = await db.queryOne<DbReadingRow>(
        `INSERT INTO readings (user_id, reading_date, slot, value, notes)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, user_id, reading_date, slot, value, notes, created_at, updated_at`,
        [req.user!.id, readingDate, slot, numericValue, notes]
      );

      if (!inserted) {
        res.status(500).json({ error: 'Unable to save reading.' });
        return;
      }

      reportCache.invalidateUser(req.user!.id);
      const reading = mapReadingRow(inserted);
      await realtimeHub.emitReadingChange(req.user!.id, 'created', reading.id, reading);
      res.status(201).json({ reading });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        const message = getDuplicateSlotMessage(slot);
        res.status(409).json({ error: message, errors: { slot: message } });
        return;
      }
      console.error('Create reading error:', err);
      res.status(500).json({ error: 'Unable to save reading right now.' });
    }
  });

  app.put('/api/readings/:id', requireAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid reading ID.' });
      return;
    }

    const readingDate = String(req.body?.readingDate ?? req.body?.date ?? '').trim();
    const slot = String(req.body?.slot ?? '').trim();
    const rawValue = req.body?.value;
    const notes = sanitizeNotes(req.body?.notes);
    const todayStr = getClientTodayDate(req);

    const errors = validateReadingInput({ readingDate, slot, value: rawValue }, todayStr);
    if (hasValidationErrors(errors) || !isValidSlot(slot)) {
      const message =
        errors.value || errors.readingDate || errors.slot || 'Please check your reading details.';
      res.status(400).json({ error: message, errors });
      return;
    }

    const numericValue = Number(String(rawValue).trim());

    try {
      const existing = await db.queryOne<DbReadingRow>(
        `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
         FROM readings
         WHERE id = $1 AND user_id = $2`,
        [id, req.user!.id]
      );
      if (!existing) {
        res.status(404).json({ error: 'Reading not found.' });
        return;
      }

      const otherRows = await db.query<{ id: number; slot: string }>(
        `SELECT id, slot
         FROM readings
         WHERE user_id = $1 AND reading_date = $2 AND id <> $3`,
        [req.user!.id, readingDate, id]
      );

      if (otherRows.some((r) => r.slot === slot)) {
        const message = getDuplicateSlotMessage(slot);
        res.status(409).json({ error: message, errors: { slot: message } });
        return;
      }

      if (otherRows.length >= 4) {
        res.status(409).json({
          error: MAX_DAILY_READINGS_MESSAGE,
          errors: { general: MAX_DAILY_READINGS_MESSAGE },
        });
        return;
      }

      const updatedAt = new Date().toISOString();
      const updated = await db.queryOne<DbReadingRow>(
        `UPDATE readings
         SET reading_date = $1, slot = $2, value = $3, notes = $4, updated_at = $5
         WHERE id = $6 AND user_id = $7
         RETURNING id, user_id, reading_date, slot, value, notes, created_at, updated_at`,
        [readingDate, slot, numericValue, notes, updatedAt, id, req.user!.id]
      );

      if (!updated) {
        res.status(404).json({ error: 'Reading not found.' });
        return;
      }

      reportCache.invalidateUser(req.user!.id);
      const reading = mapReadingRow(updated);
      await realtimeHub.emitReadingChange(req.user!.id, 'updated', reading.id, reading);
      res.json({ reading });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        const message = getDuplicateSlotMessage(slot);
        res.status(409).json({ error: message, errors: { slot: message } });
        return;
      }
      console.error('Update reading error:', err);
      res.status(500).json({ error: 'Unable to update reading right now.' });
    }
  });

  app.delete('/api/readings/:id', requireAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid reading ID.' });
      return;
    }

    try {
      const result = await db.execute(
        'DELETE FROM readings WHERE id = $1 AND user_id = $2',
        [id, req.user!.id]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Reading not found.' });
        return;
      }
      reportCache.invalidateUser(req.user!.id);
      await realtimeHub.emitReadingChange(req.user!.id, 'deleted', id);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete reading error:', err);
      res.status(500).json({ error: 'Unable to delete reading right now.' });
    }
  });

  // ---------------- Reports Route ----------------

  app.get('/api/reports', requireAuth, async (req: Request, res: Response) => {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const selectedDate = rawDate || getTodayDateString();
    if (!isValidDateString(selectedDate)) {
      res.status(400).json({ error: 'Please select a valid date (YYYY-MM-DD).' });
      return;
    }

    try {
      const payload = await getReportsForUser(req.user!.id, selectedDate);
      res.json(payload);
    } catch (err) {
      console.error('Reports error:', err);
      res.status(500).json({ error: 'Unable to generate reports right now.' });
    }
  });

  // ---------------- Bonus: Doctor Role Routes ----------------

  app.get(
    '/api/doctor/patients',
    requireAuth,
    requireDoctor,
    async (req: Request, res: Response) => {
      try {
        const rows = await db.query<{
          id: number;
          name: string;
          email: string;
          assigned_at: string | Date;
          total_readings: number | string;
          latest_date: string | Date | null;
          latest_value: number | null;
        }>(
          `SELECT
             u.id,
             u.name,
             u.email,
             dp.created_at AS assigned_at,
             (SELECT COUNT(*) FROM readings r WHERE r.user_id = u.id) AS total_readings,
             (SELECT r.reading_date FROM readings r WHERE r.user_id = u.id ORDER BY r.reading_date DESC, r.id DESC LIMIT 1) AS latest_date,
             (SELECT r.value FROM readings r WHERE r.user_id = u.id ORDER BY r.reading_date DESC, r.id DESC LIMIT 1) AS latest_value
           FROM doctor_patients dp
           INNER JOIN users u ON u.id = dp.patient_id
           WHERE dp.doctor_id = $1
           ORDER BY u.name ASC`,
          [req.user!.id]
        );

        const patients: AssignedPatient[] = rows.map((r) => ({
          id: Number(r.id),
          name: String(r.name),
          email: String(r.email),
          assignedAt: normalizeIsoStr(r.assigned_at),
          totalReadings: Number(r.total_readings ?? 0),
          latestReadingDate: r.latest_date ? normalizeDateStr(r.latest_date) : null,
          latestValue:
            r.latest_value !== null && r.latest_value !== undefined
              ? Number(r.latest_value)
              : null,
        }));

        res.json({ patients });
      } catch (err) {
        console.error('Doctor list patients error:', err);
        res.status(500).json({ error: 'Unable to load assigned patients.' });
      }
    }
  );

  app.post(
    '/api/doctor/patients',
    requireAuth,
    requireDoctor,
    async (req: Request, res: Response) => {
      const parsed = assignPatientSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Please enter a valid patient email.',
        });
        return;
      }

      try {
        const patient = await db.queryOne<DbUserRow>(
          `SELECT id, name, email, password_hash, role, created_at
           FROM users
           WHERE email = $1 AND role = 'patient'`,
          [parsed.data.email]
        );

        if (!patient) {
          res.status(404).json({
            error: 'No patient account found with that email address.',
          });
          return;
        }

        await db.execute(
          `INSERT INTO doctor_patients (doctor_id, patient_id)
           VALUES ($1, $2)`,
          [req.user!.id, patient.id]
        );

        realtimeHub.emitPatientAssignmentChange(
          req.user!.id,
          'patient:assigned',
          Number(patient.id)
        );

        res.status(201).json({
          patient: {
            id: Number(patient.id),
            name: String(patient.name),
            email: String(patient.email),
          },
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          res.status(409).json({ error: 'This patient is already assigned to you.' });
          return;
        }
        console.error('Assign patient error:', err);
        res.status(500).json({ error: 'Unable to assign patient.' });
      }
    }
  );

  app.delete(
    '/api/doctor/patients/:patientId',
    requireAuth,
    requireDoctor,
    async (req: Request, res: Response) => {
      const patientId = Number(req.params.patientId);
      if (!Number.isInteger(patientId) || patientId <= 0) {
        res.status(400).json({ error: 'Invalid patient ID.' });
        return;
      }

      try {
        await db.execute(
          'DELETE FROM doctor_patients WHERE doctor_id = $1 AND patient_id = $2',
          [req.user!.id, patientId]
        );
        realtimeHub.emitPatientAssignmentChange(
          req.user!.id,
          'patient:removed',
          patientId
        );
        res.json({ ok: true });
      } catch (err) {
        console.error('Unassign patient error:', err);
        res.status(500).json({ error: 'Unable to remove patient.' });
      }
    }
  );

  app.get(
    '/api/doctor/patients/:patientId/reports',
    requireAuth,
    requireDoctor,
    async (req: Request, res: Response) => {
      const patientId = Number(req.params.patientId);
      if (!Number.isInteger(patientId) || patientId <= 0) {
        res.status(400).json({ error: 'Invalid patient ID.' });
        return;
      }

      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const selectedDate = rawDate || getTodayDateString();
      if (!isValidDateString(selectedDate)) {
        res.status(400).json({ error: 'Please select a valid date (YYYY-MM-DD).' });
        return;
      }

      try {
        const assignment = await db.queryOne<{ id: number }>(
          `SELECT id FROM doctor_patients WHERE doctor_id = $1 AND patient_id = $2`,
          [req.user!.id, patientId]
        );
        if (!assignment) {
          res.status(403).json({
            error: 'You are not authorized to view reports for this patient.',
          });
          return;
        }

        const reports = await getReportsForUser(patientId, selectedDate);
        res.json(reports);
      } catch (err) {
        console.error('Doctor patient reports error:', err);
        res.status(500).json({ error: 'Unable to load patient reports.' });
      }
    }
  );

  return app;
}

async function startServer() {
  await db.init();
  const app = createApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const server = http.createServer(app);
  realtimeHub.attach(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Sweety server running on http://localhost:${PORT} (engine: ${db.getEngine()})`);
  });
}

// Start when executed directly (allows importing createApp cleanly in tests)
const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start Sweety server:', err);
    process.exit(1);
  });
}
