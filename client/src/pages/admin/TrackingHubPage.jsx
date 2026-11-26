import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api, socket } from '../../services/api';
import MapboxProViewer from '../../components/tracking/MapboxProViewer';
import RouteReplayController from '../../components/tracking/RouteReplayController';
import MakeIntegrationGuideModal from '../../components/tracking/MakeIntegrationGuideModal';
import { calculateDrivingRoute, optimizeStopsSequence } from '../../services/routingService';
import { getMapboxTokenSync, setMapboxToken } from '../../services/mapboxConfig';
import { 
  Navigation, Settings, Play, Pause, RefreshCw, Truck, 
  MapPin, CheckCircle2, AlertCircle, Sparkles, Layers, History, Radio,
  Route, Compass, ArrowRight, Zap, Check 
} from 'lucide-react';

const normalizeStore = (s) => {
  if (!s) return null;
  const lat = parseFloat(s.lat ?? s.store_lat);
  const lng = parseFloat(s.lng ?? s.store_lng);
  return {
    lat: !isNaN(lat) && lat !== 0 ? lat : 30.0520,
    lng: !isNaN(lng) && lng !== 0 ? lng : 31.3418,
    name: s.name || s.store_name || 'المقر الرئيسي للمتجر',
    address: s.address || s.store_address || 'القاهرة - المقر الرئيسي',
    phone: s.phone || s.store_phone || ''
  };
};

export default function TrackingHubPage({ setActiveTab }) {
  const [reps, setReps] = useState([]);
  const [selectedRep, setSelectedRep] = useState(null);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [trailCoords, setTrailCoords] = useState([]);
  const [stops, setStops] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [liveCoords, setLiveCoords] = useState(null);
  const [isReplayMode, setIsReplayMode] = useState(false);
  const [replayCurrentPoint, setReplayCurrentPoint] = useState(null);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [trackingConfig, setTrackingConfig] = useState({ mapboxToken: '', makeWebhookUrl: '' });
  const [loading, setLoading] = useState(true);

  // Smart Navigation & ETA State
  const [targetStop, setTargetStop] = useState(null);
  const [storeSettings, setStoreSettings] = useState(null);
  const [navRouteData, setNavRouteData] = useState(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [optimizationMessage, setOptimizationMessage] = useState('');

  // Simulation State
  const [isSimulating, setIsSimulating] = useState(false);
  const [simStep, setSimStep] = useState(0);
  const simTimerRef = useRef(null);
  const selectedRepRef = useRef(selectedRep);
  useEffect(() => {
    selectedRepRef.current = selectedRep;
  }, [selectedRep]);

  // 1. Initial Load: Reps & Configuration
  useEffect(() => {
    loadData();

    function onLiveUpdate(data) {
      if (!data) return;

      // Update rep coordinates in list
      setReps((prevReps) =>
        prevReps.map((r) => {
          if (r.id === data.rep_id) {
            return {
              ...r,
              current_lat: data.latitude,
              current_lng: data.longitude,
              last_active: data.timestamp
            };
          }
          return r;
        })
      );

      // If this update belongs to currently selected rep, update live view
      if (selectedRep && selectedRep.id === data.rep_id && !isReplayMode) {
        const newCoords = {
          lat: data.latitude,
          lng: data.longitude,
          speed: data.speed,
          heading: data.heading,
          battery: data.battery,
          timestamp: data.timestamp
        };
        setLiveCoords(newCoords);
      }
    }

    socket.on('live-tracking-update', onLiveUpdate);
    socket.on('rep-location-update', onLiveUpdate);

    return () => {
      socket.off('live-tracking-update', onLiveUpdate);
      socket.off('rep-location-update', onLiveUpdate);
      if (simTimerRef.current) clearInterval(simTimerRef.current);
    };
  }, [selectedRep, isReplayMode]);

  // 1.1 Polling Every 2 Seconds to Check Rep Actual Real Location from Server
  useEffect(() => {
    const pollTimer = setInterval(async () => {
      if (isReplayMode) return;
      try {
        const repsRes = await api.getLiveRepsTracking();
        if (repsRes && repsRes.success && Array.isArray(repsRes.reps)) {
          setReps(repsRes.reps);

          const currentSel = selectedRepRef.current;
          if (currentSel) {
            const freshRep = repsRes.reps.find(r => r.id === currentSel.id);
            if (freshRep && freshRep.current_lat && freshRep.current_lng) {
              const lat = Number(freshRep.current_lat);
              const lng = Number(freshRep.current_lng);
              if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
                setLiveCoords(prev => {
                  if (prev && prev.lat === lat && prev.lng === lng && prev.speed === freshRep.speed) {
                    return prev;
                  }
                  return {
                    lat,
                    lng,
                    speed: freshRep.speed || 0,
                    heading: freshRep.heading || null,
                    battery: freshRep.battery != null ? freshRep.battery : (prev?.battery ?? 95),
                    timestamp: freshRep.last_active || new Date().toISOString()
                  };
                });
              }
            }
          }
        }
      } catch (err) {}
    }, 2000);

    return () => clearInterval(pollTimer);
  }, [isReplayMode]);

  const loadData = async () => {
    try {
      const [repsRes, cfgRes, storeRes] = await Promise.all([
        api.getLiveRepsTracking(),
        api.getTrackingConfig(),
        api.getStoreSettings().catch(() => ({ success: false }))
      ]);

      if (repsRes.success) {
        const repsList = repsRes.reps || [];
        setReps(repsList);
        if (repsList.length > 0 && !selectedRep) {
          selectRep(repsList[0]);
        }
      }

      if (cfgRes.success) {
        setTrackingConfig({
          mapboxToken: cfgRes.mapboxToken || getMapboxTokenSync(),
          makeWebhookUrl: cfgRes.makeWebhookUrl || ''
        });
        if (cfgRes.mapboxToken) {
          setMapboxToken(cfgRes.mapboxToken);
        }
      }

      if (storeRes && storeRes.success && (storeRes.store || storeRes.settings)) {
        setStoreSettings(normalizeStore(storeRes.store || storeRes.settings));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // 2. Select Rep & Fetch Trip Trail
  const selectRep = async (rep) => {
    setSelectedRep(rep);
    setIsReplayMode(false);
    setReplayCurrentPoint(null);
    setTargetStop(null);
    setNavRouteData(null);

    const initialCoords = rep.current_lat && rep.current_lng
      ? { lat: Number(rep.current_lat), lng: Number(rep.current_lng), speed: 0, battery: 95 }
      : null;

    setLiveCoords(initialCoords);

    if (rep.active_trip_id) {
      loadTripTrail(rep.active_trip_id, initialCoords);
    } else {
      setTrailCoords([]);
      setStops([]);
      setInvoices([]);
      setSelectedTrip(null);
    }
  };

  const loadTripTrail = async (tripId, currentRepCoords) => {
    try {
      const res = await api.getTripTrail(tripId);
      if (res.success) {
        setSelectedTrip(res.trip);
        const effectiveStore = normalizeStore(res.store) || storeSettings;
        if (effectiveStore) {
          setStoreSettings(effectiveStore);
        }

        const rawTrail = res.trail || [];
        // Blue trail line disabled per user request
        setTrailCoords([]);

        const tripStops = res.stops || [];
        setStops(tripStops);
        setInvoices(res.invoices || []);

        let latestPos = currentRepCoords;
        if (rawTrail && rawTrail.length > 0) {
          const lastPoint = rawTrail[rawTrail.length - 1];
          latestPos = {
            lat: lastPoint.latitude,
            lng: lastPoint.longitude,
            speed: lastPoint.speed || 0,
            battery: lastPoint.battery != null ? lastPoint.battery : 90
          };
          setLiveCoords(latestPos);
        } else if (!latestPos && effectiveStore?.lat && effectiveStore?.lng) {
          latestPos = {
            lat: Number(effectiveStore.lat),
            lng: Number(effectiveStore.lng),
            speed: 0,
            battery: 100
          };
          setLiveCoords(latestPos);
        }

        // Auto-calculate route to the first pending stop
        const pendingStop = tripStops.find(s => s.delivery_status !== 'delivered');
        if (pendingStop && latestPos) {
          calculateRouteToStop(latestPos, pendingStop);
        } else if (!pendingStop && tripStops.length > 0 && effectiveStore?.lat && effectiveStore?.lng && latestPos) {
          // All delivered, route back to Store HQ
          calculateRouteToStop(latestPos, {
            id: 'store-hq-return',
            business_name: effectiveStore.name || 'المقر الرئيسي للمتجر',
            customer_name: effectiveStore.address || 'المقر الرئيسي (تسوية العهدة)',
            latitude: Number(effectiveStore.lat),
            longitude: Number(effectiveStore.lng),
            phone: effectiveStore.phone || '',
            isHqReturn: true
          });
        }
      }
    } catch (err) {
      console.error('Error loading trail:', err);
    }
  };

  // Ref to track latest route request to prevent race conditions
  const routeRequestIdRef = useRef(0);

  // 3. Calculate Navigation Route & Live ETA to Stop
  const calculateRouteToStop = useCallback(async (origin, stop) => {
    if (!origin || !stop) return;

    const reqId = ++routeRequestIdRef.current;
    setIsCalculatingRoute(true);
    setTargetStop(stop);

    try {
      const routeRes = await calculateDrivingRoute(
        origin,
        stop,
        trackingConfig.mapboxToken
      );

      // Only apply if this is still the latest request
      if (reqId === routeRequestIdRef.current && routeRes) {
        setNavRouteData({
          ...routeRes,
          targetCustomerName: stop.business_name || stop.customer_name
        });
      }
    } catch (e) {
      console.error('Error calculating driving route:', e);
    } finally {
      if (reqId === routeRequestIdRef.current) {
        setIsCalculatingRoute(false);
      }
    }
  }, [trackingConfig.mapboxToken]);

  // Auto-Reroute callback when MapboxProViewer detects that rep took a different street (>45m deviation)
  const handleRerouteNeeded = useCallback((currentCoords) => {
    if (!targetStop) return;
    console.log('[TrackingHub] Deviation detected (>45m) - auto recalculating route to:', targetStop.business_name || targetStop.customer_name);
    calculateRouteToStop(currentCoords, targetStop);
  }, [targetStop, calculateRouteToStop]);

  // Return to HQ / Store Warehouse Route (طريق العودة الدائم لتسوية الفواتير والعهدة)
  const handleReturnToStoreRoute = () => {
    if (!storeSettings || !storeSettings.lat || !storeSettings.lng) {
      alert('لم يتم تحديد موقع المتجر الرئيسي بعد. يرجى الانتقال إلى صفحة "إعدادات النظام" وتحديد موقع المتجر على الخريطة أولاً.');
      return;
    }
    const hqStop = {
      id: 'store-hq-return',
      business_name: storeSettings.name || 'المقر الرئيسي للمتجر',
      customer_name: storeSettings.address || 'المقر الرئيسي (تسوية العهدة والفواتير)',
      latitude: Number(storeSettings.lat),
      longitude: Number(storeSettings.lng),
      phone: storeSettings.phone || '',
      isHqReturn: true
    };
    setTargetStop(hqStop);
    if (liveCoords) {
      calculateRouteToStop(liveCoords, hqStop);
    }
  };

  const handleSelectTargetStop = (stop) => {
    if (!liveCoords) return;
    calculateRouteToStop(liveCoords, stop);
  };

  const handleClearNavRoute = () => {
    setTargetStop(null);
    setNavRouteData(null);
  };

  // 4. Smart Route Optimization (TSP Algorithm)
  const handleOptimizeStops = async () => {
    if (!liveCoords || stops.length <= 1) return;

    const pendingStops = stops.filter(s => s.delivery_status !== 'delivered');
    const deliveredStops = stops.filter(s => s.delivery_status === 'delivered');

    if (pendingStops.length <= 1) {
      setOptimizationMessage('المحطات الحالية مرتبة بالفعل بأفضل مسار!');
      setTimeout(() => setOptimizationMessage(''), 4000);
      return;
    }

    try {
      setOptimizationMessage('⏳ جاري تحليل أسرع خط سير لشبكة الشوارع...');
      const optimized = await optimizeStopsSequence(liveCoords, pendingStops);
      const reorderedStops = [...deliveredStops, ...optimized];
      setStops(reorderedStops);

      // Pick first stop in optimized sequence
      if (optimized.length > 0) {
        calculateRouteToStop(liveCoords, optimized[0]);
      }

      setOptimizationMessage('⚡ تم فرز وترتيب المحطات بأسرع وأقصر خط سير بالشارع لتوفير الوقت والوقود!');
      setTimeout(() => setOptimizationMessage(''), 5000);
    } catch (e) {
      console.error('Optimization error:', e);
      setOptimizationMessage('تعذر إكمال الترتيب، تم الإبقاء على الترتيب الحالي');
      setTimeout(() => setOptimizationMessage(''), 4000);
    }
  };

  // 5. Realistic Cairo Simulation Engine
  const toggleSimulation = () => {
    if (isSimulating) {
      if (simTimerRef.current) clearInterval(simTimerRef.current);
      setIsSimulating(false);
    } else {
      setIsSimulating(true);
      setIsReplayMode(false);

      triggerSimStep(simStep);

      simTimerRef.current = setInterval(() => {
        setSimStep((prev) => {
          const next = prev + 1;
          triggerSimStep(next);
          return next;
        });
      }, 3500);
    }
  };

  const triggerSimStep = async (step) => {
    try {
      await api.simulateStep({
        stepIndex: step,
        repId: selectedRep ? selectedRep.id : 2,
        tripId: selectedTrip ? selectedTrip.id : null,
        forwardToMake: Boolean(trackingConfig.makeWebhookUrl)
      });
    } catch (e) {
      console.error('Sim error:', e);
    }
  };

  // Handle Replay step changes
  const handleReplayStep = (point) => {
    setReplayCurrentPoint(point);
    setLiveCoords({
      lat: point.latitude,
      lng: point.longitude,
      speed: point.speed,
      battery: point.battery,
      timestamp: point.recorded_at
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Header Card */}
      <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-linear-to-tr from-blue-600 via-indigo-600 to-cyan-500 text-white flex items-center justify-center shadow-lg shadow-blue-500/20">
            <Compass className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">نظام الملاحة والتتبع الذكي</h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                <Route className="w-3 h-3 text-emerald-600" />
                <span>أسرع مسار + وقت الوصول (ETA)</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              تحديد أسرع وأسهل خطوط السير في الشوارع، حساب دقيق لوقت الوصول المتوقع (ETA)، وترتيب المحطات الأوفر في الوقت والوقود
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Smart Sequence Optimization Button */}
          {stops.length > 1 && (
            <button
              onClick={handleOptimizeStops}
              className="px-3.5 py-2.5 bg-linear-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-md shadow-indigo-500/20"
              title="ترتيب محطات العملاء بأسرع خط سير لتقليل المسافة والوقت"
            >
              <Zap className="w-4 h-4 text-amber-300" />
              <span>ترتيب أسرع خط سير</span>
            </button>
          )}

          {/* Simulation Toggle */}
          <button
            onClick={toggleSimulation}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shadow-md ${
              isSimulating
                ? 'bg-amber-500 hover:bg-amber-600 text-slate-900 shadow-amber-500/20 animate-pulse'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
            }`}
            title="إطلاق محاكاة واقعية لحركة سيارة في شوارع القاهرة لمشاهدة الملاحة وحساب الـ ETA"
          >
            {isSimulating ? (
              <>
                <Pause className="w-4 h-4" />
                <span>إيقاف المحاكاة</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>▶️ تجربة محاكاة حركة حية</span>
              </>
            )}
          </button>

          {/* Settings / Make Guide */}
          <button
            onClick={() => setShowConfigModal(true)}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-slate-200 shadow-xs"
            title="إعدادات مفتاح Mapbox ورابط Make Webhook"
          >
            <Settings className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">الإعدادات</span>
          </button>

          <button
            onClick={loadData}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer text-xs"
            title="تحديث البيانات"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Optimization Alert Notice */}
      {optimizationMessage && (
        <div className="p-3 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-2xl text-xs font-bold flex items-center gap-2 animate-bounce">
          <Zap className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>{optimizationMessage}</span>
        </div>
      )}

      {/* Main Grid: Left Reps & Stops, Right Mapbox Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* SIDEBAR */}
        <div className="lg:col-span-1 space-y-3">
          {/* Active Reps Selector */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-blue-600" />
                <span>مناديب الميدان ({reps.length})</span>
              </span>
              <span className="text-[10px] text-slate-400">اختر المندوب</span>
            </div>

            <div className="space-y-2 max-h-[220px] overflow-y-auto">
              {reps.map((rep) => {
                const isSelected = selectedRep?.id === rep.id;
                const hasActiveTrip = Boolean(rep.active_trip_id);

                return (
                  <button
                    key={rep.id}
                    onClick={() => selectRep(rep)}
                    className={`w-full p-2.5 rounded-2xl text-right transition-all border flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                        hasActiveTrip ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}>
                        🚗
                      </div>
                      <div>
                        <div className="font-bold text-xs text-slate-900">{rep.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {rep.phone || rep.username}
                        </div>
                      </div>
                    </div>

                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold ${
                      hasActiveTrip
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-500'
                    }`}>
                      {hasActiveTrip ? 'في رحلة' : 'متوقف'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assigned Customer Stops & Immediate Route Trigger */}
          {selectedTrip && (
            <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800">محطات خط السير ({stops.length})</span>
                  <p className="text-[10px] text-slate-400">اضغط على أي محطة لرسم أسرع طريق وحساب ETA</p>
                </div>
                {stops.length > 1 && (
                  <button
                    onClick={handleOptimizeStops}
                    className="p-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-[10px] font-bold border border-amber-200 flex items-center gap-1 cursor-pointer transition-colors"
                    title="ترتيب المحطات بالأقرب"
                  >
                    <Zap className="w-3 h-3 text-amber-600" />
                    <span>ترتيب</span>
                  </button>
                )}
              </div>

              <div className="space-y-2 max-h-[260px] overflow-y-auto">
                {stops.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-xs">
                    لم يتم تعيين محطات معينة لهذه الرحلة
                  </div>
                ) : (
                  stops.map((stop, idx) => {
                    const isDelivered = stop.delivery_status === 'delivered';
                    const isCurrentTarget = targetStop?.id === stop.id || targetStop?.trip_customer_id === stop.trip_customer_id;

                    return (
                      <div
                        key={stop.trip_customer_id || stop.id || idx}
                        onClick={() => handleSelectTargetStop(stop)}
                        className={`p-2.5 rounded-2xl border transition-all cursor-pointer text-xs ${
                          isCurrentTarget
                            ? 'border-emerald-500 bg-emerald-50/80 shadow-xs'
                            : isDelivered
                            ? 'border-slate-200 bg-slate-50 opacity-70'
                            : 'border-slate-200 hover:border-blue-400 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                              <span className="text-slate-400 font-mono text-[10px]">#{idx + 1}</span>
                              <span className="truncate">{stop.business_name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{stop.customer_name}</div>
                          </div>

                          <div className="shrink-0 text-left">
                            {isDelivered ? (
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                                <Check className="w-3 h-3" />
                                <span>تم</span>
                              </span>
                            ) : isCurrentTarget ? (
                              <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-full animate-pulse">
                                الوجهة الحالية
                              </span>
                            ) : (
                              <span className="text-[10px] text-blue-600 font-bold hover:underline">
                                توجيه 🛣️
                              </span>
                            )}
                          </div>
                        </div>

                        {/* If this is the active route target, show mini ETA inline */}
                        {isCurrentTarget && navRouteData && (
                          <div className="mt-2 pt-2 border-t border-emerald-200 flex items-center justify-between text-[11px] font-mono text-emerald-800">
                            <span>الوقت: <b>{navRouteData.etaFormatted}</b></span>
                            <span>المسافة: <b>{navRouteData.distanceFormatted}</b></span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {/* Return to HQ / Warehouse Button (طريق دائم للعودة في آخر اليوم لتسوية الفواتير والعهدة) */}
                {storeSettings && storeSettings.lat && storeSettings.lng && (
                  <button
                    onClick={handleReturnToStoreRoute}
                    className={`w-full p-2.5 rounded-2xl border transition-all cursor-pointer text-xs font-bold flex items-center justify-between mt-2 ${
                      targetStop?.id === 'store-hq-return'
                        ? 'border-amber-500 bg-amber-50 text-amber-900 shadow-xs ring-2 ring-amber-300'
                        : 'border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 hover:bg-amber-100 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-xl bg-amber-500 text-white flex items-center justify-center text-xs shadow-xs shrink-0">
                        🏢
                      </div>
                      <div className="text-right min-w-0">
                        <div className="truncate">مسار العودة للمقر (تسوية العهدة)</div>
                        <div className="text-[10px] font-normal text-amber-700 truncate">{storeSettings.name} • {storeSettings.address || 'المقر الدائم'}</div>
                      </div>
                    </div>
                    <span className="text-[10px] bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full font-bold shrink-0">
                      {targetStop?.id === 'store-hq-return' ? 'الوجهة الحالية' : 'بدء المسار'}
                    </span>
                  </button>
                )}
              </div>

              {/* Live vs Replay Mode Switcher */}
              <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                <button
                  onClick={() => setIsReplayMode(false)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    !isReplayMode
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>متابعة وملاحة</span>
                </button>

                <button
                  onClick={() => setIsReplayMode(true)}
                  disabled={trailCoords.length === 0}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                    isReplayMode
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>مشغل الرحلة</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* MAP CONTAINER */}
        <div className="lg:col-span-3 space-y-3 flex flex-col">
          <div className="flex-1 relative min-h-[560px]">
            <MapboxProViewer
              token={trackingConfig.mapboxToken}
              liveCoords={liveCoords}
              trailCoords={trailCoords}
              navRouteData={navRouteData}
              stops={stops}
              invoices={invoices}
              storeLocation={storeSettings}
              onSelectStop={handleSelectTargetStop}
              onClearNavRoute={handleClearNavRoute}
              onRerouteNeeded={handleRerouteNeeded}
              activeRepName={selectedRep ? selectedRep.name : 'المندوب'}
              isReplayMode={isReplayMode}
              className="h-[620px] w-full"
            />
          </div>

          {/* ROUTE REPLAY CONTROLLER */}
          {isReplayMode && trailCoords.length > 0 && (
            <RouteReplayController
              trail={trailCoords}
              tripInfo={selectedTrip}
              onStepChange={handleReplayStep}
            />
          )}
        </div>
      </div>

      {/* MAKE INTEGRATION GUIDE & SETTINGS MODAL */}
      {showConfigModal && (
        <MakeIntegrationGuideModal
          onClose={() => setShowConfigModal(false)}
          onSaved={(newCfg) => {
            setTrackingConfig(newCfg);
          }}
        />
      )}
    </div>
  );
}
