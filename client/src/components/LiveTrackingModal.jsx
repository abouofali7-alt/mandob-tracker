import React, { useState, useEffect } from 'react';
import { api, socket } from '../services/api';
import LeafletMap from './LeafletMap';
import { X, Crosshair, Eye, ExternalLink, Radio } from 'lucide-react';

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
    lastActive: trip?.last_active || null
  });
  const [focusCoords, setFocusCoords] = useState(null);
  const [fitAllTrigger, setFitAllTrigger] = useState(0);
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

  // Real-time socket listener for rep's movements
  useEffect(() => {
    if (!trip?.rep_id) return;
    function onLocationUpdate(data) {
      if (!data || data.rep_id !== trip.rep_id) return;

      setCurrentCoords({
        lat: data.latitude,
        lng: data.longitude,
        speed: data.speed || 0,
        battery: data.battery,
        lastActive: data.timestamp
      });

      setTrail((prev) => [
        ...prev,
        { latitude: data.latitude, longitude: data.longitude, speed: data.speed }
      ]);

      setLastSignalTime(new Date());
    }

    socket.on('rep-location-update', onLocationUpdate);
    return () => {
      socket.off('rep-location-update', onLocationUpdate);
    };
  }, [trip.rep_id]);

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
    speed: currentCoords.speed
  }] : [];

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
                <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  مباشر لايف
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
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {/* Open Google Maps Button */}
            <button
              onClick={handleOpenGoogleMaps}
              disabled={!currentCoords.lat}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5 cursor-pointer"
              title="فتح الموقع الحي داخل تطبيق خرائط جوجل"
            >
              <ExternalLink className="w-4 h-4" />
              <span>فتح في Google Maps</span>
            </button>

            {/* Center on Car */}
            <button
              onClick={handleCenterOnCar}
              className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
              <span className="hidden sm:inline">تركيز الكاميرا</span>
            </button>

            {/* Fit All */}
            <button
              onClick={handleFitAll}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span className="hidden sm:inline">كامل المسار</span>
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

        {/* Real-time Metrics Ribbon */}
        <div className="bg-slate-800 text-slate-200 px-4 py-2.5 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 text-center border-b border-slate-700">
          <div>
            <span className="text-slate-400">السرعة الحالية: </span>
            <b className="text-emerald-400 font-mono text-sm">{Math.round(currentCoords.speed || 0)} كم/س</b>
          </div>
          <div>
            <span className="text-slate-400">المسافة المقطوعة: </span>
            <b className="text-blue-400 font-mono text-sm">{calculateDistanceKm()} كم</b>
          </div>
          <div>
            <span className="text-slate-400">المحطات المحددة: </span>
            <b className="text-amber-400 font-mono text-sm">{assignedStops.length} عملاء</b>
          </div>
          <div>
            <span className="text-slate-400">الفواتير المنفذة: </span>
            <b className="text-purple-400 font-mono text-sm">{salesPoints.length} فاتورة</b>
          </div>
        </div>

        {/* Interactive Map Area with Google Maps Tiles */}
        <div className="flex-1 relative w-full h-full min-h-[300px]">
          <LeafletMap
            center={currentCoords.lat ? [currentCoords.lat, currentCoords.lng] : [29.9737, 31.1350]}
            zoom={14}
            reps={repList}
            customers={assignedStops}
            trail={trail}
            salesPoints={salesPoints}
            focusCoords={focusCoords}
            fitAllTrigger={fitAllTrigger}
            initialTileStyle="google_roadmap"
            className="w-full h-full"
          />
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
    </div>
  );
}
