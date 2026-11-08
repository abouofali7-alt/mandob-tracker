import React, { useState, useEffect, useRef } from 'react';
import { api, socket } from '../../services/api';
import LeafletMap from '../../components/LeafletMap';
import MapboxViewer from '../../components/MapboxViewer';
import MapboxKeyModal from '../../components/MapboxKeyModal';
import { RefreshCw, Crosshair, Eye, Play, Square, Radio, Sparkles } from 'lucide-react';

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

export default function LiveTrackingPage() {
  const [reps, setReps] = useState([]);
  const [tripCustomers, setTripCustomers] = useState([]);
  const [selectedRep, setSelectedRep] = useState(null);
  const selectedRepRef = useRef(null);
  const [trail, setTrail] = useState([]);
  const [salesPoints, setSalesPoints] = useState([]);
  const [focusCoords, setFocusCoords] = useState(null);
  const [fitAllTrigger, setFitAllTrigger] = useState(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdate, setLastUpdate] = useState(new Date());
  const [mapboxToken, setMapboxToken] = useState('');
  const [showMapboxModal, setShowMapboxModal] = useState(false);

  // Fetch Mapbox token
  useEffect(() => {
    api.getMapboxToken()
      .then((res) => {
        if (res.success && res.token) {
          setMapboxToken(res.token);
        }
      })
      .catch(() => {});
  }, []);

  // Keep ref in sync without triggering effects
  useEffect(() => {
    selectedRepRef.current = selectedRep;
  }, [selectedRep]);

  // Declared BEFORE loadData to prevent Temporal Dead Zone ReferenceError!
  const handleSelectRep = async (rep, isInitial = false) => {
    setSelectedRep(rep);
    selectedRepRef.current = rep;

    if (rep && rep.current_lat && rep.current_lng) {
      setFocusCoords({ lat: rep.current_lat, lng: rep.current_lng, timestamp: Date.now() });
    }

    if (!rep || !rep.active_trip_id) {
      setTrail([]);
      setSalesPoints([]);
      setTripCustomers([]);
      return;
    }

    try {
      const res = await api.getTripTrail(rep.active_trip_id);
      if (res.success) {
        setTrail(res.trail || []);
        setSalesPoints(res.salesPoints || []);
        setTripCustomers(res.assignedStops || []);

        if (isInitial) {
          setTimeout(() => setFitAllTrigger(Date.now()), 600);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadData = async (isFirst = false) => {
    try {
      const repsRes = await api.getActiveRepsTracking();

      if (repsRes && repsRes.success) {
        const fetchedReps = repsRes.reps || [];
        setReps(fetchedReps);

        // Auto-select on initial mount
        if (isFirst && !selectedRepRef.current) {
          const activeOnTrip = fetchedReps.find(r => r.is_on_trip) || fetchedReps[0];
          if (activeOnTrip) {
            handleSelectRep(activeOnTrip, true);
          }
        }
      }
      setLastUpdate(new Date());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Mount once: polling & real-time socket subscription
  useEffect(() => {
    loadData(true);

    const interval = setInterval(async () => {
      await loadData(false);

      const currentSel = selectedRepRef.current;
      if (currentSel && currentSel.active_trip_id) {
        try {
          const res = await api.getTripTrail(currentSel.active_trip_id);
          if (res.success) {
            setTrail(res.trail || []);
            setSalesPoints(res.salesPoints || []);
            if (res.assignedStops) setTripCustomers(res.assignedStops);
          }
        } catch (e) {}
      }
    }, 3500);

    // Socket real-time location stream
    function onLocationUpdate(data) {
      if (!data) return;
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

      // Append to trail smoothly WITHOUT moving or hijacking camera
      if (selectedRepRef.current && selectedRepRef.current.id === data.rep_id) {
        setTrail((prev) => {
          const newPt = { latitude: data.latitude, longitude: data.longitude, speed: data.speed };
          if (!prev || prev.length === 0) return [newPt];

          const last = prev[prev.length - 1];
          if (last?.latitude != null && last?.longitude != null) {
            const dLat = (data.latitude - last.latitude) * 111000;
            const dLng = (data.longitude - last.longitude) * 111000 * Math.cos(last.latitude * Math.PI / 180);
            const dist = Math.sqrt(dLat * dLat + dLng * dLng);

            // Skip stationary micro-jitter (< 6m)
            if (dist < 6 && (data.speed || 0) < 3) return prev;
          }

          return [...prev, newPt];
        });
      }

      setLastUpdate(new Date());
    }

    socket.on('rep-location-update', onLocationUpdate);

    return () => {
      clearInterval(interval);
      socket.off('rep-location-update', onLocationUpdate);
    };
  }, []);

  const handleCenterOnRep = () => {
    if (selectedRep && selectedRep.current_lat && selectedRep.current_lng) {
      setFocusCoords({
        lat: selectedRep.current_lat,
        lng: selectedRep.current_lng,
        timestamp: Date.now()
      });
    }
  };

  const handleFitAll = () => {
    setFitAllTrigger(Date.now());
  };

  // Toggle Live Simulation from Admin Dashboard
  const handleToggleSimulation = async () => {
    const nextState = !isSimulating;
    setIsSimulating(nextState);

    try {
      await api.simulateMovement(selectedRep?.id || 2, nextState);
    } catch (err) {
      alert(err.message || 'فشل في تشغيل المحاكاة');
      setIsSimulating(!nextState);
    }
  };

  // Calculate approximate distance traveled safely
  const calculateDistanceKm = () => {
    if (!trail || !Array.isArray(trail) || trail.length < 2) return '0.00';
    let totalMeters = 0;
    try {
      for (let i = 1; i < trail.length; i++) {
        const p1 = trail[i - 1];
        const p2 = trail[i];
        if (p1?.latitude != null && p1?.longitude != null && p2?.latitude != null && p2?.longitude != null) {
          const lat1 = Number(p1.latitude);
          const lng1 = Number(p1.longitude);
          const lat2 = Number(p2.latitude);
          const lng2 = Number(p2.longitude);
          if (!isNaN(lat1) && !isNaN(lng1) && !isNaN(lat2) && !isNaN(lng2)) {
            const dLat = (lat2 - lat1) * 111000;
            const dLng = (lng2 - lng1) * 111000 * Math.cos(lat1 * Math.PI / 180);
            totalMeters += Math.sqrt(dLat * dLat + dLng * dLng);
          }
        }
      }
    } catch (e) {}
    return (totalMeters / 1000).toFixed(2);
  };

  return (
    <div className="space-y-4">
      {/* Top Header Bar */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Radio className="w-5 h-5 text-emerald-500 animate-pulse" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-800">شاشة التتبع المباشر لخط السير</h2>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                <span>البث اللحظي متصل</span>
              </span>
              <span>•</span>
              <span>آخر إشارة: {formatTimeSafe(lastUpdate)}</span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* SIMULATION BUTTON FOR INSTANT REAL-TIME PROOF */}
          <button
            onClick={handleToggleSimulation}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer ${
              isSimulating
                ? 'bg-rose-500 hover:bg-rose-600 text-white animate-pulse'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
            }`}
          >
            {isSimulating ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isSimulating ? 'إيقاف محاكاة السير' : 'تشغيل محاكاة حركة السيارة لايف'}</span>
          </button>

          {selectedRep && (
            <>
              <button
                onClick={handleCenterOnRep}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Crosshair className="w-4 h-4" />
                <span>تركيز الكاميرا على السيارة</span>
              </button>

              <button
                onClick={handleFitAll}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                title="عرض جميع نقاط الرحلة والعملاء"
              >
                <Eye className="w-4 h-4" />
                <span>عرض كامل المسار والعملاء</span>
              </button>
            </>
          )}

          <button
            onClick={() => setShowMapboxModal(true)}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            title="إعداد وتفعيل خرائط Mapbox المتطورة"
          >
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>{mapboxToken ? 'Mapbox 3D مفعّل' : 'تفعيل Mapbox (مجاني)'}</span>
          </button>

          <button
            onClick={() => loadData(false)}
            className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer text-xs"
            title="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Driving Metrics Banner */}
      {selectedRep && (
        <div className="bg-slate-900 text-white p-4 rounded-2xl shadow-md grid grid-cols-2 sm:grid-cols-4 gap-4 text-center text-xs">
          <div>
            <div className="text-slate-400">المندوب المتابع</div>
            <div className="text-sm font-bold text-white mt-0.5">🚗 {selectedRep.name}</div>
          </div>
          <div>
            <div className="text-slate-400">السرعة الحالية</div>
            <div className="text-sm font-bold text-emerald-400 mt-0.5">{Math.round(selectedRep.speed || 0)} كم/س</div>
          </div>
          <div>
            <div className="text-slate-400">المسافة المقطوعة بالرحلة</div>
            <div className="text-sm font-bold text-blue-400 mt-0.5">{calculateDistanceKm()} كم</div>
          </div>
          <div>
            <div className="text-slate-400">نقاط المسار المسجلة</div>
            <div className="text-sm font-bold text-amber-400 mt-0.5">{trail.length} نقطة</div>
          </div>
        </div>
      )}

      {/* Main Grid: Reps List + Street-Focused Map */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Sidebar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col max-h-[620px] overflow-hidden">
          <div className="font-bold text-slate-800 text-sm mb-3 flex items-center justify-between">
            <span>المناديب في الميدان ({reps.length})</span>
            <span className="text-xs text-blue-600 font-semibold">اضغط لمتابعة المندوب</span>
          </div>

          <div className="space-y-2 overflow-y-auto pr-1 flex-1">
            {reps.map((rep) => {
              const isSelected = selectedRep?.id === rep.id;
              const hasCoords = rep.current_lat && rep.current_lng;

              return (
                <div
                  key={rep.id}
                  onClick={() => handleSelectRep(rep)}
                  className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 shadow-xs ring-2 ring-blue-500/20'
                      : 'border-slate-100 bg-slate-50/60 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <span>🚗 {rep.name}</span>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      rep.is_on_trip ? 'bg-emerald-100 text-emerald-800 animate-pulse' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {rep.is_on_trip ? 'في رحلة نشطة' : 'متوقف'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 mt-2 flex items-center justify-between">
                    <span>الهاتف: {rep.phone || 'بدون هاتف'}</span>
                    {hasCoords ? (
                      <span className="text-[11px] font-mono text-emerald-600 font-bold flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                        <span>مباشر</span>
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-400">لا توجد إشارة</span>
                    )}
                  </div>

                  {hasCoords && (
                    <div className="text-[10px] text-slate-500 font-mono mt-1 pt-1 border-t border-slate-200/60 flex items-center justify-between">
                      <span>السرعة: {Math.round(rep.speed || 0)} كم/س</span>
                      <span>آخر اتصال: {formatTimeSafe(rep.last_active)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedRep && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-700 bg-blue-50/60 p-3 rounded-xl space-y-1">
              <div className="font-bold text-blue-900 text-xs mb-1">تفاصيل خط السير الحالي:</div>
              <div>• المحطات المحددة للمندوب: <b>{tripCustomers.length} محطات</b></div>
              <div>• الفواتير المنفذة: <b>{salesPoints.length} فاتورة</b></div>
            </div>
          )}
        </div>

        {/* Map Area */}
        <div className="lg:col-span-3 h-[620px] rounded-2xl overflow-hidden border border-slate-200 shadow-xs relative">
          {mapboxToken ? (
            <MapboxViewer
              accessToken={mapboxToken}
              center={selectedRep?.current_lat ? { lat: selectedRep.current_lat, lng: selectedRep.current_lng } : { lat: 29.9737, lng: 31.1350 }}
              zoom={15}
              reps={selectedRep && selectedRep.current_lat ? [selectedRep] : reps}
              customers={tripCustomers}
              trail={trail}
              salesPoints={salesPoints}
              autoFollow={true}
              onOpenSettings={() => setShowMapboxModal(true)}
              className="w-full h-full"
            />
          ) : (
            <div className="w-full h-full relative">
              {/* Informative Floating Banner */}
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] bg-slate-900/95 text-white backdrop-blur-md px-4 py-1.5 rounded-full border border-cyan-500/40 shadow-lg text-[11px] font-bold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                <span>الخريطة بالوضع التلقائي</span>
                <span className="text-slate-500">•</span>
                <button
                  onClick={() => setShowMapboxModal(true)}
                  className="text-cyan-300 hover:text-white underline cursor-pointer flex items-center gap-1 font-bold"
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400 inline" />
                  <span>تفعيل Mapbox ثلاثي الأبعاد 3D (مجاني وبدون فيزا)</span>
                </button>
              </div>

              <LeafletMap
                reps={reps}
                customers={tripCustomers}
                trail={trail}
                salesPoints={salesPoints}
                focusCoords={focusCoords}
                fitAllTrigger={fitAllTrigger}
                className="w-full h-full"
              />
            </div>
          )}

          {/* Map Overlay Badge */}
          <div className="absolute bottom-4 right-4 bg-white/95 backdrop-blur-md p-3.5 rounded-xl border border-slate-200 shadow-md text-xs space-y-1.5 z-20 pointer-events-none">
            <div className="font-bold text-slate-800 mb-1">دليل الخريطة:</div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
              <span>🚗 سيارة المندوب (متحركة لايف مع السرعة)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-4 h-1 bg-blue-600 inline-block rounded"></span>
              <span>خط سير الرحلة (المسار المقطوع فعلياً)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-full bg-amber-500 inline-block"></span>
              <span>🏪 محطات العميل المحددة للرحلة</span>
            </div>
          </div>
        </div>
      </div>

      {/* Mapbox Token Settings Modal */}
      {showMapboxModal && (
        <MapboxKeyModal
          onClose={() => setShowMapboxModal(false)}
          onTokenSaved={(newToken) => setMapboxToken(newToken)}
        />
      )}
    </div>
  );
}
