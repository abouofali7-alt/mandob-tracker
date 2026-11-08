import React, { useState, useEffect, useRef } from 'react';
import { Navigation, RefreshCw, AlertCircle, Eye, ExternalLink } from 'lucide-react';

function calculateBearing(lat1, lng1, lat2, lng2) {
  if (lat1 === lat2 && lng1 === lng2) return 0;
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaLambda = toRad(lng2 - lng1);

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  const theta = toDeg(Math.atan2(y, x));
  return (theta + 360) % 360;
}

function getCarHTML(name, speed = 0, heading = 0) {
  const roundedSpeed = Math.round(speed || 0);
  const speedLabel = roundedSpeed > 0 ? `${roundedSpeed} كم/س` : 'متوقف';
  const speedColor = roundedSpeed > 0 ? '#10b981' : '#94a3b8';

  return `
    <div style="position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 80px; height: 90px; pointer-events: none;">
      <!-- Top Driver Badge -->
      <div style="position: absolute; top: 0; left: 50%; transform: translateX(-50%); background: rgba(15, 23, 42, 0.94); color: white; border: 1.5px solid #38bdf8; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 800; box-shadow: 0 4px 12px rgba(0,0,0,0.35); white-space: nowrap; display: flex; align-items: center; gap: 5px; z-index: 25; backdrop-filter: blur(4px); pointer-events: auto;">
        <span style="color: #38bdf8;">🚗</span>
        <span style="font-family: Cairo, sans-serif;">${name}</span>
        <span style="color: ${speedColor}; font-family: monospace; font-size: 10px;">${speedLabel}</span>
      </div>

      <!-- Radar Pulse Ring -->
      <div style="position: absolute; top: 52px; left: 50%; transform: translate(-50%, -50%); width: 44px; height: 44px; border-radius: 50%; background: rgba(16, 185, 129, 0.25); border: 1.5px solid rgba(16, 185, 129, 0.7); animation: gmapPulse 2s cubic-bezier(0, 0.2, 0.8, 1) infinite; z-index: 5;"></div>

      <!-- 3D Top-Down Car Chassis -->
      <div style="position: absolute; top: 52px; left: 50%; width: 32px; height: 54px; margin-left: -16px; margin-top: -27px; transform: rotate(${Math.round(heading)}deg); transform-origin: center center; transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1); z-index: 10; filter: drop-shadow(0 6px 10px rgba(0,0,0,0.5));">
        <svg viewBox="0 0 48 80" width="32" height="54" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gmapCarGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#0284c7"/>
              <stop offset="50%" stop-color="#38bdf8"/>
              <stop offset="100%" stop-color="#0369a1"/>
            </linearGradient>
          </defs>
          ${roundedSpeed > 2 ? `
          <polygon points="12,12 2,-10 20,-10" fill="#fef08a" opacity="0.38" />
          <polygon points="36,12 28,-10 46,-10" fill="#fef08a" opacity="0.38" />
          ` : ''}
          <rect x="2" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
          <rect x="41" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
          <rect x="2" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />
          <rect x="41" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />
          <rect x="3" y="24" width="4" height="6" rx="2" fill="#0284c7" />
          <rect x="41" y="24" width="4" height="6" rx="2" fill="#0284c7" />
          <rect x="7" y="8" width="34" height="64" rx="14" fill="url(#gmapCarGrad)" stroke="#ffffff" stroke-width="1.8" />
          <path d="M13 28 Q24 23 35 28 L33 37 Q24 34 15 37 Z" fill="#0f172a" stroke="#38bdf8" stroke-width="0.8" />
          <rect x="14" y="36" width="20" height="17" rx="3" fill="#0284c7" stroke="#38bdf8" stroke-width="0.5" />
          <path d="M15 54 Q24 56 33 54 L34 59 Q24 61 14 59 Z" fill="#0f172a" />
          <rect x="10" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />
          <rect x="31" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />
          <rect x="10" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
          <rect x="31" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
        </svg>
      </div>
    </div>
  `;
}

export default function GoogleMapsViewer({
  apiKey,
  center = { lat: 29.9737, lng: 31.1350 },
  zoom = 15,
  reps = [],
  customers = [],
  trail = [],
  salesPoints = [],
  autoFollow = true,
  onOpenSettings = null,
  className = "w-full h-full min-h-[400px] relative"
}) {
  const mapDivRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [isTraffic, setIsTraffic] = useState(false);
  const [isAutoFollow, setIsAutoFollow] = useState(autoFollow);

  const trafficLayerRef = useRef(null);
  const repOverlaysRef = useRef(new Map());
  const customerMarkersRef = useRef(new Map());
  const outerPolylineRef = useRef(null);
  const innerPolylineRef = useRef(null);
  const hasCenteredRef = useRef(false);

  useEffect(() => {
    setIsAutoFollow(autoFollow);
  }, [autoFollow]);

  // Load Google Maps JavaScript API SDK dynamically
  useEffect(() => {
    if (!apiKey) {
      setLoadError('لم يتم إدخال مفتاح Google Maps API');
      return;
    }

    if (window.google && window.google.maps) {
      setIsLoaded(true);
      return;
    }

    const scriptId = 'google-maps-sdk-script';
    let script = document.getElementById(scriptId);

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=geometry&language=ar&region=EG`;
      script.async = true;
      script.defer = true;
      script.onload = () => setIsLoaded(true);
      script.onerror = () => setLoadError('تعذر تحميل خادم خرائط Google. يرجى التحقق من صحة المفتاح والاتصال بالإنترنت.');
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', () => setIsLoaded(true));
      script.addEventListener('error', () => setLoadError('خطأ في تحميل خرائط Google'));
    }
  }, [apiKey]);

  // Initialize Native Google Map
  useEffect(() => {
    if (!isLoaded || !mapDivRef.current || mapInstanceRef.current || !window.google?.maps) return;

    const initialLat = reps[0]?.current_lat || center.lat || 29.9737;
    const initialLng = reps[0]?.current_lng || center.lng || 31.1350;

    const map = new window.google.maps.Map(mapDivRef.current, {
      center: { lat: initialLat, lng: initialLng },
      zoom: zoom,
      mapTypeId: 'roadmap',
      mapTypeControl: true,
      mapTypeControlOptions: {
        style: window.google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
        position: window.google.maps.ControlPosition.TOP_LEFT
      },
      zoomControl: true,
      streetViewControl: true,
      fullscreenControl: false
    });

    trafficLayerRef.current = new window.google.maps.TrafficLayer();

    // Dual-stroke route polyline (Google Navigation style)
    outerPolylineRef.current = new window.google.maps.Polyline({
      path: [],
      strokeColor: '#1d4ed8',
      strokeOpacity: 0.9,
      strokeWeight: 7,
      map: map
    });

    innerPolylineRef.current = new window.google.maps.Polyline({
      path: [],
      strokeColor: '#38bdf8',
      strokeOpacity: 1.0,
      strokeWeight: 3.5,
      map: map
    });

    mapInstanceRef.current = map;
  }, [isLoaded]);

  // Toggle Traffic Layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const traffic = trafficLayerRef.current;
    if (!map || !traffic) return;
    traffic.setMap(isTraffic ? map : null);
  }, [isTraffic]);

  // Update Route Trail Polyline
  useEffect(() => {
    const outer = outerPolylineRef.current;
    const inner = innerPolylineRef.current;
    if (!outer || !inner || !window.google?.maps) return;

    if (trail && trail.length > 0) {
      const gPath = trail
        .filter(p => p?.latitude != null && p?.longitude != null)
        .map(p => new window.google.maps.LatLng(Number(p.latitude), Number(p.longitude)));
      outer.setPath(gPath);
      inner.setPath(gPath);
    } else {
      outer.setPath([]);
      inner.setPath([]);
    }
  }, [trail]);

  // Update Customer Pins
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !window.google?.maps) return;

    const existingMap = customerMarkersRef.current;

    customers.forEach((c) => {
      if (c.latitude && c.longitude && !existingMap.has(c.id)) {
        const marker = new window.google.maps.Marker({
          position: { lat: Number(c.latitude), lng: Number(c.longitude) },
          map: map,
          title: c.business_name || c.name,
          icon: {
            url: 'https://maps.google.com/mapfiles/ms/icons/orange-dot.png'
          }
        });

        const info = new window.google.maps.InfoWindow({
          content: `
            <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 13px; padding: 4px;">
              <b style="color: #1e293b; font-size: 14px;">🏪 ${c.business_name || c.name}</b><br/>
              <span>المسؤول: ${c.name}</span><br/>
              <span>الهاتف: ${c.phone || 'غير مسجل'}</span><br/>
              <span>العنوان: ${c.address || ''}</span>
            </div>
          `
        });

        marker.addListener('click', () => info.open(map, marker));
        existingMap.set(c.id, marker);
      }
    });
  }, [customers]);

  // Update Vehicle Markers with Smooth LERP Glide Animation & Heading Rotation
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !window.google?.maps?.OverlayView) return;

    const overlayMap = repOverlaysRef.current;

    reps.forEach((rep) => {
      if (!rep.current_lat || !rep.current_lng) return;

      const targetLat = Number(rep.current_lat);
      const targetLng = Number(rep.current_lng);
      const targetSpeed = Number(rep.speed || 0);

      let overlayItem = overlayMap.get(rep.id);

      if (!overlayItem) {
        // Create custom Google Maps OverlayView
        const initialHeading = rep.heading || 0;

        class CarOverlay extends window.google.maps.OverlayView {
          constructor() {
            super();
            this.lat = targetLat;
            this.lng = targetLng;
            this.speed = targetSpeed;
            this.heading = initialHeading;
            this.div = null;
            this.animId = null;
          }
          onAdd() {
            this.div = document.createElement('div');
            this.div.style.position = 'absolute';
            this.div.style.zIndex = '1000';
            this.updateHtml();
            const panes = this.getPanes();
            panes.overlayMouseTarget.appendChild(this.div);
          }
          updateHtml() {
            if (this.div) {
              this.div.innerHTML = getCarHTML(rep.name, this.speed, this.heading);
            }
          }
          draw() {
            const projection = this.getProjection();
            if (!projection || !this.div) return;
            const pt = projection.fromLatLngToDivPixel(new window.google.maps.LatLng(this.lat, this.lng));
            if (pt) {
              this.div.style.left = pt.x + 'px';
              this.div.style.top = pt.y + 'px';
            }
          }
          animateTo(newLat, newLng, newSpeed, newHeading) {
            const startLat = this.lat;
            const startLng = this.lng;
            this.speed = newSpeed;
            this.heading = newHeading;
            this.updateHtml();

            if (this.animId) cancelAnimationFrame(this.animId);

            const startTime = performance.now();
            const duration = 1400;

            const step = (now) => {
              const elapsed = now - startTime;
              const p = Math.min(elapsed / duration, 1);
              const ease = 1 - (1 - p) * (1 - p);

              this.lat = startLat + (newLat - startLat) * ease;
              this.lng = startLng + (newLng - startLng) * ease;
              this.draw();

              if (isAutoFollow && mapInstanceRef.current) {
                mapInstanceRef.current.panTo(new window.google.maps.LatLng(this.lat, this.lng));
              }

              if (p < 1) {
                this.animId = requestAnimationFrame(step);
              } else {
                this.lat = newLat;
                this.lng = newLng;
                this.animId = null;
              }
            };
            this.animId = requestAnimationFrame(step);
          }
          setPositionDirect(newLat, newLng, speed, heading) {
            if (this.animId) cancelAnimationFrame(this.animId);
            this.lat = newLat;
            this.lng = newLng;
            this.speed = speed;
            this.heading = heading;
            this.draw();
          }
          onRemove() {
            if (this.animId) cancelAnimationFrame(this.animId);
            if (this.div && this.div.parentNode) {
              this.div.parentNode.removeChild(this.div);
              this.div = null;
            }
          }
        }

        const overlay = new CarOverlay();
        overlay.setMap(map);
        overlayMap.set(rep.id, overlay);

        if (!hasCenteredRef.current) {
          map.panTo(new window.google.maps.LatLng(targetLat, targetLng));
          hasCenteredRef.current = true;
        }
      } else {
        // Calculate bearing & animate ONLY if actively moving
        const prevLat = overlayItem.lat;
        const prevLng = overlayItem.lng;
        let newHeading = overlayItem.heading;

        const dLat = (targetLat - prevLat) * 111000;
        const dLng = (targetLng - prevLng) * 111000 * Math.cos(prevLat * Math.PI / 180);
        const dist = Math.sqrt(dLat * dLat + dLng * dLng);

        const isVehicleMoving = targetSpeed >= 3 && dist >= 3.5;

        if (isVehicleMoving) {
          if (rep.heading != null && rep.heading > 0) {
            newHeading = rep.heading;
          } else {
            newHeading = calculateBearing(prevLat, prevLng, targetLat, targetLng);
          }
          overlayItem.animateTo(targetLat, targetLng, targetSpeed, newHeading);
        } else {
          overlayItem.setPositionDirect(targetLat, targetLng, targetSpeed, newHeading);
        }
      }
    });
  }, [reps, isAutoFollow]);

  if (loadError) {
    return (
      <div className="w-full h-full min-h-[400px] flex flex-col items-center justify-center p-6 bg-slate-900 text-white rounded-2xl text-center space-y-3">
        <AlertCircle className="w-12 h-12 text-rose-400" />
        <h4 className="font-bold text-base">تعذر تشغيل خرائط Google الرسمية</h4>
        <p className="text-xs text-slate-400 max-w-md">{loadError}</p>
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition-all cursor-pointer shadow-md"
          >
            تعديل مفتاح Google Maps API
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <style>{`
        @keyframes gmapPulse {
          0% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.0); opacity: 0; }
        }
      `}</style>

      {/* Map Container */}
      <div ref={mapDivRef} className="w-full h-full min-h-[400px]" />

      {/* Controls Overlay */}
      <div className="absolute top-3 right-3 z-[100] flex items-center gap-2">
        {/* Traffic Layer Toggle */}
        <button
          type="button"
          onClick={() => setIsTraffic(!isTraffic)}
          className={`px-3 py-1.5 rounded-xl font-bold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer backdrop-blur-md ${
            isTraffic
              ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/30 ring-2 ring-amber-300'
              : 'bg-white/95 text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
          title="عرض ألوان حركة المرور والزحام في الشوارع"
        >
          <span>🚦</span>
          <span>{isTraffic ? 'المرور: مفعل' : 'حركة المرور'}</span>
        </button>

        {/* Auto Follow Toggle */}
        <button
          type="button"
          onClick={() => setIsAutoFollow(!isAutoFollow)}
          className={`px-3 py-1.5 rounded-xl font-bold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer backdrop-blur-md ${
            isAutoFollow
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30 ring-2 ring-emerald-400'
              : 'bg-white/95 text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
          title="تثبيت الكاميرا مع حركة السيارة التلقائية"
        >
          <span className={`w-2 h-2 rounded-full ${isAutoFollow ? 'bg-white animate-ping' : 'bg-slate-400'}`} />
          <span>{isAutoFollow ? '📍 المتابعة نشطة' : '📍 تثبيت الكاميرا'}</span>
        </button>
      </div>
    </div>
  );
}
