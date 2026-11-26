import React, { useState, useEffect } from 'react';
import Modal from './Modal';
import { 
  CheckCircle2, AlertCircle, Clock, FileText, 
  History, ArrowRightLeft, ShieldAlert, Sparkles, Loader2 
} from 'lucide-react';
import { api } from '../services/api';

export default function StatusChangeModal({
  isOpen,
  onClose,
  entityType = 'customer', // 'customer' | 'supplier' | 'product'
  entityId,
  entityName = '',
  currentStatus = 'active',
  currentNote = '',
  lastUpdatedAt = null,
  onStatusUpdated,
  apiCall
}) {
  const [targetStatus, setTargetStatus] = useState('active');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Set default target status to the opposite on open
  useEffect(() => {
    if (isOpen) {
      const initialTarget = currentStatus === 'active' ? 'inactive' : 'active';
      setTargetStatus(initialTarget);
      setReason('');
      setError('');
      setShowHistory(false);
      setLogs([]);
    }
  }, [isOpen, currentStatus]);

  const loadHistory = async () => {
    if (!entityId) return;
    setLoadingLogs(true);
    try {
      const res = await api.getStatusLogs(entityType, entityId);
      if (res.success) {
        setLogs(res.logs || []);
      }
    } catch (err) {
      console.warn('Failed to load status logs:', err);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleToggleHistory = () => {
    if (!showHistory && logs.length === 0) {
      loadHistory();
    }
    setShowHistory(!showHistory);
  };

  const entityTypeLabel = {
    customer: 'العميل',
    supplier: 'المورد',
    product: 'المنتج'
  }[entityType] || 'العنصر';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (targetStatus === currentStatus && !reason.trim()) {
      setError('يرجى اختيار حالة جديدة أو كتابة ملاحظة لتحديث السبب');
      return;
    }

    setLoading(true);
    setError('');

    try {
      let res;
      if (apiCall) {
        res = await apiCall(entityId, {
          status: targetStatus,
          status_note: reason.trim()
        });
      } else if (entityType === 'customer') {
        res = await api.updateCustomerStatus(entityId, {
          status: targetStatus,
          status_note: reason.trim()
        });
      } else if (entityType === 'supplier') {
        res = await api.updateSupplierStatus(entityId, {
          status: targetStatus,
          status_note: reason.trim()
        });
      } else if (entityType === 'product') {
        res = await api.updateProductStatus(entityId, {
          status: targetStatus,
          status_note: reason.trim()
        });
      }

      if (res && res.success) {
        if (onStatusUpdated) {
          onStatusUpdated(res.customer || res.supplier || res.product || res);
        }
        onClose();
      } else {
        setError(res?.message || 'فشل في تحديث الحالة');
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`تغيير حالة ${entityTypeLabel}: ${entityName}`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Current Status Pill Readout */}
        <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-2xl">
          <div className="text-xs text-slate-500">الحالة الحالية:</div>
          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
            currentStatus === 'active'
              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
              : 'bg-rose-100 text-rose-800 border border-rose-300'
          }`}>
            {currentStatus === 'active' ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>نشط حالياً</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                <span>غير نشط حالياً</span>
              </>
            )}
          </span>
        </div>

        {/* Last Recorded Note if exists */}
        {currentNote && (
          <div className="p-2.5 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs text-amber-900 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-amber-800">
              <span className="flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-amber-600" />
                <span>آخر سبب تغيير مسجل:</span>
              </span>
              {lastUpdatedAt && (
                <span className="text-[10px] text-amber-600 font-normal">
                  {new Date(lastUpdatedAt).toLocaleDateString('ar-EG')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-700 font-medium italic pr-4">
              "{currentNote}"
            </p>
          </div>
        )}

        {/* Target Status Choice Selection */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-2">
            اختر الحالة الجديدة المطلوبة:
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setTargetStatus('active')}
              className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between ${
                targetStatus === 'active'
                  ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/30 text-emerald-950 shadow-xs'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-black flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>نشط (Active)</span>
                </span>
                {targetStatus === 'active' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
                )}
              </div>
              <p className="text-[10px] text-slate-500 leading-tight">
                متاح ومفعل للتعامل اليومي وإصدار الفواتير والعمليات
              </p>
            </button>

            <button
              type="button"
              onClick={() => setTargetStatus('inactive')}
              className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between ${
                targetStatus === 'inactive'
                  ? 'bg-rose-50 border-rose-500 ring-2 ring-rose-500/30 text-rose-950 shadow-xs'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-black flex items-center gap-1.5 text-rose-700">
                  <AlertCircle className="w-4 h-4" />
                  <span>غير نشط (Inactive)</span>
                </span>
                {targetStatus === 'inactive' && (
                  <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span>
                )}
              </div>
              <p className="text-[10px] text-slate-500 leading-tight">
                إيقاف مؤقت أو تعليق، يظهر كحساب معطل في النظام
              </p>
            </button>
          </div>
        </div>

        {/* Reason / Note Textarea */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            <span>ملاحظة وسبب تغيير الحالة</span>
            <span className="text-rose-500 font-bold mr-1">*</span>
          </label>
          <textarea
            rows="3"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              targetStatus === 'inactive'
                ? 'وضح سبب الإيقاف (مثال: تأخر متكرر في السداد، إيقاف توريد الموديل من المصنع، إغلاق المحل مؤقتاً...)'
                : 'وضح سبب التنشيط (مثال: تمت تسوية المديونية، توفرت كميات جديدة، استئناف التعامل التجاري...)'
            }
            className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden text-slate-800 placeholder:text-slate-400"
          />
          <p className="text-[10px] text-slate-400 mt-1">
            يتم تسجيل هذه الملاحظة في السجل الدائم مع اسم المستخدم وتاريخ التعديل للرجوع إليها في أي وقت.
          </p>
        </div>

        {/* Change Logs Accordion */}
        <div className="pt-1">
          <button
            type="button"
            onClick={handleToggleHistory}
            className="text-[11px] font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1 cursor-pointer transition-colors"
          >
            <History className="w-3.5 h-3.5" />
            <span>{showHistory ? 'إخفاء سجل التغييرات السابق' : 'عرض سجل أسباب التغيير السابقة لهذا العنصر'}</span>
          </button>

          {showHistory && (
            <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl max-h-40 overflow-y-auto space-y-2">
              {loadingLogs ? (
                <div className="text-center py-2 text-xs text-slate-400">جاري تحميل السجل...</div>
              ) : logs.length === 0 ? (
                <div className="text-center py-2 text-xs text-slate-400">لا توجد حركات تغيير حالة سابقة مسجلة.</div>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className="text-[11px] pb-1.5 border-b border-slate-200/60 last:border-0 last:pb-0">
                    <div className="flex items-center justify-between text-slate-500 text-[10px]">
                      <span>{log.user_name || 'المدير'}</span>
                      <span>{new Date(log.created_at).toLocaleDateString('ar-EG')} {new Date(log.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className="font-bold text-slate-800 mt-0.5">
                      تحويل إلى: {log.new_status === 'active' ? '🟢 نشط' : '🔴 غير نشط'}
                    </div>
                    {log.reason && (
                      <div className="text-slate-600 text-[10px] mt-0.5 italic">
                        "{log.reason}"
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={loading || !reason.trim()}
            className={`px-5 py-2 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              targetStatus === 'active'
                ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20'
                : 'bg-rose-600 hover:bg-rose-700 shadow-rose-500/20'
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري الحفظ...</span>
              </>
            ) : (
              <>
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>تأكيد تغيير الحالة</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
