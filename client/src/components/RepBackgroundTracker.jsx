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

  // Real GPS Sender helper with throttling
  const sendLocation = (lat, lng, speed = 0) => {
    if (!user || !activeTrip || activeTrip.status !== 'in_progress') return;
    const now = Date.now();
    // Throttle to avoid flooding network and database
    if (now - lastSentTimeRef.current < 2500) return;
    lastSentTimeRef.current = now;

    setLastCoords({ lat, lng, time: new Date() });

    const payload = {
      rep_id: user.id,
      latitude: Number(lat),
      longitude: Number(lng),
      speed: Number(speed || 0),
      trip_id: activeTrip.id
    };

    // Send via Socket.io if connected, otherwise fallback to REST
    if (socket && socket.connected) {
      socket.emit('send-location', payload);
    } else {
      api.updateLocationREST(payload).catch(() => {});
    }
  };

  // Continuous Real GPS Watcher + Heartbeat Timer (ONLY active during in_progress trip!)
  useEffect(() => {
    if (!user || user.role !== 'rep' || !navigator.geolocation || isSimulating || !activeTrip || activeTrip.status !== 'in_progress') return;

    // A. Geolocation Watcher
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        sendLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.speed);
      },
      (err) => console.warn('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 8000 }
    );

    // B. Periodic Heartbeat every 6 seconds to guarantee updates even if stationary!
    const heartbeat = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          sendLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.speed);
        },
        () => {},
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }, 6000);

    // C. WakeLock to keep mobile screen awake
    let wakeLock = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
    }

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(heartbeat);
      if (wakeLock) wakeLock.release();
    };
  }, [user, activeTrip, isSimulating]);

  // Movement Simulation (for easy testing without walking in the street!)
  const toggleSimulation = () => {
    if (isSimulating) {
      setIsSimulating(false);
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    } else {
      setIsSimulating(true);
      // Start from current coords or Giza/Cairo location
      let currentLat = lastCoords?.lat || 29.9424;
      let currentLng = lastCoords?.lng || 30.9175;
      let step = 0;

      simIntervalRef.current = setInterval(() => {
        // Move slightly north-east each tick (simulate driving on road)
        step += 1;
        currentLat += (Math.random() * 0.0008 + 0.0003);
        currentLng += (Math.random() * 0.0008 + 0.0003);
        const speedKmh = Math.floor(25 + Math.random() * 20);

        sendLocation(currentLat, currentLng, speedKmh);
      }, 3000);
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
