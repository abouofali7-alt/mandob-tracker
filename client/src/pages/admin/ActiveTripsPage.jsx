import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import LiveTrackingModal from '../../components/LiveTrackingModal';
import GoogleMapsKeyModal from '../../components/GoogleMapsKeyModal';
import { 
  Truck, Navigation, RefreshCw, Package, ArrowRight, Lock, Key 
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
  const [selectedTripForModal, setSelectedTripForModal] = useState(null);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [filter, setFilter] = useState('all'); // all, in_progress, pending_start, returned

  const loadTrips = async () => {
    try {
      const res = await api.getActiveTrips();
      if (res.success) {
        setTrips(res.trips || []);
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
    socket.on('rep-returned-to-base', onTripChange);
    socket.on('trip-settled', onTripChange);

    // Update real-time rep coordinates in the trip cards
    function onLocationUpdate(data) {
      if (!data) return;
      setTrips((prevTrips) =>
        prevTrips.map((t) => {
          if (t.rep_id === data.rep_id) {
            return {
              ...t,
              current_lat: data.latitude,
              current_lng: data.longitude,
              speed: data.speed,
              last_active: data.timestamp
            };
          }
          return t;
        })
      );
    }

    socket.on('rep-location-update', onLocationUpdate);

    return () => {
      socket.off('trip-dispatched', onTripChange);
      socket.off('trip-started', onTripChange);
      socket.off('rep-returned-to-base', onTripChange);
      socket.off('trip-settled', onTripChange);
      socket.off('rep-location-update', onLocationUpdate);
    };
  }, []);

  const filteredTrips = trips.filter((t) => {
    if (filter === 'in_progress') return t.status === 'in_progress';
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
              مراقبة خروج المناديب للميدان وبث المتابعة الحية على خريطة Google Maps
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            onClick={() => setShowKeyModal(true)}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="إعداد وتفعيل مفتاح Google Maps API الرسمي"
          >
            <Key className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">إعدادات Google API</span>
          </button>

          <button
            onClick={loadTrips}
            className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer text-xs"
            title="تحديث القائمة"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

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
                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                    }`}>
                      <span className={`w-2 h-2 rounded-full ${
                        isInProgress ? 'bg-emerald-500 animate-ping' : isPending ? 'bg-amber-500' : 'bg-blue-500'
                      }`}></span>
                      <span>
                        {isPending ? 'بانتظار خروج المندوب' : isInProgress ? 'في الميدان لايف' : 'سجل العودة للمقر'}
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

                {/* Card Action Button */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  {isPending ? (
                    <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-2xl text-center space-y-1.5">
                      <div className="flex items-center justify-center gap-1.5 text-xs text-amber-800 font-bold">
                        <Lock className="w-3.5 h-3.5" />
                        <span>زر المتابعة الحية معطل حالياً</span>
                      </div>
                      <p className="text-[11px] text-amber-700">
                        سيتفعل زر المتابعة فور خروج المندوب وضغطه على "بدء الرحلة".
                      </p>
                    </div>
                  ) : (
                    <button
                      onClick={() => setSelectedTripForModal(trip)}
                      className={`w-full py-3 rounded-2xl text-xs font-black transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer ${
                        isInProgress
                          ? 'bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-emerald-500/25 active:scale-98 animate-pulse'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      <Navigation className="w-4 h-4" />
                      <span>{isInProgress ? '🛰️ المتابعة الحية لايف (خريطة Google)' : '👁️ مراجعة مسار وخط سير الرحلة'}</span>
                    </button>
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

      {/* Live Tracking Modal Prompt */}
      {selectedTripForModal && (
        <LiveTrackingModal
          trip={selectedTripForModal}
          onClose={() => setSelectedTripForModal(null)}
        />
      )}

      {/* Google Maps API Key Settings Modal */}
      {showKeyModal && (
        <GoogleMapsKeyModal
          onClose={() => setShowKeyModal(false)}
        />
      )}
    </div>
  );
}
