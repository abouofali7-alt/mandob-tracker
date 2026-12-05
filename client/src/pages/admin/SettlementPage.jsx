import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { 
  FileCheck, CheckCircle2, AlertTriangle, Clock, DollarSign, 
  Package, ArrowRight, ShieldCheck, History, ChevronLeft, RefreshCw, X 
} from 'lucide-react';

export default function SettlementPage() {
  const [activeTrips, setActiveTrips] = useState([]);
  const [settledHistory, setSettledHistory] = useState([]);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [returnsInput, setReturnsInput] = useState({});
  const [vehicleReturnsInput, setVehicleReturnsInput] = useState({});
  const [cashCollected, setCashCollected] = useState('');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [viewTab, setViewTab] = useState('pending'); // 'pending' | 'history'
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');

  const loadData = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      const [tripsRes, historyRes] = await Promise.all([
        api.getActiveTrips(),
        api.getTripHistory()
      ]);

      if (tripsRes.success) setActiveTrips(tripsRes.trips || []);
      if (historyRes.success) setSettledHistory(historyRes.trips || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onTripEvent() { loadData(true); }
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
    const initialReturns = {};
    (trip.items || []).forEach(item => {
      const expected = item.from_invoice === 1 ? 0 : Math.max(0, item.quantity_given - item.quantity_sold);
      initialReturns[item.product_id] = expected;
    });
    setReturnsInput(initialReturns);
    const initVehReturns = {};
    (trip.vehicle_items || []).forEach(vi => {
      initVehReturns[vi.product_id] = Number(vi.quantity_remaining || 0);
    });
    setVehicleReturnsInput(initVehReturns);
    setCashCollected(trip.total_sales_amount?.toString() || '0');
    setSettlementNotes('');
    setError('');
  };

  const handleReturnChange = (productId, val) => {
    setReturnsInput(prev => ({
      ...prev,
      [productId]: parseInt(val, 10) || 0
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
      const vehicleReturnsPayload = (selectedTrip.vehicle_items || []).map(vi => ({
        product_id: vi.product_id,
        quantity_returned: Number(vehicleReturnsInput[vi.product_id] ?? 0)
      }));

      const res = await api.settleTrip(
        selectedTrip.id,
        returnsPayload,
        Number(cashCollected || 0),
        settlementNotes,
        vehicleReturnsPayload
      );

      if (res.success) {
        setSuccessMsg('✅ تم اعتماد تسوية العهدة وإرجاع البضاعة للمخزن وتصفية الحساب بنجاح!');
        setSelectedTrip(null);
        await loadData(true);
        setTimeout(() => setSuccessMsg(''), 4000);
      } else {
        setError(res.message || 'فشل في اعتماد التسوية');
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء تسوية العهدة');
    } finally {
      setSubmitting(false);
    }
  };

  const formatTime = (timeStr) => {
    if (!timeStr) return '';
    return new Date(timeStr).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header bar - Responsive on phone and desktop */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <FileCheck className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-800">تسوية وجرد عهدة نهاية اليوم</h2>
            <div className="text-[11px] sm:text-xs text-slate-500">
              مطابقة العهدة المسلمة مع فواتير المبيعات واستلام المرتجع الفعلي للمخزن
            </div>
          </div>
        </div>

        {/* Tab switch buttons */}
        <div className="w-full sm:w-auto flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
          <button
            onClick={() => { setViewTab('pending'); setSelectedTrip(null); }}
            className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg transition-all cursor-pointer text-center ${
              viewTab === 'pending' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            بانتظار التسوية ({activeTrips.length})
          </button>
          <button
            onClick={() => { setViewTab('history'); setSelectedTrip(null); }}
            className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg transition-all cursor-pointer text-center ${
              viewTab === 'history' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            سجل التسويات السابقة
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="p-3 sm:p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-bold rounded-2xl shadow-xs">
          {successMsg}
        </div>
      )}

      {/* PENDING SETTLEMENTS */}
      {viewTab === 'pending' && (
        <>
          {!selectedTrip ? (
            /* Trips Waiting for Settlement */
            <div className="space-y-3">
              {loading ? (
                <div className="bg-white rounded-2xl p-10 text-center text-slate-400 text-xs">
                  <div className="animate-spin w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full mx-auto mb-2"></div>
                  <span>جاري تحميل الرحلات...</span>
                </div>
              ) : activeTrips.length === 0 ? (
                <div className="bg-white rounded-2xl sm:rounded-3xl p-10 text-center text-slate-400 space-y-2 border border-slate-200 shadow-xs">
                  <FileCheck className="w-12 h-12 text-slate-300 mx-auto" />
                  <div className="font-bold text-slate-700 text-sm">لا توجد رحلات بانتظار التسوية حالياً</div>
                  <div className="text-xs">جميع المناديب قاموا بتسوية عهدتهم أو لم ينطلقوا بعد في رحلات جديدة.</div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3">
                  {activeTrips.map((trip) => {
                    const isReturned = trip.status === 'returned';
                    return (
                      <div 
                        key={trip.id}
                        className={`bg-white rounded-2xl sm:rounded-3xl border p-4 sm:p-5 transition-all shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 ${
                          isReturned ? 'border-amber-300 bg-amber-50/20 ring-1 ring-amber-300/40' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-lg shrink-0 ${
                            isReturned ? 'bg-amber-500 text-white' : 'bg-blue-600 text-white'
                          }`}>
                            🚗
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-slate-900 text-sm sm:text-base">{trip.rep_name}</span>
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${
                                isReturned ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-blue-100 text-blue-800'
                              }`}>
                                {isReturned ? '🚩 عاد للمقر (جاهز للتسوية)' : 'في الميدان'}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono">#رحلة-{trip.id}</span>
                            </div>

                            <div className="flex items-center gap-2 sm:gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                              <span>خروج: {formatTime(trip.start_time)}</span>
                              <span>•</span>
                              <span>فواتير: {trip.invoices?.length || 0}</span>
                              <span>•</span>
                              <span className="font-bold text-emerald-600 font-mono">المبيعات: {trip.total_sales_amount || 0} ج.م</span>
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => handleSelectTrip(trip)}
                          className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0 ${
                            isReturned
                              ? 'bg-amber-500 hover:bg-amber-600 ring-2 ring-amber-300'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          <span>بدء جرد وتسوية العهدة</span>
                          <ArrowRight className="w-4 h-4 rotate-180" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Settlement Action Panel for Selected Trip */
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 shadow-lg p-4 sm:p-7 space-y-5 animate-fade-in">
              {/* Header with back button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedTrip(null)}
                    className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer"
                    title="الرجوع للقائمة"
                  >
                    <ChevronLeft className="w-5 h-5 rotate-180" />
                  </button>
                  <div>
                    <h3 className="font-black text-slate-900 text-base sm:text-lg flex items-center gap-2">
                      <span>جرد وتسوية عهدة: {selectedTrip.rep_name}</span>
                      <span className="text-xs font-mono text-slate-400">#رحلة-{selectedTrip.id}</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      انطلق: {formatTime(selectedTrip.start_time)} • هاتف المندوب: {selectedTrip.rep_phone || 'غير مسجل'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 text-xs">
                  <span className="text-slate-500">فواتير البيع:</span>
                  <span className="font-mono font-bold text-slate-900">{selectedTrip.invoices?.length || 0}</span>
                  <span>•</span>
                  <span className="text-slate-500">إجمالي المبيعات:</span>
                  <span className="font-mono font-black text-emerald-600">{selectedTrip.total_sales_amount || 0} ج.م</span>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmitSettlement} className="space-y-5">
                {/* 0. Vehicle Custody Contents Settlement (if a vehicle is assigned to this work order) */}
                {selectedTrip.vehicle_items && selectedTrip.vehicle_items.length > 0 && (
                  <div className="bg-indigo-50/50 border border-indigo-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="text-xs sm:text-sm font-bold text-indigo-950 flex items-center gap-1.5">
                        <span>🚐 عهدة العربية الخارجة ({selectedTrip.vehicle_name || `عربية #${selectedTrip.vehicle_id}`})</span>
                      </label>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            const next = {};
                            selectedTrip.vehicle_items.forEach(vi => { next[vi.product_id] = Number(vi.quantity_remaining || 0); });
                            setVehicleReturnsInput(next);
                          }}
                          className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg cursor-pointer"
                        >
                          إرجاع الكل للمقر
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = {};
                            selectedTrip.vehicle_items.forEach(vi => { next[vi.product_id] = 0; });
                            setVehicleReturnsInput(next);
                          }}
                          className="px-2.5 py-1 bg-white text-indigo-800 border border-indigo-300 rounded-lg cursor-pointer"
                        >
                          إبقاء الكل بالعربية (0)
                        </button>
                      </div>
                    </div>

                    <div className="border border-indigo-200 rounded-xl overflow-x-auto bg-white">
                      <table className="w-full text-right text-xs min-w-[460px]">
                        <thead className="bg-indigo-50 text-indigo-900 text-[11px] font-bold">
                          <tr>
                            <th className="py-2 px-3">الصنف بالعربية</th>
                            <th className="py-2 px-3 text-center">المتبقي بالعربية</th>
                            <th className="py-2 px-3 text-center">المرتجع للمقر الرئيسي *</th>
                            <th className="py-2 px-3 text-center">المتبقي بالعربية بعد التسوية</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {selectedTrip.vehicle_items.map(vi => {
                            const curQty = Number(vi.quantity_remaining || 0);
                            const retQty = Math.min(curQty, Math.max(0, Number(vehicleReturnsInput[vi.product_id] ?? curQty)));
                            return (
                              <tr key={vi.product_id}>
                                <td className="py-2.5 px-3 font-sans font-bold text-slate-900">{vi.product_name}</td>
                                <td className="py-2.5 px-3 text-center font-bold text-indigo-700">{curQty} {vi.unit}</td>
                                <td className="py-2.5 px-3 text-center">
                                  <input
                                    type="number"
                                    min="0"
                                    max={curQty}
                                    value={retQty}
                                    onChange={(e) => {
                                      const v = Math.min(curQty, Math.max(0, parseInt(e.target.value, 10) || 0));
                                      setVehicleReturnsInput(prev => ({ ...prev, [vi.product_id]: v }));
                                    }}
                                    className="w-20 p-1 text-center font-bold border border-indigo-300 rounded-lg"
                                  />
                                </td>
                                <td className="py-2.5 px-3 text-center font-bold text-slate-600">{curQty - retQty} {vi.unit}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 1. Inventory Returns Table */}
                {selectedTrip.items && selectedTrip.items.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs sm:text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-blue-600" />
                      <span>1. مطابقة البضاعة المرتجعة للمخزن الفعلي</span>
                    </label>
                    <span className="text-[10px] text-slate-400 sm:hidden">
                      (اسحب الجدول أفقياً للمعاينة ↔)
                    </span>
                  </div>

                  <div className="border border-slate-200 rounded-2xl overflow-x-auto">
                    <table className="w-full text-right text-xs min-w-[560px]">
                      <thead className="bg-slate-100 text-slate-600 text-[11px] font-bold">
                        <tr>
                          <th className="py-2.5 px-3">المنتج</th>
                          <th className="py-2.5 px-3 text-center">المسلّم بالسيارة</th>
                          <th className="py-2.5 px-3 text-center">المباع بالفواتير</th>
                          <th className="py-2.5 px-3 text-center">المتوقع إرجاعه</th>
                          <th className="py-2.5 px-3 text-center">المرتجع الفعلي *</th>
                          <th className="py-2.5 px-3 text-center">الفارق</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {(selectedTrip.items || []).map((item) => {
                          const expected = Math.max(0, item.quantity_given - item.quantity_sold);
                          const actual = returnsInput[item.product_id] ?? expected;
                          const diff = actual - expected;

                          return (
                            <tr key={item.product_id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-3 font-sans font-bold text-slate-900">
                                <div>{item.product_name}</div>
                                <div className="text-[10px] text-slate-400 font-mono">{item.unit_price} ج.م / {item.unit}</div>
                              </td>
                              <td className="py-3 px-3 text-center text-slate-600">{item.quantity_given}</td>
                              <td className="py-3 px-3 text-center text-emerald-600 font-bold">{item.quantity_sold}</td>
                              <td className="py-3 px-3 text-center text-blue-600 font-bold">{expected}</td>
                              <td className="py-3 px-3 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  max={item.quantity_given}
                                  value={actual}
                                  onChange={(e) => handleReturnChange(item.product_id, e.target.value)}
                                  required
                                  className="w-20 p-1.5 text-center font-bold text-slate-900 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 text-xs sm:text-sm"
                                />
                              </td>
                              <td className="py-3 px-3 text-center font-sans">
                                {diff === 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>مطابق ✅</span>
                                  </span>
                                ) : diff < 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                                    <AlertTriangle className="w-3 h-3" />
                                    <span>عجز ({Math.abs(diff)}) ❌</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                    <span>فائض (+{diff}) ⚠️</span>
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
                )}

                {/* 2. Financial Reconciliation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      2. المبلغ المالي المحصل والمورد للخزينة (ج.م) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={cashCollected}
                      onChange={(e) => setCashCollected(e.target.value)}
                      required
                      placeholder="0.00"
                      className="w-full p-2.5 sm:p-3 bg-white border border-slate-300 rounded-xl text-base font-black text-emerald-600 font-mono focus:ring-2 focus:ring-emerald-500"
                    />
                    <div className="text-[11px] text-slate-500">
                      إجمالي مبيعات الفواتير: <b className="font-mono text-slate-900">{selectedTrip.total_sales_amount || 0} ج.م</b>
                      {Number(cashCollected) !== Number(selectedTrip.total_sales_amount) && (
                        <span className={`block mt-1 font-bold text-xs ${
                          Number(cashCollected) < Number(selectedTrip.total_sales_amount) ? 'text-rose-600' : 'text-blue-600'
                        }`}>
                          {Number(cashCollected) < Number(selectedTrip.total_sales_amount)
                            ? `⚠️ يوجد عجز نقدي بمقدار ${(Number(selectedTrip.total_sales_amount) - Number(cashCollected)).toFixed(2)} ج.م عن الفواتير!`
                            : `ℹ️ تم استلام مبلغ فائض قدره +${(Number(cashCollected) - Number(selectedTrip.total_sales_amount)).toFixed(2)} ج.م عن الفواتير.`
                          }
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      3. ملاحظات التسوية وأسباب العجز أو المرتجع إن وجدت
                    </label>
                    <textarea
                      rows="3"
                      value={settlementNotes}
                      onChange={(e) => setSettlementNotes(e.target.value)}
                      placeholder="أية ملاحظات خاصة بهذه الجولة أو سبب أي فروق..."
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Action Buttons: Stack on phone, inline on desktop */}
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedTrip(null)}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 text-center cursor-pointer"
                  >
                    إلغاء والعودة
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-7 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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

      {/* HISTORY TAB */}
      {viewTab === 'history' && (
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 text-[11px] text-slate-500 border-b border-slate-200 sm:hidden">
            (اسحب الجدول أفقياً للاطلاع على كافة التفاصيل ↔)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs min-w-[620px]">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                <tr>
                  <th className="py-3 px-3.5">الرحلة</th>
                  <th className="py-3 px-3.5">المندوب</th>
                  <th className="py-3 px-3.5">تاريخ ووقت التقفيل</th>
                  <th className="py-3 px-3.5">إجمالي المبيعات</th>
                  <th className="py-3 px-3.5">المبلغ المورد</th>
                  <th className="py-3 px-3.5">ملاحظات</th>
                  <th className="py-3 px-3.5 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {settledHistory.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-10 text-center text-slate-400 text-xs font-sans">
                      لا يوجد سجل رحلات مسواة حتى الآن.
                    </td>
                  </tr>
                ) : (
                  settledHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3.5 font-bold text-slate-500">#{h.id}</td>
                      <td className="py-3 px-3.5 font-sans font-bold text-slate-900">🚗 {h.rep_name}</td>
                      <td className="py-3 px-3.5 text-slate-500 text-[11px]">
                        {h.end_time ? new Date(h.end_time).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                      </td>
                      <td className="py-3 px-3.5 font-bold text-emerald-600">{h.total_sales_amount} ج.م</td>
                      <td className="py-3 px-3.5 font-bold text-slate-800">{h.cash_collected || h.total_sales_amount} ج.م</td>
                      <td className="py-3 px-3.5 text-slate-500 font-sans text-[11px] max-w-[150px] truncate">{h.notes || '-'}</td>
                      <td className="py-3 px-3.5 text-center font-sans">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          تم التقفيل والتسوية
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
