import React, { useState, useEffect } from 'react';
import { api, socket } from '../services/api';
import { 
  Percent, Check, X, Edit3, AlertCircle, Clock, 
  ChevronRight, ChevronLeft, User, Store, DollarSign, Wrench 
} from 'lucide-react';

export default function AdminDiscountModal() {
  const [requests, setRequests] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isModifying, setIsModifying] = useState(false);
  const [counterAmount, setCounterAmount] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPending = async () => {
    try {
      const res = await api.getPendingDiscounts();
      if (res.success) {
        setRequests(res.requests || []);
      }
    } catch (e) {
      console.warn('Error fetching pending discounts:', e);
    }
  };

  useEffect(() => {
    loadPending();

    // Listen to new requests via WebSocket
    function onNewRequest(newReq) {
      setRequests(prev => {
        const exists = prev.find(r => r.id === newReq.id);
        if (exists) return prev;
        return [newReq, ...prev];
      });
      setIsModifying(false);
      setIsRejecting(false);
    }

    // If responded to, remove from pending
    function onDiscountResponse(data) {
      setRequests(prev => prev.filter(r => r.id !== data.id));
    }

    socket.on('new-discount-request', onNewRequest);
    socket.on('new-fee-change-request', onNewRequest);
    socket.on('discount-response', onDiscountResponse);
    socket.on('fee-change-response', onDiscountResponse);

    // Periodic check every 10s as fallback
    const interval = setInterval(loadPending, 10000);

    return () => {
      socket.off('new-discount-request', onNewRequest);
      socket.off('new-fee-change-request', onNewRequest);
      socket.off('discount-response', onDiscountResponse);
      socket.off('fee-change-response', onDiscountResponse);
      clearInterval(interval);
    };
  }, []);

  if (requests.length === 0) return null;

  const current = requests[Math.min(currentIndex, requests.length - 1)];
  if (!current) return null;

  const isFeeChange = current.request_type === 'service_fee';

  const handleApprove = async () => {
    setSubmitting(true);
    try {
      await api.respondToDiscount(current.id, { action: 'approve' });
      setRequests(prev => prev.filter(r => r.id !== current.id));
      setIsModifying(false);
      setIsRejecting(false);
    } catch (err) {
      alert(err.message || (isFeeChange ? 'فشل في اعتماد سعر الصيانة' : 'فشل في اعتماد الخصم'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleModifySubmit = async (e) => {
    e.preventDefault();
    const val = Number(counterAmount);
    if (isNaN(val) || val < 0) {
      alert(isFeeChange ? 'يرجى إدخال سعر صيانة صالح' : 'يرجى إدخال مبلغ خصم صالح');
      return;
    }
    setSubmitting(true);
    try {
      await api.respondToDiscount(current.id, {
        action: 'modify',
        approved_discount: val,
        approved_fee: val,
        admin_notes: adminNote
      });
      setRequests(prev => prev.filter(r => r.id !== current.id));
      setIsModifying(false);
      setCounterAmount('');
      setAdminNote('');
    } catch (err) {
      alert(err.message || 'فشل في تعديل القيمة');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.respondToDiscount(current.id, {
        action: 'reject',
        admin_notes: rejectReason
      });
      setRequests(prev => prev.filter(r => r.id !== current.id));
      setIsRejecting(false);
      setRejectReason('');
    } catch (err) {
      alert(err.message || (isFeeChange ? 'فشل في رفض تعديل السعر' : 'فشل في رفض الخصم'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in font-sans">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-scale-up">
        
        {/* Header Bar */}
        <div className={`p-4 flex items-center justify-between text-white ${
          isFeeChange 
            ? 'bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700' 
            : 'bg-gradient-to-r from-amber-500 to-orange-600'
        }`}>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-xs">
              {isFeeChange ? <Wrench className="w-5 h-5 text-white" /> : <Percent className="w-5 h-5 text-white" />}
            </div>
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <span>{isFeeChange ? '⚡ طلب تعديل سعر ومصنعية صيانة' : 'طلب إذن خصم عاجل من مندوب'}</span>
                <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
              </div>
              <div className="text-[11px] text-white/80">
                {isFeeChange ? 'فني الصيانة بانتظار موافقتك على تعديل سعر المصنعية' : 'المندوب بانتظار موافقتك لإقفال الفاتورة'}
              </div>
            </div>
          </div>

          {requests.length > 1 && (
            <div className="flex items-center gap-1 bg-black/20 px-2.5 py-1 rounded-xl text-xs font-bold">
              <span>{currentIndex + 1}</span>
              <span>/</span>
              <span>{requests.length}</span>
              <div className="flex items-center gap-0.5 mr-1">
                <button
                  onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))}
                  disabled={currentIndex === 0}
                  className="p-1 hover:bg-white/20 rounded disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setCurrentIndex(prev => Math.min(requests.length - 1, prev + 1))}
                  disabled={currentIndex >= requests.length - 1}
                  className="p-1 hover:bg-white/20 rounded disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* Metadata Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-bold">
                <User className="w-3.5 h-3.5 text-blue-500" />
                <span>{isFeeChange ? 'فني الصيانة / المندوب:' : 'المندوب الطالب:'}</span>
              </div>
              <div className="font-black text-slate-900 text-sm">{current.rep_name}</div>
              <div className="text-[10px] text-slate-500 font-mono">{current.rep_phone}</div>
            </div>

            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-bold">
                <Store className="w-3.5 h-3.5 text-emerald-500" />
                <span>العميل المستفيد:</span>
              </div>
              <div className="font-black text-slate-900 text-sm truncate">{current.business_name || current.customer_name}</div>
              <div className="text-[10px] text-slate-500 truncate">{current.customer_name}</div>
            </div>

            {/* Device Info for Maintenance */}
            {isFeeChange && (current.device_model || current.serial_number) && (
              <div className="col-span-2 bg-indigo-50/70 p-3 rounded-2xl border border-indigo-200/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-indigo-600" />
                  <span className="font-bold text-indigo-950 text-xs">جهاز الصيانة: {current.device_model || 'غير محدد'}</span>
                </div>
                {current.serial_number && (
                  <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded-lg border border-indigo-200 text-indigo-700 font-bold">
                    سيريال: {current.serial_number}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Amounts Box */}
          {isFeeChange ? (
            <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-2xl p-4 space-y-2.5">
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-bold">سعر ومصنعية الصيانة الحالية:</span>
                <span className="font-black font-mono text-sm text-slate-900">{Number(current.old_value || 0).toFixed(2)} ج.م</span>
              </div>

              <div className="flex justify-between items-center text-indigo-900 border-t border-indigo-200/60 pt-2">
                <span className="font-black flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-indigo-600" />
                  <span>سعر المصنعية المطلوب من الفني:</span>
                </span>
                <span className="font-black font-mono text-lg text-indigo-700">
                  {Number(current.requested_value || 0).toFixed(2)} ج.م
                  <span className="text-xs font-normal text-slate-500 mr-1.5">
                    ({(Number(current.requested_value || 0) - Number(current.old_value || 0)) >= 0 ? '+' : ''}
                    {(Number(current.requested_value || 0) - Number(current.old_value || 0)).toFixed(2)} ج.م)
                  </span>
                </span>
              </div>

              {current.reason && (
                <div className="bg-white/90 p-2.5 rounded-xl border border-indigo-200 text-[11px] text-slate-700 mt-2">
                  <span className="font-bold text-indigo-800">سبب التعديل المذكور من الفني: </span>
                  <span>{current.reason}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 space-y-2.5">
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-bold">إجمالي الفاتورة قبل الخصم:</span>
                <span className="font-black font-mono text-sm text-slate-900">{Number(current.subtotal).toFixed(2)} ج.م</span>
              </div>

              <div className="flex justify-between items-center text-amber-900 border-t border-amber-200/60 pt-2">
                <span className="font-black flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-amber-600" />
                  <span>قيمة الخصم المطلوبة:</span>
                </span>
                <span className="font-black font-mono text-lg text-rose-600">
                  - {Number(current.requested_discount).toFixed(2)} ج.م
                  <span className="text-xs font-normal text-slate-500 mr-1.5">
                    ({Math.round((current.requested_discount / (current.subtotal || 1)) * 100)}%)
                  </span>
                </span>
              </div>

              <div className="flex justify-between items-center text-emerald-800 border-t border-amber-200/60 pt-2">
                <span className="font-bold">الصافي المقترح بعد الخصم:</span>
                <span className="font-black font-mono text-base text-emerald-700">
                  {Math.max(0, current.subtotal - current.requested_discount).toFixed(2)} ج.م
                </span>
              </div>

              {current.reason && (
                <div className="bg-white/90 p-2.5 rounded-xl border border-amber-200 text-[11px] text-slate-700 mt-2">
                  <span className="font-bold text-amber-800">سبب الخصم المذكور: </span>
                  <span>{current.reason}</span>
                </div>
              )}
            </div>
          )}

          {/* Modifying Panel (If Admin clicks 'Modify') */}
          {isModifying && (
            <form onSubmit={handleModifySubmit} className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 space-y-2.5 animate-fade-in">
              <div className="font-bold text-blue-900 text-xs flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  {isFeeChange 
                    ? 'تعديل سعر ومصنعية الصيانة المعتمدة وتحديد مبلغ بديل:' 
                    : 'تعديل قيمة الخصم المسموح بها وتحديد مبلغ بديل:'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-blue-800 block mb-1">
                    {isFeeChange ? 'سعر المصنعية المعتمد الجديد (ج.م) *' : 'الخصم المعتمد الجديد (ج.م) *'}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    required
                    value={counterAmount}
                    onChange={(e) => setCounterAmount(e.target.value)}
                    placeholder={isFeeChange ? "مثال: 150" : "مثال: 50"}
                    className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl text-xs font-bold font-mono text-slate-900"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-blue-800 block mb-1">ملاحظة للفني / المندوب (اختياري)</label>
                  <input
                    type="text"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder={isFeeChange ? "السعر المعتمد بناء على العطل..." : "الحد الأقصى للعميل هو 50 ج..."}
                    className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsModifying(false)}
                  className="px-3 py-1.5 text-slate-600 hover:bg-blue-100 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting || counterAmount === ''}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  اعتماد القيمة المعدلة
                </button>
              </div>
            </form>
          )}

          {/* Rejecting Panel (If Admin clicks 'Reject') */}
          {isRejecting && (
            <form onSubmit={handleRejectSubmit} className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 space-y-2.5 animate-fade-in">
              <div className="font-bold text-rose-900 text-xs flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                <span>
                  {isFeeChange 
                    ? 'تأكيد رفض تعديل سعر الصيانة (الإبقاء على السعر المسجل بأمر الشغل):' 
                    : 'تأكيد رفض الخصم بالكامل:'}
                </span>
              </div>

              <div>
                <label className="text-[10px] font-bold text-rose-800 block mb-1">
                  سبب الرفض الموجه {isFeeChange ? 'للفني' : 'للمندوب'} (اختياري):
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={isFeeChange ? "مثال: تم الاتفاق مع العميل مسبقاً على السعر..." : "مثال: السعر نهائي ولا يوجد هامش ربح..."}
                  className="w-full px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs text-slate-800"
                  autoFocus
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsRejecting(false)}
                  className="px-3 py-1.5 text-slate-600 hover:bg-rose-100 rounded-xl font-bold cursor-pointer"
                >
                  تراجع
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  تأكيد الرفض
                </button>
              </div>
            </form>
          )}

          {/* Action Buttons (When neither modifying nor rejecting) */}
          {!isModifying && !isRejecting && (
            <div className="grid grid-cols-3 gap-2 pt-2">
              <button
                type="button"
                onClick={handleApprove}
                disabled={submitting}
                className="py-3 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs shadow-md shadow-emerald-600/20 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{isFeeChange ? 'قبول السعر الجديد' : 'قبول الخصم'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCounterAmount(String(isFeeChange ? (current.requested_value || current.old_value || 0) : Math.round(current.requested_discount / 2)));
                  setIsModifying(true);
                  setIsRejecting(false);
                }}
                disabled={submitting}
                className="py-3 px-2 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs shadow-md shadow-blue-600/20 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all disabled:opacity-50"
              >
                <Edit3 className="w-4 h-4" />
                <span>{isFeeChange ? 'تحديد سعر آخر' : 'تعديل القيمة'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsRejecting(true);
                  setIsModifying(false);
                }}
                disabled={submitting}
                className="py-3 px-2 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl font-black text-xs shadow-md shadow-rose-600/20 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all disabled:opacity-50"
              >
                <X className="w-4 h-4" />
                <span>{isFeeChange ? 'رفض التعديل' : 'رفض الخصم'}</span>
              </button>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
