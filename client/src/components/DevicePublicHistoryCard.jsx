import React, { useState, useEffect } from 'react';
import { 
  Camera, Smartphone, Wrench, Package, User, Phone, MapPin, Calendar, 
  Clock, DollarSign, History, ShieldCheck, CheckCircle2, AlertCircle, 
  ArrowRight, QrCode, Tag
} from 'lucide-react';
import { api } from '../services/api';

const STATUS_MAP = {
  en_route: { label: 'في الطريق إلى العميل', color: 'bg-sky-100 text-sky-800 border-sky-200' },
  received: { label: 'استلام الجهاز', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  under_inspection: { label: 'قيد الفحص والتشخيص', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  in_progress: { label: 'جاري الإصلاح', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  waiting_parts: { label: 'بانتظار قطع غيار', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  repaired: { label: 'تم الإصلاح بنجاح', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  delivered: { label: 'تم التسليم للعميل', color: 'bg-teal-100 text-teal-800 border-teal-200' },
  settled: { label: 'تمت التسوية', color: 'bg-gray-100 text-gray-800 border-gray-200' }
};

const formatDateSafe = (dateVal) => {
  if (!dateVal) return 'غير محدد';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch (e) {
    return String(dateVal);
  }
};

export default function DevicePublicHistoryCard({ serial, onBack, backLabel, onScanAnother }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!serial) return;
    setLoading(true);
    setError('');

    // Fetch public device history
    fetch(`/api/trips/device-history/${encodeURIComponent(serial)}`)
      .then(res => res.json())
      .then(res => {
        if (res.success) {
          setData(res);
        } else {
          setError(res.message || 'لم يتم العثور على سجل لهذا الجهاز');
        }
      })
      .catch(err => {
        console.error('Error loading device history:', err);
        setError('تعذر الاتصال بالخادم لجلب بيانات الجهاز');
      })
      .finally(() => setLoading(false));
  }, [serial]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-slate-100 p-3 sm:p-6 flex flex-col items-center">
      <div className="w-full max-w-2xl space-y-4">
        
        {/* Top Header Bar */}
        <div className="flex items-center justify-between bg-white/10 backdrop-blur-md p-4 rounded-3xl border border-white/15">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-md">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-black text-white">بطاقة فحص وتاريخ الجهاز</h1>
              <p className="text-[11px] text-blue-200">سجل عمليات الصيانة والقطع المستبدلة</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onScanAnother && (
              <button
                onClick={onScanAnother}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>مسح كود آخر</span>
              </button>
            )}

            {onBack && (
              <button
                onClick={onBack}
                className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1 cursor-pointer"
              >
                <span>{backLabel || 'رجوع'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="bg-white/10 backdrop-blur-md rounded-3xl p-12 text-center text-blue-200 space-y-3 border border-white/10">
            <div className="w-8 h-8 border-3 border-blue-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs">جاري فحص السيريال واسترجاع سجل الصيانة...</p>
          </div>
        ) : error ? (
          <div className="bg-rose-950/40 border border-rose-500/40 text-rose-200 p-6 rounded-3xl text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
            <h3 className="font-bold text-sm">عذراً، لم يتم العثور على الجهاز</h3>
            <p className="text-xs text-rose-300">{error}</p>
          </div>
        ) : data ? (
          <div className="space-y-4">
            
            {/* Device Main Info Card */}
            <div className="bg-white rounded-3xl p-5 sm:p-6 text-slate-800 shadow-xl border border-white/20 space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-blue-600" />
                  <span className="font-black text-slate-900 text-base">{data.device_model || 'جهاز صيانة'}</span>
                </div>

                <div className="bg-blue-50 text-blue-800 px-3 py-1 rounded-xl text-xs font-mono font-black border border-blue-200 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  <span>S/N: {data.serial_number}</span>
                </div>
              </div>

              {/* Customer Info Snippet */}
              {data.customer && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-100">
                  <div>
                    <span className="text-slate-400">العميل: </span>
                    <span className="font-bold text-slate-800">{data.customer.business_name || data.customer.customer_name}</span>
                  </div>
                  {data.customer.phone && (
                    <div>
                      <span className="text-slate-400">الهاتف: </span>
                      <span className="font-mono font-bold text-slate-800" dir="ltr">{data.customer.phone}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Summary Counter */}
              <div className="p-3 bg-gradient-to-r from-indigo-50 to-blue-50 rounded-2xl border border-indigo-100 flex items-center justify-between text-xs">
                <span className="font-bold text-indigo-900 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-indigo-600" />
                  <span>إجمالي عمليات الصيانة المسجلة:</span>
                </span>
                <span className="px-3 py-0.5 rounded-full bg-indigo-600 text-white font-black text-xs shadow-xs">
                  {data.total_orders_count} صيانة
                </span>
              </div>
            </div>

            {/* Maintenance History Timeline */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-blue-200 px-1 flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-blue-400" />
                <span>سجل الصيانات والقطع المستبدلة السابقة:</span>
              </h3>

              {data.history && data.history.length > 0 ? (
                <div className="space-y-3">
                  {data.history.map((trip, idx) => {
                    const statusInfo = STATUS_MAP[trip.maintenance_status] || STATUS_MAP.received;

                    return (
                      <div 
                        key={trip.id || idx}
                        className="bg-white rounded-3xl p-5 text-slate-800 shadow-lg border border-white/20 space-y-3"
                      >
                        {/* Visit Header */}
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-black text-slate-900 text-sm">أمر شغل #{trip.id}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </div>

                          <div className="text-slate-500 font-medium flex items-center gap-1 text-[11px]">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>{formatDateSafe(trip.created_at)}</span>
                          </div>
                        </div>

                        {/* Tech info */}
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <div>
                            <span className="text-slate-400">الفني المسؤول: </span>
                            <span className="font-bold text-slate-800">{trip.rep_name || 'غير محدد'}</span>
                          </div>
                          {trip.service_fee > 0 && (
                            <div>
                              <span className="text-slate-400">المصنعية: </span>
                              <span className="font-bold text-emerald-700">{trip.service_fee} ج.م</span>
                            </div>
                          )}
                        </div>

                        {/* Maintenance Issue & Diagnosis Notes */}
                        {trip.maintenance_notes && (
                          <div className="bg-amber-50/70 p-3 rounded-2xl border border-amber-200/80 text-xs">
                            <span className="font-bold text-amber-900 block mb-1">العطل وتشخيص الصيانة وما تم إنجازه:</span>
                            <p className="text-slate-700 bg-white/80 p-2.5 rounded-xl border border-amber-100 whitespace-pre-wrap leading-relaxed">
                              {trip.maintenance_notes}
                            </p>
                          </div>
                        )}

                        {/* REPLACED SPARE PARTS SECTION */}
                        {trip.items && trip.items.length > 0 && (
                          <div className="bg-blue-50/60 p-3 rounded-2xl border border-blue-200/80 text-xs space-y-1.5">
                            <span className="font-bold text-blue-900 flex items-center gap-1">
                              <Package className="w-3.5 h-3.5 text-blue-600" />
                              <span>قطع الغيار والأصناف المستبدلة في هذا الأمر:</span>
                            </span>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {trip.items.map((it, itIdx) => (
                                <div 
                                  key={itIdx}
                                  className="bg-white p-2 rounded-xl border border-blue-100 flex items-center justify-between text-xs"
                                >
                                  <div>
                                    <span className="font-bold text-slate-900 block">{it.product_name}</span>
                                    <span className="text-[10px] text-slate-400 font-mono">{it.product_code || ''}</span>
                                  </div>
                                  <span className="bg-blue-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-lg shadow-2xs">
                                    {it.quantity_given || it.quantity_sold || it.quantity || 1} {it.unit || 'قطعة'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white/10 p-6 rounded-3xl text-center text-blue-200 text-xs">
                  لا توجد عمليات صيانة سابقة مسجلة لهذا الجهاز.
                </div>
              )}
            </div>

          </div>
        ) : null}

      </div>
    </div>
  );
}
