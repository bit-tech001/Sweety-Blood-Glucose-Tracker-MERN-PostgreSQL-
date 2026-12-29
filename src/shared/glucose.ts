export const READING_SLOTS = [
  'Morning (fasting)',
  'After breakfast',
  'After lunch',
  'After dinner',
] as const;

export type ReadingSlot = (typeof READING_SLOTS)[number];

export type UserRole = 'patient' | 'doctor';

export interface UserProfile {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface Reading {
  id: number;
  userId: number;
  readingDate: string; // YYYY-MM-DD
  slot: ReadingSlot;
  value: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportSummary {
  label: string;
  startDate: string;
  endDate: string;
  displayRange: string;
  count: number;
  highest: number | null;
  lowest: number | null;
  average: number | null; // rounded to 1 decimal
}

export interface DailyReport extends ReportSummary {
  readings: Reading[];
}

export interface ReportsPayload {
  selectedDate: string;
  daily: DailyReport;
  monthToDate: ReportSummary;
  monthly: ReportSummary;
  monthlySeries: Reading[];
}

export interface PaginatedReadings {
  data: Reading[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface AssignedPatient {
  id: number;
  name: string;
  email: string;
  assignedAt: string;
  totalReadings: number;
  latestReadingDate: string | null;
  latestValue: number | null;
}

export interface ReadingInput {
  readingDate: string;
  slot: string;
  value: string | number | null | undefined;
  notes?: string;
}

export interface ReadingValidationErrors {
  readingDate?: string;
  slot?: string;
  value?: string;
  general?: string;
}

export const SLOT_ORDER: Record<ReadingSlot, number> = {
  'Morning (fasting)': 0,
  'After breakfast': 1,
  'After lunch': 2,
  'After dinner': 3,
};

export const SHORT_SLOT_LABELS: Record<ReadingSlot, string> = {
  'Morning (fasting)': 'Fasting',
  'After breakfast': 'Breakfast',
  'After lunch': 'Lunch',
  'After dinner': 'Dinner',
};

export function isValidSlot(value: string): value is ReadingSlot {
  return (READING_SLOTS as readonly string[]).includes(value);
}

/**
 * Returns today's date in YYYY-MM-DD format in local time.
 */
export function getTodayDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Pure validation function matching the exact assignment error messages.
 */
export function validateReadingInput(
  input: ReadingInput,
  todayStr: string = getTodayDateString()
): ReadingValidationErrors {
  const errors: ReadingValidationErrors = {};

  const dateVal = (input.readingDate ?? '').trim();
  if (!dateVal || !isValidDateString(dateVal)) {
    errors.readingDate = 'Please select a valid date.';
  } else if (dateVal > todayStr) {
    errors.readingDate = 'Date cannot be in the future.';
  }

  if (!input.slot || !isValidSlot(input.slot)) {
    errors.slot = 'Please choose a valid time slot.';
  }

  const rawValue = input.value;
  if (
    rawValue === null ||
    rawValue === undefined ||
    String(rawValue).trim() === ''
  ) {
    errors.value = 'Please enter a glucose value.';
  } else {
    const strVal = String(rawValue).trim();
    const numeric = Number(strVal);
    if (!Number.isFinite(numeric) || !/^-?\d+$/.test(strVal)) {
      errors.value = 'Value must be between 40 and 600 mg/dl.';
    } else if (numeric < 40 || numeric > 600) {
      errors.value = 'Value must be between 40 and 600 mg/dl.';
    }
  }

  return errors;
}

export function hasValidationErrors(errors: ReadingValidationErrors): boolean {
  return Boolean(errors.readingDate || errors.slot || errors.value || errors.general);
}

export function getDuplicateSlotMessage(slot: ReadingSlot): string {
  return `You already have an ${slot} reading for this date.`;
}

export const MAX_DAILY_READINGS_MESSAGE = 'You can add only 4 readings per day.';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats YYYY-MM-DD as "15 Oct 2026"
 */
export function formatDisplayDate(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [year, month, day] = dateStr.split('-').map(Number);
  return `${day} ${MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Formats a range like "1 Oct – 15 Oct 2026" (or across years if needed)
 */
export function formatDisplayRange(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatDisplayDate(startDate);
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (sy === ey) {
    return `${sd} ${MONTH_NAMES[sm - 1]} – ${ed} ${MONTH_NAMES[em - 1]} ${ey}`;
  }
  return `${sd} ${MONTH_NAMES[sm - 1]} ${sy} – ${ed} ${MONTH_NAMES[em - 1]} ${ey}`;
}

/**
 * Computes exact date ranges for Daily, Month-to-date, and previous full Monthly report.
 * Handles Jan -> Dec year rollover and leap years accurately via UTC dates.
 */
export function getReportDateRanges(selectedDate: string): {
  daily: { startDate: string; endDate: string; displayRange: string };
  monthToDate: { startDate: string; endDate: string; displayRange: string };
  monthly: { startDate: string; endDate: string; displayRange: string };
} {
  const [year, month, day] = selectedDate.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');

  const mtdStart = `${year}-${pad(month)}-01`;
  const mtdEnd = `${year}-${pad(month)}-${pad(day)}`;

  // Previous month: day 0 of current month gives last day of previous month
  const prevMonthLast = new Date(Date.UTC(year, month - 1, 0));
  const prevYear = prevMonthLast.getUTCFullYear();
  const prevMonth = prevMonthLast.getUTCMonth() + 1;
  const prevLastDay = prevMonthLast.getUTCDate();

  const monthlyStart = `${prevYear}-${pad(prevMonth)}-01`;
  const monthlyEnd = `${prevYear}-${pad(prevMonth)}-${pad(prevLastDay)}`;

  return {
    daily: {
      startDate: selectedDate,
      endDate: selectedDate,
      displayRange: formatDisplayDate(selectedDate),
    },
    monthToDate: {
      startDate: mtdStart,
      endDate: mtdEnd,
      displayRange: formatDisplayRange(mtdStart, mtdEnd),
    },
    monthly: {
      startDate: monthlyStart,
      endDate: monthlyEnd,
      displayRange: formatDisplayRange(monthlyStart, monthlyEnd),
    },
  };
}

/**
 * Computes highest, lowest, average (rounded to 1 decimal), and count for a list of readings.
 */
export function computeSummaryStats(readings: Array<{ value: number }>): {
  count: number;
  highest: number | null;
  lowest: number | null;
  average: number | null;
} {
  if (readings.length === 0) {
    return { count: 0, highest: null, lowest: null, average: null };
  }
  let highest = readings[0].value;
  let lowest = readings[0].value;
  let sum = 0;

  for (const r of readings) {
    if (r.value > highest) highest = r.value;
    if (r.value < lowest) lowest = r.value;
    sum += r.value;
  }

  return {
    count: readings.length,
    highest,
    lowest,
    average: Math.round((sum / readings.length) * 10) / 10,
  };
}

export interface GlucoseCategory {
  label: 'Low' | 'In range' | 'Elevated' | 'High';
  textClass: string;
  barClass: string;
  dotColor: string;
}

/**
 * Clinical reference banding (always paired with explicit text labels for accessibility).
 */
export function classifyGlucose(value: number): GlucoseCategory {
  if (value < 70) {
    return {
      label: 'Low',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-500',
      dotColor: '#b45309',
    };
  }
  if (value <= 140) {
    return {
      label: 'In range',
      textClass: 'text-emerald-700',
      barClass: 'bg-emerald-600',
      dotColor: '#15803d',
    };
  }
  if (value <= 180) {
    return {
      label: 'Elevated',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-500',
      dotColor: '#d97706',
    };
  }
  return {
    label: 'High',
    textClass: 'text-red-700',
    barClass: 'bg-red-600',
    dotColor: '#dc2626',
  };
}

export function sortReadingsChronologically(readings: Reading[]): Reading[] {
  return [...readings].sort((a, b) => {
    if (a.readingDate !== b.readingDate) {
      return a.readingDate.localeCompare(b.readingDate);
    }
    return (SLOT_ORDER[a.slot] ?? 0) - (SLOT_ORDER[b.slot] ?? 0);
  });
}

export function formatAvg(val: number | null): string {
  if (val === null || val === undefined) return '—';
  return val.toFixed(1);
}
