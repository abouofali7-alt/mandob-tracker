import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, User, Clock, Check, X, Bell, AlertTriangle, 
  Sparkles, CheckCircle2, ChevronRight, Edit, Trash2, Wrench
} from 'lucide-react';
import { api, socket } from '../services/api';
import Modal from './Modal';

export default function AdminActionApprovalModal({ onApproveWorkOrder }) {
  const [requests, setRequests] = useState([]);
  const [currentReq, setCurrentReq] = useState(null);
  const [loading, setLoading] = useState(false);

  // Poll / load pending requests on mount
  const fetchPending = async () => {
    try {
      const res = await api.getPendingActionRequests();
      if (res.success && res.requests) {
        setRequests(res.requests);
        if (res.requests.length > 0 && !currentReq) {
          setCurrentReq(res.requests[0]);
        }
      }
    } catch (e) {
      // Ignore if not admin
    }
  };

  useEffect(() => {
    fetchPending();

    function onNewActionRequest(req) {
      setRequests(prev => {
        if (prev.some(r => r.id === req.id)) return prev;
        return [req, ...prev];
      });
      setCurrentReq(req);
    }

    socket.on('manager-action-request', onNewActionRequest);

    return () => {
      socket.off('manager-action-request', onNewActionRequest);
    };
  }, []);

  const handleRespond = async (action) => {
    if (!currentReq) return;
    setLoading(true);
    try {
      await api.respondActionRequest(currentReq.id, { action });
      const isWoReq = currentReq.action_type === 'work_order' || currentReq.resource_name === 'work_order_from_invoice';
      let woDraft = null;
      if (isWoReq && action === 'approve' && currentReq.new_values) {
        try {
          woDraft = typeof currentReq.new_values === 'string'
            ? JSON.parse(currentReq.new_values)
            : currentReq.new_values;
          if (woDraft && typeof woDraft === 'object' && !woDraft.action_request_id) {
            woDraft.action_request_id = currentReq.id;
          }
        } catch (e) {}
      }

      const nextRequests = requests.filter(r => r.id !== currentReq.id);
      setRequests(nextRequests);
      setCurrentReq(nextRequests.length > 0 ? nextRequests[0] : null);

      if (woDraft && onApproveWorkOrder) {
        onApproveWorkOrder(woDraft);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ في معالجة طلب الإذن');
    } finally {
      setLoading(false);
    }
  };

  if (!currentReq) return null;

  const isDelete = currentReq.action_type === 'delete';
  const isClockOut = currentReq.action_type === 'clock_out';
  const isWorkOrder = currentReq.action_type === 'work_order' || currentReq.resource_name === 'work_order_from_invoice';
  let workOrderDraft = null;
  if (isWorkOrder && currentReq.new_values) {
    try {
      workOrderDraft = typeof currentReq.new_values === 'string'
        ? JSON.parse(currentReq.new_values)
        : currentReq.new_values;
    } catch (e) {}
  }

  return (
    <Modal
      isOpen={Boolean(currentReq)}
      onClose={() => setCurrentReq(null)}
      title={
        isWorkOrder
          ? 'طلب تنفيذ أمر شغل من فاتورة كاشير (موافقة المدير)'
          : isClockOut
          ? 'طلب إذن انصراف عاجل من موظف (موافقة المدير)'
          : 'طلب إذن عاجل من موظف (موافقة المدير)'
      }
      maxWidth="max-w-md"
      zIndex="z-[70]"
    >
      <div className="space-y-4">
        {/* Banner */}
        <div className={`p-4 rounded-2xl border flex items-start gap-3 ${
          isDelete
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : isClockOut
            ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
            : isWorkOrder
            ? 'bg-blue-50 border-blue-200 text-blue-900'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            isDelete
              ? 'bg-rose-100 text-rose-700'
              : isClockOut
              ? 'bg-indigo-100 text-indigo-700'
              : isWorkOrder
              ? 'bg-blue-100 text-blue-700'
              : 'bg-amber-100 text-amber-700'
          }`}>
            {isDelete ? <Trash2 className="w-5 h-5" /> : isClockOut ? <Clock className="w-5 h-5" /> : isWorkOrder ? <Wrench className="w-5 h-5" /> : <Edit className="w-5 h-5" />}
          </div>
          <div>
            <div className="font-bold text-sm">
              {isWorkOrder
                ? (currentReq.resource_title || 'طلب تحويل فاتورة لأمر شغل')
                : isClockOut
                ? `طلب إذن تسجيل انصراف: ${currentReq.resource_title || currentReq.user_name}`
                : `طلب ${isDelete ? 'حذف' : 'تعديل'}: ${currentReq.resource_title || currentReq.resource_name}`}
            </div>
            <div className="text-xs mt-1 flex items-center gap-1.5 opacity-90">
              <User className="w-3.5 h-3.5" />
              <span>الموظف: <strong>{currentReq.user_name}</strong> ({currentReq.user_role})</span>
            </div>
          </div>
        </div>

        {/* Work Order Summary if work_order request */}
        {isWorkOrder && workOrderDraft && (
          <div className="p-3 bg-blue-50/50 border border-blue-100 rounded-xl text-xs space-y-1.5 text-slate-700">
            <div className="flex justify-between">
              <span className="text-slate-500">رقم الفاتورة {workOrderDraft._isUnsavedInvoice ? '(مسودة معلقة)' : ''}:</span>
              <span className="font-mono font-bold text-blue-700">#{workOrderDraft.invoice_number}</span>
            </div>
            {workOrderDraft._isUnsavedInvoice && (
              <div className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                ⏳ لن تُحفظ الفاتورة أو يُخصم المخزون إلا بعد حفظ أمر الشغل.
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">العميل:</span>
              <span className="font-bold text-slate-900">{workOrderDraft.business_name || workOrderDraft.customer_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">عدد الأصناف / الإجمالي:</span>
              <span className="font-mono font-bold text-emerald-700">
                {(workOrderDraft.items || []).length} أصناف • {Number(workOrderDraft.total_amount || 0).toLocaleString()} ج.م
              </span>
            </div>
          </div>
        )}

        {/* Reason */}
        {currentReq.reason && (
          <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs text-slate-700">
            <span className="font-bold text-slate-500 block mb-0.5">سبب / تفاصيل الطلب:</span>
            <span>{currentReq.reason}</span>
          </div>
        )}

        <div className="text-center text-xs text-slate-500 py-1">
          {isWorkOrder
            ? 'عند الموافقة سيتم فتح صفحة أمر الشغل تلقائياً محملة ببيانات الفاتورة لتعيين المندوب والعربية.'
            : isClockOut
            ? 'هل توافق على منح الإذن لهذا الموظف لتسجيل الانصراف الآن؟'
            : `هل توافق على منح الإذن لهذا الموظف لتنفيذ عملية ${isDelete ? 'الحذف' : 'التعديل'}؟`}
        </div>

        {/* Action Buttons */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleRespond('reject')}
            className="flex-1 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
            <span>رفض الطلب</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => handleRespond('approve')}
            className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-emerald-100 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            <span>{isWorkOrder ? 'موافقة وفتح أمر الشغل' : 'منح الإذن والموافقة'}</span>
          </button>
        </div>

        {requests.length > 1 && (
          <div className="text-center text-[10px] text-slate-400">
            يوجد {requests.length - 1} طلبات أخرى بانتظارك
          </div>
        )}
      </div>
    </Modal>
  );
}
