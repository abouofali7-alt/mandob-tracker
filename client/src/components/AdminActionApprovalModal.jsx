import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, User, Clock, Check, X, Bell, AlertTriangle, 
  Sparkles, CheckCircle2, ChevronRight, Edit, Trash2, Wrench,
  Phone, MapPin, Package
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
  const isInvoiceCompletion = currentReq.action_type === 'invoice_completion' || currentReq.resource_name === 'rep_work_order_completion';

  let workOrderDraft = null;
  if (isWorkOrder && currentReq.new_values) {
    try {
      workOrderDraft = typeof currentReq.new_values === 'string'
        ? JSON.parse(currentReq.new_values)
        : currentReq.new_values;
    } catch (e) {}
  }

  let completionSummary = null;
  if (isInvoiceCompletion && currentReq.new_values) {
    try {
      const parsed = typeof currentReq.new_values === 'string'
        ? JSON.parse(currentReq.new_values)
        : currentReq.new_values;
      completionSummary = parsed?.summary || parsed;
    } catch (e) {}
  }
  const cleanCustomerPhone = String(completionSummary?.customer_phone || '').replace(/[^\d+]/g, '');

  return (
    <Modal
      isOpen={Boolean(currentReq)}
      onClose={() => setCurrentReq(null)}
      title={
        isInvoiceCompletion
          ? 'تأكيد إتمام عملية / صيانة ميدانية (موافقة المدير)'
          : isWorkOrder
          ? 'طلب تنفيذ أمر شغل من فاتورة كاشير (موافقة المدير)'
          : isClockOut
          ? 'طلب إذن انصراف عاجل من موظف (موافقة المدير)'
          : 'طلب إذن عاجل من موظف (موافقة المدير)'
      }
      maxWidth={isInvoiceCompletion ? 'max-w-lg' : 'max-w-md'}
      zIndex="z-[70]"
    >
      <div className="space-y-4">
        {/* Banner */}
        <div className={`p-4 rounded-2xl border flex items-start gap-3 ${
          isDelete
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : isClockOut
            ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
            : isInvoiceCompletion
            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
            : isWorkOrder
            ? 'bg-blue-50 border-blue-200 text-blue-900'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            isDelete
              ? 'bg-rose-100 text-rose-700'
              : isClockOut
              ? 'bg-indigo-100 text-indigo-700'
              : isInvoiceCompletion
              ? 'bg-emerald-100 text-emerald-700'
              : isWorkOrder
              ? 'bg-blue-100 text-blue-700'
              : 'bg-amber-100 text-amber-700'
          }`}>
            {isDelete ? <Trash2 className="w-5 h-5" /> : isClockOut ? <Clock className="w-5 h-5" /> : (isWorkOrder || isInvoiceCompletion) ? <Wrench className="w-5 h-5" /> : <Edit className="w-5 h-5" />}
          </div>
          <div>
            <div className="font-bold text-sm">
              {isInvoiceCompletion
                ? (currentReq.resource_title || `تأكيد إتمام #أمر-${completionSummary?.trip_id || currentReq.resource_id}`)
                : isWorkOrder
                ? (currentReq.resource_title || 'طلب تحويل فاتورة لأمر شغل')
                : isClockOut
                ? `طلب إذن تسجيل انصراف: ${currentReq.resource_title || currentReq.user_name}`
                : `طلب ${isDelete ? 'حذف' : 'تعديل'}: ${currentReq.resource_title || currentReq.resource_name}`}
            </div>
            <div className="text-xs mt-1 flex items-center gap-1.5 opacity-90">
              <User className="w-3.5 h-3.5" />
              <span>المندوب / الفني: <strong>{completionSummary?.rep_name || currentReq.user_name}</strong> ({currentReq.user_role})</span>
            </div>
          </div>
        </div>

        {/* Detailed Field Maintenance / Work Order Completion Summary */}
        {isInvoiceCompletion && completionSummary && (
          <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-0.5">
            {/* Customer & Work Order Card */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-2">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80">
                <span className="font-bold text-slate-600">رقم أمر الشغل:</span>
                <span className="px-2.5 py-0.5 bg-indigo-600 text-white rounded-lg font-mono font-bold">
                  #أمر-{completionSummary.trip_id}
                </span>
              </div>

              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500 shrink-0">العميل:</span>
                <span className="font-bold text-slate-900 text-left">
                  {completionSummary.business_name
                    ? `${completionSummary.business_name} (${completionSummary.customer_name || ''})`
                    : (completionSummary.customer_name || 'عميل')}
                </span>
              </div>

              {completionSummary.customer_address && (
                <div className="flex items-start justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 flex items-center gap-1 shrink-0">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    <span>العنوان:</span>
                  </span>
                  <span className="text-slate-700 font-medium text-left">{completionSummary.customer_address}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">رقم هاتف العميل:</span>
                <span className="font-mono font-bold text-slate-800" dir="ltr">
                  {completionSummary.customer_phone || 'غير مسجل'}
                </span>
              </div>
            </div>

            {/* Device Specifications entered by Rep */}
            {(completionSummary.device_model || completionSummary.serial_number || completionSummary.technician_notes) && (
              <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-2xl text-xs space-y-1.5">
                <div className="font-bold text-indigo-950 flex items-center gap-1.5 pb-1 border-b border-indigo-200/70">
                  <Wrench className="w-3.5 h-3.5 text-indigo-600" />
                  <span>مواصفات الجهاز وتقرير الفني</span>
                </div>
                {completionSummary.device_model && (
                  <div className="flex justify-between gap-2">
                    <span className="text-indigo-700">نوع / موديل الجهاز:</span>
                    <span className="font-bold text-slate-900">{completionSummary.device_model}</span>
                  </div>
                )}
                {completionSummary.serial_number && (
                  <div className="flex justify-between gap-2">
                    <span className="text-indigo-700">السيريال S/N:</span>
                    <span className="font-mono font-bold text-slate-900" dir="ltr">{completionSummary.serial_number}</span>
                  </div>
                )}
                {completionSummary.technician_notes && (
                  <div className="pt-1 text-[11px] text-indigo-900 bg-white/70 p-2 rounded-xl border border-indigo-100">
                    <span className="font-bold block text-indigo-700 mb-0.5">ما تم عمله / تقرير الفحص:</span>
                    {completionSummary.technician_notes}
                  </div>
                )}
              </div>
            )}

            {/* Maintenance Services & Spare Parts Pricing */}
            <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-2xl text-xs space-y-2">
              <div className="font-bold text-emerald-950 flex items-center justify-between pb-1 border-b border-emerald-200/70">
                <span className="flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-emerald-600" />
                  <span>تسعير الصيانة وقطع الغيار</span>
                </span>
                <span className="font-mono font-black text-emerald-700 text-sm">
                  {Number(completionSummary.total_amount || 0).toLocaleString()} ج.م
                </span>
              </div>

              {Array.isArray(completionSummary.selected_services) && completionSummary.selected_services.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-emerald-800">خدمات الصيانة المختارة:</div>
                  {completionSummary.selected_services.map((srv, idx) => (
                    <div key={srv.id || idx} className="flex justify-between bg-white px-2.5 py-1.5 rounded-lg border border-emerald-100">
                      <span className="font-bold text-slate-800">{srv.name}</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {Number(srv.unit_price || 0).toLocaleString()} ج.م
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between text-[11px] bg-white/80 px-2.5 py-1.5 rounded-lg border border-emerald-100">
                <span className="text-slate-600 font-bold">إجمالي أتعاب / رسوم الصيانة:</span>
                <span className="font-mono font-bold text-indigo-700">
                  {Number(completionSummary.service_fee || 0).toLocaleString()} ج.م
                </span>
              </div>

              {Array.isArray(completionSummary.items) && completionSummary.items.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="text-[11px] font-bold text-slate-700">قطع الغيار / الأصناف المستخدمة:</div>
                  {completionSummary.items.map((it, idx) => (
                    <div key={`${it.product_id}-${idx}`} className="flex justify-between text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80">
                      <span className="font-medium text-slate-800">
                        {it.product_name} × {it.quantity}
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {Number(it.total_price || (it.quantity * it.unit_price) || 0).toLocaleString()} ج.م
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {Number(completionSummary.discount_amount || 0) > 0 && (
                <div className="flex justify-between text-[11px] text-rose-700 font-bold px-1">
                  <span>الخصم المطبق:</span>
                  <span>-{Number(completionSummary.discount_amount).toLocaleString()} ج.م</span>
                </div>
              )}

              {(completionSummary.customer_signature || completionSummary.has_customer_signature) && (
                <div className="pt-2 border-t border-emerald-200/70 text-center space-y-1">
                  <div className="text-[11px] font-bold text-emerald-800">✓ توقيع العميل على الاستلام مرفق ومؤكد</div>
                  {completionSummary.customer_signature && (
                    <img
                      src={completionSummary.customer_signature}
                      alt="توقيع العميل"
                      className="max-h-16 mx-auto bg-white border border-emerald-200 rounded-lg p-1 object-contain"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        )}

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

        {/* Reason (skip redundant summary duplicate on invoice completion if already detailed above) */}
        {currentReq.reason && !isInvoiceCompletion && (
          <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs text-slate-700">
            <span className="font-bold text-slate-500 block mb-0.5">سبب / تفاصيل الطلب:</span>
            <span>{currentReq.reason}</span>
          </div>
        )}

        <div className="text-center text-xs text-slate-500 py-1">
          {isInvoiceCompletion
            ? 'يمكنك الاتصال بالعميل للتأكد قبل الموافقة. عند الموافقة تفتح شاشة التوقيع والطباعة لدى المندوب فوراً.'
            : isWorkOrder
            ? 'عند الموافقة سيتم فتح صفحة أمر الشغل تلقائياً محملة ببيانات الفاتورة لتعيين المندوب والعربية.'
            : isClockOut
            ? 'هل توافق على منح الإذن لهذا الموظف لتسجيل الانصراف الآن؟'
            : `هل توافق على منح الإذن لهذا الموظف لتنفيذ عملية ${isDelete ? 'الحذف' : 'التعديل'}؟`}
        </div>

        {/* Action Buttons + Call Customer Button for invoice_completion */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          {isInvoiceCompletion && (
            cleanCustomerPhone ? (
              <a
                href={`tel:${cleanCustomerPhone}`}
                className="w-full sm:w-auto flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm shadow-blue-100"
              >
                <Phone className="w-4 h-4" />
                <span>اتصال بالعميل ({completionSummary.customer_phone})</span>
              </a>
            ) : (
              <span className="w-full sm:w-auto py-2 px-3 bg-slate-100 text-slate-400 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                <span>لا يوجد هاتف للعميل</span>
              </span>
            )
          )}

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
            <span>
              {isInvoiceCompletion
                ? 'موافقة وتأكيد العملية'
                : isWorkOrder
                ? 'موافقة وفتح أمر الشغل'
                : 'منح الإذن والموافقة'}
            </span>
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
