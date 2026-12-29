import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  READING_SLOTS,
  SHORT_SLOT_LABELS,
  classifyGlucose,
  formatDisplayDate,
  type Reading,
  type ReadingSlot,
} from '../shared/glucose';

interface GlucoseChartProps {
  readings: Reading[];
  dateRangeLabel: string;
}

interface ChartPoint {
  key: string;
  label: string;
  fullDate: string;
  slot: ReadingSlot;
  value: number;
}

export function GlucoseChart({ readings, dateRangeLabel }: GlucoseChartProps) {
  const [slotFilter, setSlotFilter] = useState<ReadingSlot | 'all'>('all');

  const chartData: ChartPoint[] = useMemo(() => {
    const filtered =
      slotFilter === 'all'
        ? readings
        : readings.filter((r) => r.slot === slotFilter);

    return filtered.map((r) => {
      const dayPart = r.readingDate.slice(8, 10).replace(/^0/, '');
      const monthPart = r.readingDate.slice(5, 7);
      return {
        key: `${r.id}-${r.readingDate}`,
        label:
          slotFilter === 'all'
            ? `${dayPart}/${monthPart} ${SHORT_SLOT_LABELS[r.slot].slice(0, 1)}`
            : `${dayPart}/${monthPart}`,
        fullDate: formatDisplayDate(r.readingDate),
        slot: r.slot,
        value: r.value,
      };
    });
  }, [readings, slotFilter]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-0.5">
          <h3 className="text-base font-semibold text-slate-900">
            Glucose trend
          </h3>
          <p className="text-xs text-slate-500">
            {dateRangeLabel}
            <span aria-hidden="true" className="mx-1.5">·</span>
            Target range 70–140 mg/dl
          </p>
        </div>

        {/* Interactive slot filter segmented control */}
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          role="group"
          aria-label="Filter chart by time slot"
        >
          <button
            type="button"
            onClick={() => setSlotFilter('all')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              slotFilter === 'all'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All slots
          </button>
          {READING_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => setSlotFilter(slot)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                slotFilter === slot
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {SHORT_SLOT_LABELS[slot]}
            </button>
          ))}
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="h-64 flex flex-col items-center justify-center text-center px-4 border-t border-slate-100">
          <p className="text-sm font-medium text-slate-700">
            No readings to plot for this view
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {slotFilter === 'all'
              ? 'Add readings within this month to see your glucose trend line.'
              : `No ${slotFilter} readings recorded in this range yet.`}
          </p>
        </div>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <ReferenceArea
                y1={70}
                y2={140}
                fill="#0F766E"
                fillOpacity={0.06}
                ifOverflow="extendDomain"
              />
              <ReferenceLine
                y={140}
                stroke="#0F766E"
                strokeOpacity={0.35}
                strokeDasharray="4 4"
              />
              <ReferenceLine
                y={70}
                stroke="#0F766E"
                strokeOpacity={0.35}
                strokeDasharray="4 4"
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                domain={[
                  (dataMin: number) => Math.max(40, Math.min(60, Math.floor((dataMin - 10) / 10) * 10)),
                  (dataMax: number) => Math.min(600, Math.max(160, Math.ceil((dataMax + 15) / 10) * 10)),
                ]}
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                axisLine={false}
                tickLine={false}
                width={42}
                unit=""
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0].payload as ChartPoint;
                  const category = classifyGlucose(point.value);
                  return (
                    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 space-y-1">
                      <div className="text-xs text-slate-500">
                        {point.fullDate}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        {point.slot}
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono tabular-nums text-base font-semibold text-slate-900">
                          {point.value} mg/dl
                        </span>
                        <span className={`text-xs font-medium ${category.textClass}`}>
                          {category.label}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#0F766E"
                strokeWidth={2.25}
                dot={(props) => {
                  const { cx, cy, payload } = props as {
                    cx?: number;
                    cy?: number;
                    payload?: ChartPoint;
                  };
                  if (cx === undefined || cy === undefined || !payload) {
                    return <g key="empty" />;
                  }
                  const cat = classifyGlucose(payload.value);
                  return (
                    <circle
                      key={payload.key}
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill="#FFFFFF"
                      stroke={cat.dotColor}
                      strokeWidth={2.25}
                    />
                  );
                }}
                activeDot={{ r: 6, fill: '#0F766E', stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
