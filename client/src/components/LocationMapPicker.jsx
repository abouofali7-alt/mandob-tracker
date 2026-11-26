import React, { useState, useEffect, useRef, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { 
  Search, MapPin, Navigation, Crosshair, X, Loader2, 
  Check, Sparkles, LocateFixed, Store, Building2, Map as MapIcon 
} from 'lucide-react';
import { useMapboxToken, getGeocodingUrl, getMapboxTokenSync } from '../services/mapboxConfig';
import { geocodeEgyptianAddress, reverseGeocodeCoordinates } from '../services/egyptianLocations';

/**
 * Reusable Interactive Map Picker with Multi-Tier Place Search & GPS Location Pinning:
 * 1. Registered Customers & Branches (Instant 100% precision)
 * 2. Curated Egyptian Localities (6th of October, Sheikh Zayed, Tagamoa, Faisal, Haram, etc.)
 * 3. Commercial POIs & Shops (Pharmacies, Malls, Supermarkets via Nominatim & Google)
 * 4. Mapbox Geocoding v6 Forward with Egypt restriction, proximity bias, and autocomplete
 * 5. Automatic Reverse Geocoding when moving or dragging the pin anywhere on the map
 */
export default function LocationMapPicker({
  latitude,
  longitude,
  onChange,
  height = 'h-64',
  placeholder = 'ابحث باسم المحل، الصيدلية، الفرع، أو المنطقة (مثال: صيدلية العزبي، مول العرب، فيصل، 6 اكتوبر)...'
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const mapboxToken = useMapboxToken();

  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);

  const reverseGeocodeTimerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const currentLat = Number(latitude) || 30.0444; // Default Cairo
  const currentLng = Number(longitude) || 31.2357;

  // Handle pin moved: immediate coordinates update + debounced reverse geocoding
  const handlePinMoved = useCallback((lat, lng) => {
    // 1. Immediately emit coordinates to parent component
    if (onChangeRef.current) {
      onChangeRef.current({ latitude: lat, longitude: lng });
    }

    // 2. Debounce and reverse-geocode to fetch detailed Egyptian address
    if (reverseGeocodeTimerRef.current) {
      clearTimeout(reverseGeocodeTimerRef.current);
    }

    setIsReverseGeocoding(true);
    reverseGeocodeTimerRef.current = setTimeout(async () => {
      try {
        const res = await reverseGeocodeCoordinates(lat, lng);
        if (res && res.address) {
          setSelectedPlace({
            name: res.placeName || res.address,
            fullName: res.address,
            lat,
            lng
          });
          setPlaceQuery(res.address);
          if (onChangeRef.current) {
            onChangeRef.current({
              latitude: lat,
              longitude: lng,
              address: res.address,
              placeName: res.placeName,
              city: res.city,
              governorate: res.governorate
            });
          }
        }
      } catch (err) {
        console.warn('Reverse geocode error:', err);
      } finally {
        setIsReverseGeocoding(false);
      }
    }, 250);
  }, []);

  // Update Mapbox token globally when it changes (without rebuilding the map)
  useEffect(() => {
    if (mapboxToken && mapboxToken.startsWith('pk.')) {
      mapboxgl.accessToken = mapboxToken;
    }
  }, [mapboxToken]);

  // Initialize Mapbox map (only once on mount, independent of token changes)
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const timer = setTimeout(() => {
      if (!mapContainerRef.current) return;

      const tokenToUse = (mapboxToken && mapboxToken.trim().startsWith('pk.'))
        ? mapboxToken.trim()
        : getMapboxTokenSync();

      if (!tokenToUse || !tokenToUse.startsWith('pk.')) {
        console.warn('LocationMapPicker: Waiting for valid Mapbox token...');
        return;
      }

      mapboxgl.accessToken = tokenToUse;

      try {
        const map = new mapboxgl.Map({
          container: mapContainerRef.current,
          style: 'mapbox://styles/mapbox/streets-v12',
          center: [currentLng, currentLat],
          zoom: latitude && longitude ? 15 : 12
        });

        map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-left');

        const marker = new mapboxgl.Marker({
          draggable: true,
          color: '#2563eb'
        })
          .setLngLat([currentLng, currentLat])
          .addTo(map);

        marker.on('dragend', () => {
          const pos = marker.getLngLat();
          const lat = Number(pos.lat.toFixed(6));
          const lng = Number(pos.lng.toFixed(6));
          handlePinMoved(lat, lng);
        });

        map.on('click', (e) => {
          const lat = Number(e.lngLat.lat.toFixed(6));
          const lng = Number(e.lngLat.lng.toFixed(6));
          marker.setLngLat([lng, lat]);
          handlePinMoved(lat, lng);
        });

        mapRef.current = map;
        markerRef.current = marker;
      } catch (err) {
        console.error('Error initializing Mapbox map in LocationMapPicker:', err);
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Run only once on mount - token is handled by the effect above

  // Sync external coordinates changes to marker & map
  useEffect(() => {
    if (latitude && longitude && markerRef.current && mapRef.current) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      const currentMarkerPos = markerRef.current.getLngLat();
      if (
        Math.abs(currentMarkerPos.lat - lat) > 0.0001 ||
        Math.abs(currentMarkerPos.lng - lng) > 0.0001
      ) {
        markerRef.current.setLngLat([lng, lat]);
        mapRef.current.flyTo({ center: [lng, lat], zoom: 15 });
      }
    }
  }, [latitude, longitude]);

  // Execute Search with Proximity to current map center
  const executeSearch = useCallback(async (queryText, customCenter = null) => {
    const q = queryText.trim();
    if (!q || q.length < 2) {
      setPlaceResults([]);
      return;
    }

    setIsSearching(true);
    try {
      let centerLng = customCenter ? customCenter.lng : null;
      let centerLat = customCenter ? customCenter.lat : null;

      if (!customCenter && mapRef.current) {
        const center = mapRef.current.getCenter();
        centerLng = center.lng;
        centerLat = center.lat;
      }

      const results = await geocodeEgyptianAddress(q, 8, centerLng, centerLat);
      setPlaceResults(results);
    } catch (err) {
      console.warn('Smart geocoding error:', err);
    } finally {
      setIsSearching(false);
    }
  }, []);

  // Debounced search on user typing (350ms)
  useEffect(() => {
    if (!placeQuery.trim() || placeQuery.trim().length < 2) {
      setPlaceResults([]);
      return;
    }

    const timer = setTimeout(() => {
      executeSearch(placeQuery);
    }, 350);

    return () => clearTimeout(timer);
  }, [placeQuery, executeSearch]);

  const handleSelectPlace = (place) => {
    const lat = Number(place.lat.toFixed(6));
    const lng = Number(place.lng.toFixed(6));

    if (mapRef.current && markerRef.current) {
      mapRef.current.flyTo({ center: [lng, lat], zoom: 16 });
      markerRef.current.setLngLat([lng, lat]);
    }

    setSelectedPlace(place);
    setPlaceQuery(place.name || place.fullName);
    setPlaceResults([]);

    if (onChange) {
      onChange({
        latitude: lat,
        longitude: lng,
        address: place.fullName,
        placeName: place.name
      });
    }
  };

  // Re-search prioritizing the current visible map area
  const handleSearchCurrentArea = () => {
    if (!mapRef.current) return;
    const center = mapRef.current.getCenter();
    if (placeQuery && placeQuery.trim().length >= 2) {
      executeSearch(placeQuery, center);
    }
  };

  // Get Current Device GPS Location
  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert('خدمة تحديد الموقع الجغرافي غير مدعومة في هذا المتصفح');
      return;
    }

    setIsLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocatingUser(false);
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));

        if (mapRef.current && markerRef.current) {
          mapRef.current.flyTo({ center: [lng, lat], zoom: 16 });
          markerRef.current.setLngLat([lng, lat]);
        }

        handlePinMoved(lat, lng);
      },
      (err) => {
        setIsLocatingUser(false);
        alert('تعذر الحصول على موقعك الحالي. يرجى التأكد من تفعيل خدمة GPS وإعطاء الإذن للمتصفح.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-2 text-right" dir="rtl">
      {/* Search Input Box */}
      <div className="relative">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 pointer-events-none" />
          <input
            type="text"
            value={placeQuery}
            onChange={(e) => setPlaceQuery(e.target.value)}
            placeholder={placeholder}
            className="w-full pr-9 pl-24 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-all shadow-xs"
          />

          <div className="absolute left-2 flex items-center gap-1">
            {isSearching && (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
            )}
            {!isSearching && placeQuery && (
              <button
                type="button"
                onClick={() => { setPlaceQuery(''); setPlaceResults([]); setSelectedPlace(null); }}
                className="text-slate-400 hover:text-slate-600 p-1"
                title="مسح البحث"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleSearchCurrentArea}
              className="px-2 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 text-[10px] font-bold rounded-lg border border-slate-200 transition-colors flex items-center gap-1 cursor-pointer"
              title="ترجيح الأماكن الأقرب لمركز الخريطة الحالي"
            >
              <LocateFixed className="w-3 h-3 text-blue-600" />
              <span>هنا</span>
            </button>
          </div>
        </div>

        {/* Reverse Geocoding in Progress Indicator */}
        {isReverseGeocoding && (
          <div className="mt-1.5 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800 font-bold flex items-center gap-2 animate-pulse">
            <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
            <span>جاري قراءة وتحديد العنوان التفصيلي لمكان الدبوس...</span>
          </div>
        )}

        {/* Selected Place Confirmation Pill */}
        {selectedPlace && !isReverseGeocoding && (
          <div className="mt-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-bold flex items-center justify-between animate-in fade-in duration-150">
            <span className="flex items-center gap-1.5 truncate">
              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">الموقع المختار: {selectedPlace.fullName || selectedPlace.name}</span>
            </span>
            <button
              type="button"
              onClick={() => { setSelectedPlace(null); setPlaceQuery(''); }}
              className="text-slate-400 hover:text-rose-600 text-[10px] underline ml-2 shrink-0 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        )}

        {/* Autocomplete Results Dropdown with Categorized Badges */}
        {placeResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden divide-y divide-slate-100 max-h-60 overflow-y-auto animate-in fade-in duration-150">
            {placeResults.map((place) => {
              let badgeColor = 'bg-slate-100 text-slate-700';
              let badgeLabel = 'شارع / عنوان';
              let Icon = MapPin;

              if (place.isInternal) {
                badgeColor = 'bg-blue-100 text-blue-800 font-bold';
                badgeLabel = place.category || 'مسجل بالنظام';
                Icon = Building2;
              } else if (place.isVerifiedLocal) {
                badgeColor = 'bg-emerald-100 text-emerald-800 font-bold';
                badgeLabel = 'مدينة / منطقة رئيسية';
                Icon = MapIcon;
              } else if (place.isPoi || place.isGoogle) {
                badgeColor = 'bg-purple-100 text-purple-800 font-bold';
                badgeLabel = place.category || 'محل / نشاط تجاري';
                Icon = Store;
              }

              return (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => handleSelectPlace(place)}
                  className="w-full p-2.5 text-right hover:bg-blue-50/80 transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                >
                  <div className="flex items-start gap-2.5 min-w-0 truncate">
                    <div className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center shrink-0 mt-0.5 transition-colors">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="truncate min-w-0">
                      <div className="text-xs font-bold text-slate-800 group-hover:text-blue-700 truncate transition-colors">
                        {place.name}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {place.fullName}
                      </div>
                    </div>
                  </div>

                  <span className={`px-2 py-0.5 rounded-lg text-[10px] shrink-0 ${badgeColor}`}>
                    {badgeLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Map Container & Action Overlay */}
      <div className="relative rounded-2xl overflow-hidden border border-slate-300 shadow-inner">
        <div ref={mapContainerRef} className={`w-full ${height}`} />

        {/* Floating Quick Action Buttons on Map */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5 z-10">
          <button
            type="button"
            onClick={handleGetCurrentLocation}
            disabled={isLocatingUser}
            className="px-2.5 py-1.5 bg-white/95 hover:bg-white text-blue-700 hover:text-blue-800 rounded-xl text-[11px] font-bold shadow-md border border-slate-200 flex items-center gap-1.5 transition-all cursor-pointer backdrop-blur-xs"
            title="تحديد موقعي الحالي عبر الـ GPS"
          >
            {isLocatingUser ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5 text-blue-600" />
            )}
            <span>موقعي الحالي</span>
          </button>
        </div>

        {/* Instruction Banner at bottom */}
        <div className="absolute bottom-2 left-2 right-2 bg-slate-900/80 backdrop-blur-xs text-white px-2.5 py-1.5 rounded-xl text-[10px] font-medium flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {isReverseGeocoding 
                ? 'جاري جلب وتحديث العنوان التفصيلي للموقع المحدد...' 
                : 'انقر على الخريطة أو حرك الدبوس لتحديث الموقع والعنوان تلقائياً'}
            </span>
          </span>
          {latitude && longitude && (
            <span className="font-mono text-emerald-300 font-bold shrink-0 mr-1">
              GPS: {Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
