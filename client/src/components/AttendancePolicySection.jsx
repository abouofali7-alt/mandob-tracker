import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Plus, Trash2, ScanLine, AlertTriangle, CheckCircle2, RefreshCw, CalendarDays } from 'lucide-react';
import { api } from '../services/api';

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// Computed once at module scope: reading the clock during render is impure.
const DEFAULT_SCAN_FROM = dateOffset(-7);
const DEFAULT_SCAN_TO = dateOffset(-1);
const DEFAULT_MONTH = new Date().toISOString().slice(0, 7);
const DEFAULT_YEAR = new Date().getFullYear();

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

  const [scanFrom, setScanFrom] = useState(DEFAULT_SCAN_FROM);
  const [scanTo, setScanTo] = useState(DEFAULT_SCAN_TO);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);

  const [employees, setEmployees] = useState([]);
  const [calendarEmployeeId, setCalendarEmployeeId] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(DEFAULT_MONTH);
  const [calendar, setCalendar] = useState(null);
  const [calendarLoading, setCalendarLoading] = useState(false);

  const [dayDecisions, setDayDecisions] = useState(null);
  const [decidingDate, setDecidingDate] = useState('');
  const [holidayYear, setHolidayYear] = useState(DEFAULT_YEAR);
  const [importingHolidays, setImportingHolidays] = useState(false);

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

  const loadEmployees = useCallback(async () => {
    try {
      const res = await api.getEmployees();
      if (res?.success) setEmployees(res.employees || []);
    } catch {
      // the calendar simply stays empty if the list cannot be loaded
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadEmployees, 0);
    return () => clearTimeout(timer);
  }, [loadEmployees]);

  const loadCalendar = async () => {
    if (!calendarEmployeeId) {
      setError('يرجى اختيار الموظف أولاً');
      return;
    }
    setCalendarLoading(true);
    setError('');
    setCalendar(null);
    try {
      const res = await api.getAttendanceCalendar(calendarEmployeeId, calendarMonth);
      if (res?.success) setCalendar(res);
    } catch (err) {
      setError(err.message || 'تعذر جلب تقويم الحضور');
    } finally {
      setCalendarLoading(false);
    }
  };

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

  const loadDayDecisions = useCallback(async () => {
    try {
      const res = await api.getDayDecisions();
      if (res?.success) setDayDecisions(res);
    } catch {
      // the panel simply stays hidden if the list cannot be loaded
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadDayDecisions, 0);
    return () => clearTimeout(timer);
  }, [loadDayDecisions]);

  const decideDay = async (date, status) => {
    setDecidingDate(date);
    setError('');
    setNotice('');
    try {
      const res = await api.setDayDecision(date, status);
      if (res?.success) {
        setNotice(res.message);
        await loadDayDecisions();
      }
    } catch (err) {
      setError(err.message || 'تعذر حفظ القرار');
    } finally {
      setDecidingDate('');
    }
  };

  const importOfficialHolidays = async () => {
    setImportingHolidays(true);
    setError('');
    setNotice('');
    try {
      const res = await api.importHolidays(holidayYear);
      if (res?.success) {
        setHolidays(res.holidays || []);
        setNotice(res.message);
      }
    } catch (err) {
      setError(err.message || 'تعذر استيراد الأعياد');
    } finally {
      setImportingHolidays(false);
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

      <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-black text-indigo-900">قرار أيام الإجازة (الأعياد والجمعات)</div>
          <button
            type="button"
            onClick={loadDayDecisions}
            className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-100 cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="text-[10px] text-indigo-800 leading-relaxed">
          لو أعلنت اليوم إجازة → يُمنع تسجيل الحضور وفتح الحسابات. لو أعلنته يوم عمل → يُطبّق الحضور
          والانصراف والجزاءات كالمعتاد. الجمعات غير المُقرَّرة لا تُحتسب غياباً.
        </div>

        {dayDecisions?.pending_tomorrow?.length > 0 && (
          <div className="p-2 rounded-lg bg-white border border-indigo-300 space-y-2">
            <div className="text-[11px] font-black text-indigo-900">
              غداً {dayDecisions.pending_tomorrow[0].date} — يحتاج قراراً الآن
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={decidingDate === dayDecisions.pending_tomorrow[0].date}
                onClick={() => decideDay(dayDecisions.pending_tomorrow[0].date, 'holiday')}
                className="flex-1 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black rounded-lg cursor-pointer disabled:opacity-50"
              >
                إجازة
              </button>
              <button
                type="button"
                disabled={decidingDate === dayDecisions.pending_tomorrow[0].date}
                onClick={() => decideDay(dayDecisions.pending_tomorrow[0].date, 'working')}
                className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black rounded-lg cursor-pointer disabled:opacity-50"
              >
                يوم عمل
              </button>
            </div>
          </div>
        )}

        {dayDecisions?.days?.length > 0 ? (
          <div className="space-y-1">
            {dayDecisions.days.slice(0, 8).map((day) => (
              <div key={day.date} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white border border-slate-200">
                <div className="min-w-0">
                  <span className="text-[11px] font-black font-mono text-slate-800">{day.date}</span>
                  <span className="text-[10px] text-slate-500 mr-2">
                    {day.status === 'holiday' ? (day.name || 'إجازة') : day.status === 'working' ? 'يوم عمل' : 'جمعة — لم يُبت'}
                  </span>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={decidingDate === day.date}
                    onClick={() => decideDay(day.date, 'holiday')}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer disabled:opacity-50 ${day.status === 'holiday' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-rose-100'}`}
                  >
                    إجازة
                  </button>
                  <button
                    type="button"
                    disabled={decidingDate === day.date}
                    onClick={() => decideDay(day.date, 'working')}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer disabled:opacity-50 ${day.status === 'working' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-emerald-100'}`}
                  >
                    عمل
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[10px] text-slate-500">لا توجد أيام مرشحة خلال الأسبوعين القادمين.</div>
        )}
      </div>

      <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2">
        <div className="text-[11px] font-black text-amber-900">إضافة الأعياد الرسمية تلقائياً</div>
        <div className="text-[10px] text-amber-800 leading-relaxed">
          تستورد قائمة الأعياد الرسمية المعتمدة لهذه السنة (الأعياد الثابتة والأعياد الهجرية).
          الأعياد المسجّلة مسبقاً لا تتكرر، ويمكنك حذف أي يوم بعد الاستيراد.
        </div>
        <div className="flex items-center gap-2">
          <select
            value={holidayYear}
            onChange={(e) => setHolidayYear(Number(e.target.value))}
            className="p-2 bg-white border border-amber-300 rounded-xl text-xs font-black text-slate-800 outline-none"
          >
            {[DEFAULT_YEAR - 1, DEFAULT_YEAR, DEFAULT_YEAR + 1].map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={importOfficialHolidays}
            disabled={importingHolidays}
            className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {importingHolidays ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            <span>{importingHolidays ? 'جاري الاستيراد...' : `استيراد أعياد ${holidayYear}`}</span>
          </button>
        </div>
      </div>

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

      <div className="pt-4 border-t border-slate-100 space-y-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-emerald-600" />
          <h4 className="text-xs font-black text-slate-800">تقويم حضور الموظف</h4>
        </div>
        <p className="text-[11px] text-slate-500">
          راجع الشهر يوماً بيوم قبل تسوية الراتب: حاضر / متأخر / غائب / إجازة / عيد.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px_auto] gap-2 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">الموظف</label>
            <select
              value={calendarEmployeeId}
              onChange={(e) => setCalendarEmployeeId(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
            >
              <option value="">اختر الموظف</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} — {emp.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">الشهر</label>
            <input
              type="month"
              value={calendarMonth}
              onChange={(e) => setCalendarMonth(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="button"
            onClick={loadCalendar}
            disabled={calendarLoading}
            className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {calendarLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />}
            <span>{calendarLoading ? 'جاري...' : 'عرض'}</span>
          </button>
        </div>

        {calendar && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-[10px] font-bold">
              <span className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800">حاضر: {calendar.summary.present}</span>
              <span className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800">متأخر: {calendar.summary.late}</span>
              <span className="px-2 py-1 rounded-lg bg-rose-100 text-rose-800">غائب: {calendar.summary.absent}</span>
              <span className="px-2 py-1 rounded-lg bg-blue-100 text-blue-800">إجازة: {calendar.summary.leave}</span>
              <span className="px-2 py-1 rounded-lg bg-violet-100 text-violet-800">عيد: {calendar.summary.holiday}</span>
              <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700">خصم غياب: {Number(calendar.summary.absence_amount || 0).toLocaleString()} ج.م</span>
            </div>

            <div className="grid grid-cols-7 gap-1">
              {['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map((label) => (
                <div key={label} className="text-[9px] font-black text-slate-400 text-center py-1">{label}</div>
              ))}
              {Array.from({ length: new Date(`${calendar.month}-01T00:00:00`).getDay() }).map((_, index) => (
                <div key={`pad-${index}`} />
              ))}
              {calendar.days.map((day) => {
                const colors = {
                  present: 'bg-emerald-100 text-emerald-800 border-emerald-300',
                  late: 'bg-amber-100 text-amber-800 border-amber-300',
                  absent: 'bg-rose-100 text-rose-800 border-rose-300',
                  leave: 'bg-blue-100 text-blue-800 border-blue-300',
                  holiday: 'bg-violet-100 text-violet-800 border-violet-300',
                  future: 'bg-slate-50 text-slate-400 border-slate-200'
                };
                const titles = {
                  present: 'حاضر',
                  late: `متأخر ${day.late_minutes} دقيقة`,
                  absent: `غائب${day.absence_amount ? ` — خصم ${day.absence_amount} ج.م` : ''}`,
                  leave: `إجازة (${day.leave_type})`,
                  holiday: `عيد — ${day.holiday_name}`,
                  future: 'لم يأتِ بعد'
                };
                return (
                  <div
                    key={day.date}
                    title={titles[day.status] || day.status}
                    className={`aspect-square rounded-lg border flex flex-col items-center justify-center text-[10px] font-black ${colors[day.status] || colors.future}`}
                  >
                    <span>{Number(day.date.slice(8, 10))}</span>
                    {day.overtime_minutes > 0 && (
                      <span className="text-[8px] font-bold text-emerald-700">+{day.overtime_minutes}د</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
