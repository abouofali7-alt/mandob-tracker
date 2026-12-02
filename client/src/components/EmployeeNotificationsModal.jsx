import React, { useState, useEffect } from 'react';
import {
  Bell, AlertTriangle, CheckCircle2, Clock, RefreshCw, Wallet, Calendar, FileText
} from 'lucide-react';
import { api, socket } from '../services/api';
import Modal from './Modal';

const DEDUCTION_TYPE_LABELS = {
  delay: 'تأخير / انصراف مبكر',
  late_arrival: 'تأخير عن الحضور',
  absence: 'غياب بدون إذن',
  penalty: 'جزاء إداري',
  damage: 'تلف / عجز عهدة',
  other: 'خصم أخرى'
};

export default function EmployeeNotificationsModal({ isOpen, onClose, onGoToAccount }) {
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);
  const [data, setData] = useState({ unseen_count: 0, unseen_deductions: [], recent_deductions: [] });

  const loadNotifications = async () => {
    try {
      setLoading(true);
      const res = await api.getMyDeductionNotifications();
      if (res?.success) {
        setData(res);
        window.dispatchEvent(new CustomEvent('emp-notifications-updated', { detail: { total: res.unseen_count || 0 } }));
      }
    } catch (err) {
      console.error('Error loading employee notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadNotifications();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => {
      if (isOpen) loadNotifications();
    };
    socket.on('employee-deduction-added', refresh);
    socket.on('employee-deduction-seen', refresh);
    return () => {
      socket.off('employee-deduction-added', refresh);
      socket.off('employee-deduction-seen', refresh);
    };
  }, [isOpen]);

  const handleMarkAllSeen = async () => {
    try {
      setMarking(true);
      await api.markMyDeductionNotificationsSeen();
      await loadNotifications();
      window.dispatchEvent(new CustomEvent('emp-notifications-updated', { detail: { total: 0 } }));
    } catch (err) {
      alert(err.message || 'تعذر تحديث حالة الإشعارات');
    } finally {
      setMarking(false);
    }
  };

  const unseenList = data.unseen_deductions || [];
  const recentList = data.recent_deductions || [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="إشعارات الخصومات والجزاءات الخاصة بك"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs" dir="rtl">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-rose-100 text-rose-600 rounded-xl">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <div className="font-black text-slate-800 text-sm">
                الخصومات الجديدة غير المقروءة ({data.unseen_count || 0})
              </div>
              <div className="text-[11px] text-slate-500">
                تصلك هنا كل تفاصيل الخصومات المسجلة على راتبك مع سبب كل خصم
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {unseenList.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllSeen}
                disabled={marking}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{marking ? 'جاري التأكيد...' : 'تأكيد الاطلاع على الكل'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadNotifications}
              disabled={loading}
              className="p-2 bg-white border border-slate-200 text-slate-600 hover:text-indigo-600 rounded-xl cursor-pointer"
              title="تحديث"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto space-y-2.5 pr-1">
          {loading ? (
            <div className="text-center py-10 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
              <span>جاري تحميل الإشعارات...</span>
            </div>
          ) : recentList.length === 0 ? (
            <div className="text-center py-12 bg-emerald-50/50 border border-dashed border-emerald-200 rounded-2xl text-emerald-700">
              <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-emerald-500" />
              <div className="font-bold text-sm">لا توجد أي خصومات مسجلة على حسابك</div>
              <div className="text-[11px] text-emerald-600 mt-1">سجلك خالٍ من أي جزاءات أو خصومات حتى الآن</div>
            </div>
          ) : (
            recentList.map((ded) => {
              const isNew = !ded.is_notified_seen;
              return (
                <div
                  key={ded.id}
                  className={`p-3.5 rounded-2xl border transition-all ${
                    isNew
                      ? 'bg-rose-50/90 border-rose-300 shadow-xs'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className={`p-2 rounded-xl shrink-0 ${isNew ? 'bg-rose-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                        <AlertTriangle className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-black text-slate-900 text-sm">
                            خصم بقيمة {Number(ded.amount || 0).toLocaleString('ar-EG')} ج.م
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                            {DEDUCTION_TYPE_LABELS[ded.deduction_type] || ded.deduction_type || 'خصم'}
                          </span>
                          {isNew && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white animate-pulse">
                              جديد
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-slate-800 font-bold flex items-start gap-1">
                          <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                          <span>السبب: {ded.reason}</span>
                        </div>
                        {ded.notes && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            ملاحظات: {ded.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-left text-[11px] text-slate-500 font-mono flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      <span>{ded.deduction_date}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onGoToAccount) onGoToAccount();
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
            <span>فتح صفحة حسابي وراتبي الكاملة</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </Modal>
  );
}
