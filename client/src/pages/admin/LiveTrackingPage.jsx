import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import LeafletMap from '../../components/LeafletMap';
import { 
  Navigation, RefreshCw, Battery, Gauge, User, MapPin, 
  Clock, CheckCircle, Eye, AlertCircle, ShoppingBag 
} from 'lucide-react';

export default function LiveTrackingPage() {
  const [reps, setReps] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedRep, setSelectedRep] = useState(null);
  const [trail, setTrail] = useState([]);
  const [salesPoints, setSalesPoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdate, setLastUpdate] = useState(new Date());

  const loadData = async () => {
    try {
      const [repsRes, custRes] = await Promise.all([
        api.getActiveRepsTracking(),
        api.getCustomers()
      ]);

      if (repsRes.success) setReps(repsRes.reps);
      if (custRes.success) setCustomers(custRes.customers);
      setLastUpdate(new Date());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    // Listen for live location pings
    function onLocationUpdate(data) {
      setReps((prevReps) =>
        prevReps.map((r) => {
          if (r.id === data.rep_id) {
            return {
              ...r,
              current_lat: data.latitude,
              current_lng: data.longitude,
              speed: data.speed,
              battery: data.battery,
              last_active: data.timestamp
            };
          }
          return r;
        })
      );

      // If this is the currently selected rep, append to trail
      if (selectedRep && selectedRep.id === data.rep_id) {
        setTrail((prev) => [...prev, { latitude: data.latitude, longitude: data.longitude }]);
      }

      setLastUpdate(new Date());
    }

    socket.on('rep-location-update', onLocationUpdate);

    return () => {
      socket.off('rep-location-update', onLocationUpdate);
    };
  }, [selectedRep]);

  // Load trail & sales points when a rep is selected
  const handleSelectRep = async (rep) => {
    setSelectedRep(rep);
    if (!rep.active_trip_id) {
      setTrail([]);
      setSalesPoints([]);
      return;
    }

    try {
      const res = await api.getTripTrail(rep.active_trip_id);
      if (res.success) {
        setTrail(res.trail || []);
        setSalesPoints(res.salesPoints || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Navigation className="w-5 h-5 animate-spin-slow" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">شاشة المتابعة الحية للرحلات</h2>
            <div className="text-xs text-slate-500">
              تحديث تلقائي لحظي عبر الأقمار الصناعية والـ GPS • آخر إشارة: {lastUpdate.toLocaleTimeString('ar-EG')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedRep && (
            <button
              onClick={() => { setSelectedRep(null); setTrail([]); setSalesPoints([]); }}
              className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors cursor-pointer"
            >
              عرض جميع المناديب
            </button>
          )}
          <button
            onClick={loadData}
            className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
          >
            <RefreshCw className="w-4 h-4" />
            <span className="hidden sm:inline">تحديث يدوي</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Reps Sidebar + Full Map */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Sidebar: Reps List */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col max-h-[600px] overflow-hidden">
          <div className="font-bold text-slate-800 text-sm mb-3 flex items-center justify-between">
            <span>المناديب المتصلين ({reps.length})</span>
            <span className="text-xs text-blue-600 font-normal">اختر مندوباً لعرض مساره</span>
          </div>

          <div className="space-y-2 overflow-y-auto pr-1">
            {reps.map((rep) => {
              const isSelected = selectedRep?.id === rep.id;
              const hasCoords = rep.current_lat && rep.current_lng;

              return (
                <div
                  key={rep.id}
                  onClick={() => handleSelectRep(rep)}
                  className={`p-3 rounded-xl border text-right cursor-pointer transition-all ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                      : 'border-slate-100 bg-slate-50/50 hover:bg-slate-100/70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                      <span>🚗 {rep.name}</span>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      rep.is_on_trip ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {rep.is_on_trip ? 'في رحلة نشطة' : 'متوقف بالمقر'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 mt-2 flex items-center justify-between">
                    <span>الهاتف: {rep.phone || 'غير مسجل'}</span>
                    <span className="text-[11px] font-mono">
                      {hasCoords ? '📍 إحداثيات نشطة' : '⚠️ لا توجد إشارة'}
                    </span>
                  </div>

                  {rep.last_active && (
                    <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>آخر اتصال: {new Date(rep.last_active).toLocaleTimeString('ar-EG')}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedRep && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600 bg-blue-50/40 p-3 rounded-xl">
              <div className="font-bold text-blue-900 mb-1">بيانات رحلة {selectedRep.name}:</div>
              <div>• نقاط المسار المسجلة: <b>{trail.length} نقطة</b></div>
              <div>• عمليات البيع المنفذة: <b>{salesPoints.length} فاتورة</b></div>
            </div>
          )}
        </div>

        {/* Map Area */}
        <div className="lg:col-span-3 h-[600px] rounded-2xl overflow-hidden border border-slate-200 shadow-xs relative">
          <LeafletMap
            reps={selectedRep ? [selectedRep] : reps}
            customers={customers}
            trail={trail}
            salesPoints={salesPoints}
            className="w-full h-full"
          />

          {/* Map Legend Overlay */}
          <div className="absolute bottom-4 right-4 bg-white/95 backdrop-blur-xs p-3 rounded-xl border border-slate-200 shadow-md text-xs space-y-1.5 z-20 pointer-events-none">
            <div className="font-bold text-slate-800 mb-1">دليل الخريطة:</div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
              <span>مندوب في رحلة نشطة</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-blue-500 inline-block"></span>
              <span>مندوب متوقف / بالمقر</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
              <span>محل / عميل مسجل</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-emerald-700 inline-block"></span>
              <span>عملية بيع منفذة (فاتورة)</span>
            </div>
            {trail.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="w-4 h-1 bg-blue-600 inline-block"></span>
                <span>خط سير المندوب الفعلي</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
