import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GroupComputedStats, RubricCriterion } from '@/types/domain';

interface ScoreComparisonChartProps {
  stats: GroupComputedStats[];
  criteria: RubricCriterion[];
  maxTotal: number;
}

const ScoreComparisonChart: React.FC<ScoreComparisonChartProps> = ({
  stats,
  criteria,
  maxTotal,
}) => {
  const [chartMode, setChartMode] = useState<'bar' | 'radar'>('bar');

  const barData = stats.map((s) => ({
    code: s.group.code,
    name: s.group.name,
    score: Number(s.avgTotal.toFixed(2)),
    ballots: s.ballotCount,
    tier: s.tier,
  }));

  const radarData = criteria.map((c) => {
    const entry: Record<string, string | number> = {
      criterion: c.code,
    };
    for (const s of stats) {
      if (s.ballotCount > 0 && c.max_score > 0) {
        entry[s.group.code] = Number((((s.avgCriteria[c.id] ?? 0) / c.max_score) * 100).toFixed(1));
      } else {
        entry[s.group.code] = 0;
      }
    }
    return entry;
  });

  const palette = ['#b91c1c', '#d97706', '#059669', '#0284c7', '#6366f1'];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Biểu đồ So sánh Điểm Trung bình
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Thang {maxTotal} điểm · Tính từ điểm trung bình có trọng số từng tiêu chí
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              chartMode === 'bar'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            Biểu đồ cột
          </button>
          <button
            type="button"
            onClick={() => setChartMode('radar')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              chartMode === 'radar'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            Radar tiêu chí (%)
          </button>
        </div>
      </div>

      <div className="w-full h-72">
        {chartMode === 'bar' ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={barData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.35} />
              <XAxis dataKey="code" tick={{ fontSize: 12 }} />
              <YAxis domain={[0, maxTotal]} tick={{ fontSize: 12 }} />
              <Tooltip
                formatter={(val) => [`${Number(val).toFixed(1)} / ${maxTotal}đ`, 'Điểm TB']}
                labelFormatter={(label) => {
                  const found = barData.find((d) => d.code === label);
                  return found ? found.name : String(label);
                }}
              />
              <Bar dataKey="score" radius={[6, 6, 0, 0]} maxBarSize={52}>
                {barData.map((entry) => {
                  const color =
                    entry.ballots === 0
                      ? '#94a3b8'
                      : entry.tier === 'EXCELLENT'
                        ? '#059669'
                        : entry.tier === 'GOOD'
                          ? '#b91c1c'
                          : '#d97706';
                  return <Cell key={entry.code} fill={color} />;
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={radarData}>
              <PolarGrid stroke="#cbd5e1" opacity={0.4} />
              <PolarAngleAxis dataKey="criterion" tick={{ fontSize: 12 }} />
              <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 10 }} />
              {stats.slice(0, 5).map((s, idx) => (
                <Radar
                  key={s.group.id}
                  name={s.group.code}
                  dataKey={s.group.code}
                  stroke={palette[idx % palette.length]}
                  fill={palette[idx % palette.length]}
                  fillOpacity={0.14}
                />
              ))}
              <Tooltip />
            </RadarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};

export default ScoreComparisonChart;
