import React from 'react';

export default function StatCard({ title, value, subtitle, icon: Icon, color = 'blue' }) {
  const colorMap = {
    blue: 'bg-blue-50 text-blue-600 border-blue-100',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    purple: 'bg-purple-50 text-purple-600 border-purple-100',
    rose: 'bg-rose-50 text-rose-600 border-rose-100',
  };

  return (
    <div className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-2 sm:gap-4 transition-all">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] sm:text-xs font-medium text-slate-500 mb-0.5 sm:mb-1 truncate">{title}</div>
        <div className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight truncate font-mono">{value}</div>
        {subtitle && (
          <div className="text-[10px] sm:text-xs text-slate-400 mt-0.5 sm:mt-1 truncate">{subtitle}</div>
        )}
      </div>
      <div className={`w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl flex items-center justify-center shrink-0 border ${colorMap[color] || colorMap.blue}`}>
        <Icon className="w-4 h-4 sm:w-6 sm:h-6" />
      </div>
    </div>
  );
}
