import React, { useEffect, useState } from 'react';
import { Download, X, Share, PlusSquare, Smartphone } from 'lucide-react';
import {
  isInstalled,
  canPrompt,
  promptInstall,
  subscribeInstall,
  isIos
} from '../utils/pwaInstall';

const SESSION_DISMISS_KEY = 'install_banner_dismissed_session';

/**
 * Offers installation on every visit until the app is actually installed, then disappears for
 * good. iOS Safari has no install event, so there we show the manual Share -> Add to Home
 * Screen steps instead.
 */
export default function InstallAppBanner() {
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState('prompt'); // 'prompt' | 'ios' | 'manual'
  const [showSteps, setShowSteps] = useState(false);
  const [installing, setInstalling] = useState(false);

  const refresh = () => {
    if (isInstalled()) {
      setVisible(false);
      return;
    }
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(SESSION_DISMISS_KEY) === '1';
    } catch {
      dismissed = false;
    }
    if (dismissed) return;

    setMode(canPrompt() ? 'prompt' : isIos() ? 'ios' : 'manual');
    setVisible(true);
  };

  useEffect(() => {
    refresh();
    const unsubscribe = subscribeInstall(refresh);
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismissForSession = () => {
    try {
      sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    } catch {
      // ignore
    }
    setVisible(false);
  };

  const handleInstall = async () => {
    if (canPrompt()) {
      setInstalling(true);
      await promptInstall();
      setInstalling(false);
      refresh();
      return;
    }
    setShowSteps(true);
  };

  if (!visible) return null;

  return (
    <>
      <div className="fixed bottom-3 inset-x-3 z-50">
        <div className="max-w-3xl mx-auto bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 text-white rounded-2xl shadow-2xl px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black truncate">ثبّت التطبيق على جهازك</div>
              <div className="text-[10px] text-blue-100 truncate">
                يفتح أسرع، ويعمل بدون شريط المتصفح — ولن يظهر هذا الخيار بعد التثبيت.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstall}
              disabled={installing}
              className="px-3 py-1.5 bg-white text-blue-800 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{installing ? 'جاري...' : mode === 'prompt' ? 'تثبيت' : 'طريقة التثبيت'}</span>
            </button>
            <button
              type="button"
              onClick={dismissForSession}
              className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
              aria-label="إخفاء الآن"
              title="إخفاء الآن (سيظهر مرة أخرى في زيارتك القادمة)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {showSteps && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl p-5 relative">
            <button
              type="button"
              onClick={() => setShowSteps(false)}
              className="absolute top-3 left-3 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>

            <h2 className="text-sm font-bold text-slate-900 mb-1">تثبيت التطبيق يدوياً</h2>
            <p className="text-[11px] text-slate-500 mb-4">
              متصفحك لا يسمح بالطلب المباشر، والخطوات بسيطة:
            </p>

            <ol className="space-y-3 text-xs text-slate-700">
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">1</span>
                <span className="flex items-center gap-1 flex-wrap">
                  اضغط زر المشاركة
                  <Share className="w-3.5 h-3.5 text-blue-600" />
                  في أسفل أو أعلى المتصفح.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">2</span>
                <span className="flex items-center gap-1 flex-wrap">
                  اختر «إضافة إلى الشاشة الرئيسية»
                  <PlusSquare className="w-3.5 h-3.5 text-blue-600" />
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">3</span>
                <span>اضغط «إضافة» — وسيختفي هذا الشريط نهائياً.</span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowSteps(false)}
              className="mt-5 w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
