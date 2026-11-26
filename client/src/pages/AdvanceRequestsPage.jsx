import React, { useState, useEffect, useMemo } from 'react';
import { 
  Coins, Wallet, HandCoins, CheckCircle2, XCircle, Clock, 
  AlertCircle, Plus, RefreshCw, CheckCheck, Send, Filter,
  Search, ShieldCheck, ArrowRight, User, Calendar, CreditCard,
  Building2, Smartphone, Check, X, ChevronDown, Layers
} from 'lucide-react';
import { api, socket } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function AdvanceRequestsPage() {
  const { user, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState(isAdmin ? 'all' : 'my'); // 'my' | 'all'
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState(null);

  // New Request Form State
  const [formData, setFormData] = useState({
    requested_amount: '',
    reason: '',
    preferred_payment_method: 'cash'
  });

  // Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Admin Decision Modal
  const [decisionModal, setDecisionModal] = useState({
    isOpen: false,
    request: null,
    action: 'approve', // 'approve' | 'modify' | 'reject'
    approvedAmount: '',
    paymentMethod: 'cash',
    adminNotes: '',
    submitting: false,
    error: ''
  });

  // Load Requests
  const loadRequests = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);

      let res;
      if (isAdmin && activeTab === 'all') {
        res = await api.getAllAdvanceRequests();
      } else {
        res = await api.getMyAdvanceRequests();
      }

      if (res && res.success) {
        setRequests(res.requests || []);
      }
    } catch (err) {
      console.error('Error loading advance requests:', err);
      setError('فشل في جلب طلبات السلف: ' + (err.message || 'خطأ غير معروف'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [activeTab]);

  // Real-time Socket Subscriptions
  useEffect(() => {
    const handleUpdate = () => {
      loadRequests(true);
    };

    socket.on('new_advance_request', handleUpdate);
    socket.on('advance-requests-updated', handleUpdate);
    socket.on('employee-advances-updated', handleUpdate);

    return () => {
      socket.off('new_advance_request', handleUpdate);
      socket.off('advance-requests-updated', handleUpdate);
      socket.off('employee-advances-updated', handleUpdate);
    };
  }, [activeTab]);

  // Submit Advance Request
  const handleSubmit = async (e) => {
    e.preventDefault();
    const amt = parseFloat(formData.requested_amount);
    if (isNaN(amt) || amt <= 0) {
      setError('يرجى إدخال مبلغ صحيح للسلفة');
      return;
    }
    if (!formData.reason.trim()) {
      setError('يرجى كتابة سبب طلب السلفة لتوضيحه للإدارة');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await api.submitAdvanceRequest({
        requested_amount: amt,
        reason: formData.reason.trim(),
        preferred_payment_method: formData.preferred_payment_method
      });

      if (res && res.success) {
        setFeedback('تم إرسال طلب السلفة بنجاح! بانتظار موافقة المدير العام');
        setTimeout(() => setFeedback(null), 5000);
        setFormData({
          requested_amount: '',
          reason: '',
          preferred_payment_method: 'cash'
        });
        loadRequests(true);
      }
    } catch (err) {
      console.error('Error submitting advance request:', err);
      setError(err.message || 'فشل في إرسال طلب السلفة');
    } finally {
      setSubmitting(false);
    }
  };

  // Open Decision Modal for Admin
  const openDecision = (req, action) => {
    setDecisionModal({
      isOpen: true,
      request: req,
      action,
      approvedAmount: String(req.requested_amount || ''),
      paymentMethod: req.preferred_payment_method || 'cash',
      adminNotes: '',
      submitting: false,
      error: ''
    });
  };

  // Submit Decision
  const handleDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, action, approvedAmount, paymentMethod, adminNotes } = decisionModal;
    if (!request) return;

    if (action === 'reject' && !adminNotes.trim()) {
      setDecisionModal(prev => ({ ...prev, error: 'يرجى كتابة سبب رفض السلفة لتوضيحه للموظف' }));
      return;
    }

    const numAmount = parseFloat(approvedAmount);
    if (action !== 'reject' && (isNaN(numAmount) || numAmount <= 0)) {
      setDecisionModal(prev => ({ ...prev, error: 'يرجى إدخال مبلغ صحيح ومعتمد' }));
      return;
    }

    try {
      setDecisionModal(prev => ({ ...prev, submitting: true, error: '' }));
      const res = await api.respondAdvanceRequest(request.id, {
        action,
        approved_amount: action === 'reject' ? 0 : numAmount,
        payment_method: paymentMethod,
        admin_notes: adminNotes.trim()
      });

      if (res && res.success) {
        setFeedback(`تم ${action === 'reject' ? 'رفض' : 'اعتماد'} طلب السلفة بنجاح`);
        setTimeout(() => setFeedback(null), 4000);
        setDecisionModal(prev => ({ ...prev, isOpen: false }));
        loadRequests(true);
      }
    } catch (err) {
      console.error('Error responding to advance request:', err);
      setDecisionModal(prev => ({ ...prev, error: err.message || 'فشل في معالجة طلب السلفة' }));
    } finally {
      setDecisionModal(prev => ({ ...prev, submitting: false }));
    }
  };

  // Payment Method Helpers
  const renderPaymentMethodBadge = (method) => {
    const m = (method || 'cash').toLowerCase();
    switch (m) {
      case 'cash':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-300">
            <Coins className="w-3.5 h-3.5 text-emerald-600" />
            <span>كاش من الدرج</span>
          </span>
        );
      case 'safe':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-blue-50 text-blue-800 border border-blue-300">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            <span>الخزنة الرئيسية</span>
          </span>
        );
      case 'vodafone_cash':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-rose-50 text-rose-800 border border-rose-300">
            <Smartphone className="w-3.5 h-3.5 text-rose-600" />
            <span>فودافون كاش / محفظة</span>
          </span>
        );
      case 'instapay':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-purple-50 text-purple-800 border border-purple-300">
            <CreditCard className="w-3.5 h-3.5 text-purple-600" />
            <span>إنستاباي (InstaPay)</span>
          </span>
        );
      case 'bank':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-indigo-50 text-indigo-800 border border-indigo-300">
            <Building2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>تحويل بنكي</span>
          </span>
        );
      default:
        return <span className="text-xs text-slate-600 font-bold">{method}</span>;
    }
  };

  // Status Badge Helper
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-amber-500/10 text-amber-600 border border-amber-300/80 animate-pulse">
            <Clock className="w-3.5 h-3.5" />
            <span>بانتظار قرار المدير</span>
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>معتمدة ومصروفة</span>
          </span>
        );
      case 'modified':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-300">
            <CheckCheck className="w-3.5 h-3.5 text-indigo-600" />
            <span>عُدلت واعتُمدت</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-rose-50 text-rose-700 border border-rose-300">
            <XCircle className="w-3.5 h-3.5 text-rose-600" />
            <span>مرفوضة من الإدارة</span>
          </span>
        );
      default:
        return <span className="text-xs text-slate-500">{status}</span>;
    }
  };

  // Metrics
  const stats = useMemo(() => {
    let totalRequested = 0;
    let totalApproved = 0;
    let pendingCount = 0;
    let approvedCount = 0;

    requests.forEach(r => {
      totalRequested += Number(r.requested_amount) || 0;
      if (r.status === 'approved' || r.status === 'modified') {
        totalApproved += Number(r.approved_amount) || 0;
        approvedCount++;
      } else if (r.status === 'pending') {
        pendingCount++;
      }
    });

    return { totalRequested, totalApproved, pendingCount, approvedCount, totalCount: requests.length };
  }, [requests]);

  // Filtered List
  const filteredRequests = useMemo(() => {
    return requests.filter(r => {
      const matchStatus = statusFilter === 'all' || r.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchSearch = !q || 
        (r.user_name && r.user_name.toLowerCase().includes(q)) ||
        (r.reason && r.reason.toLowerCase().includes(q)) ||
        String(r.id).includes(q);
      return matchStatus && matchSearch;
    });
  }, [requests, statusFilter, search]);

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 bg-teal-50 text-teal-600 rounded-2xl border border-teal-100">
            <HandCoins className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2">
              <span>نظام طلبات السلف المالية ومتابعتها</span>
              <span className="text-xs px-2.5 py-0.5 bg-teal-50 text-teal-700 border border-teal-200 rounded-lg font-black">
                {activeTab === 'all' ? 'لوحة الإدارة' : 'حسابي'}
              </span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              تقديم طلب سلفة مالية واعتماد طرق الصرف من عهدة الدرج أو الخزنة الرئيسية والمحافظ فورياً
            </p>
          </div>
        </div>

        {/* Tab & Refresh Controls */}
        <div className="flex items-center gap-2">
          {isAdmin && (
            <div className="bg-slate-100 p-1 rounded-2xl flex items-center gap-1 text-xs font-bold">
              <button
                onClick={() => setActiveTab('my')}
                className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                  activeTab === 'my' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                طلباتي
              </button>
              <button
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                  activeTab === 'all' ? 'bg-white text-teal-700 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                كافة طلبات الموظفين
              </button>
            </div>
          )}

          <button
            onClick={() => loadRequests(true)}
            disabled={refreshing}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback & Error Alerts */}
      {feedback && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-3 text-emerald-800 text-xs font-bold animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3 text-rose-800 text-xs font-bold animate-in fade-in">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500">إجمالي السلف المعتمدة</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {stats.totalApproved.toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="text-[11px] text-emerald-600 mt-2 font-bold">
            {stats.approvedCount} سلفة مصروفة بنجاح
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500">طلبات قيد المراجعة</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-600 tracking-tight">
            {stats.pendingCount} <span className="text-xs font-normal text-slate-500">طلب</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-2">
            بانتظار بت واعتماد المدير العام
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500">إجمالي المبالغ المطلوبة</span>
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {stats.totalRequested.toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-2">
            إجمالي كافة السلف المطلوبة
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500">إجمالي عدد الطلبات</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-indigo-600 tracking-tight">
            {stats.totalCount} <span className="text-xs font-normal text-slate-500">طلب</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-2">
            سجل الحركات المسجلة
          </div>
        </div>
      </div>

      {/* Request Submission Form (Shown for all users) */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
          <Plus className="w-5 h-5 text-teal-600" />
          <h2 className="text-sm font-black text-slate-800">تقديم طلب سلفة مالية جديدة</h2>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              مبلغ السلفة المطلوب (ج.م) *
            </label>
            <div className="relative">
              <input
                type="number"
                step="any"
                min="1"
                value={formData.requested_amount}
                onChange={(e) => setFormData(prev => ({ ...prev, requested_amount: e.target.value }))}
                placeholder="مثال: 500"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 outline-none focus:border-teal-500"
                required
              />
              <span className="absolute left-3 top-3 text-xs text-slate-400 font-bold">ج.م</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              طريقة الصرف المفضلة *
            </label>
            <select
              value={formData.preferred_payment_method}
              onChange={(e) => setFormData(prev => ({ ...prev, preferred_payment_method: e.target.value }))}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-teal-500 cursor-pointer"
            >
              <option value="cash">كاش من عهدة الدرج</option>
              <option value="safe">الخزنة الرئيسية</option>
              <option value="vodafone_cash">فودافون كاش / محفظة إلكترونية</option>
              <option value="instapay">تحويل إنستاباي (InstaPay)</option>
              <option value="bank">تحويل بنكي</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              سبب طلب السلفة وملاحظاتك *
            </label>
            <input
              type="text"
              value={formData.reason}
              onChange={(e) => setFormData(prev => ({ ...prev, reason: e.target.value }))}
              placeholder="اكتب سبب طلب السلفة لتوضيحه للإدارة..."
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:border-teal-500"
              required
            />
          </div>

          <div className="md:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-2 cursor-pointer transition-all"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>جاري الإرسال للمدير...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>إرسال طلب السلفة للاعتماد</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Requests History List */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        
        {/* Table Toolbar */}
        <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="font-black text-slate-800 text-sm">
              {activeTab === 'all' ? 'كافة طلبات السلف المقدمة' : 'سجل طلبات السلف الخاصة بي'} ({filteredRequests.length})
            </div>

            {/* Status Filter Badges */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                الكل
              </button>
              <button
                onClick={() => setStatusFilter('pending')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  statusFilter === 'pending' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-500'
                }`}
              >
                قيد الانتظار
              </button>
              <button
                onClick={() => setStatusFilter('approved')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  statusFilter === 'approved' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-500'
                }`}
              >
                معتمدة
              </button>
              <button
                onClick={() => setStatusFilter('rejected')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  statusFilter === 'rejected' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-500'
                }`}
              >
                مرفوضة
              </button>
            </div>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute right-3 top-3 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو السبب..."
              className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-teal-500"
            />
          </div>
        </div>

        {/* Requests Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold">
                <th className="p-3.5">#</th>
                {isAdmin && activeTab === 'all' && <th className="p-3.5">الموظف / صاحب الطلب</th>}
                <th className="p-3.5">المبلغ المطلوب</th>
                <th className="p-3.5">المبلغ المعتمد</th>
                <th className="p-3.5">طريقة الصرف</th>
                <th className="p-3.5">السبب / المبرر</th>
                <th className="p-3.5">حالة الطلب</th>
                <th className="p-3.5">تاريخ الإرسال</th>
                <th className="p-3.5">توجيهات المدير</th>
                {isAdmin && <th className="p-3.5 text-center">الإجراءات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 10 : 8} className="p-8 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-teal-600" />
                    <span>جاري تحميل طلبات السلف...</span>
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 10 : 8} className="p-8 text-center text-slate-400">
                    <HandCoins className="w-10 h-10 mx-auto mb-2 opacity-30 text-slate-400" />
                    <span>لا توجد طلبات سلف مسجلة حالياً</span>
                  </td>
                </tr>
              ) : (
                filteredRequests.map(req => (
                  <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3.5 font-mono text-slate-400">#{req.id}</td>
                    
                    {isAdmin && activeTab === 'all' && (
                      <td className="p-3.5 font-bold text-slate-800">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span>{req.employee_real_name || req.user_name || 'موظف'}</span>
                        </div>
                      </td>
                    )}

                    <td className="p-3.5 font-black text-slate-900">
                      {(req.requested_amount || 0).toLocaleString()} <span className="text-[10px] text-slate-400">ج.م</span>
                    </td>

                    <td className="p-3.5 font-black">
                      {req.approved_amount != null && req.status !== 'rejected' ? (
                        <span className="text-emerald-700">
                          {Number(req.approved_amount).toLocaleString()} ج.م
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal">-</span>
                      )}
                    </td>

                    <td className="p-3.5">
                      {renderPaymentMethodBadge(req.payment_method || req.preferred_payment_method)}
                    </td>

                    <td className="p-3.5 text-slate-600 max-w-xs truncate" title={req.reason}>
                      {req.reason || 'سلفة بدون سبب مدخل'}
                    </td>

                    <td className="p-3.5">
                      {renderStatusBadge(req.status)}
                    </td>

                    <td className="p-3.5 text-slate-500 font-mono text-[11px]">
                      {req.created_at ? new Date(req.created_at).toLocaleDateString('ar-EG') : '-'}
                    </td>

                    <td className="p-3.5 text-slate-600 max-w-xs truncate" title={req.admin_notes}>
                      {req.admin_notes || '-'}
                    </td>

                    {isAdmin && (
                      <td className="p-3.5 text-center">
                        {req.status === 'pending' ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => openDecision(req, 'approve')}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer transition shadow-2xs"
                              title="اعتماد وصرف"
                            >
                              <Check className="w-3 h-3" />
                              <span>اعتماد</span>
                            </button>

                            <button
                              onClick={() => openDecision(req, 'modify')}
                              className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold cursor-pointer transition"
                              title="تعديل المبلغ والاعتماد"
                            >
                              <span>تعديل</span>
                            </button>

                            <button
                              onClick={() => openDecision(req, 'reject')}
                              className="p-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg cursor-pointer transition"
                              title="رفض الطلب"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-medium">مكتمل</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Decision Modal */}
      {decisionModal.isOpen && decisionModal.request && (
        <Modal
          isOpen={decisionModal.isOpen}
          onClose={() => setDecisionModal(prev => ({ ...prev, isOpen: false }))}
          title={
            decisionModal.action === 'approve'
              ? `اعتماد وصرف سلفة مالية #${decisionModal.request.id}`
              : decisionModal.action === 'modify'
                ? `تعديل واعتماد سلفة مالية #${decisionModal.request.id}`
                : `رفض طلب السلفة #${decisionModal.request.id}`
          }
        >
          <form onSubmit={handleDecisionSubmit} className="space-y-4 text-xs">
            
            {/* Request Summary */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">صاحب السلفة:</span>
                <span className="font-bold text-slate-800">{decisionModal.request.user_name || 'موظف'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">المبلغ المطلوب:</span>
                <span className="font-black text-slate-900">{decisionModal.request.requested_amount} ج.م</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">طريقة الصرف المفضلة من الموظف:</span>
                <div>{renderPaymentMethodBadge(decisionModal.request.preferred_payment_method)}</div>
              </div>
              {decisionModal.request.reason && (
                <div className="pt-2 border-t border-slate-200 text-slate-600">
                  <strong>السبب:</strong> {decisionModal.request.reason}
                </div>
              )}
            </div>

            {decisionModal.error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{decisionModal.error}</span>
              </div>
            )}

            {/* Approved Amount Input */}
            {decisionModal.action !== 'reject' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {decisionModal.action === 'modify' ? 'المبلغ المعتمد بعد التعديل (ج.م) *' : 'المبلغ المعتمد للصرف (ج.م) *'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={decisionModal.approvedAmount}
                  onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedAmount: e.target.value }))}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl font-black text-slate-900 outline-none focus:border-teal-500"
                  required
                />
              </div>
            )}

            {/* Payment Method Selector (REQUIRED FOR APPROVE/MODIFY) */}
            {decisionModal.action !== 'reject' && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-1.5">
                <label className="block text-xs font-black text-amber-950 flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-amber-600" />
                  <span>تحديد طريقة صرف السلفة (خصماً من الرصيد المالي):</span>
                </label>
                <select
                  value={decisionModal.paymentMethod}
                  onChange={(e) => setDecisionModal(prev => ({ ...prev, paymentMethod: e.target.value }))}
                  className="w-full p-2.5 bg-white border border-amber-300 rounded-xl font-black text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                  required
                >
                  <option value="cash">كاش من عهدة الدرج اليومية</option>
                  <option value="safe">الخزنة الرئيسية (خصم مباشر من رصيد الخزنة)</option>
                  <option value="vodafone_cash">فودافون كاش ومحافظ إلكترونية</option>
                  <option value="instapay">تحويل إنستاباي (InstaPay)</option>
                  <option value="bank">تحويل بنكي</option>
                </select>
                <div className="text-[10px] text-amber-800 font-medium">
                  * سيتم تسجيل السلفة كحركة خارجة في دفتر اليومية وخصمها من الرصيد المحدد تلقائياً.
                </div>
              </div>
            )}

            {/* Admin Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {decisionModal.action === 'reject' ? 'سبب الرفض (إلزامي للموظف) *' : 'ملاحظات وتوجيهات المدير (اختياري)'}
              </label>
              <textarea
                rows="2"
                value={decisionModal.adminNotes}
                onChange={(e) => setDecisionModal(prev => ({ ...prev, adminNotes: e.target.value }))}
                placeholder={decisionModal.action === 'reject' ? 'اكتب سبب رفض السلفة بوضوح...' : 'أي ملاحظات للموظف أو الإدارة...'}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:border-teal-500"
                required={decisionModal.action === 'reject'}
              />
            </div>

            {/* Buttons */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDecisionModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={decisionModal.submitting}
                className={`px-5 py-2 text-white rounded-xl font-black shadow-md flex items-center gap-1.5 cursor-pointer ${
                  decisionModal.action === 'approve'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : decisionModal.action === 'modify'
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {decisionModal.submitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري المعالجة...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {decisionModal.action === 'approve'
                        ? 'تأكيد وصرف السلفة'
                        : decisionModal.action === 'modify'
                          ? 'اعتماد التعديل والصرف'
                          : 'تأكيد الرفض'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

    </div>
  );
}
