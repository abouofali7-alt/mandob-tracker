import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { 
  FileCheck, CheckCircle2, AlertTriangle, Clock, DollarSign, 
  Package, ArrowRight, ShieldCheck, History, ChevronLeft 
} from 'lucide-react';

export default function SettlementPage() {
  const [activeTrips, setActiveTrips] = useState([]);
  const [settledHistory, setSettledHistory] = useState([]);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [returnsInput, setReturnsInput] = useState({});
  const [cashCollected, setCashCollected] = useState('');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [viewTab, setViewTab] = useState('pending'); // 'pending' | 'history'
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    try {
      const [tripsRes, historyRes] = await Promise.all([
        api.getActiveTrips(),
        api.getTripHistory()
      ]);

      if (tripsRes.success) setActiveTrips(tripsRes.trips);
      if (historyRes.success) setSettledHistory(historyRes.trips);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onTripEvent() { loadData(); }
    socket.on('trip-dispatched', onTripEvent);
    socket.on('trip-settled', onTripEvent);
    socket.on('rep-returned-to-base', onTripEvent);
    socket.on('new-invoice', onTripEvent);

    return () => {
      socket.off('trip-dispatched', onTripEvent);
      socket.off('trip-settled', onTripEvent);
      socket.off('rep-returned-to-base', onTripEvent);
      socket.off('new-invoice', onTripEvent);
    };
  }, []);

  // Open a trip for settlement
  const handleSelectTrip = (trip) => {
    setSelectedTrip(trip);
    // Pre-populate returned inputs with expected remaining
    const initialReturns = {};
    (trip.items || []).forEach(item => {
      const expected = item.quantity_given - item.quantity_sold;
      initialReturns[item.product_id] = expected;
    });
    setReturnsInput(initialReturns);
    setCashCollected(trip.total_sales_amount || 0);
    setSettlementNotes('');
    setError('');
  };

  const handleReturnChange = (productId, val) => {
    setReturnsInput(prev => ({
      ...prev,
      [productId]: Number(val)
    }));
  };

  const handleSubmitSettlement = async (e) => {
    e.preventDefault();
    if (!selectedTrip) return;

    setSubmitting(true);
    setError('');

    try {
      const returnsPayload = Object.keys(returnsInput).map(pId => ({
        product_id: Number(pId),
        quantity_returned: Number(returnsInput[pId] || 0)
      }));

      const res = await api.settleTrip(
        selectedTrip.id,
        returnsPayload,
        Number(cashCollected || 0),
        settlementNotes
      );

      if (res.success) {
        setSuccessMsg('✅ تم اعتماد تسوية العهدة وإرجاع البضاعة للمخزن وتصفية الحساب بنجاح!');
        setSelectedTrip(null);
        loadData();
        setTimeout(() => setSuccessMsg(''), 4000);
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء تسوية العهدة');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <FileCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">تسوية وجرد عهدة نهاية اليوم</h2>
            <div className="text-xs text-slate-500">
              مطابقة العهدة المسلمة مع فواتير المبيعات واستلام المرتجع الفعلي لكشف أي عجز أو زيادة
            </div>
          </div>
        </div>

        {/* Tab switch */}
        <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-semibold">
          <button
            onClick={() => { setViewTab('pending'); setSelectedTrip(null); }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              viewTab === 'pending' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الرحلات بانتظار التسوية ({activeTrips.length})
          </button>
          <button
            onClick={() => { setViewTab('history'); setSelectedTrip(null); }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              viewTab === 'history' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            سجل التسويات السابقة ({settledHistory.length})
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-sm font-semibold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5" />
          <span>{error}</span>
        </div>
      )}

      {/* Main View */}
      {viewTab === 'pending' && (
        <>
          {!selectedTrip ? (
            /* Pending Trips Grid */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeTrips.length === 0 ? (
                <div className="col-span-full py-16 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                  <div className="font-bold text-slate-700 text-base">لا توجد عهد معلقة تحتاج تسوية</div>
                  <div className="text-xs text-slate-400 mt-1">جميع المناديب تم تسوية عهدهم أو لم ينطلقوا بعد.</div>
                </div>
              ) : (
                activeTrips.map((trip) => (
                  <div
                    key={trip.id}
                    className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-blue-400 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-bold text-base text-slate-900">🚗 {trip.rep_name}</h3>
                          <div className="text-xs text-slate-400">@{trip.rep_username} • {trip.rep_phone || 'بدون هاتف'}</div>
                        </div>
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                          trip.status === 'returned'
                            ? 'bg-amber-100 text-amber-800 font-bold border border-amber-200'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {trip.status === 'returned' ? '🚩 عاد للمقر' : 'في الميدان'}
                        </span>
                      </div>

                      <div className="mt-4 bg-slate-50 p-3 rounded-xl space-y-1.5 text-xs text-slate-600">
                        <div className="flex justify-between">
                          <span>وقت الانطلاق:</span>
                          <b>{new Date(trip.start_time).toLocaleTimeString('ar-EG')}</b>
                        </div>
                        <div className="flex justify-between">
                          <span>عدد أصناف العهدة:</span>
                          <b>{trip.items?.length || 0} صنف</b>
                        </div>
                        <div className="flex justify-between">
                          <span>الفواتير المسجلة:</span>
                          <b>{trip.invoices?.length || 0} فاتورة</b>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-slate-200 text-slate-900 font-bold">
                          <span>إجمالي المبيعات:</span>
                          <span className="text-emerald-600 font-bold text-sm">{trip.total_sales_amount || 0} ج.م</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleSelectTrip(trip)}
                      className="mt-4 w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileCheck className="w-4 h-4" />
                      <span>بدء تسوية العهدة والجرد</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            /* Selected Trip Settlement Workspace */
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <button
                    onClick={() => setSelectedTrip(null)}
                    className="text-xs text-blue-600 hover:underline flex items-center gap-1 mb-1 font-semibold cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>رجوع لقائمة الرحلات</span>
                  </button>
                  <h3 className="text-xl font-bold text-slate-900">
                    تسوية عهدة المندوب: {selectedTrip.rep_name}
                  </h3>
                  <div className="text-xs text-slate-500">
                    رحلة رقم #{selectedTrip.id} • انطلقت في {new Date(selectedTrip.start_time).toLocaleTimeString('ar-EG')}
                  </div>
                </div>

                <div className="text-left">
                  <div className="text-xs text-slate-400">إجمالي الفواتير الصادرة</div>
                  <div className="text-2xl font-bold text-emerald-600">
                    {selectedTrip.total_sales_amount || 0} ج.م
                  </div>
                </div>
              </div>

              <form onSubmit={handleSubmitSettlement} className="space-y-6">
                {/* Custody Reconciliation Table */}
                <div>
                  <div className="font-bold text-slate-800 text-sm mb-2 flex items-center gap-2">
                    <Package className="w-4 h-4 text-blue-600" />
                    <span>1. مطابقة أصناف البضاعة المسلمة والمرتجعة:</span>
                  </div>

                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">الصنف</th>
                          <th className="py-3 px-4 text-center">العهدة المسلمة</th>
                          <th className="py-3 px-4 text-center">المباع بفواتير</th>
                          <th className="py-3 px-4 text-center">المتبقي المحسوب</th>
                          <th className="py-3 px-4 text-center w-36">المرتجع الفعلي (المستلم)</th>
                          <th className="py-3 px-4 text-center">حالة الصنف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(selectedTrip.items || []).map((item) => {
                          const expected = item.quantity_given - item.quantity_sold;
                          const actual = Number(returnsInput[item.product_id] !== undefined ? returnsInput[item.product_id] : expected);
                          const diff = actual - expected; // 0 = match, <0 = deficit, >0 = surplus

                          return (
                            <tr key={item.product_id} className="hover:bg-slate-50">
                              <td className="py-3 px-4 font-semibold text-slate-900">
                                {item.product_name}
                                <span className="text-[10px] text-slate-400 block font-mono">{item.product_code}</span>
                              </td>
                              <td className="py-3 px-4 text-center font-bold text-slate-700">
                                {item.quantity_given} {item.unit}
                              </td>
                              <td className="py-3 px-4 text-center font-bold text-blue-600">
                                {item.quantity_sold} {item.unit}
                              </td>
                              <td className="py-3 px-4 text-center font-bold text-slate-800 bg-slate-50/60">
                                {expected} {item.unit}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  value={actual}
                                  onChange={(e) => handleReturnChange(item.product_id, e.target.value)}
                                  required
                                  className="w-24 p-1.5 text-center font-bold text-slate-900 border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500"
                                />
                              </td>
                              <td className="py-3 px-4 text-center">
                                {diff === 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>مطابق تماماً</span>
                                  </span>
                                ) : diff < 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    <span>عجز ({Math.abs(diff)} {item.unit})</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                                    <span>فائض (+{diff} {item.unit})</span>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Financial Reconciliation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-5 rounded-2xl border border-slate-200">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      2. المبلغ المالي المحصل والمورد للخزينة (ج.م) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={cashCollected}
                      onChange={(e) => setCashCollected(e.target.value)}
                      required
                      className="w-full p-3 bg-white border border-slate-200 rounded-xl text-base font-bold text-emerald-600 focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="text-[11px] text-slate-500 mt-1">
                      إجمالي الفواتير المسجلة: <b>{selectedTrip.total_sales_amount || 0} ج.م</b>
                      {Number(cashCollected) !== Number(selectedTrip.total_sales_amount) && (
                        <span className="text-amber-600 font-bold block mt-0.5">
                          ⚠️ فارق التحصيل المالي: {(Number(cashCollected) - Number(selectedTrip.total_sales_amount)).toFixed(2)} ج.م
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      3. ملاحظات التسوية وأسباب العجز أو المرتجع إن وجدت
                    </label>
                    <textarea
                      rows="3"
                      value={settlementNotes}
                      onChange={(e) => setSettlementNotes(e.target.value)}
                      placeholder="أية ملاحظات خاصة بهذه الجولة..."
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                    />
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedTrip(null)}
                    className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    إلغاء والعودة
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-7 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ShieldCheck className="w-5 h-5" />
                    <span>{submitting ? 'جاري الاعتماد...' : 'اعتماد تسوية العهدة وإرجاع البضاعة للمخزن'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </>
      )}

      {/* History Tab */}
      {viewTab === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">رقم الرحلة</th>
                  <th className="py-3 px-4">المندوب</th>
                  <th className="py-3 px-4">تاريخ ووقت التسوية</th>
                  <th className="py-3 px-4">إجمالي المبيعات</th>
                  <th className="py-3 px-4">المبلغ المورد</th>
                  <th className="py-3 px-4">ملاحظات</th>
                  <th className="py-3 px-4 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settledHistory.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-10 text-center text-slate-400 text-sm">
                      لا يوجد سجل رحلات مسواة حتى الآن.
                    </td>
                  </tr>
                ) : (
                  settledHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-bold text-slate-500">#{h.id}</td>
                      <td className="py-3 px-4 font-semibold text-slate-900">🚗 {h.rep_name}</td>
                      <td className="py-3 px-4 text-slate-500">
                        {h.end_time ? new Date(h.end_time).toLocaleString('ar-EG') : '-'}
                      </td>
                      <td className="py-3 px-4 font-bold text-emerald-600">{h.total_sales_amount} ج.م</td>
                      <td className="py-3 px-4 font-bold text-slate-800">{h.cash_collected || h.total_sales_amount} ج.م</td>
                      <td className="py-3 px-4 text-slate-500">{h.notes || '-'}</td>
                      <td className="py-3 px-4 text-center">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          تمت التسوية
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
