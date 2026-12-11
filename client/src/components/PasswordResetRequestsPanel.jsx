import React, { useCallback, useEffect, useState } from 'react';
import { api, socket } from '../services/api';
import { KeyRound, RefreshCw, ShieldCheck, Eye, EyeOff, X, CheckCircle2, Clock } from 'lucide-react';

/**
 * Shows the pending "forgot password" requests and lets an admin set a new password
 * (or dismiss the request). Hidden entirely when there is nothing to review.
 */
export default function PasswordResetRequestsPanel() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [activeRequest, setActiveRequest] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getPasswordResetRequests();
      if (res?.success) setRequests(res.requests || []);
    } catch (err) {
      setError(err.message || 'تعذر جلب طلبات استعادة كلمة المرور');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deferred one tick: the initial fetch must not set state synchronously inside the effect.
    const timer = setTimeout(loadRequests, 0);
    const onRequested = () => loadRequests();
    socket.on('password-reset-requested', onRequested);
    return () => {
      clearTimeout(timer);
      socket.off('password-reset-requested', onRequested);
    };
  }, [loadRequests]);

  const openReset = (request) => {
    setActiveRequest(request);
    setNewPassword('');
    setShowPassword(false);
    setError('');
    setNotice('');
  };

  const submitReset = async (e) => {
    e.preventDefault();
    if (!activeRequest) return;
    if (newPassword.trim().length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await api.resolvePasswordResetRequest(activeRequest.id, { action: 'reset', new_password: newPassword.trim() });
      setNotice(res?.message || 'تم تعيين كلمة المرور');
      setActiveRequest(null);
      await loadRequests();
    } catch (err) {
      setError(err.message || 'تعذر تعيين كلمة المرور');
    } finally {
      setSaving(false);
    }
  };

  const dismissRequest = async (request) => {
    setSaving(true);
    setError('');
    try {
      await api.resolvePasswordResetRequest(request.id, { action: 'dismiss' });
      await loadRequests();
    } catch (err) {
      setError(err.message || 'تعذر تجاهل الطلب');
    } finally {
      setSaving(false);
    }
  };

  const formatWhen = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  };

  if (requests.length === 0 && !notice && !error) return null;

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-black text-amber-900">طلبات استعادة كلمة المرور</h3>
            <p className="text-[11px] text-amber-700">
              {requests.length > 0 ? `${requests.length} طلب بانتظار المراجعة` : 'لا توجد طلبات جديدة'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadRequests}
          className="p-2 rounded-lg text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
          title="تحديث القائمة"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {notice && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">{error}</div>
      )}

      {requests.map((request) => (
        <div key={request.id} className="bg-white border border-amber-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800 truncate">
              {request.user_name || request.username}
              <span className="text-slate-400 font-normal"> ({request.username})</span>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-slate-500 mt-0.5">
              <Clock className="w-3 h-3" />
              <span>{formatWhen(request.requested_at)}</span>
              {request.phone ? <span className="mr-2">• {request.phone}</span> : null}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openReset(request)}
              className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-1"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>تعيين كلمة مرور</span>
            </button>
            <button
              type="button"
              onClick={() => dismissRequest(request)}
              disabled={saving}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              تجاهل
            </button>
          </div>
        </div>
      ))}

      {activeRequest && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setActiveRequest(null)}
              className="absolute top-3 left-3 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
            <h2 className="text-sm font-bold text-slate-900 mb-1">تعيين كلمة مرور جديدة</h2>
            <p className="text-[11px] text-slate-500 mb-4">
              للحساب: <span className="font-bold">{activeRequest.user_name || activeRequest.username}</span> — ستُلغى جلساته الحالية.
            </p>
            <form onSubmit={submitReset} className="space-y-3">
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="كلمة المرور الجديدة (6 أحرف على الأقل)"
                  autoComplete="new-password"
                  className="w-full pl-11 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:bg-white text-slate-800 font-semibold"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2 top-2 p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveRequest(null)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ كلمة المرور'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
