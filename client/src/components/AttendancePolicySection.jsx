import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Plus, Trash2, ScanLine, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../services/api';

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Official holidays and the absence scan.
 *
 * Every calendar day counts as a working day except a holiday listed here, so this screen is
 * where the owner marks Eid, national holidays, etc. The scan below creates the missing absence
 * deductions for a chosen range.
 */
export default function AttendancePolicySection() {
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [newDate, setNewDate] = useState('');
  const [newName, setNewName] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);

  const [scanFrom, setScanFrom] = useState(dateOffset(-7));
  const [scanTo, setScanTo] = useState(dateOffset(-1));
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);

  const loadHolidays = useCallback(async () => {
    try {
      const res = await api.getHolidays();
      if (res?.success) setHolidays(res.holidays || []);
    } catch (err) {
      setError(err.message || 'تعذر جلب الأعياد');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deferred one tick: the initial fetch must not set state synchronously inside the effect.
    const timer = setTimeout(loadHolidays, 0);
    return () => clearTimeout(timer);
  }, [loadHolidays]);

  const addHoliday = async (e) => {
    e.preventDefault();
    if (!newDate) {
      setError('يرجى اختيار التاريخ');
      return;
    }
    setSavingHoliday(true);
    setError('');
    setNotice('');
    try {
      const res = await api.addHoliday(newDate, newName.trim());
      if (res?.success) {
        setHolidays(res.holidays || []);
        setNewDate('');
        setNewName('');
        setNotice('تمت إضافة العيد — لن يُحتسب غياباً في هذا اليوم');
      }
    } catch (err) {
      setError(err.message || 'تعذر إضافة العيد');
    } finally {
      setSavingHoliday(false);
    }
  };

  const removeHoliday = async (id) => {
    setError('');
    try {
      const res = await api.deleteHoliday(id);
      if (res?.success) setHolidays(res.holidays || []);
    } catch (err) {
      setError(err.message || 'تعذر حذف العيد');
    }
  };

  const runScan = async () => {
    setScanning(true);
    setError('');
    setNotice('');
    setScanResult(null);
    try {
      const res = await api.scanAbsences(scanFrom, scanTo);
      if (res?.success) {
        setScanResult(res);
        if (res.created > 0) setNotice(res.message);
      }
    } catch (err) {
      setError(err.message || 'تعذر حساب أيام الغياب');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-5">
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
          <CalendarOff className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-black text-slate-900">الأعياد الرسمية وحساب الغياب</h3>
          <p className="text-[11px] text-slate-500">
            كل يوم غير مسجّل هنا يُعتبر يوم عمل. الغياب = لا حضور + لا إجازة معتمدة.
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

      <form onSubmit={addHoliday} className="grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-2 items-end">
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">التاريخ</label>
          <input
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
            required
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">المناسبة (اختياري)</label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مثال: عيد الفطر / 6 أكتوبر"
            className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
          />
        </div>
        <button
          type="submit"
          disabled={savingHoliday}
          className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>{savingHoliday ? 'جاري...' : 'إضافة'}</span>
        </button>
      </form>

      <div className="space-y-1.5">
        {loading ? (
          <div className="text-[11px] text-slate-400 font-bold py-2">جاري تحميل الأعياد...</div>
        ) : holidays.length === 0 ? (
          <div className="text-[11px] text-slate-400 font-bold py-2">
            لا توجد أعياد مسجّلة — كل أيام الشهر تُعتبر أيام عمل.
          </div>
        ) : (
          holidays.map((holiday) => (
            <div
              key={holiday.id}
              className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-black text-slate-800 font-mono">{String(holiday.holiday_date).slice(0, 10)}</span>
                <span className="text-[11px] text-slate-500 truncate">{holiday.name || 'عيد رسمي'}</span>
              </div>
              <button
                type="button"
                onClick={() => removeHoliday(holiday.id)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>

      <div className="pt-4 border-t border-slate-100 space-y-3">
        <div className="flex items-center gap-2">
          <ScanLine className="w-4 h-4 text-amber-600" />
          <h4 className="text-xs font-black text-slate-800">فحص الغياب لفترة</h4>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          يُنشئ خصم غياب لكل موظف نشط لم يسجّل حضوراً ولم تكن لديه إجازة معتمدة. التشغيل مرّات
          متعددة آمن — لا يتكرر الخصم لنفس اليوم.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">من</label>
            <input
              type="date"
              value={scanFrom}
              onChange={(e) => setScanFrom(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">إلى</label>
            <input
              type="date"
              value={scanTo}
              onChange={(e) => setScanTo(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-amber-500"
            />
          </div>
          <button
            type="button"
            onClick={runScan}
            disabled={scanning}
            className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {scanning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ScanLine className="w-4 h-4" />}
            <span>{scanning ? 'جاري الفحص' : 'فحص الآن'}</span>
          </button>
        </div>

        {scanResult && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] font-bold text-slate-700">
              النتيجة: {scanResult.created} يوم غياب — إجمالي خصم {Number(scanResult.amount || 0).toLocaleString()} ج.م
            </div>
            <div className="text-[10px] text-slate-500">
              الفترة: {scanResult.range?.[0]} ← {scanResult.range?.[1]} | أعياد مستثناة: {scanResult.holidays}
            </div>
            {scanResult.repeated?.length > 0 && (
              <div className="mt-2 space-y-1">
                <div className="text-[11px] font-black text-rose-700">غياب متكرر هذا الشهر (يحتاج جزاء):</div>
                {scanResult.repeated.map((item) => (
                  <div key={item.employee_id} className="text-[11px] text-rose-700 font-semibold">
                    • {item.employee_name} — {item.absences_this_month} أيام غياب (خصم {item.deducted_this_month} ج.م)
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
