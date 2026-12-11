import React, { useCallback, useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Send, X, AlertTriangle } from 'lucide-react';
import { listQueue, flushQueue, discardItem, subscribeQueue, currentUserSuffix } from '../services/offlineQueue';

/**
 * Shown only while invoices are waiting on the device. Sends them automatically when the
 * connection returns, and makes a rejected item visible instead of silently retrying forever.
 */
export default function OfflineQueueBanner() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(() => {
    setItems(listQueue(currentUserSuffix()));
  }, []);

  const runFlush = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await flushQueue();
      if (result.sent > 0) {
        setMessage(`تم إرسال ${result.sent} فاتورة بنجاح ✅`);
        setTimeout(() => setMessage(''), 5000);
      }
      refresh();
    } finally {
      setBusy(false);
    }
  }, [busy, refresh]);

  useEffect(() => {
    refresh();

    const unsubscribe = subscribeQueue(refresh);
    const onOnline = () => runFlush();

    window.addEventListener('online', onOnline);

    // Retry every 30 seconds while the browser believes it is online.
    const timer = setInterval(() => {
      if (navigator.onLine) runFlush();
    }, 30000);

    if (navigator.onLine) runFlush();

    return () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (items.length === 0) return null;

  const failedItems = items.filter((item) => item.status === 'failed');
  const pendingCount = items.length - failedItems.length;

  return (
    <div className="sticky top-0 z-40 px-3 pt-2">
      <div
        className={`rounded-2xl border px-3 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
          failedItems.length > 0
            ? 'bg-amber-50 border-amber-300 text-amber-900'
            : 'bg-blue-50 border-blue-200 text-blue-900'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {failedItems.length > 0 ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CloudOff className="w-4 h-4 shrink-0" />
          )}
          <span>
            {failedItems.length > 0
              ? `${failedItems.length} فاتورة لم تُرسل وتحتاج مراجعة`
              : `${pendingCount} فاتورة محفوظة على الجهاز في انتظار الشبكة`}
          </span>
          {message && <span className="text-emerald-700 font-black">{message}</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={runFlush}
            disabled={busy || pendingCount === 0}
            className="px-2.5 py-1.5 bg-white border border-current rounded-lg font-black flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{busy ? 'جاري الإرسال' : 'إرسال الآن'}</span>
          </button>

          {failedItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                failedItems.forEach((item) => discardItem(item.id));
                refresh();
              }}
              className="px-2.5 py-1.5 bg-white/70 border border-current rounded-lg font-black flex items-center gap-1 cursor-pointer"
              title="حذف الفواتير المرفوضة من الجهاز"
            >
              <X className="w-3.5 h-3.5" />
              <span>تجاهل</span>
            </button>
          )}
        </div>
      </div>

      {failedItems.length > 0 && (
        <ul className="mt-1.5 space-y-1 px-1">
          {failedItems.map((item) => (
            <li key={item.id} className="text-[11px] text-amber-800 bg-amber-50/70 border border-amber-200 rounded-lg px-2 py-1">
              {item.lastError || 'رفض الخادم الطلب'} —{' '}
              <span className="text-amber-600">
                {new Date(item.createdAt).toLocaleString('ar-EG')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
