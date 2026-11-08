import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Key, CheckCircle2, AlertCircle, ExternalLink, X, Eye, EyeOff, ShieldCheck } from 'lucide-react';

export default function GoogleMapsKeyModal({ onClose, onKeySaved }) {
  const [key, setKey] = useState('');
  const [currentKey, setCurrentKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    api.getGoogleMapsKey()
      .then((res) => {
        if (res.success && res.key) {
          setCurrentKey(res.key);
          setKey(res.key);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (keyToSave = key) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await api.saveGoogleMapsKey(keyToSave);
      if (res.success) {
        setCurrentKey(res.key || '');
        setKey(res.key || '');
        setStatusMsg({ type: 'success', text: res.message });
        if (onKeySaved) onKeySaved(res.key || '');
        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setStatusMsg({ type: 'error', text: res.message || 'فشل حفظ المفتاح' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'حدث خطأ في الاتصال بالسيرفر' });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = () => {
    if (window.confirm('هل تريد مسح المفتاح والعودة للوضع البديل التلقائي؟')) {
      handleSave('');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
        {/* Header */}
        <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Key className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">إعدادات خرائط Google الرسمية</h3>
              <p className="text-xs text-slate-400">Google Maps JavaScript API SDK</p>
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
            {currentKey ? (
              <span className="px-3 py-1 rounded-full font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>مفتاح Google Maps مفعّل</span>
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                <span>الوضع البديل التلقائي</span>
              </span>
            )}
          </div>

          {/* Key Input */}
          <div className="space-y-2">
            <label className="font-bold text-slate-800 flex items-center justify-between">
              <span>مفتاح الـ API Key:</span>
              <a
                href="https://console.cloud.google.com/google/maps-apis/credentials"
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline flex items-center gap-1 font-normal text-[11px]"
              >
                <span>استخراج مفتاح مجاني من Google</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              جوجل توفر رصيداً مجانياً شهرياً متجدداً بقيمة <b>$200</b> يكفي لتشغيل ومتابعة آلاف الرحلات بدون أي تكلفة.
            </p>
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

          {/* Quick Guide */}
          <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-3.5 space-y-1.5 text-blue-900">
            <div className="font-bold flex items-center gap-1.5 text-xs text-blue-800">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>خطوات الحصول على المفتاح في دقيقتين:</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] text-blue-800">
              <li>ادخل إلى حساب Google Cloud Console.</li>
              <li>قم بتفعيل خدمة <b>Maps JavaScript API</b>.</li>
              <li>انسخ المفتاح الذي يبدأ بـ <code>AIzaSy...</code> والصقه هنا.</li>
            </ol>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {currentKey ? (
            <button
              type="button"
              onClick={handleClear}
              disabled={saving}
              className="px-3.5 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold text-xs transition-colors cursor-pointer"
            >
              مسح المفتاح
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
              onClick={() => handleSave(key)}
              disabled={saving || !key.trim()}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-blue-500/20 cursor-pointer flex items-center gap-1.5"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ وتفعيل خرائط Google'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
