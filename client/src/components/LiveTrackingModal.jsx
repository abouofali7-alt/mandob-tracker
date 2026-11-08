import React, { useState, useEffect } from 'react';
import { api, socket } from '../services/api';
import LeafletMap from './LeafletMap';
import GoogleMapsViewer from './GoogleMapsViewer';
import GoogleMapsKeyModal from './GoogleMapsKeyModal';
import MapboxViewer from './MapboxViewer';
import MapboxKeyModal from './MapboxKeyModal';
import { X, Crosshair, Eye, ExternalLink, Radio, Navigation, Key, Sparkles, Trash2 } from 'lucide-react';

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

export default function LiveTrackingModal({ trip, onClose }) {
  const [trail, setTrail] = useState([]);
  const [salesPoints, setSalesPoints] = useState([]);
  const [assignedStops, setAssignedStops] = useState(trip?.assigned_customers || []);
  const [currentCoords, setCurrentCoords] = useState({
    lat: trip?.current_lat || null,
    lng: trip?.current_lng || null,
    speed: 0,
    heading: trip?.heading || 0,
    lastActive: trip?.last_active || null
  });
  const [focusCoords, setFocusCoords] = useState(null);
  const [fitAllTrigger, setFitAllTrigger] = useState(0);
  const [autoFollow, setAutoFollow] = useState(true);
  
  const [mapboxToken, setMapboxToken] = useState('');
  const [googleMapsKey, setGoogleMapsKey] = useState('');
  const [showMapboxModal, setShowMapboxModal] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [lastSignalTime, setLastSignalTime] = useState(new Date());

  // Fetch initial trail & stops
  useEffect(() => {
    if (!trip?.id) return;
    let isMounted = true;
    api.getTripTrail(trip.id)
      .then((res) => {
        if (!isMounted || !res.success) return;
        setTrail(res.trail || []);
        setSalesPoints(res.salesPoints || []);
        if (res.assignedStops) setAssignedStops(res.assignedStops);

        // Frame all markers on initial open
        setTimeout(() => setFitAllTrigger(Date.now()), 400);
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [trip?.id]);

  // Fetch Map Configuration (Mapbox & Google Maps)
  useEffect(() => {
    api.getMapConfig()
      .then((res) => {
        if (res.success) {
          if (res.mapboxToken) setMapboxToken(res.mapboxToken);
          if (res.googleMapsKey) setGoogleMapsKey(res.googleMapsKey);
        }
      })
      .catch(() => {});
  }, []);

  // Real-time socket listener for rep's movements
  useEffect(() => {
    if (!trip?.rep_id) return;
    function onLocationUpdate(data) {
      if (!data || data.rep_id !== trip.rep_id) return;

      setCurrentCoords({
        lat: data.latitude,
        lng: data.longitude,
        speed: data.speed || 0,
        heading: data.heading || 0,
        battery: data.battery,
        lastActive: data.timestamp
      });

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

      setLastSignalTime(new Date());
    }

    socket.on('rep-location-update', onLocationUpdate);
    return () => {
      socket.off('rep-location-update', onLocationUpdate);
    };
  }, [trip.rep_id]);

  const handleClearTrail = async () => {
    if (!trip?.id) return;
    if (!window.confirm('هل تريد مسح الخطوط القديمة للمسار والبدء من مكان السيارة الحالي؟')) return;
    try {
      const res = await api.clearTripTrail(trip.id);
      if (res.success) {
        setTrail(currentCoords.lat && currentCoords.lng ? [{
          latitude: currentCoords.lat,
          longitude: currentCoords.lng,
          speed: currentCoords.speed
        }] : []);
      }
    } catch (e) {
      alert('خطأ في مسح المسار');
    }
  };

  const handleCenterOnCar = () => {
    if (currentCoords.lat && currentCoords.lng) {
      setFocusCoords({
        lat: currentCoords.lat,
        lng: currentCoords.lng,
        timestamp: Date.now()
      });
    }
  };

  const handleFitAll = () => {
    setFitAllTrigger(Date.now());
  };

  const handleOpenGoogleMaps = () => {
    if (currentCoords.lat && currentCoords.lng) {
      const url = `https://www.google.com/maps?q=${currentCoords.lat},${currentCoords.lng}`;
      window.open(url, '_blank');
    }
  };

  // Safe Distance Calculation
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

  if (!trip) return null;

  const repList = currentCoords.lat && currentCoords.lng ? [{
    id: trip.rep_id,
    name: trip.rep_name,
    current_lat: currentCoords.lat,
    current_lng: currentCoords.lng,
    speed: currentCoords.speed,
    heading: currentCoords.heading
  }] : [];

  const currentSpeed = Math.round(currentCoords.speed || 0);
  const drivingStatus = currentSpeed > 45 ? 'طريق سريع 🚀' : currentSpeed > 5 ? 'سير في الشارع 🚗' : 'متوقف مؤقتاً ⏸️';
  const drivingStatusColor = currentSpeed > 45 ? 'text-cyan-400' : currentSpeed > 5 ? 'text-emerald-400' : 'text-amber-400';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-5xl h-[92vh] max-h-[850px] shadow-2xl flex flex-col overflow-hidden border border-slate-200">
        
        {/* Modal Top Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Radio className="w-6 h-6 animate-pulse text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  🚗 تتبع المندوب: {trip.rep_name}
                </h3>
                <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                  <span>مباشر 60 FPS</span>
                </span>
              </div>
              <div className="text-xs text-slate-400 flex items-center gap-3 mt-0.5">
                <span>الهاتف: {trip.rep_phone || 'غير مسجل'}</span>
                <span>•</span>
                <span>آخر إشارة: {formatTimeSafe(lastSignalTime)}</span>
              </div>
            </div>
          </div>

          {/* Action buttons & Close */}
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
            {/* Mapbox Token Settings Button */}
            <button
              onClick={() => setShowMapboxModal(true)}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              title="إعداد وتفعيل خرائط Mapbox المتطورة بدون بطاقة بنكية"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>{mapboxToken ? 'Mapbox مفعّل 🚀' : 'تفعيل Mapbox (مجاني)'}</span>
            </button>

            {/* Auto-Follow Camera Button */}
            <button
              onClick={() => setAutoFollow(!autoFollow)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer ${
                autoFollow
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/25 ring-2 ring-emerald-400'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
              }`}
              title="تثبيت الكاميرا مع حركة السيارة التلقائية (مثل أوبر)"
            >
              <Navigation className={`w-3.5 h-3.5 ${autoFollow ? 'animate-pulse text-emerald-200' : ''}`} />
              <span>{autoFollow ? 'المتابعة: مفعّلة' : 'تثبيت الكاميرا'}</span>
            </button>

            {/* Open External Google Maps Button */}
            <button
              onClick={handleOpenGoogleMaps}
              disabled={!currentCoords.lat}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-600/20 flex items-center gap-1.5 cursor-pointer"
              title="فتح الموقع الحي داخل تطبيق خرائط جوجل"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Google Maps</span>
            </button>

            {/* Fit All */}
            <button
              onClick={handleFitAll}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">كامل المسار</span>
            </button>

            {/* Clear Trail Button */}
            <button
              onClick={handleClearTrail}
              className="px-2.5 py-2 bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-200 border border-slate-700 hover:border-rose-500/50 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
              title="مسح أثر المسار القديم للرحلة"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span className="hidden sm:inline">مسح المسار</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              title="إغلاق النافذة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Real-time Telemetry Ribbon (Uber / DiDi Dashboard) */}
        <div className="bg-slate-800 text-slate-200 px-4 py-2.5 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 text-center border-b border-slate-700">
          <div>
            <span className="text-slate-400">السرعة والحالة: </span>
            <b className={`${drivingStatusColor} font-mono text-sm`}>
              {currentSpeed} كم/س
            </b>
            <span className="text-[10px] text-slate-400 mr-1.5 font-bold">({drivingStatus})</span>
          </div>
          <div>
            <span className="text-slate-400">المسافة المقطوعة: </span>
            <b className="text-blue-400 font-mono text-sm">{calculateDistanceKm()} كم</b>
          </div>
          <div>
            <span className="text-slate-400">المحطات المطلوبة: </span>
            <b className="text-amber-400 font-mono text-sm">{assignedStops.length} عملاء</b>
          </div>
          <div>
            <span className="text-slate-400">الفواتير المنفذة: </span>
            <b className="text-purple-400 font-mono text-sm">{salesPoints.length} فاتورة</b>
          </div>
        </div>

        {/* Interactive Map Area (Mapbox GL vs Google Maps vs Leaflet Fallback) */}
        <div className="flex-1 relative w-full h-full min-h-[300px]">
          {mapboxToken ? (
            <MapboxViewer
              accessToken={mapboxToken}
              center={{ lat: currentCoords.lat || 29.9737, lng: currentCoords.lng || 31.1350 }}
              zoom={15.5}
              reps={repList}
              customers={assignedStops}
              trail={trail}
              salesPoints={salesPoints}
              autoFollow={autoFollow}
              onOpenSettings={() => setShowMapboxModal(true)}
              className="w-full h-full"
            />
          ) : googleMapsKey ? (
            <GoogleMapsViewer
              apiKey={googleMapsKey}
              center={{ lat: currentCoords.lat || 29.9737, lng: currentCoords.lng || 31.1350 }}
              zoom={15}
              reps={repList}
              customers={assignedStops}
              trail={trail}
              salesPoints={salesPoints}
              autoFollow={autoFollow}
              onOpenSettings={() => setShowGoogleModal(true)}
              className="w-full h-full"
            />
          ) : (
            <div className="w-full h-full relative">
              {/* Informative Floating Banner */}
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] bg-slate-900/95 text-white backdrop-blur-md px-4 py-2 rounded-full border border-cyan-500/40 shadow-lg text-[11px] font-bold flex items-center gap-2">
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
                center={currentCoords.lat ? [currentCoords.lat, currentCoords.lng] : [29.9737, 31.1350]}
                zoom={15}
                reps={repList}
                customers={assignedStops}
                trail={trail}
                salesPoints={salesPoints}
                focusCoords={focusCoords}
                fitAllTrigger={fitAllTrigger}
                autoFollow={autoFollow}
                initialTileStyle="google_roadmap"
                className="w-full h-full"
              />
            </div>
          )}
        </div>

        {/* Modal Footer Summary */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
            <span>بث الإحداثيات حي ومباشر عبر الأقمار الصناعية و WebSockets.</span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            إحداثيات المندوب: {currentCoords.lat ? `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}` : 'جاري التحديد...'}
          </div>
        </div>

      </div>

      {/* Mapbox Token Modal */}
      {showMapboxModal && (
        <MapboxKeyModal
          onClose={() => setShowMapboxModal(false)}
          onTokenSaved={(newToken) => setMapboxToken(newToken)}
        />
      )}

      {/* Google Maps API Key Modal */}
      {showGoogleModal && (
        <GoogleMapsKeyModal
          onClose={() => setShowGoogleModal(false)}
          onKeySaved={(newKey) => setGoogleMapsKey(newKey)}
        />
      )}
    </div>
  );
}
