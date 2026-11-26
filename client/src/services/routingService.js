// Smart Routing & ETA Engine using Mapbox Directions with OSRM Zero-Key Fallback & Road TSP
import * as turf from '@turf/turf';
import { getMapboxTokenSync } from './mapboxConfig';

/**
 * Resilient timeout signal compatible with all modern & legacy browsers/devices
 * @param {number} ms
 * @returns {AbortSignal}
 */
function createTimeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(new Error('Request timeout')), ms);
  controller.signal.addEventListener('abort', () => clearTimeout(t));
  return controller.signal;
}

/**
 * 1. Safe Coordinate Normalizer:
 * Accurately extracts and validates { lng, lat } from objects, arrays, or GeoJSON coordinates.
 * Prevents 0 being ignored, prevents empty strings becoming 0, prevents null becoming 0,
 * and validates geographical ranges (lat in [-90, 90], lng in [-180, 180]).
 * @param {any} p
 * @returns {{ lng: number, lat: number } | null}
 */
export function toCoord(p) {
  if (!p) return null;
  const rawLng = Array.isArray(p) ? p[0] : (p.lng ?? p.longitude);
  const rawLat = Array.isArray(p) ? p[1] : (p.lat ?? p.latitude);
  if (rawLng == null || rawLat == null) return null;
  if (typeof rawLng === 'string' && rawLng.trim() === '') return null;
  if (typeof rawLat === 'string' && rawLat.trim() === '') return null;
  const [x, y] = [Number(rawLng), Number(rawLat)];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(y) > 90 || Math.abs(x) > 180) return null;
  return { lng: x, lat: y };
}

// Format duration into friendly Arabic string
export function formatEtaDuration(seconds) {
  if (!seconds || isNaN(seconds)) return 'أقل من دقيقة';
  const mins = Math.round(seconds / 60);
  if (mins < 1) return 'أقل من دقيقة';
  if (mins < 60) return `${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} س و ${remMins} د` : `${hours} ساعة`;
}

// Format distance in meters to Arabic km
export function formatDistance(meters) {
  if (!meters || isNaN(meters)) return '0 م';
  if (meters < 1000) return `${Math.round(meters)} متر`;
  const km = (meters / 1000).toFixed(1);
  return `${km} كم`;
}

/**
 * 8. Format clock arrival time with Latin digits and Arabic AM/PM (e.g. 11:25 ص)
 * Consistent with all HUD indicators
 */
export function calculateArrivalTime(durationSeconds) {
  const now = new Date();
  const arrival = new Date(now.getTime() + (durationSeconds || 0) * 1000);
  let hours = arrival.getHours();
  const minutes = arrival.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'م' : 'ص';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
}

/**
 * 7. Build rich Arabic maneuver instructions from OSRM step types and modifiers
 */
function buildManeuverText(step) {
  const maneuver = step.maneuver || {};
  const type = maneuver.type || '';
  const modifier = (maneuver.modifier || '').trim();
  const street = (step.name || '').trim();

  if (type === 'depart') {
    return street ? `انطلق على ${street}` : 'انطلق على خط السير';
  }
  if (type === 'arrive') {
    return 'وصلت إلى الوجهة المستهدفة';
  }
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') {
    const exitText = maneuver.exit ? `المخرج رقم ${maneuver.exit}` : 'المخرج';
    return street ? `ادخل الدوار واسلك ${exitText} نحو ${street}` : `ادخل الدوار واسلك ${exitText}`;
  }
  if (type === 'merge') {
    return street ? `ادمج مع حركة المرور في ${street}` : 'ادمج مع حركة المرور';
  }
  if (type === 'fork') {
    const dir = modifier.includes('left') ? 'يساراً' : modifier.includes('right') ? 'يميناً' : '';
    return street ? `اسلك المفترق ${dir} نحو ${street}`.trim() : `اسلك المفترق ${dir}`.trim();
  }
  if (type === 'on ramp') {
    return street ? `اصعد إلى المنحدر المؤدي إلى ${street}` : 'اصعد إلى المنحدر';
  }
  if (type === 'off ramp') {
    return street ? `اسلك مخرج المنحدر نحو ${street}` : 'اسلك مخرج المنحدر';
  }
  if (type === 'end of road') {
    const dir = modifier.includes('left') ? 'يساراً' : modifier.includes('right') ? 'يميناً' : '';
    return street ? `في نهاية الطريق انعطف ${dir} إلى ${street}`.trim() : `في نهاية الطريق انعطف ${dir}`.trim();
  }
  if (type === 'new name') {
    return street ? `واصل السير على ${street}` : 'واصل السير في نفس الاتجاه';
  }

  const modifierMap = {
    'uturn': 'قم بالدوران للخلف (U-turn)',
    'sharp right': 'انعطف يميناً حاداً',
    'right': 'انعطف يميناً',
    'slight right': 'انحرف قليلاً لليمين',
    'straight': 'واصل السير للأمام مباشرة',
    'slight left': 'انحرف قليلاً لليسار',
    'left': 'انعطف يساراً',
    'sharp left': 'انعطف يساراً حاداً'
  };

  const action = modifierMap[modifier] || (type === 'turn' ? 'انعطف' : 'واصل السير');
  return street ? `${action} إلى ${street}` : action;
}

/**
 * Parses route responses from Mapbox or OSRM uniformly
 */
function parseRouteResponse(route, engine) {
  const coords = route.geometry?.coordinates || [];
  const distanceMeters = route.distance || 0;
  const durationSeconds = route.duration || 0;

  const steps = [];

  if (route.legs && route.legs[0] && route.legs[0].steps) {
    route.legs[0].steps.forEach(st => {
      // If Mapbox provided an instruction, use it. Otherwise, build from OSRM type/modifier
      const instr = st.maneuver?.instruction || buildManeuverText(st);
      if (instr) {
        steps.push({
          instruction: instr,
          distance: formatDistance(st.distance),
          distanceMeters: st.distance || 0
        });
      }
    });
  }

  // Point 7: steps[0] is current step leading to the next maneuver.
  // The upcoming turn maneuver is steps[1] if available, and the distance to it is steps[0].distance.
  let nextManeuver = 'واصل السير على خط السير';
  let nextManeuverDistance = '';
  if (steps.length > 1) {
    nextManeuver = steps[1].instruction;
    nextManeuverDistance = steps[0].distance; // Distance along current road until next maneuver
  } else if (steps.length === 1) {
    nextManeuver = steps[0].instruction;
    nextManeuverDistance = steps[0].distance;
  }

  return {
    engine,
    isEstimate: false,
    coordinates: coords,
    distanceMeters,
    distanceFormatted: formatDistance(distanceMeters),
    durationSeconds,
    etaMinutes: Math.round(durationSeconds / 60),
    etaFormatted: formatEtaDuration(durationSeconds),
    arrivalTime: calculateArrivalTime(durationSeconds),
    nextManeuver,
    nextManeuverDistance,
    steps
  };
}

/**
 * Calculate driving directions between origin and destination following real streets
 * Includes:
 * - toCoord validation
 * - 6s AbortSignal timeout
 * - Mapbox Directions with fallback to OSRM
 * - Last-resort fallback with 1.35x circuity factor and steps: []
 * @param {Object} origin
 * @param {Object} destination
 * @param {String} mapboxToken
 * @returns {Promise<Object>}
 */
export async function calculateDrivingRoute(origin, destination, mapboxToken) {
  const start = toCoord(origin);
  const end = toCoord(destination);

  if (!start || !end) return null;

  // 1. Primary: Mapbox Directions API with Traffic Awareness
  const tokenToUse = (mapboxToken && mapboxToken.trim().startsWith('pk.')) ? mapboxToken.trim() : getMapboxTokenSync();
  const isMapboxTokenValid = tokenToUse && tokenToUse.startsWith('pk.');
  if (isMapboxTokenValid) {
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${start.lng},${start.lat};${end.lng},${end.lat}?geometries=geojson&steps=true&overview=full&language=ar&access_token=${tokenToUse}`;
      // Point 4: Resilient timeout signal (6000ms)
      const res = await fetch(url, { signal: createTimeoutSignal(6000) });
      if (res.ok) {
        const data = await res.json();
        if (data.routes && data.routes.length > 0) {
          return parseRouteResponse(data.routes[0], 'mapbox');
        }
      } else {
        console.warn(`Mapbox Directions HTTP ${res.status}`);
      }
    } catch (e) {
      console.warn('Mapbox directions error or timeout, falling back to OSRM:', e.message);
    }
  }

  // 2. High-Availability Fallback: Open Source Routing Machine (OSRM)
  // Customizable via env / window.__CUSTOM_OSRM_URL__
  const osrmHost = (typeof window !== 'undefined' && window.__CUSTOM_OSRM_URL__) || 'https://router.project-osrm.org';
  try {
    const osrmUrl = `${osrmHost}/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson&steps=true`;
    // Point 4: Resilient timeout signal (6000ms)
    const res = await fetch(osrmUrl, { signal: createTimeoutSignal(6000) });
    if (res.ok) {
      const data = await res.json();
      if (data.routes && data.routes.length > 0) {
        return parseRouteResponse(data.routes[0], 'osrm');
      }
    }
  } catch (e) {
    console.warn('OSRM directions error or timeout, falling back to straight-line estimate:', e.message);
  }

  // 3. Point 9: Last-resort fallback with 1.35x urban circuity factor and consistent shape
  const directLine = turf.lineString([[start.lng, start.lat], [end.lng, end.lat]]);
  const straightDistanceKm = turf.length(directLine, { units: 'kilometers' });
  // Multiply straight distance by ~1.35 to account for urban road winding
  const estimatedRoadDistanceKm = straightDistanceKm * 1.35;
  const meters = estimatedRoadDistanceKm * 1000;
  // Estimate ~30 km/h average city driving speed
  const seconds = (estimatedRoadDistanceKm / 30) * 3600;

  return {
    engine: 'direct-estimate',
    isEstimate: true,
    coordinates: [[start.lng, start.lat], [end.lng, end.lat]],
    distanceMeters: meters,
    distanceFormatted: formatDistance(meters),
    durationSeconds: seconds,
    etaMinutes: Math.round(seconds / 60),
    etaFormatted: formatEtaDuration(seconds),
    arrivalTime: calculateArrivalTime(seconds),
    nextManeuver: 'اتجه مباشرة نحو موقع العميل (مسار تقديري)',
    nextManeuverDistance: '',
    steps: [] // Consistent shape
  };
}

/**
 * 10 & 11. Route Optimization (Smart Sequence):
 * Orders customer stops in the fastest sequence from the rep's current position to minimize total driving time.
 * Tries True Road TSP via OSRM Trip API if stops <= 10, with fallback to pre-computed Nearest Neighbor.
 * Points 1, 2, 3, 10, 11 addressed:
 * - Uses toCoord with string validation & range checks
 * - Validates origin and stops
 * - Correctly maps OSRM Trip inputIdx vs waypoint_index
 * - Uses OSRM leg distance (true road distance)
 * - Returns consistent shape with distanceFromPreviousKm on EVERY stop, including invalid stops appended with null
 * - Single stop returns distanceFromPreviousKm to origin
 * - Points pre-mapped ONCE
 * @param {Object} origin - { lat, lng }
 * @param {Array} stops - Array of customer objects with coordinates
 * @returns {Promise<Array>} Optimized stops in recommended order with cumulative distance
 */
export async function optimizeStopsSequence(origin, stops = []) {
  if (!Array.isArray(stops) || stops.length === 0) return [];

  const start = toCoord(origin);

  // Consistent shape if origin is missing
  if (!start) {
    return stops.map(s => ({ ...s, distanceFromPreviousKm: null }));
  }

  // Partition valid stops and invalid stops
  const validStops = [];
  const invalidStops = [];

  stops.forEach(s => {
    const c = toCoord(s);
    if (c) {
      validStops.push({ stop: s, c, pt: turf.point([c.lng, c.lat]) });
    } else {
      invalidStops.push({ ...s, distanceFromPreviousKm: null });
    }
  });

  if (validStops.length === 0) {
    return invalidStops;
  }

  // Single stop edge-case: Calculate distance to origin for consistency
  if (validStops.length === 1) {
    const singleDist = turf.distance(
      turf.point([start.lng, start.lat]),
      validStops[0].pt,
      { units: 'kilometers' }
    );
    return [
      { ...validStops[0].stop, distanceFromPreviousKm: Number(singleDist.toFixed(2)) },
      ...invalidStops
    ];
  }

  // Point 11: If stops count is small (<= 10), attempt True Road TSP via OSRM Trip API
  if (validStops.length <= 10) {
    try {
      const allCoords = [
        `${start.lng},${start.lat}`,
        ...validStops.map(v => `${v.c.lng},${v.c.lat}`)
      ].join(';');

      const osrmHost = (typeof window !== 'undefined' && window.__CUSTOM_OSRM_URL__) || 'https://router.project-osrm.org';
      const tripUrl = `${osrmHost}/trip/v1/driving/${allCoords}?source=first&destination=any&roundtrip=false&overview=false&steps=false`;
      const res = await fetch(tripUrl, { signal: createTimeoutSignal(4000) });

      if (res.ok) {
        const data = await res.json();
        if (data.waypoints && data.waypoints.length === validStops.length + 1) {
          // OSRM Trip: data.waypoints is in INPUT order.
          // inputIdx 0 is origin, inputIdx >= 1 is validStops[inputIdx - 1].
          // Sort by trip order: (trips_index, waypoint_index)
          const orderedWaypoints = data.waypoints
            .map((w, inputIdx) => ({ ...w, inputIdx }))
            .filter(w => w.inputIdx > 0)
            .sort((a, b) => (a.trips_index - b.trips_index) || (a.waypoint_index - b.waypoint_index));

          const roadSorted = [];
          let prevPt = turf.point([start.lng, start.lat]);

          for (let i = 0; i < orderedWaypoints.length; i++) {
            const wp = orderedWaypoints[i];
            const stopObj = validStops[wp.inputIdx - 1];
            if (!stopObj) continue;

            let distKm = null;
            const legDistMeters = data.trips?.[0]?.legs?.[i]?.distance;
            if (typeof legDistMeters === 'number' && Number.isFinite(legDistMeters)) {
              distKm = Number((legDistMeters / 1000).toFixed(2));
            } else {
              distKm = Number(turf.distance(prevPt, stopObj.pt, { units: 'kilometers' }).toFixed(2));
            }

            roadSorted.push({
              ...stopObj.stop,
              distanceFromPreviousKm: distKm
            });
            prevPt = stopObj.pt;
          }

          if (roadSorted.length === validStops.length) {
            return [...roadSorted, ...invalidStops];
          }
        }
      }
    } catch (e) {
      // Fall through to Nearest Neighbor
    }
  }

  // Fallback / Fast Nearest Neighbor (pre-mapped points, O(N^2) Turf calculation)
  const unvisited = [...validStops];
  const sorted = [];
  let current = turf.point([start.lng, start.lat]);

  while (unvisited.length > 0) {
    let idx = 0;
    let best = Infinity;

    for (let i = 0; i < unvisited.length; i++) {
      const d = turf.distance(current, unvisited[i].pt, { units: 'kilometers' });
      if (d < best) {
        best = d;
        idx = i;
      }
    }

    const [{ stop, pt }] = unvisited.splice(idx, 1);
    sorted.push({
      ...stop,
      distanceFromPreviousKm: Number(best.toFixed(2))
    });
    current = pt;
  }

  return [...sorted, ...invalidStops];
}

