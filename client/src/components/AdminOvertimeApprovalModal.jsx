import React, { useState, useEffect } from 'react';
import { 
  Sparkles, CheckCircle2, XCircle, Clock, 
  User, AlertCircle, X, ShieldCheck 
} from 'lucide-react';
import { api, socket } from '../services/api';
import { formatTime12hAr } from '../utils/shiftTime';

export default function AdminOvertimeApprovalModal() {
  const [pendingRequests, setPendingRequests] = useState([]);
  const [selectedHours, setSelectedHours] = useState(1);
  const [customHours, setCustomHours] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fetchPending = async () => {
    try {
      const res = await api.getPendingOvertimeRequests();
      if (res.success) {
        setPendingRequests(res.requests || []);
      }
    } catch (err) {
      console.error('Error fetching pending overtime:', err);
    }
  };

  useEffect(() => {
    fetchPending();

    if (!socket) return;
    const handleNewRequest = () => {
      fetchPending();
    };

    socket.on('overtime_request_submitted', handleNewRequest);
    return () => {
      socket.off('overtime_request_submitted', handleNewRequest);
    };
  }, []);

  if (!pendingRequests || pendingRequests.length === 0) {
    return null;
  }

  const currentReq = pendingRequests[0];
  const effectiveHours = customHours ? parseFloat(customHours) || 1 : selectedHours;

  const calculateExpiresAtTime = () => {
    const expDate = new Date(Date.now() + effectiveHours * 3600 * 1000);
    return expDate.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  };

  const handleRespond = async (status) => {
    setSubmitting(true);
    setError('');
    try {
      const res = await api.respondOvertimeRequest(currentReq.id, {
        status,
        approved_hours: status === 'approved' ? effectiveHours : 0,
        admin_notes: adminNotes.trim()
      });

      if (res.success) {
        setPendingRequests(prev => prev.filter(r => r.id !== currentReq.id));
        setAdminNotes('');
        setCustomHours('');
        setSelectedHours(1);
      } else {
        setError(res.message || 'فشل تسجيل الرد');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in" dir="rtl">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 relative overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
        
        {/* Glow ambient background */}
        <div className="absolute -top-20 -left-20 w-40 h-40 rounded-full blur-3xl opacity-20 bg-indigo-500"></div>

        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-xs">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                طلب إذن وقت إضافي (Overtime)
              </h3>
              <span className="text-[11px] text-slate-400">
                {pendingRequests.length > 1 ? `يوجد ${pendingRequests.length} طلبات معلقة` : 'طلب معلق بانتظار قرارك'}
              </span>
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-3 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Employee Card */}
        <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 space-y-2 mb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center">
                {currentReq.user_name ? currentReq.user_name.charAt(0) : 'U'}
              </div>
              <div>
                <div className="text-xs font-black text-slate-900 dark:text-white">
                  {currentReq.user_name}
                </div>
                <div className="text-[10px] text-slate-400">
                  {currentReq.employee_job_title || currentReq.user_role}
                </div>
              </div>
            </div>
            <div className="text-left text-[11px] font-bold text-slate-500 dark:text-slate-400">
              نهاية دوامه: {formatTime12hAr(currentReq.work_end_time || '17:00')}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">سبب طلب العمل الإضافي:</span>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
              "{currentReq.reason || 'لم يتم ذكر سبب'}"
            </div>
          </div>
        </div>

        {/* Hours Selection */}
        <div className="space-y-2 mb-4">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
            حدد عدد ساعات العمل الإضافي المصرح بها:
          </label>
          <div className="grid grid-cols-5 gap-1.5">
            {[0.5, 1, 1.5, 2, 3].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => { setSelectedHours(h); setCustomHours(''); }}
                className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  !customHours && selectedHours === h
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {h} س
              </button>
            ))}
          </div>

          {/* Computed Expiry Preview */}
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 rounded-xl text-xs text-indigo-900 dark:text-indigo-200 flex items-center justify-between">
            <span className="text-[11px] text-indigo-700 dark:text-indigo-400">مصرح له بالعمل حتى:</span>
            <span className="font-black font-mono text-sm">{calculateExpiresAtTime()}</span>
          </div>
          <span className="text-[10px] text-slate-400 block">
            * يمكن للموظف إنهاء العمل وتسجيل الانصراف بالبصمة في أي وقت قبل انتهاء هذا الموعد.
          </span>
        </div>

        {/* Notes (Optional) */}
        <div className="mb-5">
          <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
            ملاحظات المدير (اختياري):
          </label>
          <input
            type="text"
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            placeholder="مثال: يرجى التركيز على طلبيات العملاء العاجلة فقط..."
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleRespond('rejected')}
            className="flex-1 py-3 px-4 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <XCircle className="w-4 h-4" />
            <span>رفض وإلزام بالانصراف</span>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => handleRespond('approved')}
            className="flex-2 py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black shadow-lg shadow-indigo-600/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'جاري الاعتماد...' : `موافقة واعتماد (${effectiveHours} س)`}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
