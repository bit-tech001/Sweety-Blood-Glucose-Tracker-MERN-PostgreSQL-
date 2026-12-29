import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_DAILY_READINGS_MESSAGE,
  classifyGlucose,
  computeSummaryStats,
  formatDisplayDate,
  formatDisplayRange,
  getDuplicateSlotMessage,
  getReportDateRanges,
  hasValidationErrors,
  validateReadingInput,
} from '../src/shared/glucose.ts';
import { reportCache } from '../src/server/cache.ts';

describe('Reading validation rules', () => {
  const today = '2026-10-15';

  it('accepts valid whole numbers between 40 and 600', () => {
    for (const val of ['40', 112, '600']) {
      const errors = validateReadingInput(
        { readingDate: '2026-10-15', slot: 'Morning (fasting)', value: val },
        today
      );
      assert.equal(hasValidationErrors(errors), false);
    }
  });

  it('requires a glucose value with exact error message', () => {
    for (const val of ['', '   ', null, undefined]) {
      const errors = validateReadingInput(
        { readingDate: '2026-10-15', slot: 'Morning (fasting)', value: val },
        today
      );
      assert.equal(errors.value, 'Please enter a glucose value.');
    }
  });

  it('rejects out-of-range and non-integer glucose values', () => {
    for (const val of ['39', '601', '120.5', '-10', 'abc', '0']) {
      const errors = validateReadingInput(
        { readingDate: '2026-10-15', slot: 'After breakfast', value: val },
        today
      );
      assert.equal(errors.value, 'Value must be between 40 and 600 mg/dl.');
    }
  });

  it('rejects future dates with exact error message', () => {
    const errors = validateReadingInput(
      { readingDate: '2026-10-16', slot: 'After lunch', value: 125 },
      today
    );
    assert.equal(errors.readingDate, 'Date cannot be in the future.');
  });

  it('formats duplicate slot and max-4 messages accurately', () => {
    assert.equal(
      getDuplicateSlotMessage('After lunch'),
      'You already have an After lunch reading for this date.'
    );
    assert.equal(MAX_DAILY_READINGS_MESSAGE, 'You can add only 4 readings per day.');
  });
});

describe('Report date ranges and summary calculations', () => {
  it('matches assignment example for 15 Oct 2026', () => {
    const ranges = getReportDateRanges('2026-10-15');
    assert.equal(ranges.daily.startDate, '2026-10-15');
    assert.equal(ranges.daily.endDate, '2026-10-15');
    assert.equal(ranges.daily.displayRange, '15 Oct 2026');

    assert.equal(ranges.monthToDate.startDate, '2026-10-01');
    assert.equal(ranges.monthToDate.endDate, '2026-10-15');
    assert.equal(ranges.monthToDate.displayRange, '1 Oct – 15 Oct 2026');

    assert.equal(ranges.monthly.startDate, '2026-09-01');
    assert.equal(ranges.monthly.endDate, '2026-09-30');
    assert.equal(ranges.monthly.displayRange, '1 Sep – 30 Sep 2026');
  });

  it('handles January -> December previous-year rollover', () => {
    const ranges = getReportDateRanges('2026-01-10');
    assert.equal(ranges.monthly.startDate, '2025-12-01');
    assert.equal(ranges.monthly.endDate, '2025-12-31');
    assert.equal(ranges.monthly.displayRange, '1 Dec – 31 Dec 2025');
  });

  it('handles leap year February accurately', () => {
    const leapRanges = getReportDateRanges('2024-03-05');
    assert.equal(leapRanges.monthly.startDate, '2024-02-01');
    assert.equal(leapRanges.monthly.endDate, '2024-02-29');

    const nonLeapRanges = getReportDateRanges('2026-03-05');
    assert.equal(nonLeapRanges.monthly.startDate, '2026-02-01');
    assert.equal(nonLeapRanges.monthly.endDate, '2026-02-28');
  });

  it('rounds average to 1 decimal place and handles empty lists', () => {
    const empty = computeSummaryStats([]);
    assert.deepEqual(empty, {
      count: 0,
      highest: null,
      lowest: null,
      average: null,
    });

    const stats = computeSummaryStats([{ value: 100 }, { value: 110 }, { value: 115 }]);
    assert.deepEqual(stats, {
      count: 3,
      highest: 115,
      lowest: 100,
      average: 108.3,
    });
  });

  it('formats display dates and classifies glucose ranges', () => {
    assert.equal(formatDisplayDate('2026-10-15'), '15 Oct 2026');
    assert.equal(formatDisplayRange('2025-12-28', '2026-01-03'), '28 Dec 2025 – 3 Jan 2026');
    assert.equal(classifyGlucose(65).label, 'Low');
    assert.equal(classifyGlucose(100).label, 'In range');
    assert.equal(classifyGlucose(160).label, 'Elevated');
    assert.equal(classifyGlucose(210).label, 'High');
  });
});

describe('Report cache invalidation', () => {
  it('stores, returns, and invalidates cached reports per user', () => {
    reportCache.set(42, '2026-10-15', { avg: 112.5 });
    reportCache.set(99, '2026-10-15', { avg: 98.0 });

    assert.deepEqual(reportCache.get(42, '2026-10-15'), { avg: 112.5 });
    reportCache.invalidateUser(42);
    assert.equal(reportCache.get(42, '2026-10-15'), null);
    assert.deepEqual(reportCache.get(99, '2026-10-15'), { avg: 98.0 });
    reportCache.invalidateUser(99);
  });
});
