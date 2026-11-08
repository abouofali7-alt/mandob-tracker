import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Key, CheckCircle2, AlertCircle, ExternalLink, X, Eye, EyeOff, ShieldCheck, Sparkles } from 'lucide-react';

export default function MapboxKeyModal({ onClose, onTokenSaved }) {
  const [token, setToken] = useState('');
  const [currentToken, setCurrentToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    api.getMapboxToken()
      .then((res) => {
        if (res.success && res.token) {
          setCurrentToken(res.token);
          setToken(res.token);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (tokenToSave = token) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await api.saveMapboxToken(tokenToSave);
      if (res.success) {
        setCurrentToken(res.token || '');
        setToken(res.token || '');
        setStatusMsg({ type: 'success', text: res.message });
        if (onTokenSaved) onTokenSaved(res.token || '');
        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setStatusMsg({ type: 'error', text: res.message || 'فشل حفظ التوكن' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'حدث خطأ في الاتصال بالسيرفر' });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = () => {
    if (window.confirm('هل تريد مسح توكن Mapbox والعودة للوضع التلقائي؟')) {
      handleSave('');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
        {/* Header */}
        <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-600/30 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <Sparkles className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">إعدادات خرائط Mapbox المتطورة</h3>
              <p className="text-xs text-slate-400">Mapbox GL JS (Vector 3D Maps)</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 text-xs text-slate-700">
          {/* Current Status Pill */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="font-bold text-slate-600">حالة الربط الحالية:</span>
            {currentToken ? (
              <span className="px-3 py-1 rounded-full font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>توكن Mapbox مفعّل 🚀</span>
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                <span>الوضع التلقائي الافتراضي</span>
              </span>
            )}
          </div>

          {/* Quick Guidance Box */}
          <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 space-y-2 text-emerald-950">
            <div className="font-bold flex items-center gap-1.5 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>تسجيل مجاني 100% بدون أي فيزا وبدون بطاقة بنكية:</span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-emerald-900">
              <li>
                افتح رابط التسجيل المباشر: {' '}
                <a
                  href="https://account.mapbox.com/auth/signup/"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold underline text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-0.5"
                >
                  <span>mapbox.com/signup</span>
                  <ExternalLink className="w-3 h-3 inline" />
                </a>
              </li>
              <li>سجل بالبريد الإلكتروني واختر كلمة مرور (لا يطلب أي بيانات بنكية إطلاقاً).</li>
              <li>في لوحة التحكم الرئيسية انسخ <b>Default public token</b> (يبدأ بـ <code>pk.eyJ...</code>).</li>
            </ol>
            <div className="text-[10px] text-emerald-700 bg-emerald-100/60 p-2 rounded-xl mt-1">
              🎁 يشمل <b>50,000 استعراض خريطة مجاناً كل شهر</b> بدون أي رسوم.
            </div>
          </div>

          {/* Token Input */}
          <div className="space-y-2">
            <label className="font-bold text-slate-800 flex items-center justify-between">
              <span>توكن الوصول (Access Token):</span>
              <span className="text-slate-400 font-normal text-[11px]">يبدأ بـ pk.eyJ...</span>
            </label>
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="pk.eyJ1..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Status Message */}
          {statusMsg && (
            <div
              className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                statusMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {statusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{statusMsg.text}</span>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {currentToken ? (
            <button
              type="button"
              onClick={handleClear}
              disabled={saving}
              className="px-3.5 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold text-xs transition-colors cursor-pointer"
            >
              مسح التوكن
            </button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => handleSave(token)}
              disabled={saving || !token.trim()}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-blue-500/20 cursor-pointer flex items-center gap-1.5"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ وتفعيل Mapbox 🚀'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
