import React, { useState, useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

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

function createRepIcon(name, speed = 0, heading = 0) {
  const roundedSpeed = Math.round(speed || 0);
  const speedLabel = roundedSpeed > 0 ? `${roundedSpeed} كم/س` : 'متوقف';
  const speedColor = roundedSpeed > 0 ? '#10b981' : '#94a3b8';

  return L.divIcon({
    className: 'uber-rep-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 80px; height: 90px; pointer-events: none;">
        
        <!-- Top Badge: Driver Name & Speed (Always horizontal, does not rotate) -->
        <div style="position: absolute; top: 0; left: 50%; transform: translateX(-50%); background: rgba(15, 23, 42, 0.94); color: white; border: 1.5px solid #38bdf8; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 800; box-shadow: 0 4px 12px rgba(0,0,0,0.35); white-space: nowrap; display: flex; align-items: center; gap: 5px; z-index: 25; backdrop-filter: blur(4px); pointer-events: auto;">
          <span style="color: #38bdf8;">🚗</span>
          <span style="font-family: Cairo, sans-serif;">${name}</span>
          <span style="color: ${speedColor}; font-family: monospace; font-size: 10px;">${speedLabel}</span>
        </div>

        <!-- Radar Pulse Ring Under Car -->
        <div style="position: absolute; top: 52px; left: 50%; transform: translate(-50%, -50%); width: 44px; height: 44px; border-radius: 50%; background: rgba(16, 185, 129, 0.25); border: 1.5px solid rgba(16, 185, 129, 0.7); animation: uberPulse 2s cubic-bezier(0, 0.2, 0.8, 1) infinite; z-index: 5;"></div>

        <!-- Rotating 3D Top-Down Car Chassis -->
        <div style="position: absolute; top: 52px; left: 50%; width: 32px; height: 54px; margin-left: -16px; margin-top: -27px; transform: rotate(${Math.round(heading)}deg); transform-origin: center center; transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1); z-index: 10; filter: drop-shadow(0 6px 10px rgba(0,0,0,0.5));">
          <svg viewBox="0 0 48 80" width="32" height="54" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="uberBodyGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#0284c7"/>
                <stop offset="50%" stop-color="#38bdf8"/>
                <stop offset="100%" stop-color="#0369a1"/>
              </linearGradient>
            </defs>

            <!-- Headlight Cones (active when moving) -->
            ${roundedSpeed > 2 ? `
            <polygon points="12,12 2,-10 20,-10" fill="#fef08a" opacity="0.38" />
            <polygon points="36,12 28,-10 46,-10" fill="#fef08a" opacity="0.38" />
            ` : ''}

            <!-- 4 Wheels -->
            <rect x="2" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="41" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="2" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="41" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />

            <!-- Side Mirrors -->
            <rect x="3" y="24" width="4" height="6" rx="2" fill="#0284c7" />
            <rect x="41" y="24" width="4" height="6" rx="2" fill="#0284c7" />

            <!-- Main Chassis -->
            <rect x="7" y="8" width="34" height="64" rx="14" fill="url(#uberBodyGrad)" stroke="#ffffff" stroke-width="1.8" />

            <!-- Front Windshield -->
            <path d="M13 28 Q24 23 35 28 L33 37 Q24 34 15 37 Z" fill="#0f172a" stroke="#38bdf8" stroke-width="0.8" />

            <!-- Roof / Cabin -->
            <rect x="14" y="36" width="20" height="17" rx="3" fill="#0284c7" stroke="#38bdf8" stroke-width="0.5" />

            <!-- Rear Windshield -->
            <path d="M15 54 Q24 56 33 54 L34 59 Q24 61 14 59 Z" fill="#0f172a" />

            <!-- Headlights (Yellow/White) -->
            <rect x="10" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />
            <rect x="31" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />

            <!-- Taillights (Red) -->
            <rect x="10" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
            <rect x="31" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
          </svg>
        </div>

      </div>
    `,
    iconSize: [80, 90],
    iconAnchor: [40, 52]
  });
}

function createCustomerIcon(businessName) {
  return L.divIcon({
    className: 'custom-customer-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: #1e293b; color: white; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; box-shadow: 0 2px 4px rgba(0,0,0,0.25); white-space: nowrap; margin-bottom: 2px; border: 1px solid #f59e0b;">
          🏪 ${businessName}
        </div>
        <div style="width: 20px; height: 20px; background: #f59e0b; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 6px rgba(0,0,0,0.3);"></div>
      </div>
    `,
    iconSize: [24, 32],
    iconAnchor: [12, 32]
  });
}

function createSaleIcon(amount) {
  return L.divIcon({
    className: 'custom-sale-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: #059669; color: white; padding: 2px 6px; border-radius: 9999px; font-size: 10px; font-weight: bold; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.2); border: 1px solid white;">
          💰 ${amount} ج.م
        </div>
      </div>
    `,
    iconSize: [22, 22],
    iconAnchor: [11, 22]
  });
}

export default function LeafletMap({
  center = [29.9737, 31.1350], // Cairo / Giza central hub
  zoom = 13,
  reps = [],
  customers = [],
  trail = [],
  salesPoints = [],
  pickerMode = false,
  pickerLocation = null,
  onLocationPick = null,
  focusCoords = null,
  fitAllTrigger = null,
  autoFollow = false,
  initialTileStyle = 'google_roadmap', // 'google_roadmap' | 'google_hybrid' | 'cartodb'
  className = "h-[580px] w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner relative z-0"
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [mapStyle, setMapStyle] = useState(initialTileStyle);
  const [isAutoFollow, setIsAutoFollow] = useState(autoFollow);
  const tileLayerRef = useRef(null);
  
  // Persistent layers
  const markersLayerRef = useRef(null);
  const trailPolylineRef = useRef(null);
  const trailInnerPolylineRef = useRef(null);
  const repMarkersMapRef = useRef(new Map());
  const repStatesRef = useRef(new Map()); // id -> { lat, lng, heading, speed, animFrameId }
  const customerMarkersMapRef = useRef(new Map());
  const salesMarkersMapRef = useRef(new Map());
  const hasInitialCenteredRef = useRef(false);

  // Sync autoFollow prop changes
  useEffect(() => {
    setIsAutoFollow(autoFollow);
  }, [autoFollow]);

  const getTileConfig = (style) => {
    if (style === 'google_hybrid') {
      return {
        url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        options: { maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3'] }
      };
    }
    if (style === 'cartodb') {
      return {
        url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
        options: { maxZoom: 19, subdomains: 'abcd' }
      };
    }
    // Default: Google Roadmap (High quality, familiar streets, Arabic labels)
    return {
      url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
      options: { maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3'] }
    };
  };

  // Initialize Map Once
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialLat = (reps[0]?.current_lat) || center[0];
    const initialLng = (reps[0]?.current_lng) || center[1];

    const map = L.map(mapContainerRef.current, {
      zoomControl: true,
      attributionControl: false
    }).setView([initialLat, initialLng], zoom);

    const cfg = getTileConfig(initialTileStyle);
    tileLayerRef.current = L.tileLayer(cfg.url, cfg.options).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);

    // Dedicated dual-stroke polyline for Google/Uber route navigation style
    trailPolylineRef.current = L.polyline([], {
      color: '#1d4ed8',
      weight: 7,
      opacity: 0.9,
      lineJoin: 'round',
      lineCap: 'round',
      smoothFactor: 1.5
    }).addTo(map);

    trailInnerPolylineRef.current = L.polyline([], {
      color: '#38bdf8',
      weight: 3.5,
      opacity: 0.95,
      lineJoin: 'round',
      lineCap: 'round',
      smoothFactor: 1.5
    }).addTo(map);

    mapInstanceRef.current = map;

    // Trigger size invalidation after layout settles
    setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    }, 300);

    return () => {
      // Cancel any ongoing rep animation frames
      repStatesRef.current.forEach((st) => {
        if (st.animFrameId) cancelAnimationFrame(st.animFrameId);
      });
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Switch Tile Style on user toggle
  const switchMapStyle = (newStyle) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    setMapStyle(newStyle);

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const cfg = getTileConfig(newStyle);
    tileLayerRef.current = L.tileLayer(cfg.url, cfg.options).addTo(map);
  };

  // Center/Zoom on Rep ONLY when explicitly requested (e.g. clicking "تركيز الكاميرا")
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !focusCoords || !focusCoords.lat || !focusCoords.lng) return;
    map.setView([focusCoords.lat, focusCoords.lng], 16, { animate: true });
  }, [focusCoords?.timestamp]);

  // Fit all markers (Rep, Customers, Trail) into view on trigger or initial load
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const points = [];
    reps.forEach(r => {
      if (r.current_lat && r.current_lng) points.push([Number(r.current_lat), Number(r.current_lng)]);
    });
    customers.forEach(c => {
      if (c.latitude && c.longitude) points.push([Number(c.latitude), Number(c.longitude)]);
    });
    trail.forEach(t => {
      if (t.latitude && t.longitude) points.push([Number(t.latitude), Number(t.longitude)]);
    });

    if (points.length > 0) {
      try {
        const bounds = L.latLngBounds(points);
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 16 });
      } catch (e) {}
    }
  }, [fitAllTrigger]);

  const pickerMarkerRef = useRef(null);

  // Handle Location Picker Mode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    function handleMapClick(e) {
      if (!pickerMode || !onLocationPick) return;
      onLocationPick(e.latlng.lat, e.latlng.lng);
    }

    map.on('click', handleMapClick);

    if (pickerMode && pickerLocation?.lat && pickerLocation?.lng) {
      if (!pickerMarkerRef.current) {
        pickerMarkerRef.current = L.marker([pickerLocation.lat, pickerLocation.lng], {
          draggable: true
        }).addTo(map);
        pickerMarkerRef.current.on('dragend', (e) => {
          const latlng = e.target.getLatLng();
          if (onLocationPick) onLocationPick(latlng.lat, latlng.lng);
        });
      } else {
        pickerMarkerRef.current.setLatLng([pickerLocation.lat, pickerLocation.lng]);
      }
    }

    return () => map.off('click', handleMapClick);
  }, [pickerMode, pickerLocation?.lat, pickerLocation?.lng, onLocationPick]);

  // Update Trail Polylines with Multi-Segment & Jitter Filtering (Prevents Random Cross-City Lines)
  useEffect(() => {
    const outer = trailPolylineRef.current;
    const inner = trailInnerPolylineRef.current;
    if (!outer || !inner) return;

    if (trail && trail.length > 0) {
      const segments = [];
      let currentSegment = [];

      trail.forEach((p) => {
        if (!p || p.latitude == null || p.longitude == null || isNaN(p.latitude) || isNaN(p.longitude)) return;
        const lat = Number(p.latitude);
        const lng = Number(p.longitude);

        if (currentSegment.length === 0) {
          currentSegment.push([lat, lng]);
          return;
        }

        const prev = currentSegment[currentSegment.length - 1];
        const dLat = (lat - prev[0]) * 111000;
        const dLng = (lng - prev[1]) * 111000 * Math.cos((prev[0] * Math.PI) / 180);
        const dist = Math.sqrt(dLat * dLat + dLng * dLng);

        // Skip stationary micro-jitter (< 5m)
        if (dist < 5 && (p.speed || 0) < 3) return;

        // If jump > 1500m (teleportation/disconnected test), start a fresh line segment!
        if (dist > 1500) {
          if (currentSegment.length > 1) {
            segments.push(currentSegment);
          }
          currentSegment = [[lat, lng]];
          return;
        }

        currentSegment.push([lat, lng]);
      });

      if (currentSegment.length > 1) {
        segments.push(currentSegment);
      }

      outer.setLatLngs(segments);
      inner.setLatLngs(segments);
    } else {
      outer.setLatLngs([]);
      inner.setLatLngs([]);
    }
  }, [trail]);

  // Update Customers Markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    const existingMap = customerMarkersMapRef.current;

    customers.forEach((c) => {
      if (c.latitude && c.longitude) {
        let marker = existingMap.get(c.id);
        if (!marker) {
          marker = L.marker([c.latitude, c.longitude], {
            icon: createCustomerIcon(c.business_name || c.name)
          }).bindPopup(`
            <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 13px;">
              <b style="color: #1e293b; font-size: 14px;">🏪 ${c.business_name || c.name}</b><br/>
              <span>المسؤول: ${c.name}</span><br/>
              <span>الهاتف: ${c.phone || 'غير مسجل'}</span><br/>
              <span>العنوان: ${c.address || ''}</span>
            </div>
          `);
          markersLayer.addLayer(marker);
          existingMap.set(c.id, marker);
        } else {
          marker.setLatLng([c.latitude, c.longitude]);
        }
      }
    });
  }, [customers]);

  // Update Reps Markers with 60 FPS Smooth LERP Glide Animation & Heading Rotation (Uber / DiDi style)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    const existingMap = repMarkersMapRef.current;
    const statesMap = repStatesRef.current;

    reps.forEach((rep) => {
      if (rep.current_lat && rep.current_lng) {
        const targetLat = Number(rep.current_lat);
        const targetLng = Number(rep.current_lng);
        const targetSpeed = Number(rep.speed || 0);

        let marker = existingMap.get(rep.id);
        let state = statesMap.get(rep.id);

        if (!marker || !state) {
          // First creation of vehicle marker
          const initialHeading = rep.heading != null ? rep.heading : 0;
          state = {
            lat: targetLat,
            lng: targetLng,
            heading: initialHeading,
            speed: targetSpeed,
            animFrameId: null
          };
          statesMap.set(rep.id, state);

          marker = L.marker([targetLat, targetLng], {
            icon: createRepIcon(rep.name, targetSpeed, initialHeading),
            zIndexOffset: 1000
          }).bindPopup(`
            <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 13px;">
              <b style="color: #0284c7; font-size: 14px;">🚗 ${rep.name}</b><br/>
              <span>الحالة: <b style="color: #10b981">في رحلة عمل نشطة (Uber Mode)</b></span><br/>
              <span>السرعة: <b>${Math.round(targetSpeed)} كم/س</b></span>
            </div>
          `);
          markersLayer.addLayer(marker);
          existingMap.set(rep.id, marker);

          // Initial centering on first arrival
          if (!hasInitialCenteredRef.current) {
            const allPoints = [[targetLat, targetLng]];
            customers.forEach((c) => {
              if (c.latitude && c.longitude) allPoints.push([Number(c.latitude), Number(c.longitude)]);
            });
            if (allPoints.length > 1) {
              try {
                map.fitBounds(L.latLngBounds(allPoints), { padding: [50, 50], maxZoom: 16 });
              } catch (e) {
                map.setView([targetLat, targetLng], 16);
              }
            } else {
              map.setView([targetLat, targetLng], 16);
            }
            hasInitialCenteredRef.current = true;
          }
        } else {
          // Marker exists: calculate bearing and glide smoothly!
          const prevLat = state.lat;
          const prevLng = state.lng;

          // Calculate displacement in meters
          const dLat = (targetLat - prevLat) * 111000;
          const dLng = (targetLng - prevLng) * 111000 * Math.cos((prevLat * Math.PI) / 180);
          const distMeters = Math.sqrt(dLat * dLat + dLng * dLng);

          // Compute realistic bearing ONLY if vehicle is actively moving (speed >= 3 km/h and moved >= 3.5m)
          const isVehicleMoving = targetSpeed >= 3 && distMeters >= 3.5;

          let newHeading = state.heading;
          if (isVehicleMoving) {
            if (rep.heading != null && rep.heading > 0) {
              newHeading = rep.heading;
            } else {
              newHeading = calculateBearing(prevLat, prevLng, targetLat, targetLng);
            }
          }

          // Update icon with new heading & speed
          marker.setIcon(createRepIcon(rep.name, targetSpeed, newHeading));

          // Cancel any running animation for this vehicle
          if (state.animFrameId) {
            cancelAnimationFrame(state.animFrameId);
          }

          // Animate smoothly ONLY if vehicle is actively moving (speed >= 3 km/h and moved >= 3.5m)
          if (isVehicleMoving && distMeters < 2000) {
            const startTime = performance.now();
            const duration = 1400; // 1.4s smooth glide between updates

            const animateStep = (now) => {
              const elapsed = now - startTime;
              const progress = Math.min(elapsed / duration, 1);
              // Ease-out quad curve
              const ease = 1 - (1 - progress) * (1 - progress);

              const curLat = prevLat + (targetLat - prevLat) * ease;
              const curLng = prevLng + (targetLng - prevLng) * ease;

              marker.setLatLng([curLat, curLng]);

              if (isAutoFollow && mapInstanceRef.current) {
                mapInstanceRef.current.panTo([curLat, curLng], { animate: false });
              }

              if (progress < 1) {
                state.animFrameId = requestAnimationFrame(animateStep);
              } else {
                state.lat = targetLat;
                state.lng = targetLng;
                state.heading = newHeading;
                state.speed = targetSpeed;
                state.animFrameId = null;
              }
            };

            state.animFrameId = requestAnimationFrame(animateStep);
          } else {
            // Static placement when parked or vehicle standing still (ZERO twitching/moving!)
            marker.setLatLng([targetLat, targetLng]);
            state.lat = targetLat;
            state.lng = targetLng;
            state.heading = newHeading;
            state.speed = targetSpeed;
            state.animFrameId = null;
          }
        }
      }
    });
  }, [reps, isAutoFollow]);

  // Update Sales Points
  useEffect(() => {
    const markersLayer = markersLayerRef.current;
    if (!markersLayer) return;

    const existingMap = salesMarkersMapRef.current;
    salesPoints.forEach((sp) => {
      if (sp.latitude && sp.longitude && !existingMap.has(sp.id)) {
        const marker = L.marker([sp.latitude, sp.longitude], {
          icon: createSaleIcon(sp.total_amount)
        }).bindPopup(`
          <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 12px;">
            <b>💰 عملية بيع منفذة</b><br/>
            <span>العميل: ${sp.business_name || sp.customer_name}</span><br/>
            <span>المبلغ: ${sp.total_amount} ج.م</span><br/>
            <span>الفاتورة: ${sp.invoice_number}</span>
          </div>
        `);
        markersLayer.addLayer(marker);
        existingMap.set(sp.id, marker);
      }
    });
  }, [salesPoints]);

  return (
    <div className={className}>
      <style>{`
        @keyframes uberPulse {
          0% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.0); opacity: 0; }
        }
      `}</style>

      <div ref={mapContainerRef} className="w-full h-full min-h-[400px]" style={{ zIndex: 1 }} />

      {/* Layer Toggle: Google Maps vs Satellite */}
      <div className="absolute top-3 left-3 z-[1000] bg-white/95 backdrop-blur-md rounded-xl p-1 border border-slate-200 shadow-md flex items-center gap-1 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => switchMapStyle('google_roadmap')}
          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
            mapStyle === 'google_roadmap'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          🗺️ خرائط Google
        </button>
        <button
          type="button"
          onClick={() => switchMapStyle('google_hybrid')}
          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
            mapStyle === 'google_hybrid'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          🛰️ قمر صناعي
        </button>
      </div>

      {/* Auto-Follow Camera Button (Uber/DiDi style) */}
      <div className="absolute top-3 right-3 z-[1000] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsAutoFollow(!isAutoFollow)}
          className={`px-3 py-1.5 rounded-xl font-bold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer backdrop-blur-md ${
            isAutoFollow
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30 ring-2 ring-emerald-400'
              : 'bg-white/95 text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
          title="تثبيت الكاميرا مع سيارة المندوب تلقائياً"
        >
          <span className={`w-2 h-2 rounded-full ${isAutoFollow ? 'bg-white animate-ping' : 'bg-slate-400'}`} />
          <span>{isAutoFollow ? '📍 المتابعة نشطة (Auto-Follow)' : '📍 تثبيت الكاميرا'}</span>
        </button>
      </div>
    </div>
  );
}
