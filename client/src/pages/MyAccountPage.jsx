import React, { useState, useEffect } from 'react';
import {
  Wallet, AlertTriangle, HandCoins, CalendarDays, CheckCircle2, XCircle,
  Clock, RefreshCw, Sparkles, DollarSign, FileText, Bell, Award,
  Calendar, ArrowDownLeft, Receipt, ShieldCheck
} from 'lucide-react';
import { api, socket } from '../services/api';
import { useAuth } from '../context/AuthContext';

const DEDUCTION_TYPE_LABELS = {
  delay: 'تأخير / انصراف مبكر',
  late_arrival: 'تأخير عن الحضور',
  absence: 'غياب بدون إذن',
  penalty: 'جزاء إداري',
  damage: 'تلف / عجز عهدة',
  other: 'أخرى'
};

const LEAVE_TYPE_LABELS = {
  annual: 'إجازة سنوية / اعتيادية',
  sick: 'إجازة مرضية',
  emergency: 'إجازة عارضة',
  unpaid: 'إجازة بدون أجر'
};

const PAYMENT_METHOD_LABELS = {
  cash: 'كاش (الدرج)',
  safe: 'الخزنة الرئيسية',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستاباي (InstaPay)',
  bank: 'تحويل بنكي'
};

export default function MyAccountPage() {
  const { user } = useAuth();
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [activeTab, setActiveTab] = useState('payroll'); // 'payroll' | 'deductions' | 'advances' | 'leaves'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [markingSeen, setMarkingSeen] = useState(false);

  const loadStatement = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError('');
      const q = selectedMonth ? `?month=${encodeURIComponent(selectedMonth)}` : '?month=all';
      const res = await api.getMyPayrollStatement(q);
      if (res?.success) {
        setData(res);
        window.dispatchEvent(new CustomEvent('emp-notifications-updated', { detail: { total: res.unseen_deductions_count || 0 } }));
      } else {
        setError(res?.message || 'تعذر تحميل بيانات حسابك');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالسيرفر');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadStatement();
  }, [selectedMonth]);

  useEffect(() => {
    if (!socket) return;
    const onRealtime = () => loadStatement(true);
    socket.on('employee-deduction-added', onRealtime);
    socket.on('employee-deduction-seen', onRealtime);
    socket.on('employee-advances-updated', onRealtime);
    socket.on('employee_leaves_updated', onRealtime);
    socket.on('leave_request_responded', onRealtime);
    socket.on('salary-settled', onRealtime);
    socket.on('advance-requests-updated', onRealtime);
    return () => {
      socket.off('employee-deduction-added', onRealtime);
      socket.off('employee-deduction-seen', onRealtime);
      socket.off('employee-advances-updated', onRealtime);
      socket.off('employee_leaves_updated', onRealtime);
      socket.off('leave_request_responded', onRealtime);
      socket.off('salary-settled', onRealtime);
      socket.off('advance-requests-updated', onRealtime);
    };
  }, [selectedMonth]);

  const handleMarkDeductionsSeen = async () => {
    try {
      setMarkingSeen(true);
      await api.markMyDeductionNotificationsSeen();
      await loadStatement(true);
    } catch (err) {
      alert(err.message || 'حدث خطأ');
    } finally {
      setMarkingSeen(false);
    }
  };

  const emp = data?.employee || {};

  if (!loading && data?.is_owner) {
    return (
      <div className="max-w-2xl mx-auto p-6 bg-white rounded-3xl border border-amber-200 shadow-sm text-center space-y-4 mt-6" dir="rtl">
        <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto text-2xl">
          👑
        </div>
        <h2 className="text-xl font-black text-slate-900">{emp.name || user?.name} — مالك المشروع والشريك الأول</h2>
        <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
          {data.message || 'المدير العام هو مالك المشروع وأول الشركاء ولا يُحتسب ضمن الموظفين أو مسير الرواتب.'}
        </p>
        <div className="inline-block px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
          يمكنك متابعة حصتك ورأس المال والأرباح من شاشة «حسابات المكان والشركاء»
        </div>
      </div>
    );
  }
  const summary = data?.summary || {};
  const leaveBalance = data?.leave_balance || {};
  const deductions = data?.deductions || [];
  const advances = data?.advances || [];
  const advanceRequests = data?.advance_requests || [];
  const leaves = data?.leaves || [];
  const commissions = data?.commissions || [];
  const settlements = data?.settlements || [];
  const currentMonthSettlements = data?.current_month_settlements || [];
  const unseenCount = data?.unseen_deductions_count || 0;

  return (
    <div className="space-y-6 text-right" dir="rtl">
      {/* 1. Header & Month Filter */}
      <div className="bg-gradient-to-l from-indigo-900 via-slate-900 to-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-lg border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black">حسابي وراتبي والخصومات</h1>
                {emp.code && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-white/10 text-indigo-200 border border-white/15">
                    #{emp.code}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-1">
                {emp.name || user?.name} {emp.job_title ? `• ${emp.job_title}` : ''} — كشف تفصيلي للراتب، العمولات، الخصومات وأسبابها، السلف، الإجازات وتقفيل الشهر
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={selectedMonth === 'all' ? '' : selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || 'all')}
              className="px-3 py-2 bg-white/10 border border-white/20 rounded-xl text-xs font-bold text-white outline-none focus:border-indigo-400"
            />
            <button
              type="button"
              onClick={() => setSelectedMonth(new Date().toISOString().slice(0, 7))}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                selectedMonth === new Date().toISOString().slice(0, 7)
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-slate-200'
              }`}
            >
              الشهر الحالي
            </button>
            <button
              type="button"
              onClick={() => setSelectedMonth('all')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                selectedMonth === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-slate-200'
              }`}
            >
              عرض كل الشهور
            </button>
            <button
              type="button"
              onClick={() => loadStatement(true)}
              disabled={refreshing || loading}
              className="p-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl transition cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing || loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Unseen Deductions Alert Banner */}
      {unseenCount > 0 && (
        <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-rose-600 text-white rounded-xl shrink-0 animate-pulse">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="font-black text-rose-950 text-sm">
                تنبيه: لديك ({unseenCount}) خصم جديد مسجل على حسابك لم يتم الاطلاع عليه بعد!
              </div>
              <div className="text-xs text-rose-800 mt-0.5">
                يمكنك مراجعة قيمة كل خصم وسببه التفصيلي من تبويب "الخصومات وأسبابها" أدناه.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('deductions')}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              عرض الخصومات الآن
            </button>
            <button
              type="button"
              onClick={handleMarkDeductionsSeen}
              disabled={markingSeen}
              className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {markingSeen ? 'جاري التأكيد...' : '✓ تم الاطلاع'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
          <RefreshCw className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
          <p className="text-xs font-bold text-slate-500">جاري تحميل كشف حسابك المالي والوظيفي...</p>
        </div>
      ) : (
        <>
          {/* 3. KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-1">
                <span>إجمالي المستحق (أساسي + عمولات)</span>
                <DollarSign className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">
                {Number(summary.total_gross || 0).toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-400">ج.م</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                أساسي: {Number(summary.basic_salary || 0).toLocaleString('ar-EG')} + عمولات/إضافي: {Number(summary.total_commissions || 0).toLocaleString('ar-EG')}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-1">
                <span>إجمالي السلف المخصومة</span>
                <HandCoins className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-xl font-black text-amber-700 dark:text-amber-400">
                -{Number(summary.total_advances || 0).toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-400">ج.م</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                عدد السلف المصروفة: {summary.advances_count || 0}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-rose-200 dark:border-rose-900/60 shadow-xs">
              <div className="flex items-center justify-between text-xs text-rose-600 font-bold mb-1">
                <span>إجمالي الخصومات والجزاءات</span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-xl font-black text-rose-600">
                -{Number(summary.total_deductions || 0).toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-400">ج.م</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                عدد الخصومات: {summary.deductions_count || 0} {unseenCount > 0 ? `(${unseenCount} جديد)` : ''}
              </div>
            </div>

            <div className={`rounded-2xl p-4 border shadow-xs ${
              summary.is_month_settled
                ? 'bg-emerald-50 border-emerald-300 dark:bg-emerald-950/30 dark:border-emerald-800'
                : 'bg-indigo-50 border-indigo-200 dark:bg-indigo-950/30 dark:border-indigo-800'
            }`}>
              <div className="flex items-center justify-between text-xs font-bold mb-1 text-slate-700 dark:text-slate-300">
                <span>صافي الراتب المستحق</span>
                <Sparkles className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-xl font-black text-indigo-950 dark:text-white">
                {Number(summary.total_payable || 0).toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-500">ج.م</span>
              </div>
              <div className="text-[11px] font-bold mt-1">
                {summary.is_month_settled ? (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    ✓ تم تقفيل الشهر وصرف {Number(summary.total_settled_paid || 0).toLocaleString('ar-EG')} ج.م
                  </span>
                ) : (
                  <span className="text-indigo-700 dark:text-indigo-400">
                    ⏳ بانتظار تقفيل وصرف الشهر
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 4. Sub-Tabs Navigation */}
          <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-800">
            {[
              { id: 'payroll', label: 'ملخص الراتب وتقفيل الشهر', icon: Receipt, count: settlements.length },
              { id: 'deductions', label: 'الخصومات وأسبابها', icon: AlertTriangle, count: deductions.length, badgeClass: 'bg-rose-600 text-white' },
              { id: 'advances', label: 'السلف المالية', icon: HandCoins, count: advances.length },
              { id: 'leaves', label: 'الإجازات ورصيدها', icon: CalendarDays, count: leaves.length }
            ].map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 min-w-[150px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      isActive ? 'bg-white/25 text-white' : (tab.badgeClass || 'bg-slate-200 text-slate-700')
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 5. TAB 1: PAYROLL & SALARY SETTLEMENT */}
          {activeTab === 'payroll' && (
            <div className="space-y-5">
              {/* Current Month Settlement Status Card */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-indigo-600" />
                    <h2 className="font-black text-slate-900 dark:text-white text-sm">
                      تفصيل معادلة راتب {selectedMonth === 'all' ? '(جميع الشهور)' : `شهر (${selectedMonth})`}
                    </h2>
                  </div>
                  {summary.is_month_settled ? (
                    <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800">
                      ✓ تم تقفيل وصرف راتب الشهر
                    </span>
                  ) : (
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                      ⏳ لم يتم تقفيل الشهر بعد
                    </span>
                  )}
                </div>

                {/* Equation Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center text-xs">
                  <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500">الراتب الأساسي</div>
                    <div className="font-black text-slate-900 dark:text-white text-base mt-1">{Number(summary.basic_salary || 0).toLocaleString('ar-EG')} ج.م</div>
                  </div>
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-800">
                    <div className="text-[11px] text-emerald-700">+ العمولات والإضافي</div>
                    <div className="font-black text-emerald-700 text-base mt-1">+{Number(summary.total_commissions || 0).toLocaleString('ar-EG')} ج.م</div>
                  </div>
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-800">
                    <div className="text-[11px] text-amber-700">- السلف المصروفة</div>
                    <div className="font-black text-amber-700 text-base mt-1">-{Number(summary.total_advances || 0).toLocaleString('ar-EG')} ج.م</div>
                  </div>
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-2xl border border-rose-200 dark:border-rose-800">
                    <div className="text-[11px] text-rose-700">- الخصومات والجزاءات</div>
                    <div className="font-black text-rose-700 text-base mt-1">-{Number(summary.total_deductions || 0).toLocaleString('ar-EG')} ج.م</div>
                  </div>
                  <div className="p-3 bg-indigo-600 text-white rounded-2xl col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-indigo-100">= الصافي المستحق</div>
                    <div className="font-black text-base mt-1">{Number(summary.total_payable || 0).toLocaleString('ar-EG')} ج.م</div>
                  </div>
                </div>

                {/* Settlement Details for Selected Month */}
                {currentMonthSettlements.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-xs font-black text-emerald-800">تفاصيل تقفيل وصرف المرتب لهذا الشهر:</div>
                    {currentMonthSettlements.map((s) => (
                      <div key={s.id} className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="space-y-1">
                          <div className="font-black text-emerald-950">
                            تم صرف مبلغ {Number(s.paid_amount || 0).toLocaleString('ar-EG')} ج.م (شهر {s.month})
                          </div>
                          <div className="text-emerald-800 text-[11px]">
                            طريقة الصرف: <strong>{PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}</strong> | تاريخ الصرف: <strong className="font-mono">{s.payment_date}</strong> | بواسطة: <strong>{s.admin_name || 'الإدارة'}</strong>
                          </div>
                          {s.notes && <div className="text-[11px] text-slate-600">ملاحظات: {s.notes}</div>}
                        </div>
                        <div className="text-[11px] bg-white px-3 py-1.5 rounded-xl border border-emerald-200 font-bold text-emerald-800 shrink-0">
                          الصافي المحسوب: {Number(s.net_salary || 0).toLocaleString('ar-EG')} ج.م
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Commissions & Overtime Bonuses */}
              {commissions.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <h3 className="font-black text-slate-800 dark:text-white text-sm flex items-center gap-2">
                    <Award className="w-4 h-4 text-emerald-600" />
                    <span>سجل العمولات ومكافآت العمل الإضافي ({commissions.length})</span>
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                          <th className="p-3">التاريخ</th>
                          <th className="p-3">البيان / المرجع</th>
                          <th className="p-3">قيمة العملية</th>
                          <th className="p-3">قيمة العمولة / المكافأة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {commissions.map(c => (
                          <tr key={c.id} className="hover:bg-slate-50/70">
                            <td className="p-3 font-mono text-slate-500">{(c.created_at || '').slice(0, 10)}</td>
                            <td className="p-3">
                              <div className="font-bold text-slate-800">{c.customer_name || c.reference_number || 'عمولة'}</div>
                              {c.notes && <div className="text-[11px] text-slate-500">{c.notes}</div>}
                            </td>
                            <td className="p-3 font-mono">{Number(c.transaction_amount || 0).toLocaleString('ar-EG')}</td>
                            <td className="p-3 font-black text-emerald-700">+{Number(c.commission_amount || 0).toLocaleString('ar-EG')} ج.م</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* All Previous Salary Settlements History */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                <h3 className="font-black text-slate-800 dark:text-white text-sm flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-indigo-600" />
                  <span>سجل تقفيلات المرتبات السابقة ({settlements.length})</span>
                </h3>
                {settlements.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    لم يتم تسجيل تقفيل مرتب شهري على النظام حتى الآن
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                          <th className="p-3">الشهر</th>
                          <th className="p-3">الأساسي</th>
                          <th className="p-3">العمولات</th>
                          <th className="p-3">السلف</th>
                          <th className="p-3">الخصومات</th>
                          <th className="p-3">الصافي</th>
                          <th className="p-3">المبلغ المصروف</th>
                          <th className="p-3">تاريخ وطريقة الصرف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {settlements.map(s => (
                          <tr key={s.id} className="hover:bg-slate-50/70">
                            <td className="p-3 font-mono font-bold text-indigo-700">{s.month}</td>
                            <td className="p-3 font-mono">{Number(s.basic_salary || 0).toLocaleString('ar-EG')}</td>
                            <td className="p-3 font-mono text-emerald-700">+{Number(s.total_commissions || 0).toLocaleString('ar-EG')}</td>
                            <td className="p-3 font-mono text-amber-700">-{Number(s.total_advances || 0).toLocaleString('ar-EG')}</td>
                            <td className="p-3 font-mono text-rose-700">-{Number(s.total_deductions || 0).toLocaleString('ar-EG')}</td>
                            <td className="p-3 font-bold">{Number(s.net_salary || 0).toLocaleString('ar-EG')} ج.م</td>
                            <td className="p-3 font-black text-emerald-700">{Number(s.paid_amount || 0).toLocaleString('ar-EG')} ج.م</td>
                            <td className="p-3 text-[11px] text-slate-600">
                              <span className="font-mono">{s.payment_date}</span> • {PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. TAB 2: DEDUCTIONS & REASONS */}
          {activeTab === 'deductions' && (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>تفاصيل الخصومات والجزاءات وأسبابها ({deductions.length})</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    توضيح كامل لكل خصم مسجل على حسابك (النوع، السبب، التاريخ، والمبلغ)
                  </p>
                </div>
                {unseenCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkDeductionsSeen}
                    disabled={markingSeen}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>تأكيد الاطلاع على الخصومات الجديدة</span>
                  </button>
                )}
              </div>

              {deductions.length === 0 ? (
                <div className="text-center py-12 bg-emerald-50/40 rounded-2xl border border-dashed border-emerald-200 text-emerald-700">
                  <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-emerald-500" />
                  <div className="font-bold text-sm">لا توجد خصومات مسجلة في هذه الفترة</div>
                </div>
              ) : (
                <div className="space-y-3">
                  {deductions.map((d) => {
                    const isNew = !d.is_notified_seen;
                    return (
                      <div
                        key={d.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isNew ? 'bg-rose-50/80 border-rose-300' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-rose-700 text-base">
                              -{Number(d.amount || 0).toLocaleString('ar-EG')} ج.م
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                              {DEDUCTION_TYPE_LABELS[d.deduction_type] || d.deduction_type || 'خصم'}
                            </span>
                            {Number(d.days_deducted) > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700">
                                {d.days_deducted} يوم
                              </span>
                            )}
                            {isNew && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white">
                                إشعار جديد
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 flex items-start gap-1.5">
                            <FileText className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                            <span>السبب: {d.reason}</span>
                          </div>
                          {d.notes && (
                            <div className="text-[11px] text-slate-600 pr-5">
                              ملاحظات إضافية: {d.notes}
                            </div>
                          )}
                        </div>

                        <div className="text-left text-xs text-slate-500 font-mono shrink-0 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>{d.deduction_date}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 7. TAB 3: ADVANCES */}
          {activeTab === 'advances' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                <h2 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <HandCoins className="w-4 h-4 text-amber-600" />
                  <span>السلف المصروفة والمخصومة من الراتب ({advances.length})</span>
                </h2>
                {advances.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    لا توجد سلف مصروفة في هذه الفترة
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {advances.map(a => (
                      <div key={a.id} className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-black text-amber-900 text-sm">
                            سلفة بقيمة {Number(a.amount || 0).toLocaleString('ar-EG')} ج.م
                          </div>
                          <div className="text-slate-700 mt-0.5">السبب: {a.reason || 'سلفة مالية'}</div>
                          {a.notes && <div className="text-[11px] text-slate-500">{a.notes}</div>}
                        </div>
                        <div className="text-left">
                          <div className="font-mono text-slate-600">{a.advance_date}</div>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                            {a.status === 'deducted' ? 'يُخصم من المرتب' : a.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {advanceRequests.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <h3 className="font-black text-slate-800 dark:text-white text-sm">سجل طلبات السلف وحالتها ({advanceRequests.length})</h3>
                  <div className="space-y-2">
                    {advanceRequests.map(req => (
                      <div key={req.id} className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold text-slate-800">
                            المبلغ المطلوب: {Number(req.requested_amount || 0).toLocaleString('ar-EG')} ج.م
                            {req.approved_amount ? ` (المعتمد: ${Number(req.approved_amount).toLocaleString('ar-EG')} ج.م)` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500">السبب: {req.reason}</div>
                          {req.admin_notes && <div className="text-[11px] text-indigo-700">رد الإدارة: {req.admin_notes}</div>}
                        </div>
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' :
                          req.status === 'rejected' ? 'bg-rose-100 text-rose-800' :
                          'bg-amber-100 text-amber-800'
                        }`}>
                          {req.status === 'approved' ? 'معتمد ومصروف' : req.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 8. TAB 4: LEAVES & BALANCE */}
          {activeTab === 'leaves' && (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl">
                  <div className="text-[11px] text-blue-700 font-bold">الرصيد السنوي المتاح</div>
                  <div className="text-lg font-black text-blue-900">{leaveBalance.allowed_days || 21} يوم</div>
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl">
                  <div className="text-[11px] text-amber-700 font-bold">المستخدم هذا العام</div>
                  <div className="text-lg font-black text-amber-900">{leaveBalance.used_days || 0} يوم</div>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl">
                  <div className="text-[11px] text-emerald-700 font-bold">الرصيد المتبقي</div>
                  <div className="text-lg font-black text-emerald-900">{leaveBalance.remaining_days || 0} يوم</div>
                </div>
              </div>

              <h2 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2 pt-2">
                <CalendarDays className="w-4 h-4 text-blue-600" />
                <span>سجل الإجازات ({leaves.length})</span>
              </h2>

              {leaves.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  لا توجد إجازات مسجلة في هذه الفترة
                </div>
              ) : (
                <div className="space-y-2.5">
                  {leaves.map(l => (
                    <div key={l.id} className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-black text-slate-800">
                          {LEAVE_TYPE_LABELS[l.leave_type] || l.leave_type} — ({l.days_count} يوم)
                        </div>
                        <div className="text-[11px] text-slate-600 font-mono">
                          من {l.start_date} إلى {l.end_date}
                        </div>
                        {l.reason && <div className="text-[11px] text-slate-700">السبب: {l.reason}</div>}
                        {l.admin_notes && <div className="text-[11px] text-indigo-700">رد الإدارة: {l.admin_notes}</div>}
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        l.status === 'approved' ? 'bg-emerald-100 text-emerald-800' :
                        l.status === 'rejected' ? 'bg-rose-100 text-rose-800' :
                        'bg-amber-100 text-amber-800'
                      }`}>
                        {l.status === 'approved' ? 'معتمدة ✓' : l.status === 'rejected' ? 'مرفوضة ✕' : 'قيد الانتظار ⏳'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
