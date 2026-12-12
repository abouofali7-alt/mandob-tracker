import React, { useState } from 'react';
import { AlertTriangle, Database, Download, ShieldAlert, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../services/api';

function downloadJson(data, filename) {
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Danger zone: export a full JSON backup, or wipe operational data while keeping users,
 * products, customers, employees and settings. Both require the admin password.
 */
export default function DangerZoneSection() {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleBackup = async () => {
    setBusy('backup');
    setError('');
    setNotice('');
    try {
      const res = await api.exportDatabaseBackup();
      if (res?.success && res.backup) {
        const saved = downloadJson(res.backup, `backup-${new Date().toISOString().slice(0, 10)}.json`);
        setNotice(saved ? `تم تنزيل نسخة احتياطية من ${res.tables} جدولاً` : 'تعذر تنزيل الملف');
      }
    } catch (err) {
      setError(err.message || 'تعذر إنشاء النسخة الاحتياطية');
    } finally {
      setBusy('');
    }
  };

  const handleReset = async () => {
    if (!password) {
      setError('أدخل كلمة مرور حسابك أولاً');
      return;
    }
    if (confirmation.trim().toUpperCase() !== 'RESET') {
      setError('اكتب كلمة RESET في خانة التأكيد');
      return;
    }

    setBusy('reset');
    setError('');
    setNotice('');
    setSummary(null);
    try {
      const res = await api.resetDatabase(password, confirmation);
      if (res?.success) {
        if (res.backup) {
          downloadJson(res.backup, `pre-reset-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
        }
        setSummary(res);
        setNotice(res.message);
        setPassword('');
        setConfirmation('');
        setShowConfirm(false);
      }
    } catch (err) {
      setError(err.message || 'تعذر تصفير البيانات');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 border-2 border-rose-200 shadow-xs space-y-4">
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-black text-slate-900">منطقة الخطر — نسخ وتصفير البيانات</h3>
          <p className="text-[11px] text-slate-500">
            التصفير يحذف بيانات التشغيل فقط ويحتفظ بالمستخدمين والمنتجات والعملاء والموظفين والإعدادات.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div className="text-[11px] font-black text-slate-800 flex items-center gap-1.5">
          <Database className="w-4 h-4 text-slate-500" />
          نسخة احتياطية كاملة
        </div>
        <p className="text-[11px] text-slate-500">
          تنزيل كل جداول قاعدة البيانات في ملف JSON واحد — يُنصح بها قبل أي عملية كبيرة.
        </p>
        <button
          type="button"
          onClick={handleBackup}
          disabled={busy === 'backup'}
          className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-black rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          {busy === 'backup' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          <span>{busy === 'backup' ? 'جاري التحضير...' : 'تنزيل نسخة احتياطية'}</span>
        </button>
      </div>

      <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-300 space-y-3">
        <div className="text-[11px] font-black text-rose-900">تصفير بيانات التشغيل</div>
        <ul className="text-[10px] text-rose-800 space-y-0.5 leading-relaxed list-disc pr-4">
          <li>يُحذف: الفواتير، الرحلات، العهد، الحضور، الخصومات، العمولات، الخزنة، التحويلات، طلبات الصرف.</li>
          <li>يبقى: المستخدمون، الموظفون، المنتجات والسريالات، العملاء، الموردون، الشركاء، الإعدادات، الأعياد.</li>
          <li>تُعاد السريالات المُباعة إلى المخزون، ويُصفَّر رصيد الخزنة ورصيد العربيات.</li>
          <li>تُنزَّل نسخة احتياطية تلقائياً قبل المسح.</li>
        </ul>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-bold text-rose-900 mb-1">كلمة مرور حسابك</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full p-2 bg-white border border-rose-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500"
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-rose-900 mb-1">اكتب RESET للتأكيد</label>
            <input
              type="text"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              className="w-full p-2 bg-white border border-rose-300 rounded-xl text-xs font-mono font-bold text-slate-800 outline-none focus:border-rose-500"
              placeholder="RESET"
            />
          </div>
        </div>

        {!showConfirm ? (
          <button
            type="button"
            onClick={() => setShowConfirm(true)}
            disabled={!password || confirmation.trim().toUpperCase() !== 'RESET'}
            className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl cursor-pointer disabled:opacity-40"
          >
            تصفير بيانات التشغيل
          </button>
        ) : (
          <div className="p-2 rounded-xl bg-white border border-rose-400 space-y-2">
            <div className="text-[11px] font-black text-rose-900 text-center">
              تأكيد نهائي: لا يمكن التراجع عن هذه العملية بعد التنفيذ
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleReset}
                disabled={busy === 'reset'}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black rounded-lg cursor-pointer disabled:opacity-50"
              >
                {busy === 'reset' ? 'جاري المسح...' : 'نعم، امسح البيانات'}
              </button>
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>

      {summary && (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div className="text-[11px] font-black text-slate-800">ملخص ما تم حذفه</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-slate-600 max-h-40 overflow-y-auto">
            {Object.entries(summary.deleted || {}).map(([table, count]) => (
              <div key={table} className="flex justify-between gap-2">
                <span className="font-mono">{table}</span>
                <span className="font-bold">{count}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
