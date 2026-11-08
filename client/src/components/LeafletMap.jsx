import React, { useState, useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

function createRepIcon(name, speed = 0) {
  return L.divIcon({
    className: 'custom-rep-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: #0f172a; color: white; border: 2px solid #38bdf8; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: bold; box-shadow: 0 4px 10px rgba(0,0,0,0.3); white-space: nowrap; margin-bottom: 2px;">
          🚗 ${name} ${speed > 0 ? `(${Math.round(speed)} كم/س)` : ''}
        </div>
        <div style="position: relative; width: 32px; height: 32px; background: #10b981; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; font-size: 15px;">
          🚗
        </div>
      </div>
    `,
    iconSize: [36, 48],
    iconAnchor: [18, 48]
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
  initialTileStyle = 'google_roadmap', // 'google_roadmap' | 'google_hybrid' | 'cartodb'
  className = "h-[580px] w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner relative z-0"
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [mapStyle, setMapStyle] = useState(initialTileStyle);
  const tileLayerRef = useRef(null);
  
  // Persistent layers
  const markersLayerRef = useRef(null);
  const trailPolylineRef = useRef(null);
  const repMarkersMapRef = useRef(new Map());
  const customerMarkersMapRef = useRef(new Map());
  const salesMarkersMapRef = useRef(new Map());
  const hasInitialCenteredRef = useRef(false);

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

    // Dedicated persistent polyline for the trip path
    trailPolylineRef.current = L.polyline([], {
      color: '#2563eb',
      weight: 5,
      opacity: 0.9,
      lineJoin: 'round'
    }).addTo(map);

    mapInstanceRef.current = map;

    // Trigger size invalidation after layout settles
    setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    }, 300);

    return () => {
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

  // Update Trail Polyline WITHOUT recreating or clearing layers!
  useEffect(() => {
    const polyline = trailPolylineRef.current;
    if (!polyline) return;

    if (trail && trail.length > 0) {
      const latlngs = trail
        .filter((p) => p && p.latitude != null && p.longitude != null && !isNaN(p.latitude) && !isNaN(p.longitude))
        .map((p) => [Number(p.latitude), Number(p.longitude)]);
      polyline.setLatLngs(latlngs);
    } else {
      polyline.setLatLngs([]);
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

  // Update Reps Markers smoothly using setLatLng (NO flickering, NO shaking!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    const existingMap = repMarkersMapRef.current;

    reps.forEach((rep) => {
      if (rep.current_lat && rep.current_lng) {
        let marker = existingMap.get(rep.id);

        if (!marker) {
          marker = L.marker([rep.current_lat, rep.current_lng], {
            icon: createRepIcon(rep.name, rep.speed || 0),
            zIndexOffset: 1000
          }).bindPopup(`
            <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 13px;">
              <b style="color: #2563eb; font-size: 14px;">🚗 ${rep.name}</b><br/>
              <span>الحالة: <b style="color: #10b981">في رحلة عمل نشطة</b></span><br/>
              <span>السرعة: <b>${Math.round(rep.speed || 0)} كم/س</b></span>
            </div>
          `);
          markersLayer.addLayer(marker);
          existingMap.set(rep.id, marker);

          // Frame map on first arrival
          if (!hasInitialCenteredRef.current) {
            const allPoints = [[Number(rep.current_lat), Number(rep.current_lng)]];
            customers.forEach(c => {
              if (c.latitude && c.longitude) allPoints.push([Number(c.latitude), Number(c.longitude)]);
            });
            if (allPoints.length > 1) {
              try {
                map.fitBounds(L.latLngBounds(allPoints), { padding: [50, 50], maxZoom: 15 });
              } catch (e) {
                map.setView([rep.current_lat, rep.current_lng], 15);
              }
            } else {
              map.setView([rep.current_lat, rep.current_lng], 15);
            }
            hasInitialCenteredRef.current = true;
          }
        } else {
          // Smoothly glide marker to new position with NO recreation
          marker.setLatLng([rep.current_lat, rep.current_lng]);
          marker.setIcon(createRepIcon(rep.name, rep.speed || 0));
        }
      }
    });
  }, [reps]);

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
    </div>
  );
}
