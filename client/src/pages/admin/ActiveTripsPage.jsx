import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import MultiRepActiveTripsMap from '../../components/tracking/MultiRepActiveTripsMap';
import { 
  Truck, Navigation, RefreshCw, Package, ArrowRight, CheckCircle2,
  MapPin, Map, Compass, Radio
} from 'lucide-react';

function formatTimeSafe(dateVal) {
  if (!dateVal) return 'الآن';
  try {
    const str = typeof dateVal === 'string' ? dateVal.replace(' ', 'T') : dateVal;
    const d = new Date(str);
    if (isNaN(d.getTime())) return 'الآن';
    return d.toLocaleTimeString('ar-EG');
  } catch (e) {
    return 'الآن';
  }
}

export default function ActiveTripsPage({ setActiveTab }) {
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all, in_progress, pending_start, returned
  const [showMap, setShowMap] = useState(true);
  const [selectedTripId, setSelectedTripId] = useState(null);
  const [storeSettings, setStoreSettings] = useState(null);

  const loadTrips = async () => {
    try {
      const [res, storeRes] = await Promise.all([
        api.getActiveTrips(),
        api.getStoreSettings().catch(() => null)
      ]);
      if (res.success) {
        setTrips(res.trips || []);
      }
      if (storeRes && (storeRes.store || storeRes.settings)) {
        setStoreSettings(storeRes.store || storeRes.settings);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrips();

    // Listen to real-time status transitions
    const onTripChange = () => loadTrips();
    socket.on('trip-dispatched', onTripChange);
    socket.on('trip-started', onTripChange);
    socket.on('trip-paused', onTripChange);
    socket.on('trip-resumed', onTripChange);
    socket.on('rep-returned-to-base', onTripChange);
    socket.on('trip-settled', onTripChange);

    return () => {
      socket.off('trip-dispatched', onTripChange);
      socket.off('trip-started', onTripChange);
      socket.off('trip-paused', onTripChange);
      socket.off('trip-resumed', onTripChange);
      socket.off('rep-returned-to-base', onTripChange);
      socket.off('trip-settled', onTripChange);
    };
  }, []);

  const filteredTrips = trips.filter((t) => {
    if (filter === 'in_progress') return t.status === 'in_progress';
    if (filter === 'paused') return t.status === 'paused';
    if (filter === 'pending_start') return t.status === 'pending_start';
    if (filter === 'returned') return t.status === 'returned';
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-800">متابعة الرحلات الجارية</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-blue-100 text-blue-800">
                {trips.length} رحلة نشطة
              </span>
            </div>
            <p className="text-xs text-slate-500">
              متابعة حالة رحلات المناديب النشطة وتوزيع العهدة والفواتير
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Toggle Map View Button */}
          <button
            type="button"
            onClick={() => setShowMap(prev => !prev)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
              showMap
                ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-500/20'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${showMap ? 'text-white animate-pulse' : 'text-blue-600'}`} />
            <span>{showMap ? 'إخفاء الخريطة' : 'خريطة المناديب لايف'}</span>
          </button>

          {setActiveTab && (
            <button
              onClick={() => setActiveTab('dispatch')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5 cursor-pointer"
            >
              <Package className="w-4 h-4" />
              <span>تسليم عهدة جديدة</span>
            </button>
          )}

          <button
            onClick={loadTrips}
            className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer text-xs"
            title="تحديث القائمة"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Multi-Rep Fleet Map */}
      {showMap && (
        <div className="animate-in fade-in zoom-in-95 duration-200">
          <MultiRepActiveTripsMap
            trips={filteredTrips}
            selectedTripId={selectedTripId}
            onSelectTrip={(t) => setSelectedTripId(t.id)}
            storeSettings={storeSettings}
            height="460px"
            onRefresh={loadTrips}
          />
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-200/60 p-1.5 rounded-2xl w-fit text-xs font-bold">
        <button
          onClick={() => setFilter('all')}
          className={`px-3.5 py-1.5 rounded-xl transition-all cursor-pointer ${
            filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          الكل ({trips.length})
        </button>
        <button
          onClick={() => setFilter('in_progress')}
          className={`px-3.5 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
            filter === 'in_progress' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          <span>في الميدان لايف ({trips.filter(t => t.status === 'in_progress').length})</span>
        </button>
        <button
          onClick={() => setFilter('paused')}
          className={`px-3.5 py-1.5 rounded-xl transition-all cursor-pointer ${
            filter === 'paused' ? 'bg-orange-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          ⏸️ معلق حتى الإتمام ({trips.filter(t => t.status === 'paused').length})
        </button>
        <button
          onClick={() => setFilter('pending_start')}
          className={`px-3.5 py-1.5 rounded-xl transition-all cursor-pointer ${
            filter === 'pending_start' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          بانتظار خروج المندوب ({trips.filter(t => t.status === 'pending_start').length})
        </button>
        <button
          onClick={() => setFilter('returned')}
          className={`px-3.5 py-1.5 rounded-xl transition-all cursor-pointer ${
            filter === 'returned' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          سجل العودة ({trips.filter(t => t.status === 'returned').length})
        </button>
      </div>

      {/* Trips Cards Grid */}
      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <RefreshCw className="w-8 h-8 text-blue-500 animate-spin mx-auto" />
          <h3 className="font-bold text-slate-700 text-base">جاري تحميل الرحلات النشطة...</h3>
        </div>
      ) : filteredTrips.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Truck className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-700 text-base">لا توجد رحلات جارية مطابقة لهذا الفلتر</h3>
          <p className="text-xs text-slate-400">
            يمكنك تسليم عهدة جديدة وإسناد محطات لمندوب من شاشة "تسليم عهدة".
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredTrips.map((trip) => {
            const isPending = trip.status === 'pending_start';
            const isInProgress = trip.status === 'in_progress';
            const isPaused = trip.status === 'paused';
            const isReturned = trip.status === 'returned';

            const custodyItems = trip.items || [];
            const assignedStops = trip.assigned_customers || [];
            const invoices = trip.invoices || [];
            const totalGiven = custodyItems.reduce((acc, it) => acc + Number(it.quantity_given || 0), 0);
            const totalSold = custodyItems.reduce((acc, it) => acc + Number(it.quantity_sold || 0), 0);
            const totalRemaining = totalGiven - totalSold;

            return (
              <div
                key={trip.id}
                className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4"
              >
                {/* Card Header */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-base">
                        🚗
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 text-base">{trip.rep_name}</div>
                        <div className="text-xs text-slate-400 font-mono">
                          الهاتف: {trip.rep_phone || 'بدون هاتف'}
                        </div>
                      </div>
                    </div>

                    {/* Status Badge */}
                    <span className={`text-[11px] px-3 py-1 rounded-full font-bold flex items-center gap-1.5 ${
                      isPending
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : isInProgress
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : isPaused
                        ? 'bg-orange-100 text-orange-800 border border-orange-200'
                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                    }`}>
                      <span className={`w-2 h-2 rounded-full ${
                        isInProgress ? 'bg-emerald-500 animate-ping' : isPending ? 'bg-amber-500' : isPaused ? 'bg-orange-500' : 'bg-blue-500'
                      }`}></span>
                      <span>
                        {isPending ? 'بانتظار خروج المندوب' : isInProgress ? 'في الميدان لايف' : isPaused ? '⏸️ معلق حتى الإتمام' : 'سجل العودة للمقر'}
                      </span>
                    </span>
                  </div>

                  {/* Trip Details Bar */}
                  <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-400">رقم الرحلة: </span>
                      <b className="text-slate-800 font-mono">#{trip.id}</b>
                    </div>
                    <div>
                      <span className="text-slate-400">وقت البدء: </span>
                      <b className="text-slate-800">{formatTimeSafe(trip.start_time)}</b>
                    </div>
                    <div>
                      <span className="text-slate-400">المحطات المطلوبة: </span>
                      <b className="text-blue-600 font-bold">{assignedStops.length} عملاء</b>
                    </div>
                    <div>
                      <span className="text-slate-400">الفواتير المنفذة: </span>
                      <b className="text-emerald-600 font-bold">{invoices.length} فاتورة</b>
                    </div>
                  </div>

                  {/* Custody summary */}
                  <div className="space-y-1.5">
                    <div className="text-xs text-slate-500 font-semibold flex items-center justify-between">
                      <span>أصناف العهدة المسلمة ({custodyItems.length}):</span>
                      <span>المتبقي: <b className="text-emerald-600 font-mono">{totalRemaining}</b> من {totalGiven}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                      {custodyItems.map((it) => (
                        <span key={it.id} className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-lg border border-slate-200/60">
                          {it.product_name} ({it.quantity_given - it.quantity_sold})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Card Action / Status */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTripId(trip.id);
                      if (!showMap) setShowMap(true);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                    <span>تحديد مكان المندوب على الخريطة</span>
                  </button>

                  {isPending && (
                    <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-2xl text-center">
                      <span className="text-xs text-amber-800 font-bold">
                        ⏳ بانتظار خروج المندوب للميدان لبدء خط السير
                      </span>
                    </div>
                  )}

                  {isInProgress && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-2xl text-center flex items-center justify-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      <span className="text-xs text-emerald-800 font-bold">
                        🚚 المندوب في الميدان لتوزيع العهدة وإصدار الفواتير
                      </span>
                    </div>
                  )}

                  {isReturned && setActiveTab && (
                    <button
                      onClick={() => setActiveTab('settlement')}
                      className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <span>الانتقال لتسوية عهدة الرحلة</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
