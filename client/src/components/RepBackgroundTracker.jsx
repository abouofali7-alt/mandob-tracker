import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, socket } from '../services/api';
import { Navigation, Compass, Radio, AlertTriangle } from 'lucide-react';

function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111000;
  const dLng = (lng2 - lng1) * 111000 * Math.cos((lat1 * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

export default function RepBackgroundTracker() {
  const { user } = useAuth();
  const [activeTrip, setActiveTrip] = useState(null);
  const [lastCoords, setLastCoords] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [gpsError, setGpsError] = useState(null);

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
  const lastValidHeadingRef = useRef(0);

  // Real GPS Sender with stationary deadband & accuracy filtering
  const sendLocation = (lat, lng, speed = 0, heading = null, accuracy = 0) => {
    if (!user || !activeTrip || activeTrip.status !== 'in_progress') return;
    const now = Date.now();
    // 1.8s throttle
    if (now - lastSentTimeRef.current < 1800) return;

    const numLat = Number(lat);
    const numLng = Number(lng);
    const numSpeed = Number(speed || 0);

    // Filter stationary GPS jitter:
    // If the vehicle is practically stopped (< 3 km/h) and has moved less than 6 meters,
    // do NOT send a moving coordinate update so the car on the admin map stays 100% frozen!
    if (lastSentPosRef.current) {
      const prev = lastSentPosRef.current;
      const dist = calculateDistanceMeters(prev.lat, prev.lng, numLat, numLng);

      if (dist < 6 && numSpeed < 3) {
        // Vehicle is parked/stopped: don't twitch
        return;
      }
    }

    // Only update heading if actually moving (speed >= 3 km/h), otherwise freeze heading!
    let finalHeading = lastValidHeadingRef.current;
    if (heading != null && numSpeed >= 3) {
      finalHeading = Number(heading);
      lastValidHeadingRef.current = finalHeading;
    }

    lastSentTimeRef.current = now;
    lastSentPosRef.current = { lat: numLat, lng: numLng };
    setLastCoords({ lat: numLat, lng: numLng, speed: numSpeed, time: new Date() });
    setGpsAccuracy(Math.round(accuracy));

    const payload = {
      rep_id: user.id,
      latitude: numLat,
      longitude: numLng,
      speed: numSpeed,
      heading: finalHeading,
      accuracy: Math.round(accuracy),
      trip_id: activeTrip.id
    };

    // Send via Socket.io if connected, otherwise fallback to REST
    if (socket && socket.connected) {
      socket.emit('send-location', payload);
    } else {
      api.updateLocationREST(payload).catch(() => {});
    }
  };

  // Continuous High-Accuracy GPS Watcher (ONLY active during in_progress trip)
  useEffect(() => {
    if (!user || user.role !== 'rep' || !navigator.geolocation || !activeTrip || activeTrip.status !== 'in_progress') return;

    // High precision satellite GPS options
    const options = {
      enableHighAccuracy: true,
      maximumAge: 0, // Force fresh satellite reading directly from hardware GPS
      timeout: 12000
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        const accuracy = pos.coords.accuracy || 0;
        // Convert m/s to km/h
        const speedKmh = pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0;

        sendLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          speedKmh,
          pos.coords.heading,
          accuracy
        );
      },
      (err) => {
        console.warn('GPS Watcher Error:', err.message);
        if (err.code === 1) {
          setGpsError('تم رفض إذن الوصول إلى الموقع. يرجى تفعيل الموقع في المتصفح.');
        } else if (err.code === 2) {
          setGpsError('تعذر تحديد موقع GPS بدقة. تأكد من تفعيل الـ GPS في الهاتف.');
        }
      },
      options
    );

    // Keep screen awake via WakeLock API on mobile
    let wakeLock = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then((lock) => { wakeLock = lock; }).catch(() => {});
    }

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (wakeLock) wakeLock.release();
    };
  }, [user, activeTrip]);

  if (!user || user.role !== 'rep' || !activeTrip || activeTrip.status !== 'in_progress') return null;

  return (
    <div className="fixed bottom-3 left-3 right-3 sm:right-auto z-40 bg-slate-900/95 text-white backdrop-blur-md px-4 py-3 rounded-2xl border border-slate-700 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs max-w-md">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400">
          <Radio className="w-5 h-5 text-emerald-400 animate-pulse" />
        </div>
        <div>
          <div className="font-bold flex items-center gap-1.5 text-white">
            <span>بث موقع GPS الحقيقي متصل</span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          </div>
          {lastCoords && (
            <div className="text-[10px] text-slate-300 font-mono mt-0.5 flex items-center gap-2">
              <span>{lastCoords.lat.toFixed(5)}, {lastCoords.lng.toFixed(5)}</span>
              <span>•</span>
              <span className={lastCoords.speed > 0 ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                {lastCoords.speed > 0 ? `${lastCoords.speed} كم/س` : 'متوقف'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* GPS Accuracy Indicator */}
      <div className="flex items-center gap-2 text-[11px] self-end sm:self-center">
        {gpsAccuracy != null && (
          <div className={`px-2.5 py-1 rounded-lg font-bold border flex items-center gap-1 ${
            gpsAccuracy <= 25 
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
              : gpsAccuracy <= 60
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
          }`}>
            <span>دقة: ±{gpsAccuracy}م</span>
          </div>
        )}
      </div>

      {gpsError && (
        <div className="w-full text-[10px] text-rose-400 bg-rose-950/50 p-2 rounded-lg border border-rose-800/50 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{gpsError}</span>
        </div>
      )}
    </div>
  );
}
