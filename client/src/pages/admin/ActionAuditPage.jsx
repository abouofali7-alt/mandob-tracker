import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShieldCheck, ShieldAlert, CheckCircle2, XCircle, AlertCircle, 
  Clock, Search, Filter, RefreshCw, Eye, Edit3, Trash2, Plus, 
  Sparkles, FileText, User, Calendar, ArrowRight, Check, X,
  Sliders, MessageSquare, AlertTriangle, Layers, Lock, ChevronDown, CheckCheck,
  DollarSign, Fuel, CalendarDays, Landmark, Inbox, CheckSquare, Send,
  Coins, Wallet
} from 'lucide-react';
import { api, socket } from '../../services/api';
import Modal from '../../components/Modal';

export default function ActionAuditPage() {
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    modified: 0,
    rejected: 0,
    add_count: 0,
    edit_count: 0,
    delete_count: 0,
    discount_count: 0,
    expense_count: 0,
    leave_count: 0,
    overtime_count: 0,
    transfer_count: 0,
    reserved_stock_count: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'modified' | 'rejected'
  const [actionTypeFilter, setActionTypeFilter] = useState('all'); 
  // 'all' | 'discount' | 'rep_expense' | 'leave' | 'overtime' | 'cash_transfer' | 'add' | 'edit' | 'delete' | 'sell_reserved_stock'
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Decision Modal State
  const [decisionModal, setDecisionModal] = useState({
    isOpen: false,
    request: null,
    action: 'approve', // 'approve' | 'reject' | 'modify'
    adminNotes: '',
    modifications: '',
    approvedAmount: '',
    approvedHours: '2',
    paymentMethod: 'cash',
    submitting: false,
    error: ''
  });

  // Details Modal State
  const [detailsModal, setDetailsModal] = useState({
    isOpen: false,
    request: null
  });

  // Load audit requests from API
  const loadRequests = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);

      const params = {};
      if (statusFilter !== 'all') params.status = statusFilter;
      if (actionTypeFilter !== 'all') params.action_type = actionTypeFilter;
      if (search.trim()) params.search = search.trim();
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const res = await api.getActionAuditLogs(params);
      if (res.success) {
        setRequests(res.requests || []);
        if (res.stats) setStats(res.stats);
      }
    } catch (err) {
      console.error('Error loading action audit logs:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [statusFilter, actionTypeFilter, startDate, endDate]);

  // Handle Search on Enter or debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      loadRequests();
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Live WebSocket Listeners for Instant Updates across ALL request types
  useEffect(() => {
    function handleNewRequest() {
      loadRequests(true);
    }

    function handleRequestUpdated(payload) {
      setRequests(prev => prev.map(r => r.id === payload.id ? { ...r, ...payload } : r));
      loadRequests(true);
    }

    socket.on('manager-action-request', handleNewRequest);
    socket.on('action-request-new', handleNewRequest);
    socket.on('action-request-updated', handleRequestUpdated);
    socket.on('manager-action-request-resolved', handleRequestUpdated);
    socket.on('new-discount-request', handleNewRequest);
    socket.on('new_rep_expense_request', handleNewRequest);
    socket.on('leave_request_submitted', handleNewRequest);
    socket.on('overtime_request_submitted', handleNewRequest);
    socket.on('safe-transfers-updated', handleNewRequest);

    return () => {
      socket.off('manager-action-request', handleNewRequest);
      socket.off('action-request-new', handleNewRequest);
      socket.off('action-request-updated', handleRequestUpdated);
      socket.off('manager-action-request-resolved', handleRequestUpdated);
      socket.off('new-discount-request', handleNewRequest);
      socket.off('new_rep_expense_request', handleNewRequest);
      socket.off('leave_request_submitted', handleNewRequest);
      socket.off('overtime_request_submitted', handleNewRequest);
      socket.off('safe-transfers-updated', handleNewRequest);
    };
  }, []);

  // Open Decision Modal with prefilled defaults based on request type
  const openDecision = (request, action) => {
    let defaultAmount = '';
    let defaultHours = '2';
    let defaultMethod = 'cash';

    try {
      if (request.old_values) {
        const ov = typeof request.old_values === 'string' ? JSON.parse(request.old_values) : request.old_values;
        if (ov.preferred_payment_method) defaultMethod = ov.preferred_payment_method;
      }
      if (request.new_values) {
        const nv = typeof request.new_values === 'string' ? JSON.parse(request.new_values) : request.new_values;
        if (nv.requested_discount) defaultAmount = String(nv.requested_discount);
        else if (nv.requested_amount) defaultAmount = String(nv.requested_amount);
        else if (nv.amount) defaultAmount = String(nv.amount);
        else if (nv.approved_hours) defaultHours = String(nv.approved_hours);
      }
      if (request.modifications) {
        const mv = typeof request.modifications === 'string' ? JSON.parse(request.modifications) : request.modifications;
        if (mv.payment_method) defaultMethod = mv.payment_method;
        if (mv.approved_amount) defaultAmount = String(mv.approved_amount);
      }
    } catch (e) {}

    setDecisionModal({
      isOpen: true,
      request,
      action,
      adminNotes: '',
      modifications: action === 'modify' ? (request.modifications || '') : '',
      approvedAmount: defaultAmount,
      approvedHours: defaultHours,
      paymentMethod: defaultMethod,
      submitting: false,
      error: ''
    });
  };

  // Submit Manager Decision (Approve / Reject / Modify)
  const handleSubmitDecision = async (e) => {
    e.preventDefault();
    if (!decisionModal.request) return;

    if (decisionModal.action === 'reject' && !decisionModal.adminNotes.trim()) {
      setDecisionModal(prev => ({ ...prev, error: 'يرجى كتابة سبب رفض الطلب لتوضيحه للمستخدم' }));
      return;
    }

    let payloadModifications = decisionModal.modifications.trim();
    const type = decisionModal.request.action_type;

    // Prepare structured modifications for specialized request types
    if (decisionModal.action === 'modify') {
      if (type === 'discount') {
        const val = parseFloat(decisionModal.approvedAmount);
        if (isNaN(val) || val < 0) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى إدخال قيمة صحيحة للخصم المعتمد' }));
          return;
        }
        payloadModifications = JSON.stringify({ approved_discount: val, approved_value: val });
      } else if (type === 'rep_expense') {
        const val = parseFloat(decisionModal.approvedAmount);
        if (isNaN(val) || val <= 0) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى إدخال مبلغ صحيح للمصروف المعتمد' }));
          return;
        }
        payloadModifications = JSON.stringify({ approved_amount: val, payment_method: decisionModal.paymentMethod });
      } else if (type === 'employee_advance') {
        const val = parseFloat(decisionModal.approvedAmount);
        if (isNaN(val) || val <= 0) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى إدخال مبلغ صحيح للسلفة المعتمدة' }));
          return;
        }
        payloadModifications = JSON.stringify({ approved_amount: val, payment_method: decisionModal.paymentMethod });
      } else if (type === 'overtime') {
        const hrs = parseFloat(decisionModal.approvedHours);
        if (isNaN(hrs) || hrs <= 0) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى تحديد عدد الساعات الإضافية المعتمدة' }));
          return;
        }
        payloadModifications = JSON.stringify({ approved_hours: hrs });
      } else if (type === 'cash_transfer') {
        const val = parseFloat(decisionModal.approvedAmount);
        if (isNaN(val) || val <= 0) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى إدخال مبلغ صحيح للتحويل المعتمد' }));
          return;
        }
        payloadModifications = JSON.stringify({ approved_amount: val, amount: val });
      } else {
        if (!payloadModifications) {
          setDecisionModal(prev => ({ ...prev, error: 'يرجى كتابة تفاصيل التعديل المطلوب الذي تم اعتماده' }));
          return;
        }
      }
    } else if (decisionModal.action === 'approve') {
      if (type === 'rep_expense' || type === 'employee_advance') {
        payloadModifications = JSON.stringify({ payment_method: decisionModal.paymentMethod });
      }
    }

    try {
      setDecisionModal(prev => ({ ...prev, submitting: true, error: '' }));
      const res = await api.respondActionRequest(decisionModal.request.id, {
        action: decisionModal.action,
        admin_notes: decisionModal.adminNotes.trim(),
        modifications: payloadModifications
      });

      if (res.success) {
        setDecisionModal({ isOpen: false, request: null, action: 'approve', adminNotes: '', modifications: '', approvedAmount: '', approvedHours: '2', submitting: false, error: '' });
        loadRequests(true);
      } else {
        setDecisionModal(prev => ({ ...prev, error: res.message || 'فشل في حفظ القرار', submitting: false }));
      }
    } catch (err) {
      setDecisionModal(prev => ({ ...prev, error: err.message || 'خطأ في الاتصال بالسيرفر', submitting: false }));
    }
  };

  // Helper to render action badge across ALL request types
  const renderActionBadge = (type) => {
    switch (type) {
      case 'discount':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-purple-50 text-purple-700 border border-purple-200">
            <DollarSign className="w-3.5 h-3.5" />
            <span>طلب خصم</span>
          </span>
        );
      case 'rep_expense':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-amber-50 text-amber-800 border border-amber-300">
            <Fuel className="w-3.5 h-3.5 text-amber-600" />
            <span>مصروف انتقال / وقود</span>
          </span>
        );
      case 'employee_advance':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-teal-50 text-teal-800 border border-teal-300">
            <Coins className="w-3.5 h-3.5 text-teal-600" />
            <span>طلب سلفة مالية</span>
          </span>
        );
      case 'leave':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-sky-50 text-sky-700 border border-sky-200">
            <CalendarDays className="w-3.5 h-3.5" />
            <span>طلب إجازة</span>
          </span>
        );
      case 'overtime':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Clock className="w-3.5 h-3.5" />
            <span>طلب وقت إضافي</span>
          </span>
        );
      case 'cash_transfer':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-emerald-50 text-emerald-800 border border-emerald-300">
            <Landmark className="w-3.5 h-3.5 text-emerald-600" />
            <span>تحويل خزنة / درج</span>
          </span>
        );
      case 'add':
      case 'create':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-teal-50 text-teal-700 border border-teal-200">
            <Plus className="w-3.5 h-3.5" />
            <span>حركة إضافة</span>
          </span>
        );
      case 'edit':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-blue-50 text-blue-700 border border-blue-200">
            <Edit3 className="w-3.5 h-3.5" />
            <span>حركة تعديل</span>
          </span>
        );
      case 'delete':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-rose-50 text-rose-700 border border-rose-200">
            <Trash2 className="w-3.5 h-3.5" />
            <span>حركة حذف</span>
          </span>
        );
      case 'sell_reserved_stock':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-orange-50 text-orange-800 border border-orange-300">
            <AlertTriangle className="w-3.5 h-3.5 text-orange-600" />
            <span>بيع مخزون محجوز</span>
          </span>
        );
      case 'clock_out':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black bg-indigo-50 text-indigo-800 border border-indigo-300">
            <Clock className="w-3.5 h-3.5 text-indigo-600" />
            <span>إذن تسجيل انصراف</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
            {type}
          </span>
        );
    }
  };

  // Helper to render status badge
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
            <span>تمت الموافقة بالكامل</span>
          </span>
        );
      case 'modified':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-300">
            <CheckCheck className="w-3.5 h-3.5 text-indigo-600" />
            <span>عدل على الطلب ووافق</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-rose-50 text-rose-700 border border-rose-300">
            <XCircle className="w-3.5 h-3.5 text-rose-600" />
            <span>تم الرفض من المدير</span>
          </span>
        );
      default:
        return <span className="text-xs text-slate-500">{status}</span>;
    }
  };

  // Category filter tabs list
  const categoryFilters = [
    { id: 'all', label: 'جميع الطلبات', count: stats.total, icon: Layers },
    { id: 'discount', label: 'طلبات الخصم', count: stats.discount_count || 0, icon: DollarSign, color: 'text-purple-600' },
    { id: 'rep_expense', label: 'مصروفات المناديب والوقود', count: stats.expense_count || 0, icon: Fuel, color: 'text-amber-600' },
    { id: 'employee_advance', label: 'طلبات السلف المالية', count: stats.advance_count || 0, icon: Coins, color: 'text-teal-600' },
    { id: 'leave', label: 'طلبات الإجازات', count: stats.leave_count || 0, icon: CalendarDays, color: 'text-sky-600' },
    { id: 'overtime', label: 'ساعات إضافية', count: stats.overtime_count || 0, icon: Clock, color: 'text-indigo-600' },
    { id: 'cash_transfer', label: 'تحويلات الخزنة والدرج', count: stats.transfer_count || 0, icon: Landmark, color: 'text-emerald-600' },
    { id: 'add', label: 'حركات الإضافة', count: stats.add_count || 0, icon: Plus, color: 'text-teal-600' },
    { id: 'edit', label: 'حركات التعديل', count: stats.edit_count || 0, icon: Edit3, color: 'text-blue-600' },
    { id: 'delete', label: 'حركات الحذف', count: stats.delete_count || 0, icon: Trash2, color: 'text-rose-600' },
    { id: 'sell_reserved_stock', label: 'بيع مخزون محجوز', count: stats.reserved_stock_count || 0, icon: AlertTriangle, color: 'text-orange-600' },
    { id: 'clock_out', label: 'إذن انصراف', count: stats.clock_out_count || 0, icon: Clock, color: 'text-indigo-600' },
  ];

  return (
    <div className="space-y-6">

      {/* Hero Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2">
                <span>مركز طلبات المستخدمين والرقابة الإدارية</span>
                <span className="text-xs px-2.5 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-black">
                  خاص بالمدير فقط
                </span>
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                سجل موحد شامل يستقبل ويسجل كافة طلبات المستخدمين (خصومات، مصروفات، إجازات، عمل إضافي، تحويلات الخزنة، وحركات الإضافة والتعديل والحذف)
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadRequests(true)}
            disabled={refreshing}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>تحديث السجل</span>
          </button>
        </div>
      </div>

      {/* Status KPI Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        
        {/* Total */}
        <div 
          onClick={() => setStatusFilter('all')}
          className={`p-4 bg-white border rounded-2xl shadow-xs cursor-pointer transition-all ${
            statusFilter === 'all' ? 'border-slate-800 ring-2 ring-slate-800/10' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-1">
            <span>إجمالي الطلبات</span>
            <Layers className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-800">{stats.total}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono">
            كافة طلبات وحركات النظام
          </div>
        </div>

        {/* Pending */}
        <div 
          onClick={() => setStatusFilter('pending')}
          className={`p-4 bg-white border rounded-2xl shadow-xs cursor-pointer transition-all ${
            statusFilter === 'pending' ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-slate-200/80 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-amber-600 font-bold mb-1">
            <span>بانتظار قرار المدير</span>
            <Clock className={`w-4 h-4 ${stats.pending > 0 ? 'animate-pulse text-amber-500' : 'text-slate-400'}`} />
          </div>
          <div className="text-2xl font-black text-amber-600">{stats.pending}</div>
          <div className="text-[11px] text-amber-700/80 mt-1 font-bold">
            {stats.pending > 0 ? '⚠️ تتطلب اتخاذ قرارك الآن' : 'لا توجد طلبات معلقة'}
          </div>
        </div>

        {/* Approved */}
        <div 
          onClick={() => setStatusFilter('approved')}
          className={`p-4 bg-white border rounded-2xl shadow-xs cursor-pointer transition-all ${
            statusFilter === 'approved' ? 'border-emerald-600 ring-2 ring-emerald-600/20' : 'border-slate-200/80 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-emerald-700 font-bold mb-1">
            <span>تمت الموافقة</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">{stats.approved}</div>
          <div className="text-[11px] text-emerald-600 mt-1">موافقة تامة معتمدة</div>
        </div>

        {/* Modified & Approved */}
        <div 
          onClick={() => setStatusFilter('modified')}
          className={`p-4 bg-white border rounded-2xl shadow-xs cursor-pointer transition-all ${
            statusFilter === 'modified' ? 'border-indigo-600 ring-2 ring-indigo-600/20' : 'border-slate-200/80 hover:border-indigo-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-indigo-700 font-bold mb-1">
            <span>عدل ووافق</span>
            <CheckCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-700">{stats.modified}</div>
          <div className="text-[11px] text-indigo-600 mt-1">اعتماد بعد تعديل الإدارة</div>
        </div>

        {/* Rejected */}
        <div 
          onClick={() => setStatusFilter('rejected')}
          className={`p-4 bg-white border rounded-2xl shadow-xs cursor-pointer transition-all ${
            statusFilter === 'rejected' ? 'border-rose-600 ring-2 ring-rose-600/20' : 'border-slate-200/80 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-rose-700 font-bold mb-1">
            <span>تم الرفض</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-700">{stats.rejected}</div>
          <div className="text-[11px] text-rose-600 mt-1">مرفوضة مع بيان الأسباب</div>
        </div>

      </div>

      {/* Category Pills Bar (Filter by Request Type) */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-2 overflow-x-auto no-scrollbar">
        {categoryFilters.map(cat => {
          const Icon = cat.icon;
          const isActive = actionTypeFilter === cat.id;
          return (
            <button
              key={cat.id}
              onClick={() => setActionTypeFilter(cat.id)}
              className={`px-3 py-2 rounded-xl text-xs font-black shrink-0 flex items-center gap-2 transition-all cursor-pointer ${
                isActive 
                  ? 'bg-slate-900 text-white shadow-xs' 
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/60'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : (cat.color || 'text-slate-500')}`} />
              <span>{cat.label}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                isActive ? 'bg-white/20 text-white' : 'bg-slate-200/70 text-slate-700'
              }`}>
                {cat.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          
          {/* Search */}
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
            <input
              type="text"
              placeholder="بحث باسم المستخدم، نوع الطلب، المبرر، أو ملاحظات المدير..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pr-10 pl-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
            />
          </div>

          {/* Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="all">جميع الحالات ({stats.total})</option>
              <option value="pending">⏳ قيد الانتظار ({stats.pending})</option>
              <option value="approved">🟢 تمت الموافقة ({stats.approved})</option>
              <option value="modified">🟡 تم التعديل والموافقة ({stats.modified})</option>
              <option value="rejected">🔴 تم الرفض ({stats.rejected})</option>
            </select>
          </div>

          {/* Action Type Dropdown */}
          <div className="sm:col-span-2">
            <select
              value={actionTypeFilter}
              onChange={(e) => setActionTypeFilter(e.target.value)}
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="all">جميع أنواع الطلبات</option>
              <option value="discount">💰 طلبات الخصم</option>
              <option value="rep_expense">⛽ مصروفات المناديب والوقود</option>
              <option value="leave">🏖️ طلبات الإجازات</option>
              <option value="overtime">⏰ طلبات الوقت الإضافي</option>
              <option value="cash_transfer">🏦 تحويلات الخزنة والدرج</option>
              <option value="add">➕ حركات الإضافة</option>
              <option value="edit">✏️ حركات التعديل</option>
              <option value="delete">🗑️ حركات الحذف</option>
              <option value="sell_reserved_stock">⚠️ بيع مخزون محجوز</option>
              <option value="clock_out">🚪 إذن تسجيل انصراف</option>
            </select>
          </div>

          {/* Reset Filters */}
          <div className="sm:col-span-2 flex items-center justify-end">
            {(statusFilter !== 'all' || actionTypeFilter !== 'all' || search || startDate || endDate) && (
              <button
                onClick={() => {
                  setStatusFilter('all');
                  setActionTypeFilter('all');
                  setSearch('');
                  setStartDate('');
                  setEndDate('');
                }}
                className="w-full sm:w-auto px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>إلغاء الفلاتر</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Table / Requests List */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <div className="text-xs font-bold">جاري تحميل سجل الطلبات والموافقات...</div>
          </div>
        ) : requests.length === 0 ? (
          <div className="p-16 text-center text-slate-400 space-y-3">
            <Inbox className="w-12 h-12 text-slate-300 mx-auto" />
            <div className="font-bold text-sm text-slate-700">لا توجد طلبات مطابقة للفلاتر المحددة</div>
            <p className="text-xs text-slate-400">
              جميع طلبات المستخدمين (خصومات، مصروفات، إجازات، ساعات إضافية، تحويلات، وعمليات) تسجل هنا فوراً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50/80 text-slate-500 font-black border-b border-slate-200/80 text-[11px]">
                <tr>
                  <th className="p-4"># الطلب</th>
                  <th className="p-4">صاحب الطلب</th>
                  <th className="p-4">نوع الطلب</th>
                  <th className="p-4">بيان الطلب والتفاصيل</th>
                  <th className="p-4">المبرر والملاحظات</th>
                  <th className="p-4">حالة الطلب</th>
                  <th className="p-4">قرار وملاحظات المدير</th>
                  <th className="p-4 text-center">الإجراء والقرار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {requests.map((r) => {
                  const isPending = r.status === 'pending';
                  const isApproved = r.status === 'approved';
                  const isModified = r.status === 'modified';
                  const isRejected = r.status === 'rejected';

                  return (
                    <tr 
                      key={r.id} 
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isPending ? 'bg-amber-50/30' : ''
                      }`}
                    >
                      {/* ID & Date */}
                      <td className="p-4 align-top">
                        <div className="font-mono font-bold text-slate-800">#{r.id}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {r.created_at ? new Date(r.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                        </div>
                      </td>

                      {/* Requester User */}
                      <td className="p-4 align-top">
                        <div className="font-bold text-slate-800 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span>{r.user_name || 'مستخدم'}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5 pr-5">
                          {r.user_role === 'rep' ? 'مندوب مبيعات' : r.user_role === 'cashier' ? 'كاشير' : (r.user_role || 'موظف')}
                        </div>
                      </td>

                      {/* Action Type */}
                      <td className="p-4 align-top">
                        {renderActionBadge(r.action_type)}
                      </td>

                      {/* Resource Name / Title */}
                      <td className="p-4 align-top">
                        <div className="font-bold text-slate-900">{r.resource_title || r.resource_name}</div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {r.resource_name} {r.resource_id ? `#${r.resource_id}` : ''}
                        </div>
                      </td>

                      {/* Reason */}
                      <td className="p-4 align-top max-w-[220px]">
                        <div className="text-slate-600 line-clamp-2 text-[11px]" title={r.reason}>
                          {r.reason || <span className="text-slate-300">بدون مبرر مكتوب</span>}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="p-4 align-top whitespace-nowrap">
                        {renderStatusBadge(r.status)}
                      </td>

                      {/* Manager Response & Notes */}
                      <td className="p-4 align-top max-w-[240px]">
                        {isPending ? (
                          <span className="text-[11px] text-amber-600 font-bold">بانتظار مراجعة الإدارة</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3 text-indigo-600" />
                              <span>{r.resolved_by_name || r.admin_name || 'المدير العام'}</span>
                            </div>

                            {/* Manager notes */}
                            {r.admin_notes && (
                              <div className="text-[10px] text-slate-600 bg-slate-50 p-1.5 rounded-lg border border-slate-200">
                                <strong>ملاحظات:</strong> {r.admin_notes}
                              </div>
                            )}

                            {/* Modified details if modified */}
                            {isModified && r.modifications && (
                              <div className="text-[10px] text-indigo-700 bg-indigo-50/60 p-1.5 rounded-lg border border-indigo-200">
                                <strong>التعديل المعتمد:</strong> {r.modifications}
                              </div>
                            )}

                            <div className="text-[9px] text-slate-400 font-mono">
                              {r.resolved_at ? new Date(r.resolved_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="p-4 align-top text-center whitespace-nowrap">
                        {isPending ? (
                          <div className="flex items-center justify-center gap-1.5">
                            {/* Approve Button */}
                            <button
                              onClick={() => openDecision(r, 'approve')}
                              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                              title="موافقة فورية على الطلب"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>موافقة</span>
                            </button>

                            {/* Modify & Approve Button */}
                            <button
                              onClick={() => openDecision(r, 'modify')}
                              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                              title="تعديل شروط أو قيمة الطلب والموافقة عليه"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>تعديل وموافقة</span>
                            </button>

                            {/* Reject Button */}
                            <button
                              onClick={() => openDecision(r, 'reject')}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                              title="رفض الطلب"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setDetailsModal({ isOpen: true, request: r })}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 mx-auto cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض التفاصيل</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Decision Modal (Approve / Modify / Reject) */}
      {decisionModal.isOpen && decisionModal.request && (
        <Modal
          isOpen={decisionModal.isOpen}
          onClose={() => setDecisionModal(prev => ({ ...prev, isOpen: false }))}
          title={
            decisionModal.action === 'approve'
              ? 'تأكيد الموافقة على الطلب'
              : decisionModal.action === 'modify'
                ? 'تعديل شروط أو قيمة الطلب والاعتماد'
                : 'رفض الطلب'
          }
        >
          <form onSubmit={handleSubmitDecision} className="space-y-4">
            
            {/* Request Summary Box */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">صاحب الطلب:</span>
                <span className="font-bold text-slate-800">{decisionModal.request.user_name} ({decisionModal.request.user_role})</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">نوع الطلب:</span>
                <div>{renderActionBadge(decisionModal.request.action_type)}</div>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-500">موضوع الطلب:</span>
                <span className="font-bold text-slate-800">{decisionModal.request.resource_title || decisionModal.request.resource_name}</span>
              </div>
              {decisionModal.request.reason && (
                <div className="pt-2 border-t border-slate-200 text-slate-600">
                  <strong>مبرر المستخدم:</strong> {decisionModal.request.reason}
                </div>
              )}
            </div>

            {/* Error Message */}
            {decisionModal.error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{decisionModal.error}</span>
              </div>
            )}

            {/* Action = Modify: Specialized Smart Inputs */}
            {decisionModal.action === 'modify' && (
              <div className="space-y-3">
                {/* 1. Discount Request Modification */}
                {decisionModal.request.action_type === 'discount' && (
                  <div>
                    <label className="block text-xs font-bold text-indigo-900 mb-1.5">
                      قيمة الخصم المعتمدة بعد التعديل (ج.م):
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={decisionModal.approvedAmount}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedAmount: e.target.value }))}
                      placeholder="أدخل قيمة الخصم التي توافق عليها..."
                      className="w-full p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                      required
                    />
                  </div>
                )}

                {/* 2. Rep Expense Modification */}
                {decisionModal.request.action_type === 'rep_expense' && (
                  <div>
                    <label className="block text-xs font-bold text-amber-900 mb-1.5">
                      قيمة المصروف المعتمدة بعد التعديل (ج.م):
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={decisionModal.approvedAmount}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedAmount: e.target.value }))}
                      placeholder="أدخل مبلغ المصروف المصرح به..."
                      className="w-full p-3 bg-amber-50/50 border border-amber-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                      required
                    />
                  </div>
                )}

                {/* 3. Overtime Modification */}
                {decisionModal.request.action_type === 'overtime' && (
                  <div>
                    <label className="block text-xs font-bold text-indigo-900 mb-1.5">
                      عدد الساعات الإضافية المعتمدة للموظف:
                    </label>
                    <select
                      value={decisionModal.approvedHours}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedHours: e.target.value }))}
                      className="w-full p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    >
                      <option value="0.5">نصف ساعة (30 دقيقة)</option>
                      <option value="1">ساعة واحدة (1 ساعة)</option>
                      <option value="1.5">ساعة ونصف (1.5 ساعة)</option>
                      <option value="2">ساعتان (2 ساعة)</option>
                      <option value="2.5">ساعتان ونصف (2.5 ساعة)</option>
                      <option value="3">ثلاث ساعات (3 ساعات)</option>
                      <option value="4">أربع ساعات (4 ساعات)</option>
                      <option value="5">خمس ساعات (5 ساعات)</option>
                    </select>
                  </div>
                )}

                {/* 4. Cash Transfer Modification */}
                {decisionModal.request.action_type === 'cash_transfer' && (
                  <div>
                    <label className="block text-xs font-bold text-emerald-900 mb-1.5">
                      مبلغ التحويل المعتمد بعد التعديل (ج.م):
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={decisionModal.approvedAmount}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedAmount: e.target.value }))}
                      placeholder="أدخل المبلغ المعتمد للتحويل..."
                      className="w-full p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                      required
                    />
                  </div>
                )}

                {/* 5. Employee Advance Modification */}
                {decisionModal.request.action_type === 'employee_advance' && (
                  <div>
                    <label className="block text-xs font-bold text-teal-900 mb-1.5">
                      مبلغ السلفة المعتمد بعد التعديل (ج.م):
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={decisionModal.approvedAmount}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, approvedAmount: e.target.value }))}
                      placeholder="أدخل مبلغ السلفة المعتمد..."
                      className="w-full p-3 bg-teal-50/50 border border-teal-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                      required
                    />
                  </div>
                )}

                {/* 6. General Actions (Add, Edit, Delete, Other) */}
                {!['discount', 'rep_expense', 'employee_advance', 'overtime', 'cash_transfer'].includes(decisionModal.request.action_type) && (
                  <div>
                    <label className="block text-xs font-bold text-indigo-900 mb-1.5">
                      التعديل المعتمد من المدير (ما وافقت عليه الإدارة بالتحديد):
                    </label>
                    <textarea
                      rows="3"
                      value={decisionModal.modifications}
                      onChange={(e) => setDecisionModal(prev => ({ ...prev, modifications: e.target.value }))}
                      placeholder="اكتب التعديل الذي اعتمدته الإدارة بالتفصيل..."
                      className="w-full p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                      required
                    />
                  </div>
                )}
              </div>
            )}

            {/* Payment Method Selector for Expenses & Advances (Required when approving or modifying) */}
            {decisionModal.action !== 'reject' && ['rep_expense', 'employee_advance'].includes(decisionModal.request.action_type) && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2">
                <label className="block text-xs font-black text-amber-950 flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-amber-600" />
                  <span>طريقة صرف المبلغ المعتمد (خصماً من الرصيد المالي):</span>
                </label>
                <select
                  value={decisionModal.paymentMethod}
                  onChange={(e) => setDecisionModal(prev => ({ ...prev, paymentMethod: e.target.value }))}
                  className="w-full p-3 bg-white border border-amber-300 rounded-xl text-xs font-black text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="cash">كاش من عهدة الدرج اليومية</option>
                  <option value="safe">الخزنة الرئيسية (خصم مباشر من رصيد الخزنة)</option>
                  <option value="vodafone_cash">فودافون كاش ومحافظ إلكترونية</option>
                  <option value="instapay">تحويل إنستاباي (InstaPay)</option>
                  <option value="bank">تحويل بنكي رسمي</option>
                </select>
                <div className="text-[10px] text-amber-800 font-medium">
                  * سيتم تسجيل العملية في دفتر اليومية كحركة خارجة، وخصم قيمتها من رصيد الطريقة المختارة تلقائياً.
                </div>
              </div>
            )}

            {/* Admin Notes / Reason */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {decisionModal.action === 'reject'
                  ? 'سبب الرفض (إلزامي - سيظهر للمستخدم):'
                  : 'ملاحظات وتوجيهات المدير (اختياري):'}
              </label>
              <textarea
                rows="2"
                value={decisionModal.adminNotes}
                onChange={(e) => setDecisionModal(prev => ({ ...prev, adminNotes: e.target.value }))}
                placeholder={
                  decisionModal.action === 'reject'
                    ? 'اكتب سبب رفض هذا الإجراء للمستخدم بوضوح...'
                    : 'أي توجيهات أو ملاحظات إضافية...'
                }
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                required={decisionModal.action === 'reject'}
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDecisionModal(prev => ({ ...prev, isOpen: false }))}
                disabled={decisionModal.submitting}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={decisionModal.submitting}
                className={`px-5 py-2 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer transition-all ${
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
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {decisionModal.action === 'approve'
                        ? 'تأكيد الموافقة واعتماد الطلب'
                        : decisionModal.action === 'modify'
                          ? 'اعتماد التعديل والموافقة'
                          : 'تأكيد الرفض وإشعار المستخدم'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Details View Modal */}
      {detailsModal.isOpen && detailsModal.request && (
        <Modal
          isOpen={detailsModal.isOpen}
          onClose={() => setDetailsModal({ isOpen: false, request: null })}
          title={`تفاصيل الطلب #${detailsModal.request.id}`}
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">حالة الطلب:</span>
                <div>{renderStatusBadge(detailsModal.request.status)}</div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">نوع الطلب:</span>
                <div>{renderActionBadge(detailsModal.request.action_type)}</div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">صاحب الطلب:</span>
                <span className="font-bold text-slate-800">{detailsModal.request.user_name} ({detailsModal.request.user_role})</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">موضوع وبيان الطلب:</span>
                <span className="font-bold text-slate-800">{detailsModal.request.resource_title || detailsModal.request.resource_name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">تاريخ ووقت الإرسال:</span>
                <span className="font-mono text-slate-600">
                  {detailsModal.request.created_at ? new Date(detailsModal.request.created_at).toLocaleString('ar-EG') : 'غير محدد'}
                </span>
              </div>
            </div>

            {/* Requester Reason */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1">
              <div className="font-bold text-slate-700">مبرر وتفاصيل الطلب من المستخدم:</div>
              <p className="text-slate-600 leading-relaxed">
                {detailsModal.request.reason || 'لا يوجد مبرر مدخل'}
              </p>
            </div>

            {/* Manager Decision Details */}
            {detailsModal.request.status !== 'pending' && (
              <div className="p-4 bg-indigo-50/60 border border-indigo-200 rounded-2xl space-y-2">
                <div className="font-bold text-indigo-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span>قرار المدير العام</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">تم البت بواسطة:</span>
                  <span className="font-bold text-slate-800">{detailsModal.request.resolved_by_name || detailsModal.request.admin_name || 'المدير العام'}</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">تاريخ ووقت القرار:</span>
                  <span className="font-mono text-slate-700">
                    {detailsModal.request.resolved_at ? new Date(detailsModal.request.resolved_at).toLocaleString('ar-EG') : 'غير محدد'}
                  </span>
                </div>

                {detailsModal.request.modifications && (
                  <div className="mt-2 pt-2 border-t border-indigo-200/80">
                    <span className="font-bold text-indigo-900 block mb-0.5">التعديل المعتمد من المدير:</span>
                    <p className="text-indigo-800 bg-white p-2 rounded-lg border border-indigo-100 font-bold">
                      {detailsModal.request.modifications}
                    </p>
                  </div>
                )}

                {detailsModal.request.admin_notes && (
                  <div className="mt-2 pt-2 border-t border-indigo-200/80">
                    <span className="font-bold text-slate-700 block mb-0.5">ملاحظات وتوجيهات المدير:</span>
                    <p className="text-slate-700 bg-white p-2 rounded-lg border border-slate-200">
                      {detailsModal.request.admin_notes}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setDetailsModal({ isOpen: false, request: null })}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </Modal>
      )}

    </div>
  );
}
