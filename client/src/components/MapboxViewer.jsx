import React, { useState, useEffect, useRef } from 'react';
import { Navigation, Layers, Compass, Crosshair, Eye, Settings, ShieldCheck, AlertCircle } from 'lucide-react';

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

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

const MAP_STYLES = [
  { id: 'mapbox://styles/mapbox/navigation-day-v1', label: 'ملاحة الشوارع 🚗', icon: '🛣️' },
  { id: 'mapbox://styles/mapbox/streets-v12', label: 'خريطة الشوارع 🗺️', icon: '🏙️' },
  { id: 'mapbox://styles/mapbox/traffic-day-v2', label: 'حركة المرور الحية 🚦', icon: '🚥' },
  { id: 'mapbox://styles/mapbox/satellite-streets-v12', label: 'قمر صناعي 🛰️', icon: '🛰️' },
  { id: 'mapbox://styles/mapbox/dark-v11', label: 'الوضع الليلي 🌙', icon: '🌙' }
];

export default function MapboxViewer({
  accessToken,
  center = { lat: 29.9737, lng: 31.1350 },
  zoom = 15.5,
  reps = [],
  customers = [],
  trail = [],
  salesPoints = [],
  autoFollow = true,
  onOpenSettings = null,
  className = "w-full h-full min-h-[400px] relative"
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [currentStyle, setCurrentStyle] = useState('mapbox://styles/mapbox/navigation-day-v1');
  const [is3D, setIs3D] = useState(true);
  const [isAutoFollow, setIsAutoFollow] = useState(autoFollow);
  const [showStyleMenu, setShowStyleMenu] = useState(false);

  // Markers and animation refs
  const carMarkerRef = useRef(null);
  const carElRef = useRef(null);
  const animFrameRef = useRef(null);
  const lastPosRef = useRef(null);
  const targetPosRef = useRef(null);
  const animStartTimeRef = useRef(0);
  const animStartPosRef = useRef(null);
  const animDuration = 1400; // ms

  const customerMarkersRef = useRef([]);
  const salesMarkersRef = useRef([]);
  const isMapReadyRef = useRef(false);

  // Sync autoFollow prop with state
  useEffect(() => {
    setIsAutoFollow(autoFollow);
  }, [autoFollow]);

  // 1. Dynamic Injection of Mapbox GL JS SDK + CSS
  useEffect(() => {
    if (!accessToken) {
      setLoadError('لم يتم إدخال توكن Mapbox');
      return;
    }

    // Check if Mapbox GL JS is already in window
    if (window.mapboxgl) {
      setIsLoaded(true);
      return;
    }

    // Add Mapbox CSS if not present
    const cssId = 'mapbox-gl-css';
    if (!document.getElementById(cssId)) {
      const link = document.createElement('link');
      link.id = cssId;
      link.rel = 'stylesheet';
      link.href = 'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.css';
      document.head.appendChild(link);
    }

    // Add Mapbox JS script if not present
    const scriptId = 'mapbox-gl-js';
    let script = document.getElementById(scriptId);

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.js';
      script.async = true;
      script.onload = () => {
        if (window.mapboxgl) {
          // Enable RTL text plugin for Arabic street names
          try {
            if (window.mapboxgl.getRTLTextPluginStatus() === 'unavailable') {
              window.mapboxgl.setRTLTextPlugin(
                'https://api.mapbox.com/mapbox-gl-js/plugins/mapbox-gl-rtl-text/v0.2.3/mapbox-gl-rtl-text.js',
                null,
                true
              );
            }
          } catch (e) {}
          setIsLoaded(true);
        }
      };
      script.onerror = () => {
        setLoadError('تعذر تحميل مكتبة Mapbox GL JS. يرجى التأكد من الاتصال بالإنترنت.');
      };
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', () => setIsLoaded(true));
      script.addEventListener('error', () => setLoadError('تعذر تحميل خوادم Mapbox.'));
    }
  }, [accessToken]);

  // 2. Initialize Mapbox Map Instance
  useEffect(() => {
    if (!isLoaded || !mapContainerRef.current || mapInstanceRef.current || !window.mapboxgl || !accessToken) return;

    window.mapboxgl.accessToken = accessToken;

    const initialLat = reps[0]?.current_lat || center.lat || 29.9737;
    const initialLng = reps[0]?.current_lng || center.lng || 31.1350;

    try {
      const map = new window.mapboxgl.Map({
        container: mapContainerRef.current,
        style: currentStyle,
        center: [initialLng, initialLat],
        zoom: zoom,
        pitch: is3D ? 50 : 0,
        bearing: reps[0]?.heading || 0,
        antialias: true
      });

      // Add navigation controls (zoom, compass)
      map.addControl(new window.mapboxgl.NavigationControl({ visualizePitch: true }), 'bottom-left');

      map.on('load', () => {
        isMapReadyRef.current = true;
        mapInstanceRef.current = map;
        setupRouteTrailSourceAndLayers(map);
        add3DBuildingsLayer(map);
        updateRouteTrail(map, trail);
      });

      map.on('error', (e) => {
        if (e && e.error && e.error.status === 401) {
          setLoadError('توكن Mapbox غير صالح أو منتهي الصلاحية. يرجى التحقق من المفتاح في الإعدادات.');
        }
      });

      mapInstanceRef.current = map;
    } catch (err) {
      console.error('Error creating Mapbox instance:', err);
      setLoadError('حدث خطأ أثناء تهيئة خريطة Mapbox: ' + (err.message || ''));
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      isMapReadyRef.current = false;
    };
  }, [isLoaded, accessToken]);

  // 3. Setup GeoJSON Source & Glowing Neon Trail Layers
  const setupRouteTrailSourceAndLayers = (map) => {
    if (!map || !map.isStyleLoaded()) return;

    if (!map.getSource('route-trail-source')) {
      map.addSource('route-trail-source', {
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
    }

    // Glowing Wide Outer Casing
    if (!map.getLayer('route-trail-casing')) {
      map.addLayer({
        id: 'route-trail-casing',
        type: 'line',
        source: 'route-trail-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#0284c7',
          'line-width': 8,
          'line-opacity': 0.65,
          'line-blur': 1.5
        }
      });
    }

    // Vibrant Electric Core
    if (!map.getLayer('route-trail-core')) {
      map.addLayer({
        id: 'route-trail-core',
        type: 'line',
        source: 'route-trail-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#38bdf8',
          'line-width': 4,
          'line-opacity': 0.95
        }
      });
    }
  };

  // Add 3D Extruded Buildings Layer
  const add3DBuildingsLayer = (map) => {
    if (!map || !map.isStyleLoaded()) return;

    if (map.getLayer('3d-buildings')) return;

    const layers = map.getStyle().layers;
    let labelLayerId;
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].type === 'symbol' && layers[i].layout && layers[i].layout['text-field']) {
        labelLayerId = layers[i].id;
        break;
      }
    }

    try {
      map.addLayer({
        id: '3d-buildings',
        source: 'composite',
        'source-layer': 'building',
        filter: ['==', 'extrude', 'true'],
        type: 'fill-extrusion',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14,
            0,
            15.05,
            ['get', 'height']
          ],
          'fill-extrusion-base': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14,
            0,
            15.05,
            ['get', 'min_height']
          ],
          'fill-extrusion-opacity': 0.45
        }
      }, labelLayerId);
    } catch (e) {}
  };

  // Update Route Trail Data with Smart Multi-Segment Filtering (Prevents Random Cross-City Lines)
  const updateRouteTrail = (map, points) => {
    if (!map || !map.getSource('route-trail-source')) return;

    const lines = [];
    let currentLine = [];

    (points || []).forEach((p) => {
      if (!p || p.latitude == null || p.longitude == null) return;
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      if (isNaN(lat) || isNaN(lng)) return;

      if (currentLine.length === 0) {
        currentLine.push([lng, lat]);
        return;
      }

      const prev = currentLine[currentLine.length - 1];
      const prevLng = prev[0];
      const prevLat = prev[1];

      const dLat = (lat - prevLat) * 111000;
      const dLng = (lng - prevLng) * 111000 * Math.cos((prevLat * Math.PI) / 180);
      const dist = Math.sqrt(dLat * dLat + dLng * dLng);

      // Skip stationary micro-jitter (< 5m)
      if (dist < 5 && (p.speed || 0) < 3) return;

      // If jump > 1500m (disconnected points / teleportation), start a fresh line segment!
      if (dist > 1500) {
        if (currentLine.length > 1) {
          lines.push(currentLine);
        }
        currentLine = [[lng, lat]];
        return;
      }

      currentLine.push([lng, lat]);
    });

    if (currentLine.length > 1) {
      lines.push(currentLine);
    }

    const geojson = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: lines
      }
    };

    map.getSource('route-trail-source').setData(geojson);
  };

  // Listen for Trail Updates
  useEffect(() => {
    if (mapInstanceRef.current && isMapReadyRef.current) {
      updateRouteTrail(mapInstanceRef.current, trail);
    }
  }, [trail]);

  // 4. Create and Manage 3D Top-Down Car Marker with 60 FPS LERP
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !isLoaded || !window.mapboxgl) return;

    const currentRep = reps[0];
    if (!currentRep || currentRep.current_lat == null || currentRep.current_lng == null) return;

    const newLat = Number(currentRep.current_lat);
    const newLng = Number(currentRep.current_lng);
    const speed = Math.round(currentRep.speed || 0);

    // Initial Marker Creation
    if (!carMarkerRef.current) {
      const container = document.createElement('div');
      container.className = 'mapbox-car-marker';
      container.style.width = '80px';
      container.style.height = '90px';
      container.style.position = 'relative';
      container.style.pointerEvents = 'none';

      // Inner HTML for 3D Car, Radar Pulse, and Driver Tag
      container.innerHTML = `
        <div class="driver-tag" style="position: absolute; top: 0; left: 50%; transform: translateX(-50%); background: rgba(15, 23, 42, 0.92); color: white; border: 1.5px solid #38bdf8; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 800; box-shadow: 0 4px 12px rgba(0,0,0,0.35); white-space: nowrap; display: flex; align-items: center; gap: 5px; z-index: 25; backdrop-filter: blur(4px); pointer-events: auto;">
          <span style="color: #38bdf8;">🚗</span>
          <span style="font-family: Cairo, sans-serif;">${currentRep.name || 'المندوب'}</span>
          <span class="speed-label" style="color: ${speed > 0 ? '#10b981' : '#94a3b8'}; font-family: monospace; font-size: 10px;">${speed > 0 ? `${speed} كم/س` : 'متوقف'}</span>
        </div>

        <div class="radar-pulse" style="position: absolute; top: 52px; left: 50%; transform: translate(-50%, -50%); width: 44px; height: 44px; border-radius: 50%; background: rgba(16, 185, 129, 0.22); border: 1.5px solid rgba(16, 185, 129, 0.7); animation: mapboxPulse 2s cubic-bezier(0, 0.2, 0.8, 1) infinite; z-index: 5;"></div>

        <div class="car-chassis" style="position: absolute; top: 52px; left: 50%; width: 34px; height: 56px; margin-left: -17px; margin-top: -28px; transform: rotate(${Math.round(currentRep.heading || 0)}deg); transform-origin: center center; transition: transform 0.4s cubic-bezier(0.4, 0, 0.2, 1); z-index: 10; filter: drop-shadow(0 6px 12px rgba(0,0,0,0.55));">
          <svg viewBox="0 0 48 80" width="34" height="56" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="mbxCarGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#0284c7"/>
                <stop offset="50%" stop-color="#38bdf8"/>
                <stop offset="100%" stop-color="#0369a1"/>
              </linearGradient>
            </defs>
            <polygon class="headlight-beam" points="12,12 2,-12 20,-12" fill="#fef08a" opacity="${speed > 2 ? '0.45' : '0'}" />
            <polygon class="headlight-beam" points="36,12 28,-12 46,-12" fill="#fef08a" opacity="${speed > 2 ? '0.45' : '0'}" />
            <rect x="2" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="41" y="14" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="2" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="41" y="54" width="5" height="12" rx="2.5" fill="#0f172a" />
            <rect x="3" y="24" width="4" height="6" rx="2" fill="#0284c7" />
            <rect x="41" y="24" width="4" height="6" rx="2" fill="#0284c7" />
            <rect x="7" y="8" width="34" height="64" rx="14" fill="url(#mbxCarGrad)" stroke="#ffffff" stroke-width="2" />
            <path d="M13 28 Q24 23 35 28 L33 37 Q24 34 15 37 Z" fill="#0f172a" stroke="#38bdf8" stroke-width="0.8" />
            <rect x="14" y="36" width="20" height="17" rx="3" fill="#0284c7" stroke="#38bdf8" stroke-width="0.5" />
            <path d="M15 54 Q24 56 33 54 L34 59 Q24 61 14 59 Z" fill="#0f172a" />
            <rect x="10" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />
            <rect x="31" y="9" width="7" height="3" rx="1.5" fill="#fef08a" />
            <rect x="10" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
            <rect x="31" y="69" width="7" height="2.5" rx="1" fill="#ef4444" />
          </svg>
        </div>
      `;

      carElRef.current = container;
      const marker = new window.mapboxgl.Marker({
        element: container,
        anchor: 'center'
      })
        .setLngLat([newLng, newLat])
        .addTo(map);

      carMarkerRef.current = marker;
      lastPosRef.current = { lat: newLat, lng: newLng, heading: currentRep.heading || 0 };
      targetPosRef.current = { lat: newLat, lng: newLng, heading: currentRep.heading || 0 };

      // Initial Pan
      if (isAutoFollow) {
        map.easeTo({ center: [newLng, newLat], zoom: 15.5, duration: 600 });
      }
      return;
    }

    // Target Update for Smooth LERP Animation
    const prev = targetPosRef.current || { lat: newLat, lng: newLng };
    const dLat = (newLat - prev.lat) * 111000;
    const dLng = (newLng - prev.lng) * 111000 * Math.cos((prev.lat * Math.PI) / 180);
    const distMeters = Math.sqrt(dLat * dLat + dLng * dLng);

    const isMoving = speed >= 3 && distMeters >= 3.5;

    let heading = lastPosRef.current?.heading || 0;
    if (isMoving) {
      if (currentRep.heading != null && currentRep.heading > 0) {
        heading = currentRep.heading;
      } else {
        heading = calculateBearing(prev.lat, prev.lng, newLat, newLng);
      }
    }

    // Update Telemetry Elements in DOM directly
    if (carElRef.current) {
      const speedLabel = carElRef.current.querySelector('.speed-label');
      if (speedLabel) {
        speedLabel.textContent = speed > 0 ? `${speed} كم/س` : 'متوقف';
        speedLabel.style.color = speed > 0 ? '#10b981' : '#94a3b8';
      }
      const chassis = carElRef.current.querySelector('.car-chassis');
      if (chassis && heading != null && isMoving) {
        chassis.style.transform = `rotate(${Math.round(heading)}deg)`;
      }
      const beams = carElRef.current.querySelectorAll('.headlight-beam');
      beams.forEach((beam) => {
        beam.setAttribute('opacity', isMoving && speed > 2 ? '0.45' : '0');
      });
    }

    // If vehicle is stopped or parked: Place directly without glide animation to prevent twitching!
    if (!isMoving) {
      if (carMarkerRef.current) {
        carMarkerRef.current.setLngLat([newLng, newLat]);
        lastPosRef.current = { lat: newLat, lng: newLng, heading };
        targetPosRef.current = { lat: newLat, lng: newLng, heading };
      }
      return;
    }

    // Setup LERP parameters for smooth driving glide
    animStartPosRef.current = lastPosRef.current ? { ...lastPosRef.current } : { lat: prev.lat, lng: prev.lng };
    targetPosRef.current = { lat: newLat, lng: newLng, heading };
    animStartTimeRef.current = performance.now();

    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);

    const animateGlide = (timestamp) => {
      const elapsed = timestamp - animStartTimeRef.current;
      const progress = Math.min(elapsed / animDuration, 1);
      const eased = easeOutCubic(progress);

      const curLat = animStartPosRef.current.lat + (targetPosRef.current.lat - animStartPosRef.current.lat) * eased;
      const curLng = animStartPosRef.current.lng + (targetPosRef.current.lng - animStartPosRef.current.lng) * eased;

      if (carMarkerRef.current) {
        carMarkerRef.current.setLngLat([curLng, curLat]);
        lastPosRef.current = { lat: curLat, lng: curLng, heading };
      }

      // Smooth Auto-Follow camera
      if (isAutoFollow && mapInstanceRef.current) {
        mapInstanceRef.current.easeTo({
          center: [curLng, curLat],
          duration: 0,
          easing: (t) => t
        });
      }

      if (progress < 1) {
        animFrameRef.current = requestAnimationFrame(animateGlide);
      }
    };

    animFrameRef.current = requestAnimationFrame(animateGlide);
  }, [reps, isLoaded, isAutoFollow]);

  // 5. Customer Stops & Sales Points Markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !isLoaded || !window.mapboxgl) return;

    // Remove old customer markers
    customerMarkersRef.current.forEach((m) => m.remove());
    customerMarkersRef.current = [];

    // Add Customer Pins
    customers.forEach((cust, index) => {
      const lat = cust.lat || cust.latitude;
      const lng = cust.lng || cust.longitude;
      if (!lat || !lng) return;

      const isDelivered = cust.status === 'delivered';
      const el = document.createElement('div');
      el.className = 'customer-pin';
      el.style.cursor = 'pointer';
      el.innerHTML = `
        <div style="background: ${isDelivered ? '#10b981' : '#f59e0b'}; color: white; width: 28px; height: 28px; border-radius: 50%; border: 2px solid white; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 11px; box-shadow: 0 4px 10px rgba(0,0,0,0.35);">
          ${index + 1}
        </div>
      `;

      const popup = new window.mapboxgl.Popup({ offset: 25 }).setHTML(`
        <div style="font-family: Cairo, sans-serif; text-align: right; padding: 6px; font-size: 12px;">
          <b style="color: #0f172a; font-size: 13px;">${cust.name || 'عميل'}</b>
          <div style="color: #64748b; margin-top: 4px;">الهاتف: ${cust.phone || 'غير مسجل'}</div>
          <div style="margin-top: 6px; font-size: 11px; font-weight: bold; color: ${isDelivered ? '#10b981' : '#f59e0b'};">
            ${isDelivered ? '✅ تم التسليم بنجاح' : '⏳ محطة في الانتظار'}
          </div>
        </div>
      `);

      const marker = new window.mapboxgl.Marker({ element: el })
        .setLngLat([Number(lng), Number(lat)])
        .setPopup(popup)
        .addTo(map);

      customerMarkersRef.current.push(marker);
    });

    // Remove old sales markers
    salesMarkersRef.current.forEach((m) => m.remove());
    salesMarkersRef.current = [];

    // Add Sales Points Pins (Cash / Invoices)
    salesPoints.forEach((sp) => {
      const lat = sp.lat_at_sale || sp.lat;
      const lng = sp.lng_at_sale || sp.lng;
      if (!lat || !lng) return;

      const el = document.createElement('div');
      el.innerHTML = `
        <div style="background: #8b5cf6; color: white; padding: 3px 6px; border-radius: 8px; border: 1.5px solid white; font-size: 10px; font-weight: bold; box-shadow: 0 4px 10px rgba(0,0,0,0.3); display: flex; align-items: center; gap: 3px;">
          <span>🧾</span>
          <span>${sp.total_amount || 0} ج.م</span>
        </div>
      `;

      const marker = new window.mapboxgl.Marker({ element: el })
        .setLngLat([Number(lng), Number(lat)])
        .addTo(map);

      salesMarkersRef.current.push(marker);
    });
  }, [customers, salesPoints, isLoaded]);

  // Style Switching
  const handleStyleChange = (styleUrl) => {
    setCurrentStyle(styleUrl);
    setShowStyleMenu(false);
    const map = mapInstanceRef.current;
    if (map) {
      map.setStyle(styleUrl);
      map.once('style.load', () => {
        setupRouteTrailSourceAndLayers(map);
        add3DBuildingsLayer(map);
        updateRouteTrail(map, trail);
      });
    }
  };

  // 3D Perspective Toggle
  const toggle3D = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const nextState = !is3D;
    setIs3D(nextState);
    map.easeTo({
      pitch: nextState ? 50 : 0,
      duration: 800
    });
  };

  // Center on car
  const handleCenterOnCar = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const target = targetPosRef.current || (reps[0] ? { lat: reps[0].current_lat, lng: reps[0].current_lng } : null);
    if (target && target.lat && target.lng) {
      map.flyTo({
        center: [target.lng, target.lat],
        zoom: 16,
        pitch: is3D ? 50 : 0,
        duration: 1000
      });
    }
  };

  // Fit all markers (bounds)
  const handleFitAll = () => {
    const map = mapInstanceRef.current;
    if (!map || !window.mapboxgl) return;

    const bounds = new window.mapboxgl.LngLatBounds();
    let hasPoints = false;

    if (targetPosRef.current?.lng && targetPosRef.current?.lat) {
      bounds.extend([targetPosRef.current.lng, targetPosRef.current.lat]);
      hasPoints = true;
    }

    trail.forEach((p) => {
      if (p.longitude && p.latitude) {
        bounds.extend([Number(p.longitude), Number(p.latitude)]);
        hasPoints = true;
      }
    });

    customers.forEach((c) => {
      const lat = c.lat || c.latitude;
      const lng = c.lng || c.longitude;
      if (lat && lng) {
        bounds.extend([Number(lng), Number(lat)]);
        hasPoints = true;
      }
    });

    if (hasPoints) {
      map.fitBounds(bounds, { padding: 80, maxZoom: 16, duration: 1200 });
    }
  };

  if (loadError) {
    return (
      <div className={`${className} bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center rounded-2xl`}>
        <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 mb-3">
          <AlertCircle className="w-7 h-7" />
        </div>
        <h4 className="text-base font-bold text-white mb-1">تعذر تشغيل خرائط Mapbox</h4>
        <p className="text-xs text-slate-400 max-w-md mb-4">{loadError}</p>
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span>تحديث مفتاح توكن Mapbox</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Map Container */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Pulse Keyframe Animation Styles */}
      <style>{`
        @keyframes mapboxPulse {
          0% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.9; }
          70% { transform: translate(-50%, -50%) scale(1.8); opacity: 0; }
          100% { transform: translate(-50%, -50%) scale(1.8); opacity: 0; }
        }
      `}</style>

      {/* Floating Control Toolbar */}
      <div className="absolute top-3 right-3 z-10 flex flex-col gap-2">
        {/* Style Selector */}
        <div className="relative">
          <button
            onClick={() => setShowStyleMenu(!showStyleMenu)}
            className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-white rounded-xl shadow-lg border border-slate-700 backdrop-blur-md text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
            title="تغيير مظهر الخريطة"
          >
            <Layers className="w-4 h-4 text-blue-400" />
            <span className="hidden sm:inline">المظهر</span>
          </button>

          {showStyleMenu && (
            <div className="absolute right-0 top-12 w-48 bg-slate-900/95 border border-slate-700 text-white rounded-2xl shadow-2xl p-2 space-y-1 backdrop-blur-lg animate-in fade-in z-20">
              <div className="text-[10px] font-bold text-slate-400 px-2.5 py-1">أنماط خرائط Mapbox</div>
              {MAP_STYLES.map((st) => (
                <button
                  key={st.id}
                  onClick={() => handleStyleChange(st.id)}
                  className={`w-full text-right px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                    currentStyle === st.id ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <span>{st.label}</span>
                  <span className="text-sm">{st.icon}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 3D Perspective Tilt Button */}
        <button
          onClick={toggle3D}
          className={`p-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-1.5 transition-all backdrop-blur-md cursor-pointer ${
            is3D
              ? 'bg-blue-600 text-white border-blue-400 shadow-blue-500/20'
              : 'bg-slate-900/90 hover:bg-slate-800 text-slate-300 border-slate-700'
          }`}
          title="تبديل المنظور ثلاثي الأبعاد 3D"
        >
          <Compass className={`w-4 h-4 ${is3D ? 'text-white' : 'text-slate-400'}`} />
          <span className="hidden sm:inline">{is3D ? 'منظور 3D' : 'مسطح 2D'}</span>
        </button>

        {/* Auto-Follow Camera Button */}
        <button
          onClick={() => setIsAutoFollow(!isAutoFollow)}
          className={`p-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-1.5 transition-all backdrop-blur-md cursor-pointer ${
            isAutoFollow
              ? 'bg-emerald-600 text-white border-emerald-400 shadow-emerald-500/25 ring-2 ring-emerald-400'
              : 'bg-slate-900/90 hover:bg-slate-800 text-slate-300 border-slate-700'
          }`}
          title="متابعة كاميرا الخريطة لحركة السيارة التلقائية"
        >
          <Navigation className={`w-4 h-4 ${isAutoFollow ? 'text-emerald-100 animate-pulse' : 'text-slate-400'}`} />
          <span className="hidden sm:inline">{isAutoFollow ? 'تثبيت الكاميرا' : 'تثبيت'}</span>
        </button>

        {/* Re-center Car */}
        <button
          onClick={handleCenterOnCar}
          className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-xl shadow-lg backdrop-blur-md text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          title="التركيز على مكان السيارة الحالي"
        >
          <Crosshair className="w-4 h-4 text-emerald-400" />
          <span className="hidden sm:inline">موقعي</span>
        </button>

        {/* Fit Bounds (All Route) */}
        <button
          onClick={handleFitAll}
          className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-xl shadow-lg backdrop-blur-md text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          title="عرض كامل المسار والمحطات"
        >
          <Eye className="w-4 h-4 text-amber-400" />
          <span className="hidden sm:inline">المسار</span>
        </button>
      </div>

      {/* Floating Status Badge */}
      <div className="absolute top-3 left-3 z-10 bg-slate-900/85 text-white backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-700 shadow-lg text-[11px] font-bold flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
        <span>Mapbox GL 3D</span>
        <span className="text-slate-500">•</span>
        <span className="text-cyan-300 font-mono">60 FPS</span>
        {onOpenSettings && (
          <>
            <span className="text-slate-500">•</span>
            <button
              onClick={onOpenSettings}
              className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              title="إعدادات توكن Mapbox"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
