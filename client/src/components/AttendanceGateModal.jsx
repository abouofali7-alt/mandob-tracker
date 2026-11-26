import React, { useState } from 'react';
import { 
  Lock, Calendar, Clock, LogOut, CheckCircle2, ShieldAlert, Sparkles, 
  AlertTriangle, Fingerprint, ArrowRight, RotateCcw, Award, AlertCircle
} from 'lucide-react';
import { api } from '../services/api';

export default function AttendanceGateModal({ lockReason, activeLeave, onLogout, onOpenAttendance }) {
  const isLeave = lockReason === 'on_leave';
  const isShiftEnded = lockReason === 'shift_ended_no_attendance';

  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState(null);
  const [historyError, setHistoryError] = useState('');

  const handleFetchHistory = async () => {
    setShowHistory(true);
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await api.getMyAttendanceHistory();
      if (res.success) {
        setHistoryData(res);
      } else {
        setHistoryError(res.message || 'تعذر جلب سجل الحضور من الخادم');
      }
    } catch (err) {
      console.error('Error fetching attendance history in gate modal:', err);
      setHistoryError(err.message || 'تعذر جلب سجل الحضور، يرجى المحاولة لاحقاً');
    } finally {
      setHistoryLoading(false);
    }
  };

  const getMethodBadge = (method) => {
    switch (method) {
      case 'fingerprint_photo':
        return <span className="inline-flex items-center gap-1 text-[10px] bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 px-1.5 py-0.5 rounded-md font-bold"><Fingerprint className="w-3 h-3" /> بصمة + سيلفي حي</span>;
      case 'fingerprint':
        return <span className="inline-flex items-center gap-1 text-[10px] bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 px-1.5 py-0.5 rounded-md font-bold"><Fingerprint className="w-3 h-3" /> بصمة أصبع</span>;
      case 'face':
        return <span className="inline-flex items-center gap-1 text-[10px] bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 px-1.5 py-0.5 rounded-md font-bold">بصمة وجه</span>;
      case 'pin':
        return <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 px-1.5 py-0.5 rounded-md font-bold">كود PIN</span>;
      default:
        return <span className="inline-flex items-center gap-1 text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 px-1.5 py-0.5 rounded-md font-bold">تسجيل يدوي</span>;
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'present':
        return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">حاضر منتظم ✓</span>;
      case 'late':
        return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">متأخر ⚠️</span>;
      case 'overtime':
        return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">وقت إضافي ⏰</span>;
      case 'absent':
        return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300">غائب ❌</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">مكتمل</span>;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto" dir="rtl">
      {/* ----------------------------------------------------------- */}
      {/* 1. ATTENDANCE HISTORY VIEW                                  */}
      {/* ----------------------------------------------------------- */}
      {showHistory ? (
        <div className="max-w-3xl w-full bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-7 relative overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-auto text-right">
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-base">سجل الحضور والانصراف الشخصي</h3>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">مراجعة أوقات الحضور والانصراف، ساعات العمل ودقائق التأخير</p>
              </div>
            </div>

            <button
              onClick={() => setShowHistory(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لشاشة القفل</span>
            </button>
          </div>

          {/* Body Content */}
          <div className="mt-4 space-y-4">
            {historyLoading ? (
              <div className="py-16 text-center space-y-3">
                <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs font-bold text-slate-500">جاري تحميل سجل حضورك من الخادم...</p>
              </div>
            ) : historyError ? (
              <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl text-center space-y-2">
                <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
                <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{historyError}</p>
                <button
                  onClick={handleFetchHistory}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <>
                {/* KPI Summary Pills */}
                {historyData?.totals && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 p-3 rounded-2xl">
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">إجمالي الأيام المسجلة</div>
                      <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5">{historyData.totals.count || 0} يوم</div>
                    </div>
                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-3 rounded-2xl">
                      <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">إجمالي دقائق التأخير</div>
                      <div className="text-lg font-black text-amber-900 dark:text-amber-200 mt-0.5">{historyData.totals.total_late_minutes || 0} دقيقة</div>
                    </div>
                    <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/50 p-3 rounded-2xl">
                      <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-400">إجمالي الوقت الإضافي</div>
                      <div className="text-lg font-black text-indigo-900 dark:text-indigo-200 mt-0.5">{historyData.totals.total_overtime_minutes || 0} دقيقة</div>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 p-3 rounded-2xl">
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">الانتظام والالتزام</div>
                      <div className="text-lg font-black text-emerald-900 dark:text-emerald-200 mt-0.5">
                        {historyData.totals.count > 0 ? (
                          `${Math.max(0, Math.round(((historyData.totals.count - (historyData.records?.filter(r => r.status === 'late')?.length || 0)) / historyData.totals.count) * 100))}%`
                        ) : '100%'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Records List / Table */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[360px] overflow-y-auto">
                  {historyData?.records && historyData.records.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {historyData.records.map((rec) => (
                        <div key={rec.id} className="p-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          {/* Date & Status */}
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center shrink-0">
                              <span className="text-[9px] font-mono font-bold text-slate-400 dark:text-slate-500">
                                {rec.attendance_date ? rec.attendance_date.split('-')[1] : ''}
                              </span>
                              <span className="text-sm font-black text-slate-800 dark:text-slate-100 leading-none">
                                {rec.attendance_date ? rec.attendance_date.split('-')[2] : ''}
                              </span>
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-slate-900 dark:text-white font-mono">{rec.attendance_date}</span>
                                {getStatusBadge(rec.status)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                                <span>الدوام الفعلي: <b className="text-slate-700 dark:text-slate-200 font-mono">{rec.working_hours ? `${rec.working_hours} ساعة` : '--'}</b></span>
                                {Number(rec.late_minutes) > 0 && (
                                  <span className="text-amber-600 dark:text-amber-400 font-bold">تأخير: {rec.late_minutes} د</span>
                                )}
                                {Number(rec.overtime_minutes) > 0 && (
                                  <span className="text-indigo-600 dark:text-indigo-400 font-bold">إضافي: {rec.overtime_minutes} د</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Clocks In / Out */}
                          <div className="flex items-center gap-4 text-xs font-mono shrink-0">
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 block font-sans">الحضور</span>
                              <div className="flex items-center gap-1">
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">{rec.clock_in || '--:--'}</span>
                                {getMethodBadge(rec.clock_in_method)}
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 block font-sans">الانصراف</span>
                              <div className="flex items-center gap-1">
                                <span className="font-bold text-slate-700 dark:text-slate-300">{rec.clock_out || '--:--'}</span>
                                {rec.clock_out && getMethodBadge(rec.clock_out_method)}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      لا توجد سجلات حضور مسجلة لحسابك حتى الآن.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <button
              onClick={() => setShowHistory(false)}
              className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              العودة لشاشة القفل
            </button>

            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 px-5 py-2.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      ) : (
        /* ----------------------------------------------------------- */
        /* 2. DEFAULT LOCKOUT PROMPT                                   */
        /* ----------------------------------------------------------- */
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center relative overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          
          {/* Glow ambient background */}
          <div className={`absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl opacity-25 ${isLeave ? 'bg-emerald-500' : 'bg-amber-500'}`}></div>
          <div className={`absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl opacity-25 ${isLeave ? 'bg-teal-500' : 'bg-blue-500'}`}></div>

          {/* Icon Header */}
          <div className="relative mx-auto mb-5 w-20 h-20 rounded-2xl flex items-center justify-center shadow-lg transition-transform hover:scale-105">
            {isLeave ? (
              <div className="w-full h-full rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-emerald-500/30">
                <Calendar className="w-10 h-10" />
              </div>
            ) : isShiftEnded ? (
              <div className="w-full h-full rounded-2xl bg-gradient-to-tr from-rose-600 to-amber-500 flex items-center justify-center text-white shadow-rose-500/30">
                <AlertTriangle className="w-10 h-10" />
              </div>
            ) : (
              <div className="w-full h-full rounded-2xl bg-gradient-to-tr from-amber-600 to-orange-500 flex items-center justify-center text-white shadow-amber-500/30">
                <Lock className="w-10 h-10" />
              </div>
            )}
          </div>

          {/* Title */}
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mb-2">
            {isLeave ? 'إجازة رسمية معتمدة' : isShiftEnded ? 'انتهى وقت الدوام الرسمي لليوم' : 'تم إنهاء دوام اليوم بنجاح'}
          </h2>

          {/* Description */}
          {isLeave ? (
            <div className="space-y-4 mb-6">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                عذراً، حسابك غير نشط لهذا اليوم لوجود إجازة رسمية معتمدة من الإدارة العامة. نتمنى لك قضاء وقت ممتع وإجازة سعيدة!
              </p>

              {activeLeave && (
                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl p-4 text-xs text-right space-y-1.5">
                  <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 font-bold">
                    <span>نوع الإجازة:</span>
                    <span className="bg-emerald-200 dark:bg-emerald-800 px-2 py-0.5 rounded-full text-[11px]">
                      {activeLeave.leave_type === 'annual' ? 'إجازة سنوية' :
                       activeLeave.leave_type === 'casual' ? 'إجازة عارضة' :
                       activeLeave.leave_type === 'sick' ? 'إجازة مرضية' : 'إجازة رسمية'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>فترة الإجازة:</span>
                    <span className="font-semibold text-slate-900 dark:text-white dir-ltr">
                      {activeLeave.start_date} إلى {activeLeave.end_date} ({activeLeave.days_count} يوم)
                    </span>
                  </div>
                  {activeLeave.reason && (
                    <div className="text-slate-500 dark:text-slate-400 pt-1 border-t border-emerald-100 dark:border-emerald-800/50">
                      <span className="font-medium text-slate-700 dark:text-slate-300">السبب: </span>
                      {activeLeave.reason}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : isShiftEnded ? (
            <div className="space-y-4 mb-6">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                عذراً، لقد انتهت ساعات العمل الرسمية لهذا اليوم دون تسجيل حضورك، وتم قفل الحساب حتى بدء موعد دوام العمل لليوم التالي لمنع أي استخدام خارج مواعيد العمل.
              </p>

              <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-2xl p-4 text-xs text-right space-y-2">
                <div className="flex items-center gap-2 text-rose-800 dark:text-rose-300 font-bold">
                  <Clock className="w-4 h-4" />
                  <span>حالة الحساب: مقفل لانتهاء وقت الدوام الرسمي</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 text-[11px] leading-relaxed">
                  لا يمكن تسجيل الحضور بعد انتهاء مواعيد العمل الرسمية. ستتمكن تلقائياً من تسجيل بصمة الحضور في بداية دوام الغد لفتح الحساب واستئناف العمل.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4 mb-6">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                تم تسجيل انصرافك لهذا اليوم، وتم إلغاء تنشيط وقفل الحساب حتى بدء موعد دوام العمل لليوم التالي لمنع أي استخدام خارج أوقات العمل.
              </p>

              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 text-xs text-right space-y-2">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold">
                  <Clock className="w-4 h-4" />
                  <span>حالة الحساب: مقفل حتى دوام الغد</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 text-[11px] leading-relaxed">
                  ستتمكن تلقائياً من تسجيل بصمة الحضور في بداية دوام الغد لفتح الحساب واستئناف العمل. نراك غداً على خير!
                </p>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <button
              onClick={handleFetchHistory}
              className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-lg shadow-blue-600/30 transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4" />
              <span>عرض سجل الحضور</span>
            </button>

            <button
              onClick={onLogout}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>

        </div>
      )}
    </div>
  );
}
