import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server.ts';
import { signAuthToken } from '../../src/server/auth.ts';
import { db } from '../../src/server/db.ts';

// Drive the real Express routes with an in-memory fake database so the exact
// HTTP status codes and error strings from server.ts are asserted end to end.
vi.mock('../../src/server/db', () => ({
  db: {
    init: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    query: vi.fn(async () => []),
    queryOne: vi.fn(async () => null),
    execute: vi.fn(async () => ({ rowCount: 0 })),
  },
}));

const dbMock = vi.mocked(db);

const authUser = {
  id: 7,
  name: 'Test User',
  email: 'test@example.com',
  role: 'patient' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const token = signAuthToken(authUser);

let server: Server;
let baseUrl: string;

beforeAll(() => {
  const app = createApp();
  server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.query.mockResolvedValue([]);
  dbMock.queryOne.mockResolvedValue(null);
  dbMock.execute.mockResolvedValue({ rowCount: 0 });
});

function dateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function postReading(body: Record<string, unknown>): Promise<{
  status: number;
  error?: string;
  errors?: Record<string, string>;
}> {
  const res = await fetch(`${baseUrl}/api/readings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Requested-With': 'Sweety',
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}

describe('POST /api/readings — assignment validation rules (exact messages)', () => {
  it('value is required → 400 "Please enter a glucose value."', async () => {
    for (const value of [undefined, null, '', '   ']) {
      const res = await postReading({
        readingDate: '2026-10-15',
        slot: 'Morning (fasting)',
        value,
      });
      expect(res.status).toBe(400);
      expect(res.error).toBe('Please enter a glucose value.');
    }
    expect(dbMock.query).not.toHaveBeenCalled();
  });

  it('value must be a whole number 40–600 → 400 "Value must be between 40 and 600 mg/dl."', async () => {
    for (const value of ['39', '601', '120.5', '-10', 'abc', '0']) {
      const res = await postReading({
        readingDate: '2026-10-15',
        slot: 'After breakfast',
        value,
      });
      expect(res.status).toBe(400);
      expect(res.error).toBe('Value must be between 40 and 600 mg/dl.');
    }
    expect(dbMock.query).not.toHaveBeenCalled();
  });

  it('date cannot be in the future → 400 "Date cannot be in the future."', async () => {
    const res = await postReading({
      readingDate: dateOffset(1),
      slot: 'After lunch',
      value: 120,
    });
    expect(res.status).toBe(400);
    expect(res.error).toBe('Date cannot be in the future.');
    expect(dbMock.query).not.toHaveBeenCalled();
  });

  it('one reading per slot per day → 409 "You already have an After lunch reading for this date."', async () => {
    dbMock.query.mockResolvedValueOnce([{ id: 9, slot: 'After lunch' }]);

    const res = await postReading({
      readingDate: '2026-10-15',
      slot: 'After lunch',
      value: 150,
    });
    expect(res.status).toBe(409);
    expect(res.error).toBe('You already have an After lunch reading for this date.');
    expect(res.errors?.slot).toBe('You already have an After lunch reading for this date.');
    expect(dbMock.queryOne).not.toHaveBeenCalled(); // never inserted
  });

  it('maximum 4 readings per day → 409 "You can add only 4 readings per day."', async () => {
    dbMock.query.mockResolvedValueOnce([
      { id: 1, slot: 'Morning (fasting)' },
      { id: 2, slot: 'After breakfast' },
      { id: 3, slot: 'After lunch' },
      { id: 4, slot: 'After dinner' },
    ]);

    const res = await postReading({
      readingDate: '2026-10-15',
      slot: 'Morning (fasting)',
      value: 110,
    });
    expect(res.status).toBe(409);
    expect(res.error).toBe('You can add only 4 readings per day.');
    expect(dbMock.queryOne).not.toHaveBeenCalled(); // never inserted
  });

  it('accepts a valid reading (control case)', async () => {
    dbMock.query.mockResolvedValueOnce([]); // no existing readings that day
    dbMock.queryOne.mockResolvedValueOnce({
      id: 11,
      user_id: authUser.id,
      reading_date: '2026-10-15',
      slot: 'Morning (fasting)',
      value: 112,
      notes: null,
      created_at: '2026-10-15T08:00:00.000Z',
      updated_at: '2026-10-15T08:00:00.000Z',
    });

    const res = await postReading({
      readingDate: '2026-10-15',
      slot: 'Morning (fasting)',
      value: '112',
    });
    expect(res.status).toBe(201);
    expect((res as unknown as { reading: { value: number } }).reading.value).toBe(112);
  });
});
