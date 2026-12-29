import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Trash2, UserPlus } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  formatDisplayDate,
  getTodayDateString,
  type AssignedPatient,
  type ReportsPayload,
} from '../shared/glucose';
import { ReportsView } from './ReportsView';

interface DoctorPatientsViewProps {
  realtimeVersion: number;
}

export function DoctorPatientsView({ realtimeVersion }: DoctorPatientsViewProps) {
  const [patients, setPatients] = useState<AssignedPatient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);

  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);

  // Selected patient report drilldown
  const [activePatient, setActivePatient] = useState<AssignedPatient | null>(null);
  const [reportDate, setReportDate] = useState(getTodayDateString());
  const [patientReports, setPatientReports] = useState<ReportsPayload | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  const loadPatients = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.getAssignedPatients();
      setPatients(res.patients);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load assigned patients.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPatients(realtimeVersion > 0);
  }, [loadPatients, realtimeVersion]);

  const loadPatientReports = useCallback(async (patientId: number, date: string) => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const data = await api.getPatientReports(patientId, date);
      setPatientReports(data);
    } catch (err) {
      setReportsError(
        err instanceof ApiError ? err.message : 'Could not load patient reports.'
      );
    } finally {
      setReportsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activePatient) {
      loadPatientReports(activePatient.id, reportDate);
    }
  }, [activePatient, reportDate, loadPatientReports, realtimeVersion]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignError(null);
    setAssignSuccess(null);
    const trimmed = emailInput.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setAssignError('Please enter a valid patient email address.');
      return;
    }

    setAssigning(true);
    try {
      const res = await api.assignPatient(trimmed);
      setEmailInput('');
      setAssignSuccess(`${res.patient.name} has been assigned to your care list.`);
      await loadPatients();
    } catch (err) {
      setAssignError(err instanceof ApiError ? err.message : 'Could not assign patient.');
    } finally {
      setAssigning(false);
    }
  };

  const handleRemove = async (patientId: number) => {
    try {
      await api.unassignPatient(patientId);
      setConfirmRemoveId(null);
      if (activePatient?.id === patientId) {
        setActivePatient(null);
        setPatientReports(null);
      }
      await loadPatients();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove patient.');
    }
  };

  if (activePatient) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => {
            setActivePatient(null);
            setPatientReports(null);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to patients
        </button>

        <ReportsView
          selectedDate={reportDate}
          onDateChange={setReportDate}
          reports={patientReports}
          loading={reportsLoading}
          error={reportsError}
          readOnly
          subjectName={activePatient.name}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Assign patient panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">
            Assign a patient
          </h2>
          <p className="text-xs text-slate-500">
            Link a registered patient account by email to view their Daily, Month-to-date, and Monthly reports.
          </p>
        </div>

        <form onSubmit={handleAssign} noValidate className="flex flex-col sm:flex-row gap-3">
          <input
            type="email"
            value={emailInput}
            onChange={(e) => {
              setEmailInput(e.target.value);
              if (assignError) setAssignError(null);
              if (assignSuccess) setAssignSuccess(null);
            }}
            placeholder="patient@example.com"
            aria-label="Patient email address"
            className="flex-1 h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
          <button
            type="submit"
            disabled={assigning}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {assigning ? 'Assigning...' : 'Assign patient'}
          </button>
        </form>

        {assignError && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {assignError}
          </p>
        )}
        {assignSuccess && (
          <p role="status" className="text-xs font-medium text-emerald-700">
            {assignSuccess}
          </p>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
        >
          {error}
        </div>
      )}

      {/* Patients table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900">
            Assigned patients
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {patients.length} {patients.length === 1 ? 'patient' : 'patients'}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((k) => (
              <div key={k} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : patients.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">
              No patients assigned yet
            </p>
            <p className="text-xs text-slate-500">
              Enter a registered patient email above to review their glucose reports.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="px-6 py-3">Patient</th>
                  <th className="px-6 py-3">Email</th>
                  <th className="px-6 py-3 text-right">Readings</th>
                  <th className="px-6 py-3 text-right">Latest reading</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((patient) => (
                  <tr
                    key={patient.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="px-6 py-3.5 font-medium text-slate-900 whitespace-nowrap">
                      {patient.name}
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 whitespace-nowrap">
                      {patient.email}
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {patient.totalReadings}
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {patient.latestValue !== null && patient.latestReadingDate ? (
                        <>
                          <span className="font-semibold text-slate-900">
                            {patient.latestValue} mg/dl
                          </span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="text-xs text-slate-500">
                            {formatDisplayDate(patient.latestReadingDate)}
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      {confirmRemoveId === patient.id ? (
                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs text-slate-600">Remove?</span>
                          <button
                            type="button"
                            onClick={() => handleRemove(patient.id)}
                            className="h-7 px-2.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="h-7 px-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActivePatient(patient)}
                            className="h-8 px-3 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View reports
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(patient.id)}
                            aria-label={`Remove ${patient.name}`}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
