import React, { useState, useEffect } from 'react';
import { 
  Calendar, Clock, CheckCircle2, XCircle, AlertCircle, Plus, 
  Search, Filter, RefreshCw, UserCheck, ShieldAlert, Sparkles,
  CalendarDays, FileText, Check, X, ChevronRight, MessageSquare
} from 'lucide-react';
import { api, socket } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function LeaveRequestsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [activeTab, setActiveTab] = useState('my_leaves'); // 'my_leaves' | 'admin_review'
  const [loading, setLoading] = useState(true);
  const [myLeaves, setMyLeaves] = useState([]);
  const [summary, setSummary] = useState({ allowed_days: 21, used_days: 0, remaining_days: 21 });
  const [empInfo, setEmpInfo] = useState(null);

  // Admin Review State
  const [adminLeaves, setAdminLeaves] = useState([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminStatusFilter, setAdminStatusFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'

  // New Request Modal State
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    leave_type: 'annual',
    start_date: '',
    end_date: '',
    days_count: 1,
    reason: '',
    notes: ''
  });
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Admin Response Modal State
  const [respondModalOpen, setRespondModalOpen] = useState(false);
  const [selectedLeaveForAction, setSelectedLeaveForAction] = useState(null);
  const [actionType, setActionType] = useState('approved'); // 'approved' | 'rejected'
  const [adminNotes, setAdminNotes] = useState('');
  const [responding, setResponding] = useState(false);

  // Load My Leaves
  const loadMyLeaves = async () => {
    try {
      setLoading(true);
      const res = await api.getMyLeaves();
      if (res.success) {
        setMyLeaves(res.leaves || []);
        if (res.summary) setSummary(res.summary);
        if (res.employee) setEmpInfo(res.employee);
      }
    } catch (err) {
      console.error('Error loading my leaves:', err);
    } finally {
      setLoading(false);
    }
  };

  // Load Admin Leaves
  const loadAdminLeaves = async () => {
    if (!isAdmin) return;
    try {
      setAdminLoading(true);
      const query = adminStatusFilter !== 'all' ? `?status=${adminStatusFilter}` : '';
      const res = await api.getAllLeaveRequests(query);
      if (res.success) {
        setAdminLeaves(res.leaves || []);
      }
    } catch (err) {
      console.error('Error loading admin leaves:', err);
    } finally {
      setAdminLoading(false);
    }
  };

  useEffect(() => {
    loadMyLeaves();
    if (isAdmin) {
      loadAdminLeaves();
    }
  }, [adminStatusFilter]);

  // Socket listener for real-time leave events
  useEffect(() => {
    function onLeaveSubmitted() {
      if (isAdmin) loadAdminLeaves();
    }
    function onLeaveResponded() {
      loadMyLeaves();
      if (isAdmin) loadAdminLeaves();
    }

    socket.on('leave_request_submitted', onLeaveSubmitted);
    socket.on('leave_request_responded', onLeaveResponded);

    return () => {
      socket.off('leave_request_submitted', onLeaveSubmitted);
      socket.off('leave_request_responded', onLeaveResponded);
    };
  }, [isAdmin]);

  // Handle Dates Change and Auto-calculate days
  const handleDateChange = (field, value) => {
    const updated = { ...formData, [field]: value };
    if (updated.start_date && updated.end_date) {
      const d1 = new Date(updated.start_date);
      const d2 = new Date(updated.end_date);
      if (d2 >= d1) {
        const diffTime = Math.abs(d2 - d1);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
        updated.days_count = diffDays;
      }
    }
    setFormData(updated);
  };

  const handleOpenNewModal = () => {
    const today = new Date().toISOString().split('T')[0];
    setFormData({
      leave_type: 'annual',
      start_date: today,
      end_date: today,
      days_count: 1,
      reason: '',
      notes: ''
    });
    setFormError('');
    setFormSuccess('');
    setIsNewModalOpen(true);
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!formData.start_date || !formData.end_date) {
      setFormError('يرجى تحديد تاريخ البداية والنهاية');
      return;
    }
    if (formData.days_count <= 0) {
      setFormError('عدد الأيام يجب أن يكون يوماً واحداً على الأقل');
      return;
    }
    if (formData.leave_type === 'annual' && formData.days_count > summary.remaining_days) {
      setFormError(`عذراً، رصيد إجازاتك المتبقي (${summary.remaining_days} يوم) لا يكفي لطلب إجازة (${formData.days_count} يوم)`);
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      const res = await api.submitMyLeaveRequest(formData);
      if (res.success) {
        setFormSuccess('تم إرسال طلب الإجازة للمدير بنجاح! بانتظار الاعتماد');
        setTimeout(() => {
          setIsNewModalOpen(false);
          loadMyLeaves();
        }, 1200);
      }
    } catch (err) {
      setFormError(err.message || 'فشل إرسال طلب الإجازة');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenActionModal = (leave, type) => {
    setSelectedLeaveForAction(leave);
    setActionType(type);
    setAdminNotes('');
    setRespondModalOpen(true);
  };

  const handleConfirmAction = async () => {
    if (!selectedLeaveForAction) return;
    setResponding(true);
    try {
      const res = await api.respondLeaveRequest(selectedLeaveForAction.id, {
        status: actionType,
        admin_notes: adminNotes
      });
      if (res.success) {
        setRespondModalOpen(false);
        loadAdminLeaves();
        loadMyLeaves();
      }
    } catch (err) {
      alert(err.message || 'فشل تنفيذ الإجراء');
    } finally {
      setResponding(false);
    }
  };

  const pendingCount = adminLeaves.filter(l => l.status === 'pending').length;

  return (
    <div className="space-y-6 pb-12" dir="rtl">
      
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-indigo-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-indigo-950/20 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-96 h-96 bg-white/5 rounded-full blur-3xl pointer-events-none"></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-xs font-semibold text-blue-100">
              <CalendarDays className="w-3.5 h-3.5" />
              <span>إدارة الإجازات والغياب المعتمد</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">نظام طلبات الإجازات</h1>
            <p className="text-sm text-blue-100/80 max-w-xl leading-relaxed">
              تقديم طلبات الإجازة السنوية والعارضة ومتابعة رصيد الأيام المتبقية، مع نظام اعتماد المدير وإلغاء تنشيط الحساب التلقائي في أيام الإجازة.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleOpenNewModal}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white text-blue-900 hover:bg-blue-50 font-black text-sm shadow-lg shadow-black/10 transition-all hover:scale-105 active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>طلب إجازة جديدة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Balance Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        {/* Allowed Days */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">الرصيد السنوي المسموح</span>
            <div className="text-2xl font-black text-slate-900 dark:text-white">
              {summary.allowed_days} <span className="text-xs font-medium text-slate-400">يوم</span>
            </div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Calendar className="w-6 h-6" />
          </div>
        </div>

        {/* Used Days */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">الإجازات المستهلكة (المعتمدة)</span>
            <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
              {summary.used_days} <span className="text-xs font-medium text-slate-400">يوم</span>
            </div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        {/* Remaining Days */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">الرصيد المتبقي</span>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {summary.remaining_days} <span className="text-xs font-medium text-slate-400">يوم</span>
            </div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

      </div>

      {/* Main Tabs Navigation */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2">
        <button
          onClick={() => setActiveTab('my_leaves')}
          className={`pb-3 px-4 font-bold text-sm relative transition-colors ${
            activeTab === 'my_leaves' 
              ? 'text-blue-600 dark:text-blue-400' 
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
          }`}
        >
          <span>طلباتي وسجل الإجازات</span>
          {activeTab === 'my_leaves' && (
            <div className="absolute bottom-0 right-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t-full"></div>
          )}
        </button>

        {isAdmin && (
          <button
            onClick={() => setActiveTab('admin_review')}
            className={`pb-3 px-4 font-bold text-sm relative transition-colors flex items-center gap-2 ${
              activeTab === 'admin_review' 
                ? 'text-blue-600 dark:text-blue-400' 
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
            }`}
          >
            <span>مراجعة واعتماد طلبات الموظفين</span>
            {pendingCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-black animate-pulse">
                {pendingCount} معلق
              </span>
            )}
            {activeTab === 'admin_review' && (
              <div className="absolute bottom-0 right-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t-full"></div>
            )}
          </button>
        )}
      </div>

      {/* Tab 1: My Leaves */}
      {activeTab === 'my_leaves' && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-500 mb-2" />
              <div className="text-sm font-bold text-slate-600">جاري تحميل سجل إجازاتك...</div>
            </div>
          ) : myLeaves.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800 space-y-3">
              <Calendar className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">لا توجد طلبات إجازة سابقة</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                يمكنك الضغط على زر "طلب إجازة جديدة" أعلاه لتقديم طلب إجازة رسمي إلى الإدارة للمراجعة والاعتماد.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">نوع الإجازة</th>
                      <th className="py-3.5 px-4">الفترة</th>
                      <th className="py-3.5 px-4">عدد الأيام</th>
                      <th className="py-3.5 px-4">سبب الإجازة</th>
                      <th className="py-3.5 px-4">الحالة</th>
                      <th className="py-3.5 px-4">ملاحظات الإدارة</th>
                      <th className="py-3.5 px-4">تاريخ الطلب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {myLeaves.map(leave => (
                      <tr key={leave.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {leave.leave_type === 'annual' ? 'إجازة سنوية' :
                             leave.leave_type === 'casual' ? 'إجازة عارضة' :
                             leave.leave_type === 'sick' ? 'إجازة مرضية' : 
                             leave.leave_type === 'unpaid' ? 'بدون راتب' : 'أخرى'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold dir-ltr text-right">
                          {leave.start_date} <span className="text-slate-400">إلى</span> {leave.end_date}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-black text-blue-600 dark:text-blue-400">{leave.days_count}</span> يوم
                        </td>
                        <td className="py-3.5 px-4 max-w-xs truncate text-slate-600 dark:text-slate-400">
                          {leave.reason || '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {leave.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 font-bold text-[11px] border border-emerald-200 dark:border-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>معتمد ✓</span>
                            </span>
                          ) : leave.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-bold text-[11px] border border-rose-200 dark:border-rose-800">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>مرفوض ✕</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 font-bold text-[11px] border border-amber-200 dark:border-amber-800">
                              <Clock className="w-3.5 h-3.5" />
                              <span>بانتظار الاعتماد ⏳</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500">
                          {leave.admin_notes ? (
                            <span className="text-slate-800 dark:text-slate-200 font-medium">{leave.admin_notes}</span>
                          ) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-400 text-[11px]">
                          {leave.created_at ? leave.created_at.split('T')[0] : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Admin Review */}
      {isAdmin && activeTab === 'admin_review' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">تصفية الحالة:</span>
              <div className="flex gap-1.5">
                {[
                  { id: 'all', label: 'الكل' },
                  { id: 'pending', label: 'المعلقة فقط ⏳' },
                  { id: 'approved', label: 'المعتمدة ✓' },
                  { id: 'rejected', label: 'المرفوضة ✕' }
                ].map(f => (
                  <button
                    key={f.id}
                    onClick={() => setAdminStatusFilter(f.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      adminStatusFilter === f.id
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={loadAdminLeaves}
              className="inline-flex items-center gap-1.5 text-xs text-blue-600 font-bold hover:underline"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث القائمة</span>
            </button>
          </div>

          {adminLoading ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-500 mb-2" />
              <div className="text-sm font-bold text-slate-600">جاري تحميل طلبات الموظفين...</div>
            </div>
          ) : adminLeaves.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-2" />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">لا توجد طلبات إجازة بهذه التصفية</h3>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">الموظف</th>
                      <th className="py-3.5 px-4">نوع الإجازة</th>
                      <th className="py-3.5 px-4">الفترة</th>
                      <th className="py-3.5 px-4">الأيام</th>
                      <th className="py-3.5 px-4">السبب</th>
                      <th className="py-3.5 px-4">الحالة</th>
                      <th className="py-3.5 px-4 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {adminLeaves.map(leave => (
                      <tr key={leave.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{leave.employee_name || leave.user_username}</div>
                          <div className="text-[11px] text-slate-400">{leave.employee_job_title || leave.employee_code || 'موظف'}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {leave.leave_type === 'annual' ? 'إجازة سنوية' :
                             leave.leave_type === 'casual' ? 'إجازة عارضة' :
                             leave.leave_type === 'sick' ? 'إجازة مرضية' : 
                             leave.leave_type === 'unpaid' ? 'بدون راتب' : 'أخرى'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold dir-ltr text-right">
                          {leave.start_date} <span className="text-slate-400">إلى</span> {leave.end_date}
                        </td>
                        <td className="py-3.5 px-4 font-black text-blue-600 dark:text-blue-400">
                          {leave.days_count} يوم
                        </td>
                        <td className="py-3.5 px-4 max-w-xs truncate text-slate-600 dark:text-slate-400">
                          {leave.reason || '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {leave.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-600 font-bold text-[11px] border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>معتمد ✓</span>
                            </span>
                          ) : leave.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-600 font-bold text-[11px] border border-rose-200">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>مرفوض ✕</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-600 font-bold text-[11px] border border-amber-200 animate-pulse">
                              <Clock className="w-3.5 h-3.5" />
                              <span>معلق ⏳</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {leave.status === 'pending' ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => handleOpenActionModal(leave, 'approved')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shadow-sm flex items-center gap-1 transition-colors"
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                                <span>اعتماد</span>
                              </button>
                              <button
                                onClick={() => handleOpenActionModal(leave, 'rejected')}
                                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] shadow-sm flex items-center gap-1 transition-colors"
                              >
                                <X className="w-3 h-3 stroke-[3]" />
                                <span>رفض</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleOpenActionModal(leave, leave.status === 'approved' ? 'rejected' : 'approved')}
                              className="text-[11px] text-slate-400 hover:text-slate-600 underline"
                            >
                              تعديل القرار
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Leave Request Modal */}
      <Modal isOpen={isNewModalOpen} onClose={() => setIsNewModalOpen(false)} title="تقديم طلب إجازة جديد">
        <form onSubmit={handleSubmitRequest} className="space-y-4">
          
          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{formSuccess}</span>
            </div>
          )}

          <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-2xl p-3.5 text-xs text-blue-900 dark:text-blue-300 flex items-center justify-between">
            <span>رصيد إجازاتك السنوية المتبقي:</span>
            <span className="font-black text-sm">{summary.remaining_days} يوم</span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">نوع الإجازة</label>
            <select
              value={formData.leave_type}
              onChange={(e) => setFormData({ ...formData, leave_type: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value="annual">إجازة سنوية (تُخصم من رصيد الـ {summary.allowed_days} يوم)</option>
              <option value="casual">إجازة عارضة</option>
              <option value="sick">إجازة مرضية</option>
              <option value="unpaid">إجازة بدون راتب</option>
              <option value="other">أخرى</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">من تاريخ</label>
              <input
                type="date"
                value={formData.start_date}
                onChange={(e) => handleDateChange('start_date', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">إلى تاريخ</label>
              <input
                type="date"
                value={formData.end_date}
                onChange={(e) => handleDateChange('end_date', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">عدد أيام الإجازة المحسوبة</label>
            <input
              type="number"
              min="1"
              value={formData.days_count}
              onChange={(e) => setFormData({ ...formData, days_count: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 font-black text-sm text-blue-600 dark:text-blue-400"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">سبب أو تفاصيل الإجازة</label>
            <textarea
              rows={3}
              value={formData.reason}
              onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
              placeholder="اكتب سبب طلب الإجازة باختصار..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="pt-2 flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setIsNewModalOpen(false)}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md shadow-blue-600/30 transition-all flex items-center gap-2"
            >
              {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 stroke-[3]" />}
              <span>إرسال الطلب للمدير</span>
            </button>
          </div>

        </form>
      </Modal>

      {/* Admin Action (Approve / Reject) Modal */}
      <Modal isOpen={respondModalOpen} onClose={() => setRespondModalOpen(false)} title={actionType === 'approved' ? 'اعتماد طلب الإجازة' : 'رفض طلب الإجازة'}>
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {actionType === 'approved' ? (
              <span>
                هل أنت متأكد من <b>اعتماد</b> طلب إجازة الموظف <b>({selectedLeaveForAction?.employee_name})</b> لمدة <b>({selectedLeaveForAction?.days_count} يوم)</b>؟ 
                سيتم <b>إلغاء تنشيط حساب الموظف تلقائياً</b> في أيام الإجازة حتى لا يمكنه الدخول أو استخدام النظام.
              </span>
            ) : (
              <span>
                هل أنت متأكد من <b>رفض</b> طلب إجازة الموظف <b>({selectedLeaveForAction?.employee_name})</b>؟
              </span>
            )}
          </p>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظات الإدارة للموظف (اختياري)</label>
            <input
              type="text"
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="مثال: تمت الموافقة نتمنى لك إجازة سعيدة / عذراً لضغط العمل حالياً..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="pt-2 flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setRespondModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
            >
              تراجع
            </button>
            <button
              type="button"
              onClick={handleConfirmAction}
              disabled={responding}
              className={`px-6 py-2.5 rounded-xl font-black text-xs text-white shadow-md transition-all flex items-center gap-2 ${
                actionType === 'approved'
                  ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30'
                  : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30'
              }`}
            >
              {responding ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 stroke-[3]" />}
              <span>{actionType === 'approved' ? 'تأكيد الاعتماد والقفل' : 'تأكيد الرفض'}</span>
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
