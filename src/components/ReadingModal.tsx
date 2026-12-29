import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  READING_SLOTS,
  getTodayDateString,
  hasValidationErrors,
  validateReadingInput,
  type Reading,
  type ReadingSlot,
  type ReadingValidationErrors,
} from '../shared/glucose';

interface ReadingModalProps {
  open: boolean;
  initialDate: string;
  initialSlot?: ReadingSlot;
  editingReading?: Reading | null;
  onClose: () => void;
  onSaved: (reading: Reading) => void;
}

export function ReadingModal({
  open,
  initialDate,
  initialSlot = 'Morning (fasting)',
  editingReading = null,
  onClose,
  onSaved,
}: ReadingModalProps) {
  const [readingDate, setReadingDate] = useState(initialDate);
  const [slot, setSlot] = useState<ReadingSlot>(initialSlot);
  const [value, setValue] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<ReadingValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const todayStr = getTodayDateString();

  useEffect(() => {
    if (!open) return;
    if (editingReading) {
      setReadingDate(editingReading.readingDate);
      setSlot(editingReading.slot);
      setValue(String(editingReading.value));
      setNotes(editingReading.notes ?? '');
    } else {
      setReadingDate(initialDate || todayStr);
      setSlot(initialSlot);
      setValue('');
      setNotes('');
    }
    setErrors({});
  }, [open, editingReading, initialDate, initialSlot, todayStr]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateReadingInput(
      { readingDate, slot, value },
      todayStr
    );
    if (hasValidationErrors(validationErrors)) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const payload = {
        readingDate: readingDate.trim(),
        slot,
        value: value.trim(),
        notes: notes.trim() || undefined,
      };
      const result = editingReading
        ? await api.updateReading(editingReading.id, payload)
        : await api.createReading(payload);
      onSaved(result.reading);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errors && Object.keys(err.errors).length > 0) {
          setErrors({ ...err.errors });
        } else {
          setErrors({ general: err.message });
        }
      } else {
        setErrors({ general: 'Could not save reading. Please try again.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reading-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2
            id="reading-modal-title"
            className="text-lg font-semibold text-slate-900"
          >
            {editingReading ? 'Edit reading' : 'Add reading'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-9 w-9 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5">
          {errors.general && (
            <div
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
            >
              {errors.general}
            </div>
          )}

          {/* Date field */}
          <div className="space-y-1.5">
            <label
              htmlFor="reading-date"
              className="block text-sm font-medium text-slate-700"
            >
              Date
            </label>
            <input
              id="reading-date"
              type="date"
              value={readingDate}
              max={todayStr}
              onChange={(e) => {
                setReadingDate(e.target.value);
                if (errors.readingDate || errors.general) {
                  setErrors((prev) => ({
                    ...prev,
                    readingDate: undefined,
                    general: undefined,
                  }));
                }
              }}
              className={`w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border rounded-lg text-slate-900 focus:outline-none focus:ring-2 ${
                errors.readingDate
                  ? 'border-red-500 focus:ring-red-500/20 focus:border-red-500'
                  : 'border-slate-300 focus:ring-teal-700/20 focus:border-teal-700'
              }`}
            />
            {errors.readingDate && (
              <p role="alert" className="text-xs text-red-600 font-medium">
                {errors.readingDate}
              </p>
            )}
          </div>

          {/* Slot selector */}
          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-700">
              Time slot
            </span>
            <div className="grid grid-cols-2 gap-2">
              {READING_SLOTS.map((option) => {
                const active = slot === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => {
                      setSlot(option);
                      if (errors.slot || errors.general) {
                        setErrors((prev) => ({
                          ...prev,
                          slot: undefined,
                          general: undefined,
                        }));
                      }
                    }}
                    className={`h-11 px-3 text-sm font-medium rounded-lg border transition-colors text-left truncate cursor-pointer ${
                      active
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
            {errors.slot && (
              <p role="alert" className="text-xs text-red-600 font-medium">
                {errors.slot}
              </p>
            )}
          </div>

          {/* Glucose value field */}
          <div className="space-y-1.5">
            <label
              htmlFor="reading-value"
              className="block text-sm font-medium text-slate-700"
            >
              Glucose value (mg/dl)
            </label>
            <div className="relative">
              <input
                id="reading-value"
                type="text"
                inputMode="numeric"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (errors.value || errors.general) {
                    setErrors((prev) => ({
                      ...prev,
                      value: undefined,
                      general: undefined,
                    }));
                  }
                }}
                placeholder="e.g. 112"
                className={`w-full h-11 pl-3.5 pr-16 text-sm font-mono tabular-nums bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  errors.value
                    ? 'border-red-500 focus:ring-red-500/20 focus:border-red-500'
                    : 'border-slate-300 focus:ring-teal-700/20 focus:border-teal-700'
                }`}
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-500 pointer-events-none">
                mg/dl
              </span>
            </div>
            {errors.value ? (
              <p role="alert" className="text-xs text-red-600 font-medium">
                {errors.value}
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Enter a whole number between 40 and 600 mg/dl.
              </p>
            )}
          </div>

          {/* Optional note */}
          <div className="space-y-1.5">
            <label
              htmlFor="reading-notes"
              className="block text-sm font-medium text-slate-700"
            >
              Note <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="reading-notes"
              type="text"
              maxLength={280}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. After morning walk"
              className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? 'Saving...'
                : editingReading
                  ? 'Save changes'
                  : 'Save reading'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
