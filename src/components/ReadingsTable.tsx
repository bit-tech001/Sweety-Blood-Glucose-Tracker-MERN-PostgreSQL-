import { useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  READING_SLOTS,
  classifyGlucose,
  formatDisplayDate,
  type PaginatedReadings,
  type Reading,
} from '../shared/glucose';

interface ReadingsTableProps {
  result: PaginatedReadings | null;
  loading: boolean;
  error: string | null;
  dateFilter: string;
  slotFilter: string;
  onDateFilterChange: (date: string) => void;
  onSlotFilterChange: (slot: string) => void;
  onPageChange: (page: number) => void;
  onAdd: () => void;
  onEdit: (reading: Reading) => void;
  onDelete: (id: number) => Promise<void>;
}

export function ReadingsTable({
  result,
  loading,
  error,
  dateFilter,
  slotFilter,
  onDateFilterChange,
  onSlotFilterChange,
  onPageChange,
  onAdd,
  onEdit,
  onDelete,
}: ReadingsTableProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const hasFilters = Boolean(dateFilter || slotFilter);

  return (
    <div className="space-y-5">
      {/* Filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label
              htmlFor="filter-date"
              className="block text-xs font-medium text-slate-600"
            >
              Filter by date
            </label>
            <input
              id="filter-date"
              type="date"
              value={dateFilter}
              onChange={(e) => onDateFilterChange(e.target.value)}
              className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-slot"
              className="block text-xs font-medium text-slate-600"
            >
              Time slot
            </label>
            <select
              id="filter-slot"
              value={slotFilter}
              onChange={(e) => onSlotFilterChange(e.target.value)}
              className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              <option value="">All slots</option>
              {READING_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                onDateFilterChange('');
                onSlotFilterChange('');
              }}
              className="inline-flex items-center gap-1 h-10 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 font-mono tabular-nums">
          {result
            ? `${result.pagination.total} total ${result.pagination.total === 1 ? 'reading' : 'readings'}`
            : ''}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
        >
          {error}
        </div>
      )}

      {/* Main paginated table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading && !result ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : !result || result.data.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {hasFilters ? 'No matching readings found' : 'No blood glucose readings yet'}
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {hasFilters
                ? 'Try clearing your date or time slot filter to see all saved readings.'
                : 'Log your first fasting or post-meal reading to begin building your daily and monthly reports.'}
            </p>
            {!hasFilters && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onAdd}
                  className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add first reading
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="px-6 py-3">Date</th>
                    <th className="px-6 py-3">Time slot</th>
                    <th className="px-6 py-3 text-right">Value</th>
                    <th className="px-6 py-3">Range</th>
                    <th className="px-6 py-3">Note</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.data.map((reading) => {
                    const category = classifyGlucose(reading.value);
                    const isConfirming = confirmDeleteId === reading.id;
                    return (
                      <tr
                        key={reading.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="px-6 py-3.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatDisplayDate(reading.readingDate)}
                        </td>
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
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-2">
                              <span className="text-xs text-slate-600">Delete?</span>
                              <button
                                type="button"
                                disabled={deletingId === reading.id}
                                onClick={() => handleConfirmDelete(reading.id)}
                                className="h-7 px-2.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-md cursor-pointer"
                              >
                                {deletingId === reading.id ? 'Removing...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-7 px-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEdit(reading)}
                                aria-label={`Edit ${reading.slot} reading on ${reading.readingDate}`}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(reading.id)}
                                aria-label={`Delete ${reading.slot} reading on ${reading.readingDate}`}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 bg-slate-50/50">
              <span className="text-xs text-slate-600 font-mono tabular-nums">
                Page {result.pagination.page} of {result.pagination.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!result.pagination.hasPrev || loading}
                  onClick={() => onPageChange(result.pagination.page - 1)}
                  className="inline-flex items-center gap-1 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!result.pagination.hasNext || loading}
                  onClick={() => onPageChange(result.pagination.page + 1)}
                  className="inline-flex items-center gap-1 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
