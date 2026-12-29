import { Suspense, lazy } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  classifyGlucose,
  formatAvg,
  getTodayDateString,
  type Reading,
  type ReportSummary,
  type ReportsPayload,
} from '../shared/glucose';

// Shared lazy chunk with the Overview chart (Recharts stays out of the first load).
const GlucoseChart = lazy(() =>
  import('./GlucoseChart').then((m) => ({ default: m.GlucoseChart }))
);

interface ReportsViewProps {
  selectedDate: string;
  onDateChange: (date: string) => void;
  reports: ReportsPayload | null;
  loading: boolean;
  error: string | null;
  readOnly?: boolean;
  subjectName?: string;
  onAddReading?: () => void;
  onEditReading?: (reading: Reading) => void;
  onDeleteReading?: (reading: Reading) => void;
}

function ReportSummaryCard({ report }: { report: ReportSummary }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">
            {report.label}
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {report.count} {report.count === 1 ? 'reading' : 'readings'}
          </span>
        </div>
        <p className="text-xs text-slate-500">{report.displayRange}</p>
      </div>

      {report.count === 0 ? (
        <div className="py-5 border-t border-slate-100">
          <p className="text-sm text-slate-600">
            No readings recorded for this period yet.
          </p>
        </div>
      ) : (
        <dl className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-100">
          <div>
            <dt className="text-xs text-slate-500">Average</dt>
            <dd className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-900">
              {formatAvg(report.average)}
              <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                mg/dl
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Highest</dt>
            <dd className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-900">
              {report.highest ?? '—'}
              <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                mg/dl
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Lowest</dt>
            <dd className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-900">
              {report.lowest ?? '—'}
              <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                mg/dl
              </span>
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export function ReportsView({
  selectedDate,
  onDateChange,
  reports,
  loading,
  error,
  readOnly = false,
  subjectName,
  onAddReading,
  onEditReading,
  onDeleteReading,
}: ReportsViewProps) {
  const todayStr = getTodayDateString();

  return (
    <div className="space-y-6">
      {/* Toolbar with report date selector */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">
            {subjectName ? `${subjectName}'s reports` : 'Glucose reports'}
          </h2>
          <p className="text-sm text-slate-600">
            Daily, month-to-date, and previous full month calculated from the selected date.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label
            htmlFor="report-selected-date"
            className="text-sm font-medium text-slate-700 whitespace-nowrap"
          >
            Report date
          </label>
          <input
            id="report-selected-date"
            type="date"
            value={selectedDate}
            max={todayStr}
            onChange={(e) => {
              if (e.target.value) onDateChange(e.target.value);
            }}
            className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
        >
          {error}
        </div>
      )}

      {loading && !reports ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : reports ? (
        <>
          {/* Three required report cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <ReportSummaryCard report={reports.daily} />
            <ReportSummaryCard report={reports.monthToDate} />
            <ReportSummaryCard report={reports.monthly} />
          </div>

          {/* Daily report breakdown listing each reading with its slot */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Daily readings · {reports.daily.displayRange}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {reports.daily.count} of 4 slots recorded
                </p>
              </div>
              {!readOnly && onAddReading && reports.daily.count < 4 && (
                <button
                  type="button"
                  onClick={onAddReading}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add for date
                </button>
              )}
            </div>

            {reports.daily.readings.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  No readings for {reports.daily.displayRange}
                </p>
                <p className="text-xs text-slate-500">
                  {readOnly
                    ? 'The patient has not recorded any readings on this date.'
                    : 'Record fasting or post-meal glucose values to see the daily breakdown.'}
                </p>
                {!readOnly && onAddReading && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={onAddReading}
                      className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add first reading
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500 bg-slate-50/70">
                      <th className="px-6 py-3">Time slot</th>
                      <th className="px-6 py-3 text-right">Value</th>
                      <th className="px-6 py-3">Range</th>
                      <th className="px-6 py-3">Note</th>
                      {!readOnly && <th className="px-6 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reports.daily.readings.map((reading) => {
                      const category = classifyGlucose(reading.value);
                      return (
                        <tr
                          key={reading.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="px-6 py-3.5 font-medium text-slate-900 whitespace-nowrap">
                            {reading.slot}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {reading.value}{' '}
                            <span className="text-xs font-sans font-normal text-slate-500">
                              mg/dl
                            </span>
                          </td>
                          <td className={`px-6 py-3.5 text-xs font-medium whitespace-nowrap ${category.textClass}`}>
                            {category.label}
                          </td>
                          <td className="px-6 py-3.5 text-slate-600 max-w-xs truncate">
                            {reading.notes || '—'}
                          </td>
                          {!readOnly && (
                            <td className="px-6 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onEditReading?.(reading)}
                                  aria-label={`Edit ${reading.slot} reading`}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteReading?.(reading)}
                                  aria-label={`Delete ${reading.slot} reading`}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Month-to-date line chart */}
          <Suspense
            fallback={
              <div
                className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse"
                aria-hidden="true"
              />
            }
          >
            <GlucoseChart
              readings={reports.monthlySeries}
              dateRangeLabel={reports.monthToDate.displayRange}
            />
          </Suspense>
        </>
      ) : null}
    </div>
  );
}
