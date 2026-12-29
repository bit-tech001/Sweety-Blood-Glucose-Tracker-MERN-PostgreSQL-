import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Pencil,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ReadingModal } from './components/ReadingModal';
import { ReadingsTable } from './components/ReadingsTable';
import { ReportsView } from './components/ReportsView';
import { api, ApiError } from './lib/api';
import { useRealtimeSync, type ClientRealtimeEvent } from './lib/realtime';
import {
  READING_SLOTS,
  classifyGlucose,
  formatAvg,
  formatDisplayDate,
  getTodayDateString,
  type PaginatedReadings,
  type Reading,
  type ReadingSlot,
  type ReportsPayload,
  type UserProfile,
} from './shared/glucose';

// Code-split the heavy Recharts chart and the doctor view so the initial
// bundle (login + overview) stays small and loads faster.
const GlucoseChart = lazy(() =>
  import('./components/GlucoseChart').then((m) => ({ default: m.GlucoseChart }))
);
const DoctorPatientsView = lazy(() =>
  import('./components/DoctorPatientsView').then((m) => ({
    default: m.DoctorPatientsView,
  }))
);

function ChartFallback() {
  return (
    <div
      className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse"
      aria-hidden="true"
    />
  );
}

type NavTab = 'overview' | 'readings' | 'reports' | 'patients';

const PAGE_LIMIT = 20;

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());

  // Reports state (shared between Overview & Reports views)
  const [reports, setReports] = useState<ReportsPayload | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  // Paginated readings state
  const [readingsPage, setReadingsPage] = useState(1);
  const [dateFilter, setDateFilter] = useState('');
  const [slotFilter, setSlotFilter] = useState('');
  const [readingsResult, setReadingsResult] = useState<PaginatedReadings | null>(null);
  const [readingsLoading, setReadingsLoading] = useState(false);
  const [readingsError, setReadingsError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<Reading | null>(null);
  const [modalDefaultDate, setModalDefaultDate] = useState<string>(getTodayDateString());
  const [modalDefaultSlot, setModalDefaultSlot] =
    useState<ReadingSlot>('Morning (fasting)');

  // Inline toast/notice
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  // Inline delete confirmation for Overview/Reports views
  const [pendingDelete, setPendingDelete] = useState<Reading | null>(null);
  const [deletingPending, setDeletingPending] = useState(false);

  // Version counter incremented on doctor-relevant realtime updates
  const [doctorRealtimeVersion, setDoctorRealtimeVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getMe()
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadReports = useCallback(
    async (date: string) => {
      if (!user) return;
      setReportsLoading(true);
      setReportsError(null);
      try {
        const data = await api.getReports(date);
        setReports(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          return;
        }
        setReportsError(
          err instanceof ApiError ? err.message : 'Unable to load reports.'
        );
      } finally {
        setReportsLoading(false);
      }
    },
    [user]
  );

  const loadReadings = useCallback(
    async (page: number, date: string, slot: string) => {
      if (!user) return;
      setReadingsLoading(true);
      setReadingsError(null);
      try {
        const data = await api.getReadings({
          page,
          limit: PAGE_LIMIT,
          date: date || undefined,
          slot: slot || undefined,
        });
        setReadingsResult(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          return;
        }
        setReadingsError(
          err instanceof ApiError ? err.message : 'Unable to load readings.'
        );
      } finally {
        setReadingsLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (!user) return;
    loadReports(selectedDate);
  }, [user, selectedDate, loadReports]);

  useEffect(() => {
    if (!user) return;
    loadReadings(readingsPage, dateFilter, slotFilter);
  }, [user, readingsPage, dateFilter, slotFilter, loadReadings]);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setReports(null);
    setReadingsResult(null);
    setActiveTab('overview');
  };

  const openAddModal = (date?: string, slot?: ReadingSlot) => {
    setEditingReading(null);
    setModalDefaultDate(date || selectedDate);
    if (slot) {
      setModalDefaultSlot(slot);
    } else {
      // Pick first unused slot on the target date when adding
      const targetDate = date || selectedDate;
      const existingOnDate =
        reports && reports.selectedDate === targetDate
          ? new Set(reports.daily.readings.map((r) => r.slot))
          : new Set<ReadingSlot>();
      const nextSlot =
        READING_SLOTS.find((s) => !existingOnDate.has(s)) ?? 'Morning (fasting)';
      setModalDefaultSlot(nextSlot);
    }
    setModalOpen(true);
  };

  const openEditModal = (reading: Reading) => {
    setEditingReading(reading);
    setModalDefaultDate(reading.readingDate);
    setModalDefaultSlot(reading.slot);
    setModalOpen(true);
  };

  const refreshAllData = useCallback(
    async (nextSelectedDate?: string) => {
      const targetDate = nextSelectedDate || selectedDate;
      await Promise.all([
        loadReports(targetDate),
        loadReadings(readingsPage, dateFilter, slotFilter),
      ]);
    },
    [selectedDate, loadReports, loadReadings, readingsPage, dateFilter, slotFilter]
  );

  const handleRealtimeEvent = useCallback(
    (event: ClientRealtimeEvent) => {
      if (
        event.type === 'reading:created' ||
        event.type === 'reading:updated' ||
        event.type === 'reading:deleted'
      ) {
        void refreshAllData();
      } else if (
        event.type === 'patient:updated' ||
        event.type === 'patient:assigned' ||
        event.type === 'patient:removed'
      ) {
        setDoctorRealtimeVersion((v) => v + 1);
      }
    },
    [refreshAllData]
  );

  const handleReconnectSync = useCallback(() => {
    void refreshAllData();
    if (user?.role === 'doctor') {
      setDoctorRealtimeVersion((v) => v + 1);
    }
  }, [refreshAllData, user?.role]);

  useRealtimeSync({
    enabled: Boolean(user),
    onEvent: handleRealtimeEvent,
    onReconnectSync: handleReconnectSync,
  });

  const handleReadingSaved = async (saved: Reading) => {
    const wasEdit = Boolean(editingReading);
    setModalOpen(false);
    setEditingReading(null);
    setNotice({
      kind: 'success',
      text: wasEdit
        ? `Updated ${saved.slot} reading to ${saved.value} mg/dl.`
        : `Saved ${saved.slot} reading (${saved.value} mg/dl).`,
    });
    if (saved.readingDate !== selectedDate && activeTab === 'overview') {
      setSelectedDate(saved.readingDate);
      await loadReadings(readingsPage, dateFilter, slotFilter);
    } else {
      await refreshAllData(selectedDate);
    }
  };

  const handleDeleteById = async (id: number) => {
    try {
      await api.deleteReading(id);
      setNotice({ kind: 'success', text: 'Reading deleted.' });
      await refreshAllData(selectedDate);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to delete reading.',
      });
    }
  };

  const confirmInlineDelete = async () => {
    if (!pendingDelete) return;
    setDeletingPending(true);
    try {
      await handleDeleteById(pendingDelete.id);
      setPendingDelete(null);
    } finally {
      setDeletingPending(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading Sweety...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
          setActiveTab('overview');
          setSelectedDate(getTodayDateString());
        }}
      />
    );
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'readings', label: 'Readings', icon: ClipboardList },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    ...(user.role === 'doctor'
      ? [{ id: 'patients' as NavTab, label: 'Patients', icon: Users }]
      : []),
  ];

  const pageTitle: Record<NavTab, string> = {
    overview: 'Overview',
    readings: 'Readings',
    reports: 'Reports',
    patients: 'Patients',
  };

  const dailyBySlot = new Map<ReadingSlot, Reading>();
  if (reports) {
    for (const r of reports.daily.readings) {
      dailyBySlot.set(r.slot, r);
    }
  }

  const todayStr = getTodayDateString();

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap cursor-pointer"
          >
            Sweety
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="px-1">
            <p className="text-sm font-medium text-slate-900 truncate">{user.name}</p>
            <p className="text-xs text-slate-500 truncate">
              {user.email}
            </p>
            <p className="text-xs text-slate-400 mt-0.5 capitalize">{user.role}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Log out
          </button>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-slate-900/40"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 max-w-[80vw] h-full bg-white flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-xl font-bold tracking-tight text-slate-900">
                Sweety
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="h-9 w-9 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-teal-50 text-teal-900'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <div className="px-1">
                <p className="text-sm font-medium text-slate-900 truncate">{user.name}</p>
                <p className="text-xs text-slate-500 truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Log out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean single-row top header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden h-9 w-9 flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-semibold text-slate-900 truncate">
              {pageTitle[activeTab]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => openAddModal()}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add reading</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
          {notice && (
            <div
              role="status"
              className={`flex items-center justify-between px-4 py-3 text-sm rounded-lg border ${
                notice.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss message"
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Overview Tab */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              {/* Day heading + date selector */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                    {formatDisplayDate(selectedDate)}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    {reports
                      ? `${reports.daily.count} of 4 daily readings logged`
                      : 'Record up to 4 glucose readings across daily time slots.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label
                    htmlFor="overview-date"
                    className="text-sm font-medium text-slate-700 whitespace-nowrap"
                  >
                    Selected date
                  </label>
                  <input
                    id="overview-date"
                    type="date"
                    value={selectedDate}
                    max={todayStr}
                    onChange={(e) => {
                      if (e.target.value) setSelectedDate(e.target.value);
                    }}
                    className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>
              </div>

              {reportsError && (
                <div
                  role="alert"
                  className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
                >
                  {reportsError}
                </div>
              )}

              {/* 4 Daily Time Slots grid */}
              <section aria-label="Daily reading slots" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {READING_SLOTS.map((slot) => {
                  const reading = dailyBySlot.get(slot);
                  const category = reading ? classifyGlucose(reading.value) : null;
                  return (
                    <div
                      key={slot}
                      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 min-h-[140px]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium text-slate-700">
                          {slot}
                        </span>
                        {reading && (
                          <button
                            type="button"
                            onClick={() => openEditModal(reading)}
                            aria-label={`Edit ${slot} reading`}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {reading && category ? (
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
                              {reading.value}
                            </span>
                            <span className="text-xs text-slate-500">mg/dl</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-xs font-medium ${category.textClass}`}>
                              {category.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPendingDelete(reading)}
                              className="text-xs text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 pt-2">
                          <span className="text-xs text-slate-400">Not recorded</span>
                          <button
                            type="button"
                            onClick={() => openAddModal(selectedDate, slot)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Log reading
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>

              {/* Inline period comparison table (Daily / Month-to-date / Monthly) */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Summary reports
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Average rounded to 1 decimal place
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('reports')}
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Open full reports
                  </button>
                </div>

                {reportsLoading && !reports ? (
                  <div className="p-6 h-32 animate-pulse bg-slate-50" />
                ) : reports ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500 bg-slate-50/70">
                          <th className="px-6 py-3">Report</th>
                          <th className="px-6 py-3">Date range</th>
                          <th className="px-6 py-3 text-right">Readings</th>
                          <th className="px-6 py-3 text-right">Lowest</th>
                          <th className="px-6 py-3 text-right">Highest</th>
                          <th className="px-6 py-3 text-right">Average</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {[reports.daily, reports.monthToDate, reports.monthly].map((row) => (
                          <tr key={row.label} className="hover:bg-slate-50/60">
                            <td className="px-6 py-4 font-medium text-slate-900 whitespace-nowrap">
                              {row.label}
                            </td>
                            <td className="px-6 py-4 text-slate-600 whitespace-nowrap">
                              {row.displayRange}
                            </td>
                            <td className="px-6 py-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {row.count}
                            </td>
                            <td className="px-6 py-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {row.lowest !== null ? `${row.lowest} mg/dl` : '—'}
                            </td>
                            <td className="px-6 py-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {row.highest !== null ? `${row.highest} mg/dl` : '—'}
                            </td>
                            <td className="px-6 py-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              {row.average !== null ? `${formatAvg(row.average)} mg/dl` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>

              {/* Monthly Trend Chart */}
              {reports && (
                <Suspense fallback={<ChartFallback />}>
                  <GlucoseChart
                    readings={reports.monthlySeries}
                    dateRangeLabel={reports.monthToDate.displayRange}
                  />
                </Suspense>
              )}
            </div>
          )}

          {/* Readings Tab */}
          {activeTab === 'readings' && (
            <ReadingsTable
              result={readingsResult}
              loading={readingsLoading}
              error={readingsError}
              dateFilter={dateFilter}
              slotFilter={slotFilter}
              onDateFilterChange={(val) => {
                setDateFilter(val);
                setReadingsPage(1);
              }}
              onSlotFilterChange={(val) => {
                setSlotFilter(val);
                setReadingsPage(1);
              }}
              onPageChange={(nextPage) => setReadingsPage(nextPage)}
              onAdd={() => openAddModal()}
              onEdit={openEditModal}
              onDelete={handleDeleteById}
            />
          )}

          {/* Reports Tab */}
          {activeTab === 'reports' && (
            <ReportsView
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
              reports={reports}
              loading={reportsLoading}
              error={reportsError}
              onAddReading={() => openAddModal(selectedDate)}
              onEditReading={openEditModal}
              onDeleteReading={(reading) => setPendingDelete(reading)}
            />
          )}

          {/* Bonus: Doctor Patients Tab */}
          {activeTab === 'patients' && user.role === 'doctor' && (
            <Suspense
              fallback={
                <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />
              }
            >
              <DoctorPatientsView realtimeVersion={doctorRealtimeVersion} />
            </Suspense>
          )}
        </main>
      </div>

      {/* Add / Edit Reading Modal */}
      <ReadingModal
        open={modalOpen}
        initialDate={modalDefaultDate}
        initialSlot={modalDefaultSlot}
        editingReading={editingReading}
        onClose={() => {
          setModalOpen(false);
          setEditingReading(null);
        }}
        onSaved={handleReadingSaved}
      />

      {/* Delete confirmation modal (replaces window.confirm) */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-reading-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDelete(null);
          }}
        >
          <div className="w-full max-w-sm bg-white rounded-xl border border-slate-200 shadow-lg p-6 space-y-4">
            <h2 id="delete-reading-title" className="text-base font-semibold text-slate-900">
              Delete reading?
            </h2>
            <p className="text-sm text-slate-600">
              Remove the <strong className="font-medium text-slate-900">{pendingDelete.slot}</strong>{' '}
              reading of{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {pendingDelete.value} mg/dl
              </span>{' '}
              on {formatDisplayDate(pendingDelete.readingDate)}?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="h-9 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPending}
                onClick={confirmInlineDelete}
                className="h-9 px-4 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {deletingPending ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
