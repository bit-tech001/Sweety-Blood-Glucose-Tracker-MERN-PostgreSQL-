import {
  computeSummaryStats,
  getReportDateRanges,
  sortReadingsChronologically,
  type Reading,
  type ReadingSlot,
  type ReportsPayload,
} from '../shared/glucose.ts';
import { reportCache } from './cache.ts';
import { db } from './db.ts';

export interface DbReadingRow {
  [key: string]: unknown;
  id: number;
  user_id: number;
  reading_date: string | Date;
  slot: string;
  value: number;
  notes: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export function normalizeDateStr(val: string | Date): string {
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

export function normalizeIsoStr(val: string | Date): string {
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function mapReadingRow(row: DbReadingRow): Reading {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    readingDate: normalizeDateStr(row.reading_date),
    slot: row.slot as ReadingSlot,
    value: Number(row.value),
    notes: row.notes ?? null,
    createdAt: normalizeIsoStr(row.created_at),
    updatedAt: normalizeIsoStr(row.updated_at),
  };
}

export async function getReportsForUser(
  userId: number,
  selectedDate: string
): Promise<ReportsPayload> {
  const cached = reportCache.get<ReportsPayload>(userId, selectedDate);
  if (cached) return cached;

  const ranges = getReportDateRanges(selectedDate);

  const [dailyRows, mtdRows, monthlyRows] = await Promise.all([
    db.query<DbReadingRow>(
      `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
       FROM readings
       WHERE user_id = $1 AND reading_date = $2`,
      [userId, ranges.daily.startDate]
    ),
    db.query<DbReadingRow>(
      `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
       FROM readings
       WHERE user_id = $1 AND reading_date >= $2 AND reading_date <= $3`,
      [userId, ranges.monthToDate.startDate, ranges.monthToDate.endDate]
    ),
    db.query<DbReadingRow>(
      `SELECT id, user_id, reading_date, slot, value, notes, created_at, updated_at
       FROM readings
       WHERE user_id = $1 AND reading_date >= $2 AND reading_date <= $3`,
      [userId, ranges.monthly.startDate, ranges.monthly.endDate]
    ),
  ]);

  const dailyReadings = sortReadingsChronologically(dailyRows.map(mapReadingRow));
  const mtdReadings = sortReadingsChronologically(mtdRows.map(mapReadingRow));
  const monthlyReadings = sortReadingsChronologically(monthlyRows.map(mapReadingRow));

  const payload: ReportsPayload = {
    selectedDate,
    daily: {
      label: 'Daily',
      ...ranges.daily,
      ...computeSummaryStats(dailyReadings),
      readings: dailyReadings,
    },
    monthToDate: {
      label: 'Month-to-date',
      ...ranges.monthToDate,
      ...computeSummaryStats(mtdReadings),
    },
    monthly: {
      label: 'Monthly',
      ...ranges.monthly,
      ...computeSummaryStats(monthlyReadings),
    },
    monthlySeries: mtdReadings,
  };

  reportCache.set(userId, selectedDate, payload);
  return payload;
}
