import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

// Fix Leaflet marker icons
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

function createRepIcon(name, isOnTrip) {
  const color = isOnTrip ? '#10b981' : '#3b82f6';
  return L.divIcon({
    className: 'custom-rep-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: white; border: 1px solid #cbd5e1; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: bold; color: #1e293b; box-shadow: 0 2px 5px rgba(0,0,0,0.2); white-space: nowrap; margin-bottom: 3px;">
          🚗 ${name}
        </div>
        <div style="width: 24px; height: 24px; background: ${color}; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(0,0,0,0.3); display: flex; items-center; justify-content: center;">
          <div style="width: 8px; height: 8px; background: white; border-radius: 50%;"></div>
        </div>
      </div>
    `,
    iconSize: [30, 42],
    iconAnchor: [15, 42]
  });
}

function createCustomerIcon(businessName) {
  return L.divIcon({
    className: 'custom-customer-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: #0f172a; color: white; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; box-shadow: 0 2px 4px rgba(0,0,0,0.25); white-space: nowrap; margin-bottom: 2px;">
          🏪 ${businessName}
        </div>
        <div style="width: 18px; height: 18px; background: #f59e0b; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 6px rgba(0,0,0,0.25);"></div>
      </div>
    `,
    iconSize: [24, 34],
    iconAnchor: [12, 34]
  });
}

function createSaleIcon(amount) {
  return L.divIcon({
    className: 'custom-sale-marker',
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
        <div style="background: #059669; color: white; padding: 2px 6px; border-radius: 9999px; font-size: 10px; font-weight: bold; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
          💰 ${amount} ج.م
        </div>
      </div>
    `,
    iconSize: [20, 20],
    iconAnchor: [10, 20]
  });
}

export default function LeafletMap({
  center = [30.0444, 31.2357], // Default Cairo
  zoom = 12,
  reps = [],
  customers = [],
  trail = [],
  salesPoints = [],
  pickerMode = false,
  pickerLocation = null,
  onLocationPick = null,
  className = "h-[550px] w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner relative z-0"
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const trailLayerRef = useRef(null);
  const pickerMarkerRef = useRef(null);

  // Initialize Map Once
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      zoomControl: true,
      attributionControl: false
    }).setView(center, zoom);

    // Reliable fast standard OpenStreetMap tiles
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    trailLayerRef.current = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;

    // Fix grey / partial rendering issue: Invalidate map size after mounting and after layout settles
    setTimeout(() => {
      map.invalidateSize();
    }, 250);

    setTimeout(() => {
      map.invalidateSize();
    }, 800);

    // ResizeObserver ensures map always adapts if window or panel resizes
    let resizeObserver = null;
    if (window.ResizeObserver && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Handle Location Picker Mode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    function handleMapClick(e) {
      if (!pickerMode || !onLocationPick) return;
      const { lat, lng } = e.latlng;
      onLocationPick(lat, lng);
    }

    map.on('click', handleMapClick);

    return () => {
      map.off('click', handleMapClick);
    };
  }, [pickerMode, onLocationPick]);

  // Update Picker Marker
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (pickerMode && pickerLocation && pickerLocation.lat && pickerLocation.lng) {
      if (!pickerMarkerRef.current) {
        pickerMarkerRef.current = L.marker([pickerLocation.lat, pickerLocation.lng], {
          draggable: true
        }).addTo(map);

        pickerMarkerRef.current.on('dragend', (e) => {
          const { lat, lng } = e.target.getLatLng();
          if (onLocationPick) onLocationPick(lat, lng);
        });
      } else {
        pickerMarkerRef.current.setLatLng([pickerLocation.lat, pickerLocation.lng]);
      }
      map.panTo([pickerLocation.lat, pickerLocation.lng]);
    } else if (pickerMarkerRef.current) {
      pickerMarkerRef.current.remove();
      pickerMarkerRef.current = null;
    }
  }, [pickerMode, pickerLocation, onLocationPick]);

  // Update Reps, Customers, and Trail
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    const trailLayer = trailLayerRef.current;

    if (!map || !markersLayer || !trailLayer) return;

    markersLayer.clearLayers();
    trailLayer.clearLayers();

    const bounds = [];

    // 1. Draw Customers
    customers.forEach((c) => {
      if (c.latitude && c.longitude) {
        const marker = L.marker([c.latitude, c.longitude], {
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
        bounds.push([c.latitude, c.longitude]);
      }
    });

    // 2. Draw Reps
    reps.forEach((rep) => {
      if (rep.current_lat && rep.current_lng) {
        const marker = L.marker([rep.current_lat, rep.current_lng], {
          icon: createRepIcon(rep.name, rep.is_on_trip)
        }).bindPopup(`
          <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 13px;">
            <b style="color: #2563eb; font-size: 14px;">🚗 ${rep.name}</b><br/>
            <span>الهاتف: ${rep.phone || 'لا يوجد'}</span><br/>
            <span>الحالة: <b style="color: ${rep.is_on_trip ? '#10b981' : '#64748b'}">${rep.is_on_trip ? 'في رحلة عمل نشطة' : 'متوقف بالمقر'}</b></span><br/>
            <span>آخر نشاط: ${rep.last_active ? new Date(rep.last_active).toLocaleTimeString('ar-EG') : 'غير متوفر'}</span>
          </div>
        `);
        markersLayer.addLayer(marker);
        bounds.push([rep.current_lat, rep.current_lng]);
      }
    });

    // 3. Draw Trail (Breadcrumb Path)
    if (trail && trail.length > 1) {
      const latlngs = trail.map((point) => [point.latitude, point.longitude]);
      const polyline = L.polyline(latlngs, {
        color: '#2563eb',
        weight: 5,
        opacity: 0.85,
        lineJoin: 'round',
        dashArray: '1, 6'
      });
      trailLayer.addLayer(polyline);

      latlngs.forEach((coord) => bounds.push(coord));
    }

    // 4. Draw Sales Points (Invoices)
    salesPoints.forEach((sp) => {
      if (sp.latitude && sp.longitude) {
        const saleMarker = L.marker([sp.latitude, sp.longitude], {
          icon: createSaleIcon(sp.total_amount)
        }).bindPopup(`
          <div style="direction: rtl; text-align: right; font-family: Cairo, sans-serif; font-size: 12px;">
            <b>💰 عملية بيع ناجحة</b><br/>
            <span>العميل: ${sp.business_name || sp.customer_name}</span><br/>
            <span>المبلغ: ${sp.total_amount} ج.م</span><br/>
            <span>الفاتورة: ${sp.invoice_number}</span>
          </div>
        `);
        markersLayer.addLayer(saleMarker);
      }
    });

    // Invalidate size once after markers added to ensure full paint
    map.invalidateSize();

    if (bounds.length > 0 && !pickerMode) {
      try {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      } catch (e) {}
    }
  }, [reps, customers, trail, salesPoints, pickerMode]);

  return (
    <div className={className}>
      <div ref={mapContainerRef} className="w-full h-full min-h-[300px]" style={{ zIndex: 1 }} />
    </div>
  );
}
