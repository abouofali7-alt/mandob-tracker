import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, socket } from '../services/api';
import { Navigation, Play, Square, Compass } from 'lucide-react';

export default function RepBackgroundTracker() {
  const { user } = useAuth();
  const [activeTrip, setActiveTrip] = useState(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [lastCoords, setLastCoords] = useState(null);
  const simIntervalRef = useRef(null);

  // Check for active trip
  const checkTrip = async () => {
    if (!user || user.role !== 'rep') return;
    try {
      const res = await api.getMyActiveTrip();
      if (res.success && res.trip && res.trip.status === 'in_progress') {
        setActiveTrip(res.trip);
      } else {
        setActiveTrip(null);
      }
    } catch (e) {}
  };

  useEffect(() => {
    checkTrip();
    const interval = setInterval(checkTrip, 10000);

    const onTripChange = () => checkTrip();
    socket.on('trip-started', onTripChange);
    socket.on('trip-dispatched', onTripChange);
    socket.on('trip-settled', onTripChange);

    return () => {
      clearInterval(interval);
      socket.off('trip-started', onTripChange);
      socket.off('trip-dispatched', onTripChange);
      socket.off('trip-settled', onTripChange);
    };
  }, [user]);

  const lastSentTimeRef = useRef(0);
  const lastSentPosRef = useRef(null);

  // Real GPS Sender helper with 1.8s throttling & stationary deadband filter
  const sendLocation = (lat, lng, speed = 0, heading = null) => {
    if (!user || !activeTrip || activeTrip.status !== 'in_progress') return;
    const now = Date.now();
    if (now - lastSentTimeRef.current < 1800) return;

    const numLat = Number(lat);
    const numLng = Number(lng);
    const numSpeed = Number(speed || 0);

    // Filter stationary GPS jitter: if moved < 7m and speed < 3 km/h, skip jitter spam
    if (lastSentPosRef.current) {
      const prev = lastSentPosRef.current;
      const dLat = (numLat - prev.lat) * 111000;
      const dLng = (numLng - prev.lng) * 111000 * Math.cos(prev.lat * Math.PI / 180);
      const dist = Math.sqrt(dLat * dLat + dLng * dLng);

      if (dist < 7 && numSpeed < 3) {
        return;
      }
    }

    lastSentTimeRef.current = now;
    lastSentPosRef.current = { lat: numLat, lng: numLng };
    setLastCoords({ lat: numLat, lng: numLng, time: new Date() });

    const payload = {
      rep_id: user.id,
      latitude: numLat,
      longitude: numLng,
      speed: numSpeed,
      heading: heading != null ? Number(heading) : null,
      trip_id: activeTrip.id
    };

    // Send via Socket.io if connected, otherwise fallback to REST
    if (socket && socket.connected) {
      socket.emit('send-location', payload);
    } else {
      api.updateLocationREST(payload).catch(() => {});
    }
  };

  // Continuous Real GPS Watcher (ONLY active during in_progress trip!)
  useEffect(() => {
    if (!user || user.role !== 'rep' || !navigator.geolocation || isSimulating || !activeTrip || activeTrip.status !== 'in_progress') return;

    // Geolocation Watcher with high precision
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        // Convert m/s to km/h (pos.coords.speed * 3.6)
        const speedKmh = pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0;
        sendLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          speedKmh,
          pos.coords.heading
        );
      },
      (err) => console.warn('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 5000 }
    );

    // WakeLock to keep mobile screen active
    let wakeLock = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
    }

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (wakeLock) wakeLock.release();
    };
  }, [user, activeTrip, isSimulating]);

  // Realistic Road Simulation (navigates along real street waypoints with turns, acceleration, and stops)
  const toggleSimulation = () => {
    if (isSimulating) {
      setIsSimulating(false);
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    } else {
      setIsSimulating(true);

      // Realistic street route waypoints (Giza - Faisal - Cairo University network)
      const roadWaypoints = [
        { lat: 29.9870, lng: 31.1450 }, // شارع فيصل غرب
        { lat: 29.9884, lng: 31.1525 }, // تقاطع العشرين
        { lat: 29.9899, lng: 31.1610 }, // حسن محمد
        { lat: 29.9918, lng: 31.1710 }, // مدكور
        { lat: 29.9935, lng: 31.1810 }, // محطة المساحة
        { lat: 29.9960, lng: 31.1890 }, // ميدان الجيزة
        { lat: 30.0030, lng: 31.1915 }, // شارع جامعة القاهرة
        { lat: 30.0110, lng: 31.1940 }, // أمام الباب الرئيسي لجامعة القاهرة
        { lat: 30.0160, lng: 31.2020 }, // كوبري الجامعة
        { lat: 30.0140, lng: 31.2090 }, // كورنيش النيل
        { lat: 30.0070, lng: 31.2110 }, // المنيل
        { lat: 29.9980, lng: 31.2050 }  // كوبري عباس
      ];

      // Interpolate smooth road steps between waypoints
      let waypoints = [];
      for (let i = 0; i < roadWaypoints.length - 1; i++) {
        const p1 = roadWaypoints[i];
        const p2 = roadWaypoints[i + 1];
        const stepsPerLeg = 10; // 10 smooth mini-steps per segment
        for (let s = 0; s < stepsPerLeg; s++) {
          const t = s / stepsPerLeg;
          waypoints.push({
            lat: p1.lat + (p2.lat - p1.lat) * t,
            lng: p1.lng + (p2.lng - p1.lng) * t
          });
        }
      }

      let currentStepIndex = 0;

      simIntervalRef.current = setInterval(() => {
        if (currentStepIndex >= waypoints.length) {
          currentStepIndex = 0; // Loop the route
        }

        const point = waypoints[currentStepIndex];
        const nextPoint = waypoints[(currentStepIndex + 1) % waypoints.length];

        // Simulate realistic city driving speeds: 30 - 48 km/h with occasional slow-down at turns
        const isTurning = currentStepIndex % 10 === 0;
        const speedKmh = isTurning ? 18 : Math.floor(32 + Math.random() * 14);

        sendLocation(point.lat, point.lng, speedKmh);
        currentStepIndex += 1;
      }, 2000);
    }
  };

  if (!user || user.role !== 'rep' || !activeTrip || activeTrip.status !== 'in_progress') return null;

  return (
    <div className="fixed bottom-3 left-3 right-3 sm:right-auto z-40 bg-slate-900/95 text-white backdrop-blur-md px-4 py-2.5 rounded-2xl border border-slate-700 shadow-xl flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
        <div>
          <div className="font-bold flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-blue-400" />
            <span>تتبع GPS نشط ومستمر</span>
          </div>
          {lastCoords && (
            <div className="text-[10px] text-slate-400 font-mono">
              ({lastCoords.lat.toFixed(4)}, {lastCoords.lng.toFixed(4)}) • {lastCoords.time.toLocaleTimeString('ar-EG')}
            </div>
          )}
        </div>
      </div>

      {/* Simulator Button for Instant Testing */}
      <button
        onClick={toggleSimulation}
        className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
          isSimulating 
            ? 'bg-rose-500 hover:bg-rose-600 text-white animate-pulse' 
            : 'bg-blue-600 hover:bg-blue-700 text-white'
        }`}
      >
        {isSimulating ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        <span>{isSimulating ? 'إيقاف المحاكاة' : 'محاكاة حركة حية'}</span>
      </button>
    </div>
  );
}
