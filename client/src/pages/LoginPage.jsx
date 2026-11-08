import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { Truck, Shield, User, Lock, ArrowLeft, KeyRound } from 'lucide-react';

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const passwordInputRef = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password) {
      setError('يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err.message || 'فشل تسجيل الدخول، تأكد من صحة البيانات');
    } finally {
      setLoading(false);
    }
  };

  // Only fills username and requires typing the password manually!
  const selectRole = (u) => {
    setUsername(u);
    setPassword('');
    setError('');
    if (passwordInputRef.current) {
      passwordInputRef.current.focus();
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-900 via-slate-800 to-blue-950 flex flex-col justify-center items-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-8 border border-slate-100">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-white mx-auto shadow-lg shadow-blue-500/30 mb-4">
            <Truck className="w-9 h-9" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">نظام متابعة المناديب</h1>
          <p className="text-xs text-slate-500 mt-1">تسجيل الدخول الآمن لإدارة المخزن والتتبع والعهدة</p>
        </div>

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-2">
            <span>⚠️</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">اسم المستخدم</label>
            <div className="relative">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="أدخل اسم المستخدم"
                className="w-full pl-3 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all text-slate-800 font-semibold"
                required
              />
              <User className="w-5 h-5 text-slate-400 absolute right-3 top-3.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">كلمة المرور (مطلوبة)</label>
            <div className="relative">
              <input
                ref={passwordInputRef}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="أدخل كلمة المرور الخاصة بك"
                className="w-full pl-3 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all text-slate-800 font-semibold"
                required
              />
              <Lock className="w-5 h-5 text-slate-400 absolute right-3 top-3.5" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-lg shadow-blue-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-sm"
          >
            {loading ? (
              <span>جاري التحقق...</span>
            ) : (
              <>
                <span>دخول النظام</span>
                <ArrowLeft className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Quick select username only (forces entering password) */}
        <div className="mt-8 pt-6 border-t border-slate-100">
          <div className="text-xs text-center text-slate-400 font-medium mb-3">اختر الحساب لكتابة الباسوورد</div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => selectRole('admin')}
              className={`p-3 text-xs border rounded-xl font-medium flex flex-col items-center gap-1 transition-all cursor-pointer ${
                username === 'admin' 
                  ? 'bg-blue-50 border-blue-400 text-blue-800 font-bold' 
                  : 'bg-slate-50 hover:bg-blue-50/50 border-slate-200 text-slate-700'
              }`}
            >
              <Shield className="w-4 h-4 text-blue-600" />
              <span>المدير (admin)</span>
              <span className="text-[10px] text-slate-400">يتطلب باسوورد</span>
            </button>
            <button
              type="button"
              onClick={() => selectRole('rep1')}
              className={`p-3 text-xs border rounded-xl font-medium flex flex-col items-center gap-1 transition-all cursor-pointer ${
                username === 'rep1' 
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-bold' 
                  : 'bg-slate-50 hover:bg-emerald-50/50 border-slate-200 text-slate-700'
              }`}
            >
              <Truck className="w-4 h-4 text-emerald-600" />
              <span>المندوب (rep1)</span>
              <span className="text-[10px] text-slate-400">يتطلب باسوورد</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
