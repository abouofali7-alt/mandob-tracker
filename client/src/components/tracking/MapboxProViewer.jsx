import React, { useEffect, useRef, useState, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import * as turf from '@turf/turf';
import { getMapboxTokenSync, useMapboxToken } from '../../services/mapboxConfig';
import { escapeHtml } from '../../utils/htmlSanitizer';
import { 
  Navigation, Compass, Layers, Eye, Battery, Gauge, 
  MapPin, CheckCircle2, RotateCcw, Sparkles, Building2, Sun, Moon,
  Route, Clock, Milestone, X, ArrowUpRight
} from 'lucide-react';

// Default public starter token for immediate zero-friction preview
const DEFAULT_FALLBACK_TOKEN = getMapboxTokenSync() || '';

const MAP_STYLES = [
  { id: 'streets', name: 'شوارع قياسية', url: 'mapbox://styles/mapbox/streets-v12', icon: Sun },
  { id: 'nav-day', name: 'ملاحة نهاري', url: 'mapbox://styles/mapbox/navigation-day-v1', icon: Compass },
  { id: 'nav-night', name: 'ملاحة ليلي', url: 'mapbox://styles/mapbox/navigation-night-v1', icon: Moon },
  { id: 'satellite', name: 'أقمار صناعية 3D', url: 'mapbox://styles/mapbox/satellite-streets-v12', icon: Layers },
];

export default function MapboxProViewer({
  token,
  liveCoords,
  trailCoords = [],
  navRouteData = null, // { coordinates, distanceFormatted, etaFormatted, arrivalTime, nextManeuver, targetCustomerName }
  stops = [],
  invoices = [],
  storeLocation = null, // { lat, lng, name, address }
  onSelectStop,
  onClearNavRoute,
  onRerouteNeeded,
  center = [31.2357, 30.0444],
  zoom = 14,
  pitch = 50,
  bearing = 0,
  activeRepName = 'المندوب',
  isReplayMode = false,
  className = 'w-full h-full'
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const storeMarkerRef = useRef(null);
  const animFrameRef = useRef(null);

  const [activeStyle, setActiveStyle] = useState('streets');
  const [show3DBuildings, setShow3DBuildings] = useState(true);
  const [followVehicle, setFollowVehicle] = useState(true);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [liveRemainingDistance, setLiveRemainingDistance] = useState(null);
  const fullNavCoordsRef = useRef([]);
  const offRouteCounterRef = useRef(0);
  const [hudStats, setHudStats] = useState({
    speed: 0,
    heading: 0,
    battery: 100,
    totalDistanceKm: 0,
    lastUpdate: 'الآن'
  });

  const sysToken = useMapboxToken();
  const effectiveToken = (token && token.trim().startsWith('pk.')) ? token.trim() : (sysToken || getMapboxTokenSync());

  // --------------------------------------------------------------------------
  // 1. Initialize Mapbox Instance
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const tokenToUse = (effectiveToken && effectiveToken.trim().startsWith('pk.')) 
      ? effectiveToken.trim() 
      : getMapboxTokenSync();

    if (!tokenToUse || !tokenToUse.startsWith('pk.')) {
      console.warn('MapboxProViewer: Waiting for valid Mapbox token...');
      return;
    }

    mapboxgl.accessToken = tokenToUse;

    let map = null;
    try {
      const initialLng = liveCoords ? liveCoords.lng : center[0];
      const initialLat = liveCoords ? liveCoords.lat : center[1];

      map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: MAP_STYLES.find(s => s.id === activeStyle)?.url || MAP_STYLES[0].url,
        center: [initialLng, initialLat],
        zoom: zoom,
        pitch: pitch,
        bearing: bearing,
        antialias: true
      });

      mapRef.current = map;

      // Controls
      map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-left');
      map.addControl(new mapboxgl.FullscreenControl(), 'top-left');

      map.on('load', () => {
        setMapLoaded(true);
        setupLayers(map);
      });

      map.on('error', (e) => {
        console.warn('Mapbox runtime warning in MapboxProViewer:', e?.error?.message || e);
      });
    } catch (err) {
      console.error('Error initializing MapboxProViewer:', err);
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (markerRef.current) {
        try { markerRef.current.remove(); } catch (e) {}
        markerRef.current = null;
      }
      stopMarkersRef.current.forEach(m => {
        try { m.remove(); } catch (e) {}
      });
      stopMarkersRef.current = [];
      if (storeMarkerRef.current) {
        try { storeMarkerRef.current.remove(); } catch (e) {}
        storeMarkerRef.current = null;
      }
      if (map) {
        try { map.remove(); } catch (e) {}
      }
      mapRef.current = null;
    };
  }, [effectiveToken]);

  // --------------------------------------------------------------------------
  // 2. Setup 3D Buildings, Past Trail, and Active Navigation Route Layers
  // --------------------------------------------------------------------------
  const setupLayers = (map) => {
    // 3D Buildings
    if (!map.getLayer('3d-buildings')) {
      const layers = map.getStyle().layers;
      const labelLayerId = layers.find(
        (l) => l.type === 'symbol' && l.layout && l.layout['text-field']
      )?.id;

      map.addLayer(
        {
          id: '3d-buildings',
          source: 'composite',
          'source-layer': 'building',
          filter: ['==', 'extrude', 'true'],
          type: 'fill-extrusion',
          minzoom: 14,
          layout: {
            visibility: show3DBuildings ? 'visible' : 'none'
          },
          paint: {
            'fill-extrusion-color': '#cbd5e1',
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'min_height'],
            'fill-extrusion-opacity': 0.65
          }
        },
        labelLayerId
      );
    }

    // Active Navigation Directions Route Layers (to next customer)
    if (!map.getSource('nav-route-source')) {
      map.addSource('nav-route-source', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: []
          }
        }
      });

      map.addLayer({
        id: 'nav-route-glow',
        type: 'line',
        source: 'nav-route-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#10b981',
          'line-width': 12,
          'line-opacity': 0.5,
          'line-blur': 5
        }
      });

      map.addLayer({
        id: 'nav-route-core',
        type: 'line',
        source: 'nav-route-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#059669',
          'line-width': 6,
          'line-opacity': 0.95
        }
      });
    }
  };

  // Toggle 3D Buildings Visibility
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;
    if (map.getLayer('3d-buildings')) {
      map.setLayoutProperty('3d-buildings', 'visibility', show3DBuildings ? 'visible' : 'none');
    }
  }, [show3DBuildings, mapLoaded]);

  // Style Change Handler
  const handleStyleChange = (styleId) => {
    if (!mapRef.current || styleId === activeStyle) return;
    setActiveStyle(styleId);
    const targetStyle = MAP_STYLES.find(s => s.id === styleId)?.url;
    if (targetStyle) {
      setMapLoaded(false);
      mapRef.current.setStyle(targetStyle);
      mapRef.current.once('style.load', () => {
        setMapLoaded(true);
        setupLayers(mapRef.current);
        updateNavRouteLine(navRouteData?.coordinates);
      });
    }
  };

  // --------------------------------------------------------------------------
  // 4. Update Navigation Directions Road Path & Fit Bounds
  // --------------------------------------------------------------------------
  const updateNavRouteLine = useCallback((coords) => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;
    const source = map.getSource('nav-route-source');
    if (!source) return;

    const lineCoords = coords && Array.isArray(coords) ? coords : [];
    fullNavCoordsRef.current = lineCoords;
    offRouteCounterRef.current = 0;
    setLiveRemainingDistance(null);

    source.setData({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: lineCoords
      }
    });

    if (lineCoords.length > 1 && !isReplayMode) {
      try {
        const bounds = lineCoords.reduce(
          (b, coord) => b.extend(coord),
          new mapboxgl.LngLatBounds(lineCoords[0], lineCoords[0])
        );
        map.fitBounds(bounds, { padding: 90, duration: 1200, maxZoom: 16 });
      } catch (e) {}
    }
  }, [mapLoaded, isReplayMode]);

  useEffect(() => {
    updateNavRouteLine(navRouteData?.coordinates);
  }, [navRouteData, updateNavRouteLine]);

  // --------------------------------------------------------------------------
  // 5. Smooth Vehicle Movement with Bearing & Turf.js Interpolation
  // --------------------------------------------------------------------------
  const prevCoordsRef = useRef(null);

  useEffect(() => {
    if (!mapRef.current || !liveCoords) return;
    const map = mapRef.current;

    const targetLng = Number(liveCoords.lng);
    const targetLat = Number(liveCoords.lat);
    const targetSpeed = liveCoords.speed || 0;
    const targetBattery = liveCoords.battery != null ? liveCoords.battery : 100;

    // Create marker DOM element if it doesn't exist (Solid, firmly grounded Pin)
    if (!markerRef.current) {
      const el = document.createElement('div');
      el.className = 'rep-pinned-marker select-none';
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.alignItems = 'center';
      el.style.cursor = 'pointer';
      el.innerHTML = `
        <div style="background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%); border: 2.5px solid #93c5fd; border-radius: 14px; padding: 4.5px 10px; color: #ffffff; font-weight: 800; font-size: 11px; box-shadow: 0 6px 16px rgba(0,0,0,0.45); display: flex; align-items: center; gap: 6px; white-space: nowrap;">
          <span style="font-size: 14px;">🚗</span>
          <span class="rep-name-text">${escapeHtml(activeRepName)}</span>
          <span class="rep-speed-tag" style="background: rgba(15, 23, 42, 0.75); color: #38bdf8; font-size: 9px; font-weight: 700; padding: 1.5px 6px; border-radius: 6px; font-family: monospace;">${Math.round(targetSpeed)} كم/س</span>
        </div>
        <!-- Needle Tip planted directly at exact GPS coordinates -->
        <div style="width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid #60a5fa; margin-top: -1px;"></div>
        <div style="width: 6px; height: 6px; background: #2563eb; border-radius: 9999px; box-shadow: 0 0 8px #60a5fa; margin-top: -3px;"></div>
      `;

      const repPopup = new mapboxgl.Popup({ offset: 25, closeButton: false }).setHTML(`
        <div class="p-2.5 text-right font-sans" dir="rtl">
          <div class="font-bold text-blue-900 text-xs flex items-center gap-1.5">
            <span>🚗</span>
            <span>${escapeHtml(activeRepName)}</span>
          </div>
          <div class="text-[11px] text-slate-600 mt-1">السرعة الحالية: <b class="font-mono text-blue-600">${Math.round(targetSpeed)} كم/س</b></div>
          <div class="text-[10px] text-emerald-600 font-bold mt-1.5 flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
            <span>تحديث الموقع الفعلي مباشر كل ثانيتين</span>
          </div>
        </div>
      `);

      const marker = new mapboxgl.Marker({
        element: el,
        anchor: 'bottom'
      })
        .setLngLat([targetLng, targetLat])
        .setPopup(repPopup)
        .addTo(map);

      markerRef.current = marker;
      prevCoordsRef.current = { lng: targetLng, lat: targetLat };

      if (followVehicle) {
        map.flyTo({ center: [targetLng, targetLat], zoom: 15, duration: 1000 });
      }

      setHudStats(prev => ({
        ...prev,
        speed: Math.round(targetSpeed),
        heading: Math.round(liveCoords.heading || liveCoords.bearing || 0),
        battery: targetBattery,
        lastUpdate: new Date().toLocaleTimeString('ar-EG')
      }));
      return;
    }

    // Direct, firm positioning of vehicle pin to exact real coordinates
    if (markerRef.current) {
      markerRef.current.setLngLat([targetLng, targetLat]);
    }

    // Update rep name & speed tag in marker
    const nameEl = markerRef.current.getElement().querySelector('.rep-name-text');
    if (nameEl && nameEl.textContent !== activeRepName) {
      nameEl.textContent = activeRepName;
    }
    const speedEl = markerRef.current.getElement().querySelector('.rep-speed-tag');
    if (speedEl) {
      speedEl.textContent = `${Math.round(targetSpeed)} كم/س`;
    }

    let currentBearing = liveCoords.heading || liveCoords.bearing || 0;
    if (!currentBearing && prevCoordsRef.current && (prevCoordsRef.current.lng !== targetLng || prevCoordsRef.current.lat !== targetLat)) {
      try {
        currentBearing = turf.bearing(
          turf.point([prevCoordsRef.current.lng, prevCoordsRef.current.lat]),
          turf.point([targetLng, targetLat])
        );
      } catch (e) {}
    }

    prevCoordsRef.current = { lng: targetLng, lat: targetLat };

    // Pan camera smoothly ONLY when followVehicle is enabled and vehicle has moved noticeably from screen center
    if (followVehicle && mapRef.current) {
      try {
        const center = mapRef.current.getCenter();
        const distKm = turf.distance(
          turf.point([center.lng, center.lat]),
          turf.point([targetLng, targetLat]),
          { units: 'kilometers' }
        );
        if (distKm > 0.035) { // moved > 35 meters
          mapRef.current.panTo([targetLng, targetLat], { duration: 600 });
        }
      } catch (e) {}
    }

    // Dynamic Route Shrinking & Off-Route Reroute Detection
    if (fullNavCoordsRef.current && fullNavCoordsRef.current.length >= 2 && !isReplayMode) {
      try {
        const repPt = turf.point([targetLng, targetLat]);
        const fullLine = turf.lineString(fullNavCoordsRef.current);
        const distOffRoute = turf.pointToLineDistance(repPt, fullLine, { units: 'meters' });

        if (distOffRoute > 45) {
          // Rep has taken a different street / deviated from the planned route
          offRouteCounterRef.current = (offRouteCounterRef.current || 0) + 1;
          if (offRouteCounterRef.current >= 2) {
            console.log(`[MapboxPro] Off-route detected: ${Math.round(distOffRoute)}m away. Requesting reroute...`);
            if (typeof onRerouteNeeded === 'function') {
              onRerouteNeeded({ lat: targetLat, lng: targetLng });
            }
            offRouteCounterRef.current = 0;
          }
        } else {
          // Rep is on route: reset counter and shrink the green route behind vehicle!
          offRouteCounterRef.current = 0;

          const nearest = turf.nearestPointOnLine(fullLine, repPt);
          const splitIdx = nearest.properties.index;

          const remainingCoords = [
            [targetLng, targetLat],
            ...fullNavCoordsRef.current.slice(splitIdx + 1)
          ];

          if (remainingCoords.length >= 2) {
            const navSource = map.getSource('nav-route-source');
            if (navSource) {
              navSource.setData({
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: remainingCoords
                }
              });
            }

            // Update remaining distance in HUD dynamically
            try {
              const remLine = turf.lineString(remainingCoords);
              const remKm = turf.length(remLine, { units: 'kilometers' });
              const formattedRem = remKm < 1 ? `${Math.round(remKm * 1000)} م` : `${remKm.toFixed(1)} كم`;
              setLiveRemainingDistance(formattedRem);
            } catch (e) {}
          }
        }
      } catch (err) {
        console.warn('Error in route line slicing / deviation check:', err);
      }
    }

    // Update HUD Stats
    setHudStats(prev => ({
      ...prev,
      speed: Math.round(targetSpeed),
      heading: Math.round(currentBearing || 0),
      battery: targetBattery,
      lastUpdate: new Date().toLocaleTimeString('ar-EG')
    }));
  }, [liveCoords, followVehicle, activeRepName, isReplayMode]);

  // --------------------------------------------------------------------------
  // 6. Customer Stops Markers with Route Trigger
  // --------------------------------------------------------------------------
  const stopMarkersRef = useRef([]);

  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    stopMarkersRef.current.forEach(m => {
      try { m.remove(); } catch (e) {}
    });
    stopMarkersRef.current = [];

    stops.forEach((stop) => {
      const lat = Number(stop.latitude);
      const lng = Number(stop.longitude);
      if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)) return;
      const isDelivered = stop.delivery_status === 'delivered';

      const el = document.createElement('div');
      el.className = 'cursor-pointer select-none';
      el.style.display = 'inline-block';
      el.style.boxSizing = 'border-box';
      el.innerHTML = `
        <div class="flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold shadow-lg border-2 backdrop-blur-md transition-transform hover:scale-110 ${
          isDelivered
            ? 'bg-emerald-600 text-white border-white shadow-emerald-500/30'
            : 'bg-white text-slate-800 border-amber-400 shadow-slate-900/10'
        }">
          <span>${isDelivered ? '✓' : '🏪'}</span>
          <span class="max-w-[100px] truncate">${escapeHtml(stop.business_name || stop.customer_name)}</span>
        </div>
      `;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelectStop) onSelectStop(stop);
      });

      const popup = new mapboxgl.Popup({ offset: 15, closeButton: false }).setHTML(`
        <div class="p-2.5 text-right font-sans" dir="rtl">
          <div class="font-bold text-slate-900 text-xs">${escapeHtml(stop.business_name)}</div>
          <div class="text-[11px] text-slate-500">${escapeHtml(stop.customer_name)}</div>
          <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(stop.address || '')}</div>
          <div class="mt-1 text-[10px] font-bold ${isDelivered ? 'text-emerald-600' : 'text-amber-600'}">
            ${isDelivered ? 'تم التسليم وتسجيل الفاتورة ✓' : 'بانتظار وصول المندوب ⏳'}
          </div>
          <div class="mt-2 text-[10px] text-blue-600 font-bold bg-blue-50 p-1 rounded text-center">
            اضغط لتحديد أسرع طريق ملاحي 🛣️
          </div>
        </div>
      `);

      const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lng, lat])
        .setPopup(popup)
        .addTo(map);

      stopMarkersRef.current.push(marker);
    });

    return () => {
      stopMarkersRef.current.forEach(m => {
        try { m.remove(); } catch (e) {}
      });
      stopMarkersRef.current = [];
    };
  }, [stops, mapLoaded, onSelectStop]);

  // --------------------------------------------------------------------------
  // 6.1 Store / Headquarters Marker (نقطة انطلاق المندوب والمقر الرئيسي - ثابتة تماماً)
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;

    if (!storeLocation || !storeLocation.lat || !storeLocation.lng) return;
    const sLng = Number(storeLocation.lng);
    const sLat = Number(storeLocation.lat);
    if (isNaN(sLng) || isNaN(sLat) || (sLng === 0 && sLat === 0)) return;

    // 1. If marker already exists on map, firmly update position without recreating DOM!
    if (storeMarkerRef.current) {
      storeMarkerRef.current.setLngLat([sLng, sLat]);
      return;
    }

    // 2. Create the firmly pinned Store HQ Marker (once)
    const el = document.createElement('div');
    el.className = 'store-hq-pinned-marker select-none';
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.alignItems = 'center';
    el.style.cursor = 'pointer';
    el.innerHTML = `
      <div style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border: 2.5px solid #818cf8; border-radius: 14px; padding: 5px 12px; color: #ffffff; font-weight: 900; font-size: 11px; box-shadow: 0 6px 16px rgba(0,0,0,0.45); display: flex; align-items: center; gap: 6px; white-space: nowrap; transform: translateZ(0);">
        <span style="font-size: 15px;">🏢</span>
        <span>${escapeHtml(storeLocation.name || 'المقر الرئيسي')}</span>
        <span style="background: rgba(99, 102, 241, 0.45); color: #c7d2fe; font-size: 9px; font-weight: 700; padding: 1.5px 6px; border-radius: 6px;">نقطة الانطلاق</span>
      </div>
      <div style="width: 0; height: 0; border-left: 7px solid transparent; border-right: 7px solid transparent; border-top: 9px solid #818cf8; margin-top: -1px;"></div>
      <div style="width: 8px; height: 8px; background: #6366f1; border-radius: 9999px; box-shadow: 0 0 10px #818cf8; margin-top: -4px;"></div>
    `;

    const popup = new mapboxgl.Popup({ offset: 25, closeButton: false }).setHTML(`
      <div class="p-2.5 text-right font-sans" dir="rtl">
        <div class="font-bold text-indigo-900 text-xs flex items-center gap-1">
          <span>🏢</span>
          <span>${escapeHtml(storeLocation.name || 'المقر الرئيسي / المخزن العام')}</span>
        </div>
        <div class="text-[11px] text-slate-600 mt-1">${escapeHtml(storeLocation.address || 'المقر الرئيسي')}</div>
        <div class="mt-2 text-[10px] text-indigo-800 font-bold bg-indigo-50 p-1 rounded text-center border border-indigo-200">
          نقطة انطلاق الرحلة وتصفية العهدة والفواتير 🏁
        </div>
      </div>
    `);

    const marker = new mapboxgl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([sLng, sLat])
      .setPopup(popup)
      .addTo(map);

    storeMarkerRef.current = marker;

    return () => {
      if (storeMarkerRef.current && mapRef.current) {
        try { storeMarkerRef.current.remove(); } catch (e) {}
        storeMarkerRef.current = null;
      }
    };
  }, [storeLocation, mapLoaded]);

  // Recenter Handler
  const handleRecenter = () => {
    if (!mapRef.current || !liveCoords) return;
    setFollowVehicle(true);
    mapRef.current.flyTo({
      center: [Number(liveCoords.lng), Number(liveCoords.lat)],
      zoom: 15.5,
      pitch: 55,
      duration: 1200
    });
  };

  return (
    <div className={`relative rounded-3xl overflow-hidden border border-slate-200 shadow-xl bg-slate-900 ${className}`}>
      {/* Mapbox Canvas Mount */}
      <div ref={mapContainerRef} className="w-full h-full min-h-[380px] sm:min-h-[480px]" />

      {/* FLOATING NAVIGATION HUD / ETA BANNER */}
      {navRouteData && navRouteData.coordinates?.length > 0 && (
        <div className="absolute top-4 left-4 right-4 sm:right-auto sm:w-96 z-30 animate-fade-in">
          <div className="bg-slate-900/90 backdrop-blur-md rounded-2xl border border-emerald-500/30 p-3.5 text-white shadow-2xl space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                <span className="text-xs font-bold text-emerald-300">أسرع خط سير للمحطة القادمة</span>
              </div>
              {onClearNavRoute && (
                <button
                  onClick={onClearNavRoute}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white text-xs cursor-pointer"
                  title="إلغاء الملاحة"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 bg-black/35 p-2.5 rounded-xl border border-white/10">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-400">الوجهة المستهدفة:</div>
                <div className="font-bold text-sm text-white truncate">
                  {navRouteData.targetCustomerName || 'العميل المحدد'}
                </div>
              </div>

              <div className="text-left shrink-0">
                <div className="text-[10px] text-slate-400">وقت الوصول المقدر (ETA)</div>
                <div className="text-base font-black font-mono text-emerald-400">
                  {navRouteData.etaFormatted}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  (الوصول: {navRouteData.arrivalTime})
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-300 pt-0.5">
              <div className="flex items-center gap-1 font-mono">
                <span className="text-slate-400">المسافة:</span>
                <b className="text-cyan-300">{liveRemainingDistance || navRouteData.distanceFormatted}</b>
              </div>
              <div 
                className="text-[11px] text-slate-300 truncate max-w-[210px]" 
                title={`${navRouteData.nextManeuverDistance ? `بعد ${navRouteData.nextManeuverDistance}: ` : ''}${navRouteData.nextManeuver}`}
              >
                🧭 {navRouteData.nextManeuverDistance ? `بعد ${navRouteData.nextManeuverDistance} ` : ''}{navRouteData.nextManeuver}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOP-RIGHT CONTROL BAR: Map Style Switcher & 3D Toggle */}
      <div className="absolute top-4 right-4 z-20 flex flex-wrap items-center gap-2 bg-slate-900/80 backdrop-blur-md p-1.5 rounded-2xl border border-white/15 shadow-xl text-white text-xs">
        {MAP_STYLES.map((st) => {
          const Icon = st.icon;
          const isActive = activeStyle === st.id;
          return (
            <button
              key={st.id}
              onClick={() => handleStyleChange(st.id)}
              className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{st.name}</span>
            </button>
          );
        })}

        <div className="w-px h-5 bg-white/20 mx-1"></div>

        <button
          onClick={() => setShow3DBuildings(!show3DBuildings)}
          className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            show3DBuildings
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/30'
              : 'text-slate-400 hover:text-white hover:bg-white/10'
          }`}
          title="تفعيل المباني ثلاثية الأبعاد 3D"
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>3D</span>
        </button>

        <button
          onClick={handleRecenter}
          className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            followVehicle
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/10'
          }`}
          title="تتبع مسار السيارة تلقائياً"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>تتبع</span>
        </button>
      </div>

      {/* BOTTOM TELEMETRY HUD (SPEEDOMETER, BATTERY, DISTANCE) */}
      <div className="absolute bottom-4 left-4 right-4 z-20 pointer-events-none">
        <div className="max-w-2xl mx-auto bg-slate-900/85 backdrop-blur-md rounded-2xl border border-white/15 p-3 text-white shadow-2xl flex items-center justify-around pointer-events-auto">
          {/* Speedometer */}
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-cyan-400 flex items-center justify-center font-bold">
              <Gauge className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="text-[10px] text-slate-400 font-medium">السرعة الحالية</div>
              <div className="text-lg font-black font-mono text-cyan-300 leading-tight">
                {hudStats.speed} <span className="text-xs font-normal text-slate-400">كم/س</span>
              </div>
            </div>
          </div>

          <div className="w-px h-8 bg-white/15"></div>

          {/* Distance */}
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] text-slate-400 font-medium">المسافة المقطوعة</div>
              <div className="text-lg font-black font-mono text-indigo-300 leading-tight">
                {hudStats.totalDistanceKm} <span className="text-xs font-normal text-slate-400">كم</span>
              </div>
            </div>
          </div>

          <div className="w-px h-8 bg-white/15"></div>

          {/* Battery */}
          <div className="flex items-center gap-2.5">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
              hudStats.battery > 40 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
            }`}>
              <Battery className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] text-slate-400 font-medium">البطارية</div>
              <div className="text-lg font-black font-mono text-slate-100 leading-tight">
                {hudStats.battery}%
              </div>
            </div>
          </div>

          <div className="w-px h-8 bg-white/15 hidden sm:block"></div>

          {/* Last Ping */}
          <div className="hidden sm:block text-left text-xs" dir="ltr">
            <div className="text-[10px] text-slate-400">Last Telemetry Ping</div>
            <div className="font-mono text-slate-200 font-bold">{hudStats.lastUpdate}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
