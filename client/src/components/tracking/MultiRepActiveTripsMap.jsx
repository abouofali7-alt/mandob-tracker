import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useMapboxToken, getMapboxTokenSync } from '../../services/mapboxConfig';
import { socket, api } from '../../services/api';
import { escapeHtml } from '../../utils/htmlSanitizer';
import { 
  Truck, Navigation, Layers, MapPin, Building2, 
  Maximize2, Minimize2, Eye, Compass, RefreshCw, 
  CheckCircle2, Clock, Phone, AlertCircle, Sparkles, Filter, ChevronDown, ChevronUp
} from 'lucide-react';

const MAP_STYLES = [
  { id: 'streets', name: 'شوارع قياسية', url: 'mapbox://styles/mapbox/streets-v12' },
  { id: 'satellite', name: 'أقمار صناعية 3D', url: 'mapbox://styles/mapbox/satellite-streets-v12' },
  { id: 'navigation', name: 'ملاحة وسرعة', url: 'mapbox://styles/mapbox/navigation-day-v1' },
];

const REP_COLORS = [
  { bg: '#2563eb', border: '#60a5fa', ring: 'rgba(37, 99, 235, 0.35)', badgeBg: '#dbeafe', badgeText: '#1e40af' }, // Blue
  { bg: '#059669', border: '#34d399', ring: 'rgba(5, 150, 105, 0.35)', badgeBg: '#d1fae5', badgeText: '#065f46' }, // Emerald
  { bg: '#7c3aed', border: '#a78bfa', ring: 'rgba(124, 58, 237, 0.35)', badgeBg: '#ede9fe', badgeText: '#5b21b6' }, // Purple
  { bg: '#ea580c', border: '#fb923c', ring: 'rgba(234, 88, 12, 0.35)', badgeBg: '#ffedd5', badgeText: '#9a3412' }, // Orange
  { bg: '#0891b2', border: '#22d3ee', ring: 'rgba(8, 145, 178, 0.35)', badgeBg: '#cffafe', badgeText: '#155e75' }, // Cyan
  { bg: '#db2777', border: '#f472b6', ring: 'rgba(219, 39, 119, 0.35)', badgeBg: '#fce7f3', badgeText: '#9d174d' }, // Pink
  { bg: '#d97706', border: '#fbbf24', ring: 'rgba(217, 119, 6, 0.35)', badgeBg: '#fef3c7', badgeText: '#92400e' }, // Amber
  { bg: '#4f46e5', border: '#818cf8', ring: 'rgba(79, 70, 229, 0.35)', badgeBg: '#e0e7ff', badgeText: '#3730a3' }  // Indigo
];

export default function MultiRepActiveTripsMap({
  trips = [],
  selectedTripId = null,
  onSelectTrip = null,
  storeSettings = null,
  height = '500px',
  onRefresh = null
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const repMarkersRef = useRef(new Map()); // rep_id -> mapboxgl.Marker
  const stopMarkersRef = useRef(new Map()); // stop_id -> mapboxgl.Marker
  const hqMarkerRef = useRef(null);

  const [mapLoaded, setMapLoaded] = useState(false);
  const [activeStyle, setActiveStyle] = useState('streets');
  const [showStops, setShowStops] = useState(true);
  const [show3DBuildings, setShow3DBuildings] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [focusedRepId, setFocusedRepId] = useState(selectedTripId);
  const [liveTelemetry, setLiveTelemetry] = useState(new Map()); // rep_id -> { lat, lng, speed, heading, timestamp }

  const sysToken = useMapboxToken();
  const effectiveToken = sysToken || getMapboxTokenSync();

  // HQ Coordinates (المقر الرئيسي)
  const hqCoords = useMemo(() => {
    const lat = parseFloat(storeSettings?.lat || storeSettings?.store_lat || 29.942386);
    const lng = parseFloat(storeSettings?.lng || storeSettings?.store_lng || 30.917492);
    const name = storeSettings?.name || storeSettings?.store_name || 'المقر الرئيسي / المخزن العام';
    const address = storeSettings?.address || storeSettings?.store_address || 'المقر الرئيسي';
    return { lat, lng, name, address };
  }, [storeSettings]);

  // Combine trips with live telemetry coordinates
  const activeRepsData = useMemo(() => {
    return trips.map((trip, idx) => {
      const colorTheme = REP_COLORS[idx % REP_COLORS.length];
      const live = liveTelemetry.get(trip.rep_id);

      const lat = live?.lat != null ? live.lat : parseFloat(trip.current_lat);
      const lng = live?.lng != null ? live.lng : parseFloat(trip.current_lng);
      const speed = live?.speed != null ? live.speed : 0;
      const heading = live?.heading != null ? live.heading : null;

      const hasValidCoords = !isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0;

      return {
        trip,
        rep_id: trip.rep_id,
        rep_name: trip.rep_name,
        rep_phone: trip.rep_phone,
        trip_id: trip.id,
        status: trip.status,
        colorTheme,
        lat: hasValidCoords ? lat : hqCoords.lat,
        lng: hasValidCoords ? lng : hqCoords.lng,
        hasRealCoords: hasValidCoords,
        speed,
        heading,
        assigned_customers: trip.assigned_customers || [],
        invoices: trip.invoices || []
      };
    });
  }, [trips, liveTelemetry, hqCoords]);

  // --------------------------------------------------------------------------
  // 1. Initialize Mapbox
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const tokenToUse = (effectiveToken && effectiveToken.trim().startsWith('pk.'))
      ? effectiveToken.trim()
      : getMapboxTokenSync();

    if (!tokenToUse || !tokenToUse.startsWith('pk.')) {
      console.warn('MultiRepActiveTripsMap: Waiting for valid Mapbox token...');
      return;
    }

    mapboxgl.accessToken = tokenToUse;

    let map = null;
    try {
      map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: MAP_STYLES.find(s => s.id === activeStyle)?.url || MAP_STYLES[0].url,
        center: [hqCoords.lng, hqCoords.lat],
        zoom: 12.5,
        pitch: 45,
        bearing: 0,
        antialias: true
      });

      mapRef.current = map;

      map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-left');

      map.on('load', () => {
        setMapLoaded(true);
        setup3DBuildings(map);
      });

      map.on('error', (e) => {
        console.warn('Mapbox runtime warning in MultiRepActiveTripsMap:', e?.error?.message || e);
      });
    } catch (err) {
      console.error('Error initializing MultiRepActiveTripsMap:', err);
    }

    return () => {
      // Clear markers
      repMarkersRef.current.forEach(m => {
        try { m.remove(); } catch (e) {}
      });
      repMarkersRef.current.clear();
      stopMarkersRef.current.forEach(m => {
        try { m.remove(); } catch (e) {}
      });
      stopMarkersRef.current.clear();
      if (hqMarkerRef.current) {
        try { hqMarkerRef.current.remove(); } catch (e) {}
        hqMarkerRef.current = null;
      }
      if (map) {
        try { map.remove(); } catch (e) {}
      }
      mapRef.current = null;
    };
  }, [effectiveToken]);

  // 3D Buildings
  const setup3DBuildings = (map) => {
    if (!map.getLayer('3d-buildings')) {
      const layers = map.getStyle().layers;
      const labelLayerId = layers?.find(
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
            'fill-extrusion-opacity': 0.6
          }
        },
        labelLayerId
      );
    }
  };

  // Change Map Style
  const handleStyleChange = (styleId) => {
    setActiveStyle(styleId);
    if (!mapRef.current) return;
    const styleObj = MAP_STYLES.find(s => s.id === styleId);
    if (styleObj) {
      mapRef.current.setStyle(styleObj.url);
      mapRef.current.once('style.load', () => {
        setup3DBuildings(mapRef.current);
      });
    }
  };

  // --------------------------------------------------------------------------
  // 2. Real-Time Socket Updates
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!socket) return;

    const handleLocationUpdate = (data) => {
      if (!data || !data.rep_id) return;
      const lat = parseFloat(data.latitude || data.lat);
      const lng = parseFloat(data.longitude || data.lng || data.lon);
      if (isNaN(lat) || isNaN(lng)) return;

      setLiveTelemetry(prev => {
        const next = new Map(prev);
        next.set(data.rep_id, {
          lat,
          lng,
          speed: data.speed || 0,
          heading: data.heading || null,
          timestamp: data.timestamp || new Date().toISOString()
        });
        return next;
      });

      // Smoothly update existing marker position directly on map
      const existingMarker = repMarkersRef.current.get(data.rep_id);
      if (existingMarker) {
        existingMarker.setLngLat([lng, lat]);
        // Update speed badge in marker DOM
        const speedTag = existingMarker.getElement().querySelector('.rep-speed-val');
        if (speedTag && data.speed != null) {
          speedTag.textContent = `${Math.round(data.speed)} كم/س`;
        }
      }
    };

    socket.on('live-tracking-update', handleLocationUpdate);
    socket.on('rep-location-update', handleLocationUpdate);

    return () => {
      socket.off('live-tracking-update', handleLocationUpdate);
      socket.off('rep-location-update', handleLocationUpdate);
    };
  }, []);

  // --------------------------------------------------------------------------
  // 2.1 2-Second Server Polling to fetch actual rep coordinates directly
  // --------------------------------------------------------------------------
  useEffect(() => {
    const pollInterval = setInterval(async () => {
      try {
        const res = await api.getLiveRepsTracking();
        if (res && res.success && Array.isArray(res.reps)) {
          setLiveTelemetry(prev => {
            const next = new Map(prev);
            res.reps.forEach(r => {
              const lat = parseFloat(r.current_lat);
              const lng = parseFloat(r.current_lng);
              if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
                next.set(r.id, {
                  lat,
                  lng,
                  speed: r.speed || 0,
                  heading: r.heading || null,
                  timestamp: r.last_active || new Date().toISOString()
                });

                const existingMarker = repMarkersRef.current.get(r.id);
                if (existingMarker) {
                  existingMarker.setLngLat([lng, lat]);
                  const speedTag = existingMarker.getElement().querySelector('.rep-speed-val');
                  if (speedTag && r.speed != null) {
                    speedTag.textContent = `${Math.round(r.speed)} كم/س`;
                  }
                }
              }
            });
            return next;
          });
        }
      } catch (err) {}
    }, 2000);

    return () => clearInterval(pollInterval);
  }, []);

  // --------------------------------------------------------------------------
  // 3. Render Headquarters (HQ) Marker - Firmly Pinned & Ground Anchored
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;

    // If marker already exists, simply update position firmly
    if (hqMarkerRef.current) {
      hqMarkerRef.current.setLngLat([hqCoords.lng, hqCoords.lat]);
      return;
    }

    const el = document.createElement('div');
    el.className = 'hq-pin-marker select-none';
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.alignItems = 'center';
    el.style.cursor = 'pointer';
    el.innerHTML = `
      <div style="background: #0f172a; border: 2.5px solid #60a5fa; border-radius: 12px; padding: 4px 10px; color: #ffffff; font-weight: 900; font-size: 11px; box-shadow: 0 4px 14px rgba(0,0,0,0.5); display: flex; align-items: center; gap: 5px; white-space: nowrap;">
        <span style="font-size: 14px;">🏢</span>
        <span>${escapeHtml(hqCoords.name)}</span>
        <span style="background: rgba(59, 130, 246, 0.4); color: #93c5fd; font-size: 9px; padding: 1px 5px; border-radius: 4px;">المقر</span>
      </div>
      <div style="width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid #60a5fa; margin-top: -1px;"></div>
      <div style="width: 6px; height: 6px; background: #3b82f6; border-radius: 9999px; box-shadow: 0 0 8px #60a5fa; margin-top: -3px;"></div>
    `;

    const popupHtml = `
      <div style="text-align: right; direction: rtl; font-family: sans-serif; padding: 4px;">
        <div style="font-weight: 900; font-size: 13px; color: #0f172a; margin-bottom: 2px;">🏢 ${escapeHtml(hqCoords.name)}</div>
        <div style="font-size: 11px; color: #64748b; line-height: 1.4;">${escapeHtml(hqCoords.address)}</div>
        <div style="margin-top: 6px; font-size: 10px; color: #2563eb; font-weight: bold;">نقطة انطلاق وعودة المناديب 🏁</div>
      </div>
    `;

    const popup = new mapboxgl.Popup({ offset: 25, closeButton: false }).setHTML(popupHtml);

    const marker = new mapboxgl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([hqCoords.lng, hqCoords.lat])
      .setPopup(popup)
      .addTo(map);

    hqMarkerRef.current = marker;

    return () => {
      if (hqMarkerRef.current) {
        try { hqMarkerRef.current.remove(); } catch (e) {}
        hqMarkerRef.current = null;
      }
    };
  }, [mapLoaded, hqCoords]);

  // --------------------------------------------------------------------------
  // 4. Render All Reps Markers On Map
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;

    const currentRepIds = new Set(activeRepsData.map(r => r.rep_id));

    // Remove markers for reps that are no longer active
    repMarkersRef.current.forEach((marker, repId) => {
      if (!currentRepIds.has(repId)) {
        marker.remove();
        repMarkersRef.current.delete(repId);
      }
    });

    // Add or update markers for current active reps
    activeRepsData.forEach((rep) => {
      let marker = repMarkersRef.current.get(rep.rep_id);

      if (!marker) {
        const el = document.createElement('div');
        el.className = `rep-marker rep-marker-${rep.rep_id} select-none`;
        el.style.display = 'flex';
        el.style.flexDirection = 'column';
        el.style.alignItems = 'center';
        el.style.cursor = 'pointer';

        el.innerHTML = `
          <div style="background: ${escapeHtml(rep.colorTheme.bg)}; border: 2px solid #ffffff; border-radius: 12px; padding: 3px 8px; color: #ffffff; font-weight: 800; font-size: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.45); display: flex; align-items: center; gap: 4px; white-space: nowrap;">
            <span>🚗</span>
            <span>${escapeHtml(rep.rep_name)}</span>
            <span class="rep-speed-val" style="background: rgba(15, 23, 42, 0.7); color: #38bdf8; font-size: 9px; font-weight: 700; padding: 1px 4px; border-radius: 4px; font-family: monospace;">${Math.round(rep.speed || 0)} كم/س</span>
          </div>
          <div style="width: 0; height: 0; border-left: 5px solid transparent; border-right: 5px solid transparent; border-top: 7px solid ${escapeHtml(rep.colorTheme.bg)}; margin-top: -1px;"></div>
          <div style="width: 5px; height: 5px; background: ${escapeHtml(rep.colorTheme.bg)}; border-radius: 9999px; box-shadow: 0 0 6px ${escapeHtml(rep.colorTheme.border)}; margin-top: -2px;"></div>
        `;

        const totalRemainingStops = (rep.assigned_customers || []).filter(c => c.delivery_status !== 'delivered').length;
        const totalDelivered = (rep.invoices || []).length;

        const popupHtml = `
          <div style="text-align: right; direction: rtl; font-family: sans-serif; min-width: 190px; padding: 6px;">
            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 6px;">
              <div style="font-weight: 900; font-size: 13px; color: #0f172a;">🚗 ${escapeHtml(rep.rep_name)}</div>
              <span style="font-size: 10px; font-weight: bold; background: ${escapeHtml(rep.colorTheme.badgeBg)}; color: ${escapeHtml(rep.colorTheme.badgeText)}; padding: 1px 6px; border-radius: 4px;">
                رحلة #${Number(rep.trip_id)}
              </span>
            </div>
            <div style="font-size: 11px; color: #475569; margin-bottom: 4px;">
              📞 الهاتف: <b>${escapeHtml(rep.rep_phone || 'بدون هاتف')}</b>
            </div>
            <div style="font-size: 11px; color: #475569; margin-bottom: 4px;">
              📍 المحطات المتبقية: <b style="color: #2563eb;">${totalRemainingStops}</b>
            </div>
            <div style="font-size: 11px; color: #475569; margin-bottom: 6px;">
              🧾 الفواتير المنفذة: <b style="color: #059669;">${totalDelivered}</b>
            </div>
            <div style="border-top: 1px dashed #e2e8f0; padding-top: 5px; font-size: 10px; color: ${rep.hasRealCoords ? '#059669' : '#d97706'}; font-weight: bold;">
              ${rep.hasRealCoords ? '🟢 إشارة GPS لايف نشطة (تحديث كل 2 ثانية)' : '⏳ إشارة تقديرية (بانتظار GPS المندوب)'}
            </div>
          </div>
        `;

        const popup = new mapboxgl.Popup({ offset: 25, closeButton: true }).setHTML(popupHtml);

        marker = new mapboxgl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([rep.lng, rep.lat])
          .setPopup(popup)
          .addTo(map);

        el.addEventListener('click', () => {
          setFocusedRepId(rep.trip_id);
          if (onSelectTrip) onSelectTrip(rep.trip);
        });

        repMarkersRef.current.set(rep.rep_id, marker);
      } else {
        // Update position
        marker.setLngLat([rep.lng, rep.lat]);
      }
    });
  }, [mapLoaded, activeRepsData, onSelectTrip]);

  // --------------------------------------------------------------------------
  // 5. Render Customer Delivery Stops On Map
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;

    // Clear previous stop markers
    stopMarkersRef.current.forEach(m => m.remove());
    stopMarkersRef.current.clear();

    if (!showStops) return;

    activeRepsData.forEach((rep) => {
      (rep.assigned_customers || []).forEach((stop) => {
        const lat = parseFloat(stop.latitude);
        const lng = parseFloat(stop.longitude);
        if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)) return;

        const isDelivered = stop.delivery_status === 'delivered';
        const stopKey = `${rep.trip_id}_${stop.customer_id}_${stop.trip_customer_id || ''}`;

        const el = document.createElement('div');
        el.className = 'customer-stop-marker';
        el.style.width = '24px';
        el.style.height = '24px';
        el.style.cursor = 'pointer';
        el.innerHTML = `
          <div style="width: 24px; height: 24px; border-radius: 9999px; background: ${isDelivered ? '#10b981' : '#ffffff'}; border: 2.5px solid ${rep.colorTheme.bg}; box-shadow: 0 2px 6px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: ${isDelivered ? '#ffffff' : rep.colorTheme.bg};">
            ${isDelivered ? '✓' : '•'}
          </div>
        `;

        const popupHtml = `
          <div style="text-align: right; direction: rtl; font-family: sans-serif; padding: 4px; font-size: 11px;">
            <div style="font-weight: 900; color: #0f172a; margin-bottom: 2px;">📍 ${escapeHtml(stop.customer_name)}</div>
            <div style="color: #64748b; font-size: 10px; margin-bottom: 3px;">${escapeHtml(stop.address || stop.customer_location_address || 'عنوان العميل')}</div>
            <div style="font-size: 10px; font-weight: bold; color: ${escapeHtml(rep.colorTheme.bg)}; margin-bottom: 2px;">
              المندوب المكلف: ${escapeHtml(rep.rep_name)}
            </div>
            <div style="font-size: 10px; color: ${isDelivered ? '#10b981' : '#f59e0b'}; font-weight: bold;">
              ${isDelivered ? '✅ تم التسليم وإصدار الفاتورة' : '⏳ بانتظار وصول المندوب'}
            </div>
          </div>
        `;

        const popup = new mapboxgl.Popup({ offset: 15, closeButton: false }).setHTML(popupHtml);

        const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(map);

        stopMarkersRef.current.set(stopKey, marker);
      });
    });
  }, [mapLoaded, activeRepsData, showStops]);

  // --------------------------------------------------------------------------
  // 6. Camera Helper: Fit All Reps & HQ in View
  // --------------------------------------------------------------------------
  const fitAllRepsBounds = useCallback(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    const points = [];
    points.push([hqCoords.lng, hqCoords.lat]);

    activeRepsData.forEach(r => {
      if (r.hasRealCoords) {
        points.push([r.lng, r.lat]);
      }
      if (showStops) {
        (r.assigned_customers || []).forEach(s => {
          const sLat = parseFloat(s.latitude);
          const sLng = parseFloat(s.longitude);
          if (!isNaN(sLat) && !isNaN(sLng) && sLat !== 0) {
            points.push([sLng, sLat]);
          }
        });
      }
    });

    if (points.length === 0) return;

    if (points.length === 1) {
      map.flyTo({ center: points[0], zoom: 14, duration: 1200 });
      return;
    }

    try {
      const bounds = points.reduce(
        (b, pt) => b.extend(pt),
        new mapboxgl.LngLatBounds(points[0], points[0])
      );
      map.fitBounds(bounds, { padding: 60, duration: 1500, maxZoom: 15 });
    } catch (e) {
      console.warn('fitBounds error:', e);
    }
  }, [activeRepsData, hqCoords, showStops]);

  // Auto-fit on initial load if reps exist
  useEffect(() => {
    if (mapLoaded && activeRepsData.length > 0) {
      fitAllRepsBounds();
    }
  }, [mapLoaded, activeRepsData.length]);

  // Focus specific rep if clicked
  const handleFocusRep = (rep) => {
    setFocusedRepId(rep.trip_id);
    if (!mapRef.current) return;
    mapRef.current.flyTo({
      center: [rep.lng, rep.lat],
      zoom: 16,
      pitch: 50,
      duration: 1500
    });
    const marker = repMarkersRef.current.get(rep.rep_id);
    if (marker && marker.getPopup) {
      marker.togglePopup();
    }
    if (onSelectTrip) onSelectTrip(rep.trip);
  };

  return (
    <div className={`relative rounded-3xl overflow-hidden border border-slate-200 bg-slate-900 shadow-lg ${isFullscreen ? 'fixed inset-0 z-50 rounded-none' : ''}`} style={{ height: isFullscreen ? '100vh' : height }} dir="rtl">
      
      {/* Mapbox Map Container */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Top Floating Header & Controls Overlay */}
      <div className="absolute top-3 right-3 left-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        
        {/* Title & Active Counts */}
        <div className="bg-slate-900/90 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-slate-700/80 text-white flex items-center gap-2.5 shadow-md pointer-events-auto">
          <div className="w-7 h-7 rounded-xl bg-blue-600/30 text-blue-400 flex items-center justify-center font-bold">
            <Truck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-black flex items-center gap-1.5">
              <span>خريطة الأسطول والمناديب الحية</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            </div>
            <div className="text-[10px] text-slate-300">
              {activeRepsData.length} مناديب في الميدان معاً
            </div>
          </div>
        </div>

        {/* Map Toolbars Buttons */}
        <div className="flex items-center gap-1.5 bg-slate-900/90 backdrop-blur-md p-1.5 rounded-2xl border border-slate-700/80 text-white shadow-md pointer-events-auto">
          
          {/* Fit Bounds Button */}
          <button
            type="button"
            onClick={fitAllRepsBounds}
            title="ملاءمة الكاميرا لجميع المناديب والمقر"
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden sm:inline">عرض الجميع</span>
          </button>

          {/* Toggle Stops */}
          <button
            type="button"
            onClick={() => setShowStops(prev => !prev)}
            title="إظهار / إخفاء محطات تسليم العملاء"
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
              showStops 
                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40' 
                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">محطات العملاء</span>
          </button>

          {/* Style Selector */}
          <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-xl text-[11px] font-bold">
            {MAP_STYLES.map(s => (
              <button
                key={s.id}
                type="button"
                onClick={() => handleStyleChange(s.id)}
                className={`px-2 py-1 rounded-lg transition-all cursor-pointer ${
                  activeStyle === s.id ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.name.split(' ')[0]}
              </button>
            ))}
          </div>

          {/* Refresh */}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              title="تحديث البيانات"
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Fullscreen */}
          <button
            type="button"
            onClick={() => setIsFullscreen(prev => !prev)}
            title={isFullscreen ? 'تصغير' : 'ملء الشاشة'}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

      </div>

      {/* Bottom Floating Reps Drawer / Pills Bar */}
      <div className="absolute bottom-3 right-3 left-3 pointer-events-none">
        <div className="bg-slate-900/90 backdrop-blur-md p-2.5 rounded-2xl border border-slate-700/80 shadow-xl pointer-events-auto overflow-x-auto">
          {activeRepsData.length === 0 ? (
            <div className="text-center py-1 text-xs text-slate-400 font-bold flex items-center justify-center gap-2">
              <Truck className="w-4 h-4 text-slate-500" />
              <span>لا توجد رحلات نشطة في الميدان حالياً. اضغط "تسليم عهدة جديدة" لإطلاق رحلة.</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-max">
              <span className="text-[11px] font-black text-slate-400 shrink-0 ml-1">
                المناديب النشطون ({activeRepsData.length}):
              </span>

              {activeRepsData.map((rep) => {
                const isSelected = focusedRepId === rep.trip_id;
                const remaining = (rep.assigned_customers || []).filter(c => c.delivery_status !== 'delivered').length;

                return (
                  <button
                    key={rep.trip_id}
                    type="button"
                    onClick={() => handleFocusRep(rep)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer border ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-400 shadow-md ring-2 ring-blue-400/30'
                        : 'bg-slate-800 hover:bg-slate-700/90 text-slate-200 border-slate-700'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ background: rep.colorTheme.bg }}
                    ></span>
                    <span>{rep.rep_name}</span>
                    <span className="text-[10px] font-mono text-slate-400 bg-slate-950/50 px-1.5 py-0.2 rounded">
                      #{rep.trip_id}
                    </span>
                    <span className="text-[10px] text-amber-300 font-bold">
                      {remaining} محطات
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={fitAllRepsBounds}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-blue-400 hover:bg-slate-800 transition-colors cursor-pointer mr-auto"
              >
                🔍 عرض الكل
              </button>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
