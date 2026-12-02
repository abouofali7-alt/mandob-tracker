import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, Lock, Key, CheckCircle2, XCircle, Clock, 
  Send, RefreshCw, AlertCircle, Sparkles, Check, X
} from 'lucide-react';
import { api, socket, apiFetch } from '../services/api';
import Modal from './Modal';

export default function ManagerActionModal({
  isOpen,
  onClose,
  actionType = 'edit', // 'edit' | 'delete' | 'clock_out'
  resourceName = 'item',
  resourceId = '',
  resourceTitle = '',
  onAuthorized
}) {
  const [tab, setTab] = useState('request'); // 'request' | 'pin'
  const [reason, setReason] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [requestId, setRequestId] = useState(null);
  const [status, setStatus] = useState('idle'); // 'idle' | 'pending' | 'approved' | 'rejected'
  const [errorMsg, setErrorMsg] = useState('');

  // Reset modal state whenever opened for a fresh action
  useEffect(() => {
    if (isOpen) {
      setStatus('idle');
      setRequestId(null);
      setReason('');
      setAdminPassword('');
      setErrorMsg('');
    }
  }, [isOpen, actionType, resourceId]);

  // Socket listener + fallback polling for live resolution
  useEffect(() => {
    if (!requestId) return;
    let resolved = false;

    function handleDecision(data) {
      if (resolved) return;
      if (data.status === 'approved') {
        resolved = true;
        setStatus('approved');
        setTimeout(() => {
          if (onAuthorized) onAuthorized(data.token);
          onClose();
        }, 800);
      } else if (data.status === 'rejected') {
        resolved = true;
        setStatus('rejected');
        setErrorMsg('رفض المدير العام هذا الإجراء.');
      }
    }

    function onResolved(data) {
      if (Number(data.id) === Number(requestId)) {
        handleDecision(data);
      }
    }

    const eventName = `action-request-resolved-${requestId}`;
    socket.on(eventName, onResolved);

    const pollInterval = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/action-requests/status/${requestId}`, { bypassCache: true });
        if (res?.success && res.request && res.request.status !== 'pending') {
          handleDecision(res.request);
        }
      } catch (e) {}
    }, 4000);

    return () => {
      socket.off(eventName, onResolved);
      clearInterval(pollInterval);
    };
  }, [requestId, onAuthorized, onClose]);

  const handleSendRequest = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.requestActionPermission({
        action_type: actionType,
        resource_name: resourceName,
        resource_id: resourceId,
        resource_title: resourceTitle,
        reason
      });

      if (res.success) {
        setRequestId(res.request_id);
        setStatus('pending');
      } else {
        setErrorMsg(res.message || 'فشل في إرسال طلب الإذن');
      }
    } catch (err) {
      setErrorMsg(err.message || 'خطأ في الاتصال بالسيرفر');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPin = async (e) => {
    e.preventDefault();
    if (!adminPassword) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.verifyActionPin({
        admin_password: adminPassword,
        action_type: actionType,
        resource_name: resourceName,
        resource_id: resourceId,
        resource_title: resourceTitle
      });

      if (res.success && res.token) {
        setStatus('approved');
        setTimeout(() => {
          if (onAuthorized) onAuthorized(res.token);
          onClose();
        }, 800);
      } else {
        setErrorMsg(res.message || 'فشل التحقق من كلمة المرور');
      }
    } catch (err) {
      setErrorMsg(err.message || 'كلمة المرور غير صحيحة');
    } finally {
      setLoading(false);
    }
  };

  const isDelete = actionType === 'delete';
  const isClockOut = actionType === 'clock_out';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        isClockOut
          ? 'طلب إذن تسجيل انصراف (موافقة المدير مطلوبة)'
          : isDelete
          ? 'تأكيد الحذف (موافقة المدير مطلوبة)'
          : 'إذن التعديل (موافقة المدير مطلوبة)'
      }
      maxWidth="max-w-md"
      zIndex="z-[70]"
    >
      <div className="space-y-4">
        {/* Header Banner */}
        <div className={`p-4 rounded-2xl border flex items-start gap-3 ${
          isDelete
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : isClockOut
            ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <ShieldAlert className={`w-5 h-5 shrink-0 mt-0.5 ${
            isDelete ? 'text-rose-600' : isClockOut ? 'text-indigo-600' : 'text-amber-600'
          }`} />
          <div className="text-xs">
            <div className="font-bold text-sm mb-1">
              {isClockOut ? 'طلب إذن تسجيل انصراف من الدوام' : isDelete ? 'طلب إذن حذف عنصر' : 'طلب إذن تعديل بيانات'}
            </div>
            <div>
              {isClockOut ? 'الموظف / الإجراء:' : 'العنصر المستهدف:'}{' '}
              <strong className="font-bold underline">{resourceTitle || resourceName}</strong>
            </div>
            <p className="text-[11px] mt-1 opacity-80">
              {isClockOut
                ? 'يتطلب تسجيل الانصراف موافقة واعتماد المدير العام أولاً قبل مسح البصمة والتقاط الصورة، حتى في موعد الانصراف الرسمي.'
                : 'لحماية البيانات ودقة الحسابات، يتطلب هذا الإجراء موافقة واعتماد المدير العام.'}
            </p>
          </div>
        </div>

        {/* Error notification */}
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 text-xs font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Status Pending Banner */}
        {status === 'pending' && (
          <div className="p-5 bg-indigo-50 border border-indigo-200 rounded-2xl text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto animate-pulse">
              <Clock className="w-5 h-5" />
            </div>
            <div className="text-xs font-bold text-indigo-900">
              تم إرسال طلب الإذن للمدير العام لحظياً
            </div>
            <p className="text-[11px] text-indigo-700">
              يرجى الانتظار، ستفتح الشاشة تلقائياً فور موافقة المدير من جهازه...
            </p>
            <div className="flex items-center justify-center gap-2 text-[10px] text-slate-400">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
              <span>جاري مراقبة استجابة المدير...</span>
            </div>
          </div>
        )}

        {/* Status Approved Banner */}
        {status === 'approved' && (
          <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-emerald-900">
              تم منح الإذن من المدير العام بنجاح!
            </div>
            <p className="text-xs text-emerald-700">جاري متابعة تنفيذ الإجراء...</p>
          </div>
        )}

        {/* Navigation Tabs (if idle or rejected) */}
        {status !== 'pending' && status !== 'approved' && (
          <>
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setTab('request')}
                className={`flex-1 py-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  tab === 'request' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>إرسال إشعار للمدير (عن بُعد)</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('pin')}
                className={`flex-1 py-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  tab === 'pin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Key className="w-3.5 h-3.5" />
                <span>تفويض فوري بكلمة مرور المدير</span>
              </button>
            </div>

            {/* Tab 1: Remote Request */}
            {tab === 'request' && (
              <form onSubmit={handleSendRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    سبب {isClockOut ? 'الانصراف' : isDelete ? 'الحذف' : 'التعديل'} (اختياري)
                  </label>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={
                      isClockOut
                        ? 'مثال: انتهاء موعد الدوام الرسمي، ظرف طارئ، إنهاء كافة المهام...'
                        : 'مثال: تصحيح خطأ إملائي، تصحيح سعر متفق عليه...'
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:border-indigo-600"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 text-slate-500 hover:bg-slate-100 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-indigo-100 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{loading ? 'جاري الإرسال...' : 'إرسال طلب الإذن للمدير'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Tab 2: Immediate Password */}
            {tab === 'pin' && (
              <form onSubmit={handleVerifyPin} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    كلمة مرور المدير العام الحاضر
                  </label>
                  <input
                    type="password"
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="أدخل كلمة مرور المدير..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:border-indigo-600 font-mono"
                    autoFocus
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    إذا كان المدير متواجداً بجانبك، يمكنه كتابة كلمة مروره لمنح الإذن فورياً.
                  </p>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 text-slate-500 hover:bg-slate-100 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !adminPassword}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{loading ? 'جاري التحقق...' : 'تأكيد ومنح الإذن فورياً'}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
