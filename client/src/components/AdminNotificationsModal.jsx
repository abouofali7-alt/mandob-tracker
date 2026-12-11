import React, { useState, useEffect } from 'react';
import { api, socket, apiFetch } from '../services/api';
import Modal from './Modal';
import { 
  Bell, AlertTriangle, Package, ShieldAlert, Check, X, 
  Clock, DollarSign, Fuel, Calendar, ShoppingCart, Tag, 
  ExternalLink, RefreshCw, CheckCircle2, ChevronRight, Layers, Sparkles,
  Coins, Wallet, HandCoins
} from 'lucide-react';

export default function AdminNotificationsModal({ isOpen, onClose, setActiveTab }) {
  const [activeSubTab, setActiveSubTab] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Approval Prompt Modal State (for Rep Expenses & Advances with payment method)
  const [paymentApprovalModal, setPaymentApprovalModal] = useState({
    isOpen: false,
    type: 'expense', // 'expense' | 'advance'
    id: null,
    title: '',
    requesterName: '',
    amount: '',
    paymentMethod: 'cash',
    adminNotes: ''
  });

  const loadNotifications = async () => {
    try {
      setLoading(true);
      const res = await api.getNotificationsSummary();
      if (res.success) {
        setData(res);
        window.dispatchEvent(new CustomEvent('notifications-updated', { detail: { total: res.total_count } }));
      }
    } catch (err) {
      console.error('Error fetching admin notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadNotifications();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!socket) return;
    const handleUpdate = () => {
      loadNotifications();
    };

    socket.on('manager-action-request', handleUpdate);
    socket.on('new-discount-request', handleUpdate);
    socket.on('new_rep_expense_request', handleUpdate);
    socket.on('offer-reserved', handleUpdate);
    socket.on('customer-invoice-milestone', handleUpdate);
    socket.on('leave_request_submitted', handleUpdate);
    socket.on('employee_leaves_updated', handleUpdate);
    socket.on('overtime_request_submitted', handleUpdate);
    socket.on('new-stock-request', handleUpdate);

    return () => {
      socket.off('manager-action-request', handleUpdate);
      socket.off('new-discount-request', handleUpdate);
      socket.off('new_rep_expense_request', handleUpdate);
      socket.off('offer-reserved', handleUpdate);
      socket.off('customer-invoice-milestone', handleUpdate);
      socket.off('leave_request_submitted', handleUpdate);
      socket.off('employee_leaves_updated', handleUpdate);
      socket.off('overtime_request_submitted', handleUpdate);
      socket.off('new-stock-request', handleUpdate);
    };
  }, []);

  // Quick Action: Respond to Manager Action Request
  const handleRespondAction = async (requestId, action) => {
    try {
      setActionLoading(true);
      const res = await apiFetch(`/api/action-requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      if (res.success) {
        setActionFeedback(`تم ${action === 'approve' ? 'الموافقة على' : 'رفض'} الطلب بنجاح`);
        setTimeout(() => setActionFeedback(null), 4000);
        loadNotifications();
      }
    } catch (err) {
      alert(err.message || 'خطأ في معالجة الطلب');
    } finally {
      setActionLoading(false);
    }
  };

  // Open Payment Approval Prompt
  const openApprovePayment = (type, req) => {
    setPaymentApprovalModal({
      isOpen: true,
      type,
      id: req.id,
      title: type === 'expense'
        ? `اعتماد مصروف انتقال / وقود للمندوب (${req.rep_name || 'مندوب'})`
        : `اعتماد طلب سلفة مالية للموظف (${req.user_name || 'موظف'})`,
      requesterName: req.rep_name || req.user_name || 'المستخدم',
      amount: String(req.requested_amount || ''),
      paymentMethod: req.preferred_payment_method || req.payment_method || 'cash',
      adminNotes: ''
    });
  };

  // Confirm Payment Approval with Payment Method & Amount
  const handleConfirmPaymentApproval = async (e) => {
    e.preventDefault();
    const { type, id, amount, paymentMethod, adminNotes } = paymentApprovalModal;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      alert('يرجى إدخال مبلغ صحيح ومعتمد');
      return;
    }

    try {
      setActionLoading(true);
      if (type === 'expense') {
        const res = await api.respondRepExpenseRequest(id, {
          action: 'approve',
          approved_amount: numAmount,
          payment_method: paymentMethod,
          admin_notes: adminNotes.trim() || 'معتمد من مركز الإشعارات'
        });
        if (res.success) {
          setActionFeedback(`تم اعتماد صرف المصروف بقيمة ${numAmount} ج.م عبر (${paymentMethod}) بنجاح`);
        }
      } else if (type === 'advance') {
        const res = await api.respondAdvanceRequest(id, {
          action: 'approve',
          approved_amount: numAmount,
          payment_method: paymentMethod,
          admin_notes: adminNotes.trim() || 'معتمد من مركز الإشعارات'
        });
        if (res.success) {
          setActionFeedback(`تم اعتماد صرف السلفة بقيمة ${numAmount} ج.م عبر (${paymentMethod}) بنجاح`);
        }
      }
      setTimeout(() => setActionFeedback(null), 4000);
      setPaymentApprovalModal(prev => ({ ...prev, isOpen: false }));
      loadNotifications();
    } catch (err) {
      alert(err.message || 'خطأ في معالجة الاعتماد');
    } finally {
      setActionLoading(false);
    }
  };

  // Quick Action: Reject Advance Request
  const handleRejectAdvance = async (requestId) => {
    const reason = prompt('يرجى كتابة سبب رفض طلب السلفة:');
    if (!reason || !reason.trim()) return;

    try {
      setActionLoading(true);
      const res = await api.respondAdvanceRequest(requestId, {
        action: 'reject',
        approved_amount: 0,
        admin_notes: reason.trim()
      });
      if (res.success) {
        setActionFeedback('تم رفض طلب السلفة وإشعار الموظف بنجاح');
        setTimeout(() => setActionFeedback(null), 4000);
        loadNotifications();
      }
    } catch (err) {
      alert(err.message || 'خطأ في رفض طلب السلفة');
    } finally {
      setActionLoading(false);
    }
  };

  // Quick Action: Respond to Rep Expense Request Rejection
  const handleRespondExpense = async (requestId, action, amount) => {
    try {
      let notes = 'مرفوض';
      if (action === 'reject') {
        const reason = prompt('يرجى كتابة سبب رفض طلب المصروف:');
        if (!reason || !reason.trim()) return;
        notes = reason.trim();
      }
      setActionLoading(true);
      const res = await api.respondRepExpenseRequest(requestId, {
        action,
        approved_amount: 0,
        admin_notes: notes
      });
      if (res.success) {
        setActionFeedback('تم رفض طلب المصروف بنجاح');
        setTimeout(() => setActionFeedback(null), 4000);
        loadNotifications();
      }
    } catch (err) {
      alert(err.message || 'خطأ في معالجة طلب المصروف');
    } finally {
      setActionLoading(false);
    }
  };

  const notifications = data?.notifications || {};
  const reservedAlerts = notifications.reserved_stock_alerts || [];
  const lowStockAlerts = notifications.low_stock_alerts || [];
  const actionRequests = notifications.action_requests || [];
  const discountRequests = notifications.discount_requests || [];
  const expenseRequests = notifications.expense_requests || [];
  const advanceRequests = notifications.advance_requests || [];
  const stockRequests = notifications.stock_requests || [];
  const leaveRequests = notifications.leave_requests || [];
  const overtimeRequests = notifications.overtime_requests || [];
  const reservedOffers = notifications.reserved_offers || [];
  const customerMilestones = notifications.customer_milestones || [];
  const passwordResetRequests = notifications.password_reset_requests || [];

  const totalUserRequests = actionRequests.length + discountRequests.length + expenseRequests.length + advanceRequests.length + stockRequests.length;
  const totalLeavesOvertime = leaveRequests.length + overtimeRequests.length;
  const computedTotal =
    customerMilestones.length +
    reservedAlerts.length +
    totalUserRequests +
    reservedOffers.length +
    lowStockAlerts.length +
    totalLeavesOvertime +
    passwordResetRequests.length;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="مركز الإشعارات والتنبيهات الموحد للمدير"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Header Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="font-black text-slate-800 text-sm">
                كافة التنبيهات والطلبات المعلقة ({computedTotal})
              </div>
              <div className="text-[11px] text-slate-500">
                متابعة لحظية لنواقص المخزن، الكميات المحجوزة، وطلبات المناديب والموظفين
              </div>
            </div>
          </div>

          <button
            onClick={loadNotifications}
            disabled={loading}
            className="p-2 text-slate-600 hover:text-indigo-600 bg-white border border-slate-200 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {actionFeedback && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{actionFeedback}</span>
          </div>
        )}

        {/* SubTabs Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2">
          {[
            { id: 'all', label: 'الكل', count: computedTotal },
            { id: 'milestones', label: '🎯 أهداف العملاء', count: customerMilestones.length, badgeColor: 'bg-emerald-600 text-white' },
            { id: 'reserved', label: '⚠️ المخزون المحجوز', count: reservedAlerts.length, badgeColor: 'bg-rose-500 text-white' },
            { id: 'requests', label: '📩 طلبات المستخدمين', count: totalUserRequests, badgeColor: 'bg-amber-500 text-white' },
            { id: 'offers', label: '🏷️ عروض محجوزة', count: reservedOffers.length, badgeColor: 'bg-indigo-500 text-white' },
            { id: 'low_stock', label: '📉 نواقص المخزن', count: lowStockAlerts.length, badgeColor: 'bg-slate-500 text-white' },
            { id: 'leaves', label: '🏖️ إجازات وإضافي', count: totalLeavesOvertime, badgeColor: 'bg-blue-500 text-white' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  activeSubTab === tab.id ? 'bg-white/30 text-white' : (tab.badgeColor || 'bg-slate-300 text-slate-800')
                }`}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Content Container */}
        <div className="max-h-[500px] overflow-y-auto space-y-3 pr-1">
          {loading ? (
            <div className="text-center py-12 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
              <span>جاري تحميل الإشعارات...</span>
            </div>
          ) : computedTotal === 0 ? (
            <div className="text-center py-14 text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
              <div className="font-bold text-slate-700 text-sm">لا توجد إشعارات أو طلبات معلقة حالياً</div>
              <div className="text-[11px] text-slate-400 mt-1">كافة طلبات المستخدمين والمخازن في حالة مستقرة تماماً</div>
            </div>
          ) : (
            <>
              {/* Customer Milestone Alerts */}
              {(activeSubTab === 'all' || activeSubTab === 'milestones') && customerMilestones.map(cm => (
                <div 
                  key={`cm-${cm.id}`}
                  className="p-3.5 bg-emerald-50/80 border border-emerald-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-emerald-600 text-white rounded-xl shrink-0 mt-0.5">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-emerald-950 text-sm flex items-center gap-2">
                        <span>🎯 إنجاز عميل: حقق العميل ({cm.name} {cm.business_name ? `- ${cm.business_name}` : ''}) مستهدف العروض!</span>
                      </div>
                      <div className="text-emerald-800 text-xs mt-1">
                        إجمالي الفواتير: <strong>{cm.invoices_count} فاتورة</strong> {cm.target_invoices_count > 0 && <span className="text-[11px] text-emerald-700">(المستهدف: {cm.target_invoices_count})</span>} | 
                        إجمالي مشترياته: <strong>{Number(cm.total_invoices_amount).toLocaleString('ar-EG')} ج.م</strong> {cm.target_invoices_amount > 0 && <span className="text-[11px] text-emerald-700">(المستهدف: {Number(cm.target_invoices_amount).toLocaleString('ar-EG')} ج.م)</span>}
                      </div>
                      <div className="text-[10px] text-emerald-700 mt-0.5 font-medium">
                        💡 يمكنك تقديم عرض ترويجي مخصص أو كود خصم خاص لهذا العميل لتعزيز ولائه.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        if (setActiveTab) setActiveTab('promotions');
                        onClose();
                      }}
                      className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>منح خصم مخصص</span>
                    </button>
                    <button
                      onClick={() => {
                        if (setActiveTab) setActiveTab('customers');
                        onClose();
                      }}
                      className="px-3.5 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      بيانات العميل
                    </button>
                  </div>
                </div>
              ))}

              {/* 1. Reserved Stock Critical Alerts */}
              {(activeSubTab === 'all' || activeSubTab === 'reserved') && reservedAlerts.map(alert => (
                <div 
                  key={`res-${alert.product_id}`}
                  className="p-3.5 bg-rose-50/70 border border-rose-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-rose-500 text-white rounded-xl shrink-0 mt-0.5">
                      <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-rose-950 text-sm flex items-center gap-2">
                        <span>تحذير: الرصيد المتبقي من ({alert.product_name}) محجوز بالكامل!</span>
                        <span className="text-[10px] bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full font-mono">
                          #{alert.product_code}
                        </span>
                      </div>
                      <div className="text-rose-800 text-xs mt-1">
                        رصيد المخزن الحالي: <strong>{alert.stock_quantity} قطعة</strong> | إجمالي الكميات المحجوزة: <strong className="text-rose-900">{alert.total_reserved} قطعة</strong>
                      </div>
                      {alert.offer_details && (
                        <div className="text-[11px] text-rose-700 mt-0.5 bg-rose-100/60 p-1.5 rounded-lg border border-rose-200">
                          📌 العروض المحجوز لها: {alert.offer_details}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (setActiveTab) setActiveTab('customer-offers');
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold flex items-center gap-1 shrink-0 self-end sm:self-center transition-colors cursor-pointer shadow-xs"
                  >
                    <span>فتح عروض الأسعار</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {/* 2. Manager Action Requests (sell_reserved_stock, edit, delete) */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && actionRequests.map(req => (
                <div 
                  key={`act-${req.id}`}
                  className="p-3.5 bg-amber-50/70 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-amber-950 text-sm flex items-center gap-2">
                        <span>
                          {req.action_type === 'sell_reserved_stock' 
                            ? 'طلب إذن بيع مخزون محجوز' 
                            : req.action_type === 'clock_out'
                            ? 'طلب إذن تسجيل انصراف'
                            : req.action_type === 'cash_transfer'
                            ? 'طلب تحويل خزنة/درج'
                            : `طلب إذن ${req.action_type === 'delete' ? 'حذف' : 'تعديل'}`}
                        </span>
                        <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                          بواسطة: {req.user_name} ({req.user_role === 'rep' ? 'مندوب' : 'موظف'})
                        </span>
                      </div>
                      <div className="text-amber-900 text-xs mt-1">
                        العنصر: <strong>{req.resource_title || req.resource_name}</strong>
                      </div>
                      {req.reason && (
                        <div className="text-[11px] text-amber-800 mt-0.5">السبب: {req.reason}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      onClick={() => handleRespondAction(req.id, 'reject')}
                      disabled={actionLoading}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-rose-50 hover:text-rose-700 text-slate-700 rounded-xl font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>رفض</span>
                    </button>
                    <button
                      onClick={() => handleRespondAction(req.id, 'approve')}
                      disabled={actionLoading}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>موافقة ومنح الإذن</span>
                    </button>
                  </div>
                </div>
              ))}

              {/* 3. Discount Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && discountRequests.map(req => (
                <div 
                  key={`disc-${req.id}`}
                  className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-indigo-600 text-white rounded-xl shrink-0 mt-0.5">
                      <DollarSign className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-indigo-950 text-sm">
                        طلب خصم نقدي للمبيعات بقيمة ({req.requested_discount} ج.م)
                      </div>
                      <div className="text-indigo-900 text-xs mt-1">
                        المندوب: <strong>{req.rep_name}</strong> | العميل: <strong>{req.customer_name}</strong>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        إجمالي الفاتورة: {req.subtotal} ج.م | السبب: {req.reason || 'بدون سبب'}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (setActiveTab) setActiveTab('sales');
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center gap-1 shrink-0 self-end sm:self-center cursor-pointer"
                  >
                    <span>مراجعة بنقطة البيع</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {/* 4. Rep Expense Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && expenseRequests.map(req => (
                <div 
                  key={`exp-${req.id}`}
                  className="p-3.5 bg-orange-50/70 border border-orange-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-orange-600 text-white rounded-xl shrink-0 mt-0.5">
                      <Fuel className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-orange-950 text-sm">
                        طلب مصروف مندوب: {req.requested_amount} ج.م ({req.expense_type})
                      </div>
                      <div className="text-orange-900 text-xs mt-1">
                        المندوب: <strong>{req.rep_name}</strong> | البيان: {req.notes}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      onClick={() => handleRespondExpense(req.id, 'reject', 0)}
                      disabled={actionLoading}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-rose-50 text-slate-700 rounded-xl font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>رفض</span>
                    </button>
                    <button
                      onClick={() => openApprovePayment('expense', req)}
                      disabled={actionLoading}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>اعتماد المصروف</span>
                    </button>
                  </div>
                </div>
              ))}

              {/* 4.1 Employee Advance Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && advanceRequests.map(req => (
                <div 
                  key={`adv-${req.id}`}
                  className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-teal-600 text-white rounded-xl shrink-0 mt-0.5">
                      <Coins className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-teal-950 text-sm">
                        طلب سلفة مالية للموظف: {req.requested_amount} ج.م
                      </div>
                      <div className="text-teal-900 text-xs mt-1">
                        الموظف: <strong>{req.user_name}</strong> | طريقة الصرف المفضلة: <strong>{req.preferred_payment_method || 'كاش'}</strong>
                      </div>
                      {req.reason && (
                        <div className="text-[11px] text-teal-800 mt-0.5">
                          السبب: {req.reason}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      onClick={() => handleRejectAdvance(req.id)}
                      disabled={actionLoading}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-rose-50 text-slate-700 rounded-xl font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>رفض</span>
                    </button>
                    <button
                      onClick={() => openApprovePayment('advance', req)}
                      disabled={actionLoading}
                      className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>اعتماد السلفة</span>
                    </button>
                  </div>
                </div>
              ))}

              {/* 4.1.1 Password Reset Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && passwordResetRequests.map(req => (
                <div
                  key={`pwd-${req.id}`}
                  className="p-3.5 bg-amber-50/70 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5">
                      <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-amber-950 text-sm">طلب استعادة كلمة مرور</div>
                      <div className="text-amber-900 text-xs mt-1">
                        الحساب: <strong>{req.user_name}</strong> ({req.username})
                        {req.phone ? <> | هاتف: <strong>{req.phone}</strong></> : null}
                      </div>
                      <div className="text-[11px] text-amber-800 mt-0.5">
                        {req.requested_at ? new Date(req.requested_at).toLocaleString('ar-EG') : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => { if (setActiveTab) setActiveTab('users-permissions'); onClose(); }}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer shadow-xs self-end sm:self-center"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح صفحة الحسابات</span>
                  </button>
                </div>
              ))}

              {/* 4.2 Stock Transfer Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'requests') && stockRequests.map(sr => {
                const fromLabel = sr.from_label || (sr.from_warehouse === 'main' ? 'المقر الرئيسي' : (sr.side_vehicle_name || sr.from_vehicle_name || 'المخزن الجانبي'));
                const toLabel = sr.to_label || (sr.to_warehouse === 'main' ? 'المقر الرئيسي' : (sr.to_side_vehicle_name || sr.to_vehicle_name || (sr.from_warehouse !== 'side' ? sr.side_vehicle_name : null) || 'المخزن الجانبي'));
                const isOutgoingToSide = sr.from_warehouse === 'main' && sr.to_warehouse === 'side';
                const isIncomingToMain = sr.from_warehouse === 'side' && sr.to_warehouse === 'main';
                const dirBadge = isOutgoingToSide
                  ? { label: `📤 رايح / صرف من المقر ➔ إلى ${toLabel}`, cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' }
                  : isIncomingToMain
                  ? { label: `📥 جاي / وارد من ${fromLabel} ➔ إلى المقر`, cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' }
                  : { label: `🔄 نقل بين عربيات (${fromLabel} ➔ ${toLabel})`, cls: 'bg-amber-100 text-amber-800 border-amber-200' };

                return (
                <div 
                  key={`sr-${sr.id}`}
                  className="p-3.5 bg-cyan-50/70 border border-cyan-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-cyan-600 text-white rounded-xl shrink-0 mt-0.5">
                      <Layers className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="font-black text-cyan-950 text-sm">
                        طلب تحويل مخزون #{sr.request_number}: {sr.product_name} ({sr.quantity} {sr.unit || 'قطعة'})
                      </div>
                      <div>
                        <span className={`inline-block text-[11px] font-black px-2 py-0.5 rounded-lg border ${dirBadge.cls}`}>
                          {dirBadge.label}
                        </span>
                      </div>
                      <div className="text-cyan-900 text-xs">
                        مقدم الطلب: <strong>{sr.requester_name}</strong> | من: <strong>{sr.from_warehouse === 'main' ? '🏢 ' : '🚐 '}{fromLabel}</strong> ➔ إلى: <strong>{sr.to_warehouse === 'main' ? '🏢 ' : '🚐 '}{toLabel}</strong>
                      </div>
                      {sr.notes && (
                        <div className="text-[11px] text-cyan-800 mt-0.5">ملاحظات: {sr.notes}</div>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (setActiveTab) setActiveTab('side-warehouse');
                      onClose();
                    }}
                    className="px-3.5 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-bold flex items-center gap-1 shrink-0 self-end sm:self-center cursor-pointer"
                  >
                    <span>مراجعة بالمخزن</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                );
              })}

              {/* 5. Active Reserved Offers */}
              {(activeSubTab === 'all' || activeSubTab === 'offers') && reservedOffers.map(off => (
                <div 
                  key={`off-${off.id}`}
                  className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 bg-blue-600 text-white rounded-xl shrink-0 mt-0.5">
                      <Tag className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-black text-blue-950 text-sm">
                        عرض سعر محجوز: {off.offer_number} للعميل ({off.customer_name})
                      </div>
                      <div className="text-blue-900 text-xs mt-1">
                        العربون المسدد: <strong>{off.deposit_amount} ج.م</strong> ({off.deposit_payment_method}) | المتبقي للاستكمال: <strong>{off.total_amount - (off.deposit_amount || 0)} ج.م</strong>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        عدد البنود المحجوزة: {off.items_count} صنف | تاريخ الحجز: {off.reserved_at || off.updated_at}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (setActiveTab) setActiveTab('customer-offers');
                      onClose();
                    }}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1 shrink-0 self-end sm:self-center transition-colors cursor-pointer"
                  >
                    <span>إصدار الفاتورة النهائية</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {/* 6. Low Stock Alerts */}
              {(activeSubTab === 'all' || activeSubTab === 'low_stock') && lowStockAlerts.map(prod => (
                <div 
                  key={`low-${prod.id}`}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-slate-500" />
                    <div>
                      <div className="font-bold text-slate-800">{prod.name}</div>
                      <div className="text-[11px] text-slate-500">
                        كود: {prod.code} • الرصيد المتبقي: <span className="text-rose-600 font-bold">{prod.stock_quantity}</span> (الحد الأدنى: {prod.min_stock})
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (setActiveTab) setActiveTab('purchases');
                      onClose();
                    }}
                    className="px-2.5 py-1 text-indigo-600 hover:bg-indigo-50 border border-indigo-200 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    طلب شراء
                  </button>
                </div>
              ))}

              {/* 7. Leaves & Overtime Requests */}
              {(activeSubTab === 'all' || activeSubTab === 'leaves') && (
                <>
                  {leaveRequests.map(lr => (
                    <div key={`lr-${lr.id}`} className="p-3 bg-blue-50/60 border border-blue-200 rounded-xl flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-blue-900">طلب إجازة: {lr.user_name} ({lr.leave_type})</div>
                        <div className="text-[11px] text-slate-500">من: {lr.start_date} إلى: {lr.end_date} • السبب: {lr.reason}</div>
                      </div>
                      <button
                        onClick={() => { if (setActiveTab) setActiveTab('leave-requests'); onClose(); }}
                        className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-xs font-bold"
                      >
                        معاينة
                      </button>
                    </div>
                  ))}

                  {overtimeRequests.map(otr => (
                    <div key={`otr-${otr.id}`} className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-purple-900">طلب وقت إضافي: {otr.user_name} ({otr.requested_hours} ساعة)</div>
                        <div className="text-[11px] text-slate-500">السبب: {otr.reason}</div>
                      </div>
                      <button
                        onClick={() => { if (setActiveTab) setActiveTab('attendance'); onClose(); }}
                        className="px-2.5 py-1 bg-purple-600 text-white rounded-lg text-xs font-bold"
                      >
                        معاينة
                      </button>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Payment Method Approval Prompt Modal */}
      {paymentApprovalModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-5 w-full max-w-md shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2 text-indigo-900 font-black text-sm">
                <Wallet className="w-5 h-5 text-indigo-600" />
                <span>{paymentApprovalModal.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaymentApprovalModal(prev => ({ ...prev, isOpen: false }))}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPaymentApproval} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  المبلغ المعتمد للصرف (ج.م):
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={paymentApprovalModal.amount}
                  onChange={(e) => setPaymentApprovalModal(prev => ({ ...prev, amount: e.target.value }))}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-black text-slate-900 outline-none focus:border-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  طريقة صرف المبلغ (تحديد مصدر الخصم المالي):
                </label>
                <select
                  value={paymentApprovalModal.paymentMethod}
                  onChange={(e) => setPaymentApprovalModal(prev => ({ ...prev, paymentMethod: e.target.value }))}
                  className="w-full p-2.5 bg-amber-50 border border-amber-300 rounded-xl font-black text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                  required
                >
                  <option value="cash">كاش من عهدة الدرج اليومية</option>
                  <option value="safe">الخزنة الرئيسية (خصم مباشر من رصيد الخزنة)</option>
                  <option value="vodafone_cash">فودافون كاش ومحافظ إلكترونية</option>
                  <option value="instapay">تحويل إنستاباي (InstaPay)</option>
                  <option value="bank">تحويل بنكي</option>
                </select>
                <div className="text-[10px] text-amber-800 font-medium mt-1">
                  * سيتم تسجيل إذن الصرف كحركة خارجة في دفتر اليومية وخصمها من الرصيد المالي المختار.
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات وتوجيهات المدير (اختياري):
                </label>
                <input
                  type="text"
                  value={paymentApprovalModal.adminNotes}
                  onChange={(e) => setPaymentApprovalModal(prev => ({ ...prev, adminNotes: e.target.value }))}
                  placeholder="ملاحظات الاعتماد..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentApprovalModal(prev => ({ ...prev, isOpen: false }))}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>تأكيد الصرف والاعتماد</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Modal>
  );
}
