import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api, socket } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { 
  Truck, Package, Navigation, ReceiptText, CheckCircle2, 
  MapPin, Phone, Send, ExternalLink, ShieldCheck, ArrowRight, Play, Zap, Store, QrCode, Camera,
  Wrench, Edit3, DollarSign, Sparkles, Clock, X, Check, AlertCircle, FileText,
  Compass, Maximize2, Minimize2, ChevronDown, ChevronUp, RefreshCw, Navigation2,
  Users, Percent, Star, CheckCircle
} from 'lucide-react';
import { calculateDrivingRoute, optimizeStopsSequence } from '../../services/routingService';
import { getMapboxTokenSync, useMapboxToken } from '../../services/mapboxConfig';
import MapboxProViewer from '../../components/tracking/MapboxProViewer';
import QRScannerModal from '../../components/QRScannerModal';
import DevicePublicHistoryCard from '../../components/DevicePublicHistoryCard';

const getCategoryBadgeInfo = (category) => {
  switch (category) {
    case 'installation':
      return { label: 'تركيب', icon: '🛠️', bg: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
    case 'setup':
      return { label: 'تجهيزات', icon: '📦', bg: 'bg-purple-500/20 text-purple-200 border-purple-400/40' };
    case 'inspection':
      return { label: 'معاينات', icon: '🔍', bg: 'bg-amber-500/20 text-amber-200 border-amber-400/40' };
    case 'maintenance':
    default:
      return { label: 'صيانة', icon: '🔧', bg: 'bg-blue-500/20 text-blue-200 border-blue-400/40' };
  }
};

const MAINTENANCE_STATUS_MAP = {
  en_route: { label: 'في الطريق إلى العميل', color: 'bg-sky-100 text-sky-800 border-sky-200' },
  received: { label: 'تم الاستلام', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  in_progress: { label: 'قيد الفحص والصيانة', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  waiting_parts: { label: 'بانتظار قطع غيار', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  repaired: { label: 'تم الإصلاح بنجاح', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  delivered: { label: 'تم التسليم للعميل', color: 'bg-green-100 text-green-800 border-green-200' },
  unrepairable: { label: 'تعذر الإصلاح', color: 'bg-rose-100 text-rose-800 border-rose-200' }
};

export default function RepHome({ setActiveTab, onSelectCustomerForInvoice }) {
  const { user } = useAuth();
  const [tripData, setTripData] = useState(null);
  const [myTrips, setMyTrips] = useState([]);
  const [selectedTripId, setSelectedTripId] = useState(() => {
    const saved = sessionStorage.getItem('rep_selected_trip_id');
    return saved ? Number(saved) : null;
  });
  const [custody, setCustody] = useState([]);
  const [stockRequests, setStockRequests] = useState([]);
  const [vehicleShortages, setVehicleShortages] = useState([]);
  const [stockStatement, setStockStatement] = useState(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [bulkTransferring, setBulkTransferring] = useState(false);

  useEffect(() => {
    if (!tripData?.id || tripData.status !== 'preparing') return undefined;
    let cancelled = false;
    // Deferred one tick so the fetch does not set state synchronously inside the effect.
    const timer = setTimeout(async () => {
      setStatementLoading(true);
      try {
        const res = await api.getTripStockStatement(tripData.id);
        if (!cancelled && res?.success) setStockStatement(res);
      } catch {
        // keep the previous statement on failure
      } finally {
        if (!cancelled) setStatementLoading(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tripData?.id, tripData?.status]);
  const [shortageNotification, setShortageNotification] = useState(null);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [transferProductId, setTransferProductId] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferSerials, setTransferSerials] = useState([]);
  const [availableMainSerials, setAvailableMainSerials] = useState([]);
  const [loadingMainSerials, setLoadingMainSerials] = useState(false);
  const [serialSearchFilter, setSerialSearchFilter] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const transferFormRef = useRef(null);
  const [markingPrepared, setMarkingPrepared] = useState(false);
  const [confirmingArrivalId, setConfirmingArrivalId] = useState(null);
  const [assignedCustomers, setAssignedCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState('');
  const [startingTrip, setStartingTrip] = useState(false);
  const [pausingTrip, setPausingTrip] = useState(false);
  const [resumingTrip, setResumingTrip] = useState(false);
  const [storeSettings, setStoreSettings] = useState(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [inspectedSerial, setInspectedSerial] = useState(null);

  // In-App Interactive Navigation & Map States
  const [showInAppMap, setShowInAppMap] = useState(true);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [targetStop, setTargetStop] = useState(null);
  const [navRouteData, setNavRouteData] = useState(null);
  const [trailCoords, setTrailCoords] = useState([]);
  const [liveCoords, setLiveCoords] = useState(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const mapboxToken = useMapboxToken();
  const routeRequestIdRef = useRef(0);
  const tripDataRef = useRef(tripData);
  const selectedTripIdRef = useRef(selectedTripId);
  const storeSettingsRef = useRef(storeSettings);
  useEffect(() => {
    tripDataRef.current = tripData;
  }, [tripData]);
  useEffect(() => {
    selectedTripIdRef.current = selectedTripId;
  }, [selectedTripId]);
  useEffect(() => {
    storeSettingsRef.current = storeSettings;
  }, [storeSettings]);

  // Maintenance Edit & Fee Change States
  const [isEditMaintenanceOpen, setIsEditMaintenanceOpen] = useState(false);
  const [mDeviceModel, setMDeviceModel] = useState('');
  const [mSerialNumber, setMSerialNumber] = useState('');
  const [mStatus, setMStatus] = useState('in_progress');
  const [mTechNotes, setMTechNotes] = useState('');
  const [savingMaintenance, setSavingMaintenance] = useState(false);

  const [isRequestFeeOpen, setIsRequestFeeOpen] = useState(false);
  const [requestedFeeInput, setRequestedFeeInput] = useState('');
  const [feeReasonInput, setFeeReasonInput] = useState('');
  const [sendingFeeRequest, setSendingFeeRequest] = useState(false);
  const [feeRequestId, setFeeRequestId] = useState(null);
  const [feeStatus, setFeeStatus] = useState('none'); // 'none' | 'pending' | 'approved' | 'modified' | 'rejected'
  const [feeStatusMsg, setFeeStatusMsg] = useState('');

  // 1. Calculate Route To Customer Stop or HQ
  const calculateRouteToCustomer = useCallback(async (origin, stop) => {
    if (!origin || !stop) return;
    const reqId = ++routeRequestIdRef.current;
    setIsCalculatingRoute(true);
    setTargetStop(stop);

    try {
      const tokenToUse = mapboxToken || getMapboxTokenSync();
      const routeRes = await calculateDrivingRoute(origin, stop, tokenToUse);
      if (reqId === routeRequestIdRef.current && routeRes) {
        setNavRouteData({
          ...routeRes,
          targetCustomerName: stop.business_name || stop.customer_name
        });
      }
    } catch (err) {
      console.error('Error calculating rep driving route:', err);
    } finally {
      if (reqId === routeRequestIdRef.current) {
        setIsCalculatingRoute(false);
      }
    }
  }, [mapboxToken]);

  // 2. Load Trip Trail & Synchronize Map Navigation
  const loadTripTrail = async (tripId, currentPos = null) => {
    try {
      const res = await api.getTripTrail(tripId);
      if (res.success) {
        if (res.store) {
          const s = res.store;
          setStoreSettings({
            lat: parseFloat(s.lat || s.store_lat || 29.942386),
            lng: parseFloat(s.lng || s.store_lng || 30.917492),
            name: s.name || s.store_name || 'المقر الرئيسي / المخزن العام',
            address: s.address || s.store_address || 'المقر الرئيسي',
            phone: s.phone || s.store_phone || ''
          });
        }
        // Blue trail line disabled per user request
        setTrailCoords([]);

        const stops = res.stops || [];
        if (stops.length > 0) {
          setAssignedCustomers(prev => {
            const prevMap = new Map((prev || []).map(p => [p.customer_id || p.id, p]));
            return stops.map(s => {
              const old = prevMap.get(s.customer_id || s.id);
              return old ? { ...old, ...s } : s;
            });
          });
        }

        const effectiveStore = res.store || storeSettings;
        const origin = currentPos || (liveCoords ? { lat: liveCoords.lat, lng: liveCoords.lng } : (user?.current_lat ? { lat: Number(user.current_lat), lng: Number(user.current_lng) } : (effectiveStore?.lat ? { lat: Number(effectiveStore.lat), lng: Number(effectiveStore.lng) } : null)));

        // Auto target first pending stop
        const stopsList = stops.length > 0 ? stops : assignedCustomers;
        const pending = stopsList.find(c => c.delivery_status !== 'delivered');
        if (pending) {
          setTargetStop(pending);
          if (origin) {
            calculateRouteToCustomer(origin, pending);
          }
        } else if (stopsList.length > 0 && effectiveStore?.lat && effectiveStore?.lng && origin) {
          const hqStop = {
            id: 'store-hq-return',
            business_name: effectiveStore.name || 'المقر الرئيسي للمتجر',
            customer_name: effectiveStore.address || 'المقر الرئيسي (تسوية العهدة)',
            latitude: Number(effectiveStore.lat),
            longitude: Number(effectiveStore.lng),
            phone: effectiveStore.phone || '',
            isHqReturn: true
          };
          setTargetStop(hqStop);
          calculateRouteToCustomer(origin, hqStop);
        }
      }
    } catch (e) {
      console.warn('Error loading rep trip trail:', e);
    }
  };

  const handleNavigateToCustomer = (stop) => {
    setShowInAppMap(true);
    setTargetStop(stop);
    const origin = liveCoords || (user?.current_lat ? { lat: Number(user.current_lat), lng: Number(user.current_lng) } : (storeSettings?.lat ? { lat: Number(storeSettings.lat), lng: Number(storeSettings.lng) } : null));
    if (origin) {
      calculateRouteToCustomer(origin, stop);
    }
    const mapElem = document.getElementById('in-app-rep-map');
    if (mapElem) {
      mapElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleRouteToHq = () => {
    if (!storeSettings || !storeSettings.lat || !storeSettings.lng) {
      alert('لم يتم تحديد موقع المقر الرئيسي بالمتجر بعد');
      return;
    }
    const hqStop = {
      id: 'store-hq-return',
      business_name: storeSettings.name || 'المقر الرئيسي للمتجر',
      customer_name: storeSettings.address || 'المقر الرئيسي (تسوية العهدة)',
      latitude: Number(storeSettings.lat),
      longitude: Number(storeSettings.lng),
      phone: storeSettings.phone || '',
      isHqReturn: true
    };
    handleNavigateToCustomer(hqStop);
  };

  const handleRerouteNeeded = useCallback((currentCoords) => {
    if (!targetStop) return;
    calculateRouteToCustomer(currentCoords, targetStop);
  }, [targetStop, calculateRouteToCustomer]);

  const loadMyTrip = async (tripIdOverride = undefined) => {
    const targetTripId = tripIdOverride !== undefined ? tripIdOverride : selectedTripIdRef.current;
    try {
      const res = await api.getMyActiveTrip(targetTripId || null);
      if (res.success) {
        setMyTrips(res.my_trips || []);
        setTripData(res.trip);
        setCustody(res.custody || []);
        setStockRequests(res.stock_requests || []);
        setVehicleShortages(res.vehicle_shortages || []);
        setAssignedCustomers(res.assigned_customers || []);
        if (res.trip?.status === 'preparing' || res.trip?.status === 'ready_to_confirm') {
          api.getCatalogProducts().then(cRes => {
            if (cRes?.success && Array.isArray(cRes.products)) {
              setCatalogProducts(cRes.products);
            }
          }).catch(() => {});
        }
        if (res.trip?.id) {
          setSelectedTripId(res.trip.id);
          selectedTripIdRef.current = res.trip.id;
          sessionStorage.setItem('rep_selected_trip_id', String(res.trip.id));
          loadTripTrail(res.trip.id);
        } else {
          setSelectedTripId(null);
          selectedTripIdRef.current = null;
          sessionStorage.removeItem('rep_selected_trip_id');
          setTargetStop(null);
          setNavRouteData(null);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectWorkOrder = async (newTripId) => {
    const numId = Number(newTripId);
    if (!numId || numId === Number(tripData?.id)) return;
    setSelectedTripId(numId);
    selectedTripIdRef.current = numId;
    sessionStorage.setItem('rep_selected_trip_id', String(numId));
    setTargetStop(null);
    setNavRouteData(null);
    await loadMyTrip(numId);
  };

  const selectedTransferProduct = catalogProducts.find(p => Number(p.id) === Number(transferProductId)) || null;

  useEffect(() => {
    setTransferSerials([]);
    setSerialSearchFilter('');
    if (!transferProductId || !selectedTransferProduct?.has_serial) {
      setAvailableMainSerials([]);
      return;
    }
    let cancelled = false;
    setLoadingMainSerials(true);
    api.getInStockSerials(transferProductId, 'main')
      .then(res => {
        if (cancelled) return;
        if (res?.success && Array.isArray(res.serials)) {
          setAvailableMainSerials(res.serials.map(s => s.serial_number));
        } else {
          setAvailableMainSerials(selectedTransferProduct.available_serials || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAvailableMainSerials(selectedTransferProduct.available_serials || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMainSerials(false);
      });
    return () => { cancelled = true; };
  }, [transferProductId]);

  const handleToggleTransferSerial = (sn) => {
    const maxQty = Math.max(1, Number(transferQty) || 1);
    setTransferSerials(prev => {
      if (prev.includes(sn)) return prev.filter(s => s !== sn);
      if (prev.length >= maxQty) {
        alert(`تم اختيار الحد الأقصى (${maxQty}) مطابق للكمية المطلوبة للتحويل.`);
        return prev;
      }
      return [...prev, sn];
    });
  };

  const handleQuickSelectShortage = (shortage) => {
    setTransferProductId(String(shortage.product_id));
    setTransferQty(String(shortage.shortage_qty || 1));
    setTransferNotes(`تحويل بضاعة ناقصة لأمر الشغل #أمر-${tripData?.id || ''} (${shortage.product_name})`);
    if (transferFormRef.current) {
      transferFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmitVehicleTransfer = async (e) => {
    e.preventDefault();
    if (!tripData?.id || !tripData?.vehicle_id || !transferProductId || Number(transferQty) <= 0) {
      alert('يرجى اختيار الصنف والكمية المطلوبة لتحويلها للعربية');
      return;
    }
    const reqQtyNum = Number(transferQty);
    if (selectedTransferProduct?.has_serial && transferSerials.length !== reqQtyNum) {
      alert(`الصنف (${selectedTransferProduct.name}) مفعل به تتبع السيريال — يرجى تحديد ${reqQtyNum} سيريال من المخزن الرئيسي للتحويل (المحدد حالياً: ${transferSerials.length}).`);
      return;
    }
    setSubmittingTransfer(true);
    try {
      const res = await api.requestStock({
        product_id: Number(transferProductId),
        from_warehouse: 'main',
        to_warehouse: 'side',
        to_side_warehouse_id: Number(tripData.vehicle_id),
        trip_id: Number(tripData.id),
        quantity: reqQtyNum,
        serial_numbers: selectedTransferProduct?.has_serial ? transferSerials : undefined,
        notes: transferNotes.trim() || `تجهيز قطع لأمر شغل #أمر-${tripData.id}`
      });
      if (res.success) {
        setActionMsg('📤 تم إرسال طلب تحويل القطع والسريالات من المخزن الرئيسي للعربية إلى المدير وأمين المخازن');
        setTransferProductId('');
        setTransferQty('1');
        setTransferNotes('');
        setTransferSerials([]);
        setAvailableMainSerials([]);
        loadMyTrip(tripData.id);
        setTimeout(() => setActionMsg(''), 5000);
      }
    } catch (err) {
      alert(err.message || 'فشل في إرسال طلب تحويل المخزون للعربية');
    } finally {
      setSubmittingTransfer(false);
    }
  };

  const loadStockStatement = async () => {
    if (!tripData?.id) return;
    setStatementLoading(true);
    try {
      const res = await api.getTripStockStatement(tripData.id);
      if (res?.success) setStockStatement(res);
    } catch {
      // the panel keeps the existing shortage list when the statement cannot be loaded
    } finally {
      setStatementLoading(false);
    }
  };

  const requestAllShortages = async () => {
    if (!tripData?.id) return;
    setBulkTransferring(true);
    try {
      const res = await api.requestTransferFromStatement(tripData.id);
      if (res?.success) {
        alert(res.message || 'تم إرسال طلبات التحويل');
        await loadStockStatement();
      }
    } catch (err) {
      alert(err.message || 'تعذر إنشاء طلبات التحويل');
    } finally {
      setBulkTransferring(false);
    }
  };

  const handleMarkPrepared = async () => {
    if (!tripData?.id) return;
    setMarkingPrepared(true);
    try {
      const res = await api.markTripPrepared(tripData.id);
      if (res.success) {
        setActionMsg(res.message);
        loadMyTrip(tripData.id);
        setTimeout(() => setActionMsg(''), 5000);
      }
    } catch (err) {
      alert(err.message || 'تعذر تحديث حالة التجهيز');
    } finally {
      setMarkingPrepared(false);
    }
  };

  const handleConfirmArrival = async (cust) => {
    if (!tripData?.id || !cust?.customer_id) return;
    setConfirmingArrivalId(cust.customer_id);
    let lat = null;
    let lng = null;
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch (_) {}
    }
    try {
      const res = await api.arriveAtCustomer(tripData.id, {
        customer_id: cust.customer_id,
        lat,
        lng
      });
      if (res.success) {
        setActionMsg(`📍 ${res.message}`);
        await loadMyTrip(tripData.id);
        setTimeout(() => setActionMsg(''), 5000);
      }
    } catch (err) {
      alert(err.message || 'تعذر تأكيد الوصول لمقر العميل');
    } finally {
      setConfirmingArrivalId(null);
    }
  };

  const loadStoreSettings = async () => {
    try {
      const res = await api.getStoreSettings();
      if (res && res.success && (res.store || res.settings)) {
        const raw = res.store || res.settings;
        setStoreSettings({
          lat: parseFloat(raw.lat || raw.store_lat || 29.942386),
          lng: parseFloat(raw.lng || raw.store_lng || 30.917492),
          name: raw.name || raw.store_name || 'المقر الرئيسي / المخزن العام',
          address: raw.address || raw.store_address || 'المقر الرئيسي',
          phone: raw.phone || raw.store_phone || ''
        });
      }
    } catch (e) {
      console.error('Failed to load store settings:', e);
    }
  };

  const handleStartTrip = async () => {
    if (!tripData) return;
    setStartingTrip(true);
    let startCoords = null;
    try {
      // Get current GPS coords if available
      if (navigator.geolocation) {
        try {
          const pos = await new Promise((resolve) => {
            navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 3500, enableHighAccuracy: true });
          });
          if (pos && pos.coords) {
            startCoords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
          }
        } catch (e) {}
      }

      const res = await api.startTrip(tripData.id, startCoords);
      if (res.success) {
        setActionMsg('🚀 تم بدء أمر الشغل بنجاح! تم تفعيل إصدار الفواتير والملاحة.');
        setShowInAppMap(true);
        await loadMyTrip(tripData.id);
        if (tripData?.id) {
          await loadTripTrail(tripData.id, startCoords ? { lat: startCoords.latitude, lng: startCoords.longitude } : null);
        }
      }
    } catch (err) {
      if (err.data?.has_active_trip) {
        const proceed = window.confirm(`${err.data.message}\n\nهل تريد تعليق أمر الشغل المفتوح (#${err.data.active_trip_id}) مؤقتاً وبدء هذا الأمر الآن؟`);
        if (proceed) {
          try {
            const retryRes = await api.startTrip(tripData.id, { ...(startCoords || {}), pause_active: true });
            if (retryRes.success) {
              setActionMsg(`⏸️ تم تعليق الأمر #${err.data.active_trip_id} مؤقتاً وبدء أمر الشغل #${tripData.id} بنجاح!`);
              setShowInAppMap(true);
              await loadMyTrip(tripData.id);
            }
          } catch (retryErr) {
            alert(retryErr.message || 'فشل في بدء أمر الشغل');
          }
        }
      } else {
        alert(err.message || 'فشل في بدء الرحلة');
      }
    } finally {
      setStartingTrip(false);
    }
  };

  const handlePauseTrip = async () => {
    if (!tripData) return;
    const reason = window.prompt('سبب تعليق أمر الشغل مؤقتاً حتى الإتمام (اختياري):', 'تعليق مؤقت لحين استكمال التنفيذ');
    if (reason === null) return;
    setPausingTrip(true);
    try {
      const res = await api.pauseTrip(tripData.id, { reason });
      if (res.success) {
        setActionMsg(`⏸️ تم تعليق أمر الشغل #${tripData.id} مؤقتاً. يمكنك الآن فتح أمر شغل آخر أو استئنافه لاحقاً حتى الإتمام!`);
        await loadMyTrip(tripData.id);
      }
    } catch (err) {
      alert(err.message || 'فشل في تعليق أمر الشغل');
    } finally {
      setPausingTrip(false);
    }
  };

  const handleResumeTrip = async () => {
    if (!tripData) return;
    setResumingTrip(true);
    try {
      const res = await api.resumeTrip(tripData.id, {});
      if (res.success) {
        setActionMsg(`▶️ تم استئناف العمل على أمر الشغل #${tripData.id} بنجاح!`);
        setShowInAppMap(true);
        await loadMyTrip(tripData.id);
      }
    } catch (err) {
      if (err.data?.has_active_trip) {
        const proceed = window.confirm(`${err.data.message}\n\nهل تريد تعليق الأمر المفتوح حالياً (#${err.data.active_trip_id}) مؤقتاً واستئناف هذا الأمر الآن؟`);
        if (proceed) {
          try {
            const retryRes = await api.resumeTrip(tripData.id, { pause_active: true });
            if (retryRes.success) {
              setActionMsg(`▶️ تم تعليق الأمر #${err.data.active_trip_id} واستئناف الأمر #${tripData.id} بنجاح!`);
              setShowInAppMap(true);
              await loadMyTrip(tripData.id);
            }
          } catch (retryErr) {
            alert(retryErr.message || 'فشل في استئناف أمر الشغل');
          }
        }
      } else {
        alert(err.message || 'فشل في استئناف أمر الشغل');
      }
    } finally {
      setResumingTrip(false);
    }
  };

  const openEditMaintenance = () => {
    if (!tripData) return;
    setMDeviceModel(tripData.device_model || '');
    setMSerialNumber(tripData.serial_number || '');
    setMStatus(tripData.maintenance_status || 'in_progress');
    setMTechNotes(tripData.technician_notes || '');
    setIsEditMaintenanceOpen(true);
  };

  const handleSaveMaintenance = async (e) => {
    e.preventDefault();
    if (!tripData) return;
    setSavingMaintenance(true);
    try {
      const res = await api.updateTripMaintenance(tripData.id, {
        device_model: mDeviceModel,
        serial_number: mSerialNumber,
        maintenance_status: mStatus,
        technician_notes: mTechNotes
      });
      if (res.success) {
        setTripData(prev => ({
          ...prev,
          device_model: mDeviceModel,
          serial_number: mSerialNumber,
          maintenance_status: mStatus,
          technician_notes: mTechNotes
        }));
        setIsEditMaintenanceOpen(false);
        setActionMsg('✅ تم حفظ وتحديث تقرير ومواصفات الصيانة بنجاح');
        setTimeout(() => setActionMsg(''), 4000);
      }
    } catch (err) {
      alert(err.message || 'فشل في حفظ بيانات الصيانة');
    } finally {
      setSavingMaintenance(false);
    }
  };

  const handlePrepareTrip = async () => {
    if (!tripData) return;
    if (!window.confirm('هل أنت متأكد من إتمام وتجهيز أمر الشغل وإرساله لمراجعة واعتماد الإدارة؟\nسيتم تحويل حالة الأمر إلى (مجهز) مع إمكانية استمرار التعديل لحين اعتماد المدير.')) return;
    try {
      const res = await api.prepareTrip(tripData.id);
      if (res.success) {
        setActionMsg('✨ تم تحويل أمر الشغل لحالة (مجهز) بنجاح وإرسال إشعار للمدير والزملاء!');
        await loadMyTrip();
      }
    } catch (err) {
      alert(err.message || 'فشل في إتمام وتجهيز أمر الشغل');
    }
  };

  const openRequestFeeModal = () => {
    if (!tripData) return;
    setRequestedFeeInput(String(tripData.service_fee || 0));
    setFeeReasonInput('');
    setIsRequestFeeOpen(true);
  };

  const handleSendFeeRequest = async (e) => {
    e.preventDefault();
    const val = Number(requestedFeeInput);
    if (isNaN(val) || val < 0) {
      alert('يرجى إدخال سعر صيانة صالح');
      return;
    }
    setSendingFeeRequest(true);
    try {
      const res = await api.requestFeeChange(tripData.id, {
        requested_fee: val,
        reason: feeReasonInput
      });
      if (res.success) {
        setFeeRequestId(res.request_id);
        setFeeStatus('pending');
        setFeeStatusMsg(`تم إرسال طلب تعديل السعر إلى (${val} ج.م) للمدير وبانتظار موافقته...`);
        setIsRequestFeeOpen(false);
      }
    } catch (err) {
      alert(err.message || 'فشل في إرسال طلب تعديل السعر');
    } finally {
      setSendingFeeRequest(false);
    }
  };

  useEffect(() => {
    loadMyTrip();
    loadStoreSettings();

    function onTripEvent() { loadMyTrip(); }
    function onMaintenanceEvent(data) {
      if (tripData && Number(data.tripId) === Number(tripData.id)) {
        setTripData(prev => ({ ...prev, ...data.trip }));
      }
    }
    function onFeeResponse(data) {
      if (tripData && Number(data.trip_id) === Number(tripData.id)) {
        if (data.status === 'approved') {
          setFeeStatus('approved');
          setTripData(prev => ({ ...prev, service_fee: data.approved_fee }));
          setActionMsg(`🎉 وافق المدير على سعر الصيانة الجديد (${data.approved_fee} ج.م)!`);
          setTimeout(() => setActionMsg(''), 5000);
        } else if (data.status === 'modified') {
          setFeeStatus('modified');
          setTripData(prev => ({ ...prev, service_fee: data.approved_fee }));
          setActionMsg(`⚡ اعتمد المدير سعر صيانة معدل (${data.approved_fee} ج.م) - ${data.admin_notes || ''}`);
          setTimeout(() => setActionMsg(''), 5000);
        } else if (data.status === 'rejected') {
          setFeeStatus('rejected');
          setActionMsg(`⚠️ رفض المدير تعديل السعر: ${data.admin_notes || 'الإبقاء على السعر المسجل'}`);
          setTimeout(() => setActionMsg(''), 5000);
        }
      }
    }

    function onRepNotification(data) {
      if (!data) return;
      if (data.type === 'vehicle_stock_shortage_transfer') {
        setShortageNotification(data);
      }
      if (data.message) {
        setActionMsg(data.message);
        setTimeout(() => setActionMsg(''), 8000);
      }
      loadMyTrip(data.tripId || undefined);
    }

    socket.on('trip-dispatched', onTripEvent);
    socket.on('trip-preparing', onTripEvent);
    socket.on('trip-preparation-ready', onTripEvent);
    socket.on('trip-execution-confirmed', onTripEvent);
    socket.on('trip-promoted', onTripEvent);
    socket.on('trip-customer-arrived', onTripEvent);
    socket.on('stock-request-updated', onTripEvent);
    socket.on('trip-started', onTripEvent);
    socket.on('trip-paused', onTripEvent);
    socket.on('trip-resumed', onTripEvent);
    socket.on('trip-prepared', onTripEvent);
    socket.on('trip-settled', onTripEvent);
    socket.on('new-invoice', onTripEvent);
    socket.on('trip-maintenance-updated', onMaintenanceEvent);
    socket.on('fee-change-response', onFeeResponse);
    if (user?.id) {
      socket.on(`rep-notification-${user.id}`, onRepNotification);
    }

    return () => {
      socket.off('trip-dispatched', onTripEvent);
      socket.off('trip-preparing', onTripEvent);
      socket.off('trip-preparation-ready', onTripEvent);
      socket.off('trip-execution-confirmed', onTripEvent);
      socket.off('trip-promoted', onTripEvent);
      socket.off('trip-customer-arrived', onTripEvent);
      socket.off('stock-request-updated', onTripEvent);
      socket.off('trip-started', onTripEvent);
      socket.off('trip-paused', onTripEvent);
      socket.off('trip-resumed', onTripEvent);
      socket.off('trip-prepared', onTripEvent);
      socket.off('trip-settled', onTripEvent);
      socket.off('new-invoice', onTripEvent);
      socket.off('trip-maintenance-updated', onMaintenanceEvent);
      socket.off('fee-change-response', onFeeResponse);
      if (user?.id) {
        socket.off(`rep-notification-${user.id}`, onRepNotification);
      }
    };
  }, [tripData?.id, user?.id]);

  // --------------------------------------------------------------------------
  // Real-Time Background GPS Tracking Engine with Accuracy & Stationary Filters
  // --------------------------------------------------------------------------
  const [gpsStatus, setGpsStatus] = useState({ active: false, accuracy: null, lastSent: null, error: null });
  const lastSentCoordsRef = useRef(null);
  const lastSentTimeRef = useRef(0);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsStatus({ active: false, accuracy: null, lastSent: null, error: 'المتصفح لا يدعم تحديد الموقع GPS' });
      return;
    }

    if (!tripData || (tripData.status !== 'in_progress' && tripData.status !== 'returned')) {
      setGpsStatus({ active: false, accuracy: null, lastSent: null, error: null });
      return;
    }

    const onPosSuccess = async (pos) => {
      const { latitude, longitude, accuracy, speed, heading } = pos.coords;

      // Filter out inaccurate readings (e.g. cellular approximations > 65m)
      if (accuracy > 65) {
        setGpsStatus(prev => ({ ...prev, accuracy: Math.round(accuracy) }));
        return;
      }

      const now = Date.now();
      const prev = lastSentCoordsRef.current;
      const speedKmh = speed != null && speed > 0 ? Math.round(speed * 3.6) : 0;

      // Stationary noise filter:
      // If moved less than 6 meters and stationary (< 3km/h), don't spam server unless 40s passed
      if (prev) {
        const dLat = Math.abs(latitude - prev.latitude);
        const dLng = Math.abs(longitude - prev.longitude);
        const approxMeters = Math.hypot(dLat, dLng) * 111000;
        const timeDiffSec = (now - lastSentTimeRef.current) / 1000;

        if (approxMeters < 6 && speedKmh < 3 && timeDiffSec < 40) {
          setGpsStatus(prevStatus => ({ ...prevStatus, active: true, accuracy: Math.round(accuracy) }));
          return;
        }
      }

      lastSentCoordsRef.current = { latitude, longitude };
      lastSentTimeRef.current = now;

      // Update live position firmly on rep map
      const currentPos = {
        lat: latitude,
        lng: longitude,
        speed: speedKmh,
        heading: heading != null && !isNaN(heading) ? Math.round(heading) : null,
        battery: null,
        timestamp: new Date().toISOString()
      };
      setLiveCoords(currentPos);

      const currentTrip = tripDataRef.current;

      try {
        let batteryLevel = null;
        if (navigator.getBattery) {
          try {
            const b = await navigator.getBattery();
            batteryLevel = Math.round(b.level * 100);
          } catch (e) {}
        }

        if (currentTrip?.id) {
          await api.sendRepLocationPing({
            latitude,
            longitude,
            speed: speedKmh,
            heading: heading != null && !isNaN(heading) ? Math.round(heading) : null,
            battery: batteryLevel,
            trip_id: currentTrip.id
          });
        }

        setGpsStatus({
          active: true,
          accuracy: Math.round(accuracy),
          lastSent: new Date().toLocaleTimeString('ar-EG'),
          error: null
        });
      } catch (err) {
        console.warn('Location ping error:', err);
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      onPosSuccess,
      (err) => {
        console.warn('Geolocation error:', err);
        setGpsStatus(prev => ({ ...prev, active: false, error: err.message }));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 4000,
        timeout: 10000
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [tripData?.id, tripData?.status]);

  const handleReturnToBase = async () => {
    if (!tripData) return;
    if (!window.confirm('هل أنت في طريق عودتك للمقر لتسليم المرتجع وتسوية العهدة؟')) return;

    try {
      const res = await api.returnTrip(tripData.id);
      if (res.success) {
        setActionMsg('✅ تم إرسال إشعار العودة للإدارة، يرجى التوجه لمسؤول المخزن لتسوية العهدة.');
        loadMyTrip();
        setTimeout(() => setActionMsg(''), 6000);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleOptimizeStops = async () => {
    if (assignedCustomers.length <= 1) return;
    const currentLoc = user?.current_lat && user?.current_lng 
      ? { lat: user.current_lat, lng: user.current_lng } 
      : { lat: 30.0444, lng: 31.2357 };
    const pending = assignedCustomers.filter(c => c.delivery_status !== 'delivered');
    const delivered = assignedCustomers.filter(c => c.delivery_status === 'delivered');
    try {
      const sorted = await optimizeStopsSequence(currentLoc, pending);
      setAssignedCustomers([...delivered, ...sorted]);
      setActionMsg('⚡ تم إعادة ترتيب المحطات لتسليم الأقرب فالأقرب وتوفير الوقت!');
      setTimeout(() => setActionMsg(''), 4000);
    } catch (e) {
      console.error(e);
    }
  };

  const handleStartInvoiceForCustomer = (cust) => {
    if (tripData?.id) {
      sessionStorage.setItem('rep_selected_trip_id', String(tripData.id));
    }
    if (onSelectCustomerForInvoice) {
      onSelectCustomerForInvoice(cust);
    }
    setActiveTab('rep-invoice');
  };

  const totalGivenUnits = custody.reduce((sum, item) => sum + item.quantity_given, 0);
  const totalRemainingUnits = custody.reduce((sum, item) => sum + item.quantity_remaining, 0);

  if (inspectedSerial) {
    return (
      <div className="max-w-xl mx-auto space-y-4 pb-20">
        <DevicePublicHistoryCard
          serial={inspectedSerial}
          backLabel="رجوع لصفحة العهدة"
          onBack={() => setInspectedSerial(null)}
          onScanAnother={() => {
            setInspectedSerial(null);
            setIsScannerOpen(true);
          }}
        />
        <QRScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScan={(serial) => {
            setIsScannerOpen(false);
            setInspectedSerial(serial);
          }}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
        <span>جاري تحميل بيانات الجولة والعهدة...</span>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Action Notification Banner */}
      {actionMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs sm:text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* Real-time Vehicle Stock Shortage Notification Toast */}
      {shortageNotification && (
        <div className="p-4 bg-rose-50 border-2 border-rose-300 text-rose-900 rounded-2xl text-xs space-y-1.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 font-black">
            <span>🔔 إشعار تحويل بضاعة مطلوب للعربية</span>
            <button
              type="button"
              onClick={() => setShortageNotification(null)}
              className="text-[10px] px-2 py-0.5 bg-white border border-rose-200 rounded-lg cursor-pointer"
            >
              إغلاق
            </button>
          </div>
          <p className="font-bold text-rose-800 leading-relaxed">{shortageNotification.message}</p>
        </div>
      )}

      {/* Prominent Device QR & Barcode Scanner Card for Reps */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 text-white rounded-3xl p-4 sm:p-5 shadow-lg border border-blue-400/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center text-white shrink-0 shadow-inner">
            <QrCode className="w-6 h-6" />
          </div>
          <div>
            <div className="text-sm sm:text-base font-black">📷 فحص باركود / QR جهاز العميل</div>
            <div className="text-xs text-blue-200">افحص سجل الصيانة والأعطال السابقة وقطع الغيار المستبدلة فورياً</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="px-5 py-3 bg-white hover:bg-blue-50 text-blue-900 rounded-2xl text-xs sm:text-sm font-black shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <Camera className="w-4 h-4 text-blue-600" />
          <span>مسح باركود الجهاز الآن</span>
        </button>
      </div>

      {/* Multi-Work-Order Switcher (Always visible when rep has open orders) */}
      {myTrips.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-3.5 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <div className="font-black text-slate-800 flex items-center gap-1.5">
              <span>📋 أوامر الشغل المسندة لك ({myTrips.length})</span>
            </div>
            {myTrips.length > 1 && (
              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                يمكنك تعليق أمر وفتح آخر والتبديل بينها
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {myTrips.map((t) => {
              const isSelected = Number(t.id) === Number(tripData?.id);
              const statusBadge =
                t.status === 'preparing' ? { text: '📦 للتجهيز', cls: 'bg-amber-500 text-white' } :
                t.status === 'ready_to_confirm' ? { text: '🔔 جاهز للتأكيد', cls: 'bg-indigo-500 text-white' } :
                t.status === 'in_progress' ? { text: 'جاري الآن', cls: 'bg-emerald-500 text-white' } :
                t.status === 'paused' ? { text: '⏸️ معلق', cls: 'bg-orange-500 text-white' } :
                t.status === 'pending_start' ? { text: '🚀 للتنفيذ', cls: 'bg-amber-600 text-white' } :
                t.status === 'prepared' ? { text: '✨ مجهز', cls: 'bg-purple-500 text-white' } :
                { text: 'عودة', cls: 'bg-blue-500 text-white' };

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectWorkOrder(t.id)}
                  className={`shrink-0 px-3 py-2 rounded-2xl border text-right transition-all cursor-pointer space-y-0.5 min-w-[140px] ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-300'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-black text-xs">#أمر-{t.id}</span>
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${statusBadge.cls}`}>
                      {statusBadge.text}
                    </span>
                  </div>
                  <div className={`text-[10px] truncate max-w-[160px] ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                    {t.customers_summary || (t.order_type === 'service' ? 'أمر صيانة' : 'توزيع عهدة')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Rep Status Hero Card */}
      <div className="bg-linear-to-br from-blue-600 via-blue-700 to-indigo-800 text-white rounded-3xl p-6 shadow-xl shadow-blue-500/15">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center">
              <Truck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-xs text-blue-200">أهلاً بك</div>
              <div className="text-lg font-bold">{user?.name}</div>
            </div>
          </div>

          <span className={`text-xs px-3 py-1 rounded-full font-bold flex items-center gap-1.5 ${
            tripData
              ? (tripData.status === 'prepared'
                  ? 'bg-purple-400/20 text-purple-200 border border-purple-400/40'
                  : tripData.status === 'confirmed'
                  ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/40'
                  : tripData.status === 'paused'
                  ? 'bg-orange-400/25 text-orange-200 border border-orange-300/40'
                  : tripData.status === 'pending_start'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                  : (tripData.status === 'returned'
                      ? 'bg-blue-400/20 text-blue-300 border border-blue-400/30'
                      : 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/30'))
              : 'bg-white/10 text-slate-200'
          }`}>
            <span className={`w-2 h-2 rounded-full ${
              tripData 
                ? (tripData.status === 'prepared' 
                    ? 'bg-purple-400 animate-pulse' 
                    : tripData.status === 'confirmed' 
                    ? 'bg-emerald-400' 
                    : tripData.status === 'paused'
                    ? 'bg-orange-400'
                    : tripData.status === 'pending_start' 
                    ? 'bg-amber-400' 
                    : (tripData.status === 'returned' ? 'bg-blue-400' : 'bg-emerald-400 animate-pulse'))
                : 'bg-slate-400'
            }`}></span>
            <span>
              {tripData 
                ? (tripData.status === 'preparing'
                    ? '📦 قيد التجهيز'
                    : tripData.status === 'ready_to_confirm'
                    ? '🔔 مجهز (بانتظار تأكيد المدير)'
                    : tripData.status === 'prepared' 
                    ? '✨ مجهز (بانتظار التأكيد النهائي)' 
                    : tripData.status === 'confirmed' 
                    ? '✅ مؤكد ومعتمد' 
                    : tripData.status === 'paused'
                    ? '⏸️ معلق مؤقتاً حتى الإتمام'
                    : tripData.status === 'pending_start' 
                    ? '🚀 جاهز للتنفيذ - اضغط للبدء' 
                    : (tripData.status === 'returned' ? 'في طريق العودة للمقر' : 'في الميدان - رحلة نشطة'))
                : 'لا توجد رحلة حالياً'}
            </span>
          </span>
        </div>

        {tripData && (
          <div className="flex items-center gap-2 flex-wrap mt-3 pt-3 border-t border-white/10 text-xs">
            {(() => {
              const cat = getCategoryBadgeInfo(tripData.category);
              return (
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${cat.bg}`}>
                  <span>{cat.icon}</span>
                  <span>{cat.label}</span>
                </span>
              );
            })()}
            <span className="text-blue-200 font-mono">#أمر-{tripData.id}</span>

            {/* Multiple Reps Team Badges */}
            {tripData.assigned_reps && tripData.assigned_reps.length > 1 && (
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-white/70 text-[11px] flex items-center gap-1 mr-2">
                  <Users className="w-3 h-3" />
                  <span>الزملاء المشاركون:</span>
                </span>
                {tripData.assigned_reps.map(ar => (
                  <span 
                    key={ar.rep_id} 
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                      ar.rep_id === user?.id ? 'bg-white/20 text-white border-white/30' : 'bg-black/20 text-blue-200 border-white/10'
                    }`}
                  >
                    {ar.rep_name || ar.name} {ar.is_primary ? '⭐' : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Rep's Own Commission Card */}
        {tripData?.my_commission && (
          <div className="bg-emerald-500/20 border border-emerald-400/40 rounded-2xl p-3 flex items-center justify-between text-xs mt-3">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-emerald-300" />
              <div>
                <span className="font-bold text-emerald-100">عمولتك من هذا الأمر: </span>
                <span className="font-black text-emerald-300 font-mono text-sm">
                  {Number(tripData.my_commission.amount || 0).toFixed(2)} ج.م
                </span>
                <span className="text-[10px] text-emerald-200 mr-1.5">
                  ({tripData.my_commission.commission_type === 'percent' ? `${tripData.my_commission.commission_value}% من إجمالي الأمر` : 'مبلغ ثابت'})
                </span>
              </div>
            </div>
            {tripData.my_commission.is_settled ? (
              <span className="text-[10px] bg-emerald-400 text-emerald-950 font-black px-2 py-0.5 rounded-full">
                تم الصرف للمحفظة ✓
              </span>
            ) : (
              <span className="text-[10px] bg-amber-400/20 text-amber-200 border border-amber-400/40 font-bold px-2 py-0.5 rounded-full">
                تُصرف عند تأكيد الأمر
              </span>
            )}
          </div>
        )}

        {tripData?.status === 'in_progress' && (
          <div className="bg-black/25 rounded-2xl p-3 backdrop-blur-md space-y-1.5 text-xs border border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="font-medium text-emerald-100">أنت الآن في الميدان لتوزيع العهدة وإصدار الفواتير</span>
              </div>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                gpsStatus.active ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/30' : 'bg-amber-500/30 text-amber-200'
              }`}>
                {gpsStatus.active ? (gpsStatus.accuracy ? `🛰️ GPS: ±${gpsStatus.accuracy}م` : '🛰️ GPS متصل') : 'جاري استقبال GPS...'}
              </span>
            </div>
            {gpsStatus.lastSent && (
              <div className="text-[10px] text-blue-200 flex items-center justify-between">
                <span>تم إرسال إحداثية موقعك للإدارة: {gpsStatus.lastSent}</span>
                <span className="text-emerald-300 font-bold">بث مباشر ✓</span>
              </div>
            )}
            {gpsStatus.error && (
              <div className="text-[10px] text-rose-300 font-bold">
                ⚠️ تنبيه GPS: {gpsStatus.error} (يرجى السماح بالوصول للموقع)
              </div>
            )}
          </div>
        )}
      </div>

      {/* PREPARATION WORKFLOW CARD FOR PREPARING / READY_TO_CONFIRM */}
      {tripData && (tripData.status === 'preparing' || tripData.status === 'ready_to_confirm') && (
        <div className="bg-white rounded-3xl border-2 border-amber-300 shadow-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                <span>📦 تجهيز أمر الشغل #{tripData.id}</span>
                {tripData.status === 'ready_to_confirm' && (
                  <span className="text-[11px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-bold">
                    ✓ تم إشعار المدير للتأكيد
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {tripData.status === 'preparing'
                  ? 'تحقق من القطع الموجودة بالعربية، وإذا نقصت قطع أرسل طلب تحويل من المخزن الرئيسي للعربية ثم اضغط تم التجهيز.'
                  : 'تم إرسال إشعار للمدير بأن الأمر جاهز وبانتظار تأكيد المدير لبدء التنفيذ.'}
              </p>
            </div>
          </div>

          {/* Invoice statement: what must travel with this work order, with the struck serials */}
          {tripData?.status === 'preparing' && (
            <div className="bg-indigo-50/70 border-2 border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-indigo-900 text-xs flex items-center gap-1.5">
                  📋 بيان الفاتورة الخارجة مع أمر الشغل
                </span>
                <button
                  type="button"
                  onClick={loadStockStatement}
                  className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-800 cursor-pointer"
                >
                  {statementLoading ? 'جاري التحديث...' : 'تحديث البيان'}
                </button>
              </div>

              {stockStatement?.lines?.length > 0 ? (
                <div className="space-y-1.5">
                  {stockStatement.lines.map((line) => (
                    <div key={line.product_id} className="bg-white rounded-xl border border-indigo-200 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-900">{line.product_name}</span>
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${line.shortage_qty > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {line.shortage_qty > 0 ? `ناقص ${line.shortage_qty}` : 'متوفر بالعربية'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-600 font-mono">
                        المطلوب {line.required_qty} | بالعربية {line.vehicle_qty} | بالمقر {line.main_stock_qty}
                      </div>
                      {line.serial_numbers?.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {line.serial_numbers.map((sn) => (
                            <span key={sn} className="text-[9px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">{sn}</span>
                          ))}
                        </div>
                      )}
                      {line.pending_request_id && (
                        <div className="text-[10px] font-bold text-amber-700">⏳ طلب تحويل قائم بانتظار الموافقة</div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-indigo-800 font-bold">
                  {statementLoading ? 'جاري تحميل البيان...' : 'لا توجد أصناف تحتاج تحويلاً لهذا الأمر.'}
                </div>
              )}

              {stockStatement?.lines?.some((line) => line.shortage_qty > 0) && (
                <button
                  type="button"
                  onClick={requestAllShortages}
                  disabled={bulkTransferring}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black cursor-pointer disabled:opacity-50"
                >
                  {bulkTransferring ? 'جاري إنشاء الطلبات...' : '📤 طلب تحويل كل النواقص دفعة واحدة'}
                </button>
              )}
            </div>
          )}

          {/* Persistent Vehicle Shortages Alert List */}
          {vehicleShortages.length > 0 && (
            <div className="bg-rose-50/90 border-2 border-rose-300 rounded-2xl p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-rose-900 flex items-center gap-1.5">
                  <span>🚨 بضاعة غير متوفرة بالكامل بالعربية — مطلوب تحويل من المقر:</span>
                </span>
                <span className="text-[10px] font-bold bg-rose-600 text-white px-2 py-0.5 rounded-full">
                  {vehicleShortages.length} صنف ناقص
                </span>
              </div>
              <div className="space-y-1.5">
                {vehicleShortages.map((s) => {
                  const hasPendingReq = stockRequests.some(
                    sr => Number(sr.product_id) === Number(s.product_id) && sr.status === 'pending'
                  );
                  return (
                    <div key={s.product_id} className="bg-white p-2.5 rounded-xl border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span>{s.product_name}</span>
                          {Boolean(s.has_serial) && (
                            <span className="text-[9px] bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded font-bold">
                              🏷️ يتطلب تحديد السريالات
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-600 font-mono">
                          المطلوب: <b>{s.required_qty}</b> | بالعربية: <b>{s.vehicle_qty}</b> | الناقص للتحويل: <b className="text-rose-700">{s.shortage_qty}</b> | بالمقر: <b>{s.main_stock_qty}</b>
                        </div>
                      </div>
                      {hasPendingReq ? (
                        <span className="text-[10px] font-bold px-2.5 py-1 bg-amber-100 text-amber-800 rounded-lg border border-amber-200 shrink-0 text-center">
                          ⏳ طلب التحويل مرسل وبانتظار الموافقة
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickSelectShortage(s)}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold shrink-0 cursor-pointer shadow-xs"
                        >
                          طلب تحويل ({s.shortage_qty}) + السريالات 📤
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Request Stock Transfer from Main Warehouse to Trip Vehicle */}
          {tripData.vehicle_id && (
            <form ref={transferFormRef} onSubmit={handleSubmitVehicleTransfer} className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2.5 text-xs">
              <div className="font-bold text-amber-950 flex items-center justify-between">
                <span>📤 طلب تحويل من المخزن الرئيسي إلى العربية ({tripData.vehicle_name || `#${tripData.vehicle_id}`})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={transferProductId}
                  onChange={(e) => setTransferProductId(e.target.value)}
                  className="sm:col-span-2 p-2 bg-white border border-amber-300 rounded-xl font-bold text-slate-800"
                >
                  <option value="">-- اختر القطعة أو المنتج المطلوب من المخزن الرئيسي --</option>
                  {catalogProducts.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.has_serial ? '🏷️' : ''} (متاح بالمخزن: {p.stock_quantity} {p.unit || ''})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  value={transferQty}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setTransferQty(nextVal);
                    const n = Math.max(0, Number(nextVal) || 0);
                    setTransferSerials(prev => prev.length > n ? prev.slice(0, n) : prev);
                  }}
                  placeholder="الكمية"
                  className="p-2 bg-white border border-amber-300 rounded-xl font-mono font-bold text-center"
                />
              </div>

              {/* Serial Selector when Product is Serialized */}
              {selectedTransferProduct?.has_serial === 1 && (
                <div className="bg-white border border-indigo-200 rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-1.5">
                    <span className="font-bold text-indigo-950 text-[11px]">
                      🏷️ تحديد السريالات المطلوب تحويلها من المقر ({transferSerials.length} من {Number(transferQty) || 1}):
                    </span>
                    <div className="flex items-center gap-1.5">
                      {availableMainSerials.length >= (Number(transferQty) || 1) && (
                        <button
                          type="button"
                          onClick={() => setTransferSerials(availableMainSerials.slice(0, Math.max(1, Number(transferQty) || 1)))}
                          className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold cursor-pointer"
                        >
                          تحديد أول {Number(transferQty) || 1}
                        </button>
                      )}
                      {transferSerials.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTransferSerials([])}
                          className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-[10px] font-bold cursor-pointer"
                        >
                          مسح
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={serialSearchFilter}
                    onChange={(e) => setSerialSearchFilter(e.target.value)}
                    placeholder="ابحث برقم السيريال المتاح بالمقر الرئيسي..."
                    className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono outline-none"
                  />
                  {loadingMainSerials ? (
                    <div className="text-[11px] text-slate-400 text-center py-2">جاري تحميل السريالات المتاحة بالمقر...</div>
                  ) : availableMainSerials.length === 0 ? (
                    <div className="text-[11px] text-rose-600 font-bold text-center py-2">لا توجد سريالات متاحة بالمقر الرئيسي لهذا الصنف حالياً</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1">
                      {availableMainSerials
                        .filter(sn => !serialSearchFilter.trim() || sn.toLowerCase().includes(serialSearchFilter.trim().toLowerCase()))
                        .map(sn => {
                          const isChosen = transferSerials.includes(sn);
                          return (
                            <button
                              key={sn}
                              type="button"
                              onClick={() => handleToggleTransferSerial(sn)}
                              className={`px-2 py-1 rounded-lg font-mono text-[10px] font-bold border transition-all cursor-pointer ${
                                isChosen
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-400'
                              }`}
                            >
                              {isChosen ? '✓ ' : ''}{sn}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="ملاحظات لمدير النظام / أمين المخازن (اختياري)..."
                  className="flex-1 p-2 bg-white border border-amber-200 rounded-xl text-xs"
                />
                <button
                  type="submit"
                  disabled={submittingTransfer}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {submittingTransfer ? 'جاري الإرسال...' : 'إرسال طلب التحويل للعربية 📤'}
                </button>
              </div>
            </form>
          )}

          {/* Linked Stock Transfer Requests Status */}
          {stockRequests.length > 0 && (
            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-slate-700">طلبات التحويل المرتبطة بالأمر:</div>
              {stockRequests.map(sr => (
                <div key={sr.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">{sr.product_name} × {sr.quantity}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      sr.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : sr.status === 'rejected'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {sr.status === 'approved' ? '✅ تم الصرف للعربية' : sr.status === 'rejected' ? '❌ مرفوض' : '⏳ بانتظار موافقة أمين المخازن/المدير'}
                    </span>
                  </div>
                  {Array.isArray(sr.serial_numbers) && sr.serial_numbers.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {sr.serial_numbers.map((sn, idx) => (
                        <span key={idx} className="px-1.5 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-800 rounded font-mono text-[10px] font-bold">
                          #{sn}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tripData.status === 'preparing' && (
            <button
              type="button"
              onClick={handleMarkPrepared}
              disabled={markingPrepared}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{markingPrepared ? 'جاري الإرسال...' : '✅ تم تجهيز أمر الشغل — إشعار المدير للتأكيد'}</span>
            </button>
          )}
        </div>
      )}

      {/* START TRIP PROMPT BANNER FOR PENDING_START */}
      {tripData && tripData.status === 'pending_start' && (
        <div className="bg-linear-to-r from-amber-500 via-orange-500 to-amber-600 text-white rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-white/20 rounded-2xl flex items-center justify-center text-xl">
                🚗
              </div>
              <div>
                <h2 className="text-base font-bold">تم تأكيد أمر الشغل #{tripData.id} — يجب تنفيذه الآن!</h2>
                <p className="text-amber-100 text-xs">اضغط لبدء الرحلة والتوجه إلى مقر العميل (لن يتم التعديل أو تسليم الفاتورة إلا بعد الوصول لمقر العميل)</p>
              </div>
            </div>
          </div>

          <button
            onClick={handleStartTrip}
            disabled={startingTrip}
            className="w-full py-3.5 bg-white text-orange-700 hover:bg-amber-50 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            <Play className="w-5 h-5 fill-orange-700" />
            <span>{startingTrip ? 'جاري البدء...' : `🚗 بدء أمر الشغل #${tripData.id} الآن`}</span>
          </button>
        </div>
      )}

      {/* PAUSED ORDER BANNER WITH RESUME BUTTON */}
      {tripData && tripData.status === 'paused' && (
        <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-orange-700 text-white rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-white/20 rounded-2xl flex items-center justify-center text-xl shrink-0">
              ⏸️
            </div>
            <div>
              <h2 className="text-base font-bold">أمر الشغل #{tripData.id} معلق مؤقتاً حتى الإتمام</h2>
              <p className="text-orange-100 text-xs">
                {tripData.paused_reason ? `السبب: ${tripData.paused_reason}` : 'يمكنك التبديل لأمر شغل آخر الآن أو استئناف هذا الأمر عند الاستعداد لإتمامه.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResumeTrip}
            disabled={resumingTrip}
            className="w-full py-3.5 bg-white text-orange-800 hover:bg-orange-50 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            <Play className="w-5 h-5 fill-orange-700" />
            <span>{resumingTrip ? 'جاري الاستئناف...' : `▶️ استئناف العمل على أمر الشغل #${tripData.id}`}</span>
          </button>
        </div>
      )}

      {tripData ? (
        <div className="space-y-4">
          {/* SECTION: LIVE IN-APP INTERACTIVE NAVIGATION MAP (خريطة الملاحة وخط السير الميداني) */}
          <div id="in-app-rep-map" className={`bg-slate-900 text-white rounded-3xl p-4 sm:p-5 shadow-2xl border border-slate-700/80 space-y-3.5 transition-all ${isMapExpanded ? 'max-w-4xl -mx-2 sm:-mx-8' : ''}`}>
            {/* Map Section Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-400/30">
                  <Compass className="w-5 h-5 text-emerald-300 animate-pulse" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm sm:text-base">🗺️ خريطة الملاحة وخط السير الميداني</h3>
                    <span className="text-[10px] bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full font-bold">
                      ملاحة داخلية مباشرة
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    تابع موقعك ومسار شوارع المحطات فورياً دون الحاجة للخروج من الموقع
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsMapExpanded(!isMapExpanded)}
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer border border-slate-700"
                  title={isMapExpanded ? 'تصغير حجم الخريطة' : 'تكبير حجم الخريطة'}
                >
                  {isMapExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setShowInAppMap(!showInAppMap)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-slate-700"
                >
                  <span>{showInAppMap ? 'إخفاء الخريطة' : 'عرض الخريطة'}</span>
                  {showInAppMap ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {showInAppMap && (
              <>
                {/* Quick Destination Switcher Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
                  <span className="text-slate-400 text-[11px] shrink-0 font-medium">الوجهة المستهدفة:</span>
                  {assignedCustomers.map((cust, idx) => {
                    const isSelected = targetStop?.trip_customer_id === cust.trip_customer_id;
                    const isDelivered = cust.delivery_status === 'delivered';
                    return (
                      <button
                        key={cust.trip_customer_id || idx}
                        type="button"
                        onClick={() => handleNavigateToCustomer(cust)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer border ${
                          isSelected
                            ? 'bg-emerald-600 text-white border-emerald-400 shadow-md shadow-emerald-600/30'
                            : (isDelivered
                                ? 'bg-slate-800/80 text-emerald-400 border-slate-700 hover:bg-slate-800'
                                : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 hover:text-white')
                        }`}
                      >
                        <span>{isDelivered ? '✓' : `محطة ${idx + 1}:`}</span>
                        <span className="max-w-[110px] truncate">{cust.business_name || cust.customer_name}</span>
                      </button>
                    );
                  })}

                  {storeSettings && storeSettings.lat && storeSettings.lng && (
                    <button
                      type="button"
                      onClick={handleRouteToHq}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer border ${
                        targetStop?.isHqReturn
                          ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/30'
                          : 'bg-indigo-950/60 text-indigo-300 border-indigo-800 hover:bg-indigo-900'
                      }`}
                    >
                      <span>🏢</span>
                      <span>طريق العودة للمقر</span>
                    </button>
                  )}
                </div>

                {/* Mapbox Component View */}
                <div className="relative rounded-2xl overflow-hidden border border-slate-800">
                  <MapboxProViewer
                    token={mapboxToken}
                    liveCoords={liveCoords || (user?.current_lat ? { lat: Number(user.current_lat), lng: Number(user.current_lng), speed: 0, battery: 95 } : null)}
                    trailCoords={trailCoords}
                    navRouteData={navRouteData}
                    stops={assignedCustomers}
                    storeLocation={storeSettings}
                    activeRepName={user?.name || 'أنا'}
                    onSelectStop={handleNavigateToCustomer}
                    onClearNavRoute={() => setNavRouteData(null)}
                    onRerouteNeeded={handleRerouteNeeded}
                    className={isMapExpanded ? 'h-[580px] w-full' : 'h-[420px] sm:h-[460px] w-full'}
                  />
                </div>

                {/* Active Target Customer Quick Action HUD Card */}
                {targetStop && (
                  <div className="bg-slate-800/90 rounded-2xl p-3 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-emerald-400">
                          {targetStop.isHqReturn ? '🏢 العودة للمقر:' : '🏪 المحطة المستهدفة حالياً:'}
                        </span>
                        <span className="text-xs font-bold text-white truncate">
                          {targetStop.business_name || targetStop.customer_name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {targetStop.address || 'العنوان محدد على الخريطة'}
                      </div>
                      {navRouteData && (
                        <div className="text-[11px] text-cyan-300 font-bold flex items-center gap-2 pt-0.5">
                          <span>المسافة: {navRouteData.distanceFormatted}</span>
                          <span>•</span>
                          <span>الوصول: {navRouteData.etaFormatted} ({navRouteData.arrivalTime})</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {targetStop.phone && (
                        <a
                          href={`tel:${targetStop.phone}`}
                          className="px-3 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                          title="اتصال هاتفي بالعميل"
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-400" />
                          <span>اتصال</span>
                        </a>
                      )}

                      {!targetStop.isHqReturn && targetStop.delivery_status !== 'delivered' && tripData.status === 'in_progress' && (
                        <button
                          type="button"
                          onClick={() => handleStartInvoiceForCustomer(targetStop)}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md shadow-emerald-600/30 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                        >
                          <ReceiptText className="w-4 h-4" />
                          <span>تسجيل تسليم وفاتورة 🧾</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Quick Stats Bar */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
              <div className="text-xs text-slate-400">إجمالي قطع العهدة</div>
              <div className="text-xl font-bold text-slate-800 mt-0.5">{totalGivenUnits} قطعة</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
              <div className="text-xs text-slate-400">المتبقي في عهدتك</div>
              <div className="text-xl font-bold text-emerald-600 mt-0.5">{totalRemainingUnits} قطعة</div>
            </div>
          </div>

          {/* SECTION: Maintenance Device & Work Order Details (Shown ONLY if order_type === 'service' or 'both') */}
          {(tripData.order_type === 'service' || tripData.order_type === 'both') && (
            <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-3xl p-5 shadow-xl border border-indigo-500/30 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between border-b border-indigo-800/80 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-500/30 text-indigo-300 flex items-center justify-center border border-indigo-400/30">
                    <Wrench className="w-5 h-5 text-indigo-200" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm sm:text-base">🛠️ جهاز الصيانة وأمر الشغل</h3>
                      <span className="text-[10px] bg-indigo-400/20 text-indigo-200 border border-indigo-400/30 px-2 py-0.5 rounded-full font-bold">
                        {tripData.order_type === 'both' ? 'بضاعة وصيانة' : 'صيانة فقط'}
                      </span>
                    </div>
                    <div className="text-[11px] text-indigo-200">
                      يمكنك تعديل مواصفات الجهاز والتقرير بحرية (وتعديل السعر بإذن المدير)
                    </div>
                  </div>
                </div>

                {!(tripData.category === 'maintenance' && (tripData.maintenance_status === 'delivered' || ['confirmed', 'settled'].includes(tripData.status))) &&
                 (assignedCustomers.length === 0 || assignedCustomers.some(c => Boolean(c.arrived_at))) && (
                  <button
                    type="button"
                    onClick={openEditMaintenance}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/20 flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-indigo-300" />
                    <span>تعديل المواصفات</span>
                  </button>
                )}
              </div>

              {/* Device Info Grid */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-white/5 p-3 rounded-2xl border border-white/10 space-y-1">
                  <div className="text-indigo-200 text-[11px] font-bold">موديل الجهاز:</div>
                  <div className="font-black text-white text-sm">
                    {tripData.device_model || 'لم يحدد بعد'}
                  </div>
                </div>

                <div className="bg-white/5 p-3 rounded-2xl border border-white/10 space-y-1">
                  <div className="text-indigo-200 text-[11px] font-bold">الرقم التسلسلي (السيريال):</div>
                  <div className="font-black text-amber-300 font-mono text-sm">
                    {tripData.serial_number || 'غير مسجل'}
                  </div>
                </div>

                <div className="col-span-2 bg-white/5 p-3 rounded-2xl border border-white/10 flex items-center justify-between">
                  <div className="text-indigo-200 text-[11px] font-bold">حالة الصيانة الحالية:</div>
                  <span className={`px-2.5 py-1 rounded-xl text-xs font-bold border ${
                    (MAINTENANCE_STATUS_MAP[tripData.maintenance_status] || MAINTENANCE_STATUS_MAP.received).color
                  }`}>
                    {(MAINTENANCE_STATUS_MAP[tripData.maintenance_status] || MAINTENANCE_STATUS_MAP.received).label}
                  </span>
                </div>

                {tripData.maintenance_notes && (
                  <div className="col-span-2 bg-white/5 p-3 rounded-2xl border border-white/10 space-y-1">
                    <div className="text-amber-300 text-[11px] font-bold">وصف عطل العميل:</div>
                    <div className="text-slate-200 text-xs">{tripData.maintenance_notes}</div>
                  </div>
                )}

                {tripData.technician_notes && (
                  <div className="col-span-2 bg-indigo-500/20 p-3 rounded-2xl border border-indigo-400/30 space-y-1">
                    <div className="text-emerald-300 text-[11px] font-bold flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5" />
                      <span>تقرير الفني وملاحظات الإصلاح:</span>
                    </div>
                    <div className="text-white text-xs">{tripData.technician_notes}</div>
                  </div>
                )}
              </div>

              {/* Service Fee & Permission Box */}
              <div className="bg-black/30 rounded-2xl p-3.5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-300 font-medium">سعر ومصنعية الصيانة المحددة بأمر الشغل:</div>
                  <div className="text-xl font-black font-mono text-emerald-400 mt-0.5">
                    {Number(tripData.service_fee || 0).toFixed(2)} ج.م
                  </div>
                  {feeStatus === 'pending' && (
                    <div className="text-[10px] text-amber-300 flex items-center gap-1 mt-1 font-bold animate-pulse">
                      <Clock className="w-3 h-3 animate-spin" />
                      <span>{feeStatusMsg}</span>
                    </div>
                  )}
                </div>

                {tripData.category !== 'maintenance' ? (
                  <button
                    type="button"
                    onClick={openRequestFeeModal}
                    disabled={feeStatus === 'pending'}
                    className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>طلب تعديل سعر الصيانة ⚡</span>
                  </button>
                ) : (
                  <span className="px-3 py-1.5 bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 rounded-xl text-[11px] font-bold">
                    🔒 الأسعار محددة من الإدارة ولا تقبل التعديل
                  </span>
                )}
              </div>
            </div>
          )}

          {/* SECTION 1: Assigned Customers & Locations Sent By Admin */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-slate-800 text-sm">محطات وعملاء الأوردرات المحددة لك</h3>
              </div>
              <div className="flex items-center gap-2">
                {assignedCustomers.length > 1 && (
                  <button
                    onClick={handleOptimizeStops}
                    className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-bold border border-amber-200 flex items-center gap-1 cursor-pointer transition-colors"
                    title="ترتيب المحطات بالأقرب فالأقرب"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-600" />
                    <span>ترتيب أسرع خط سير</span>
                  </button>
                )}
                <span className="text-xs text-slate-400 font-medium">{assignedCustomers.length} محطات</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              بيانات ومواقع العملاء محددة لك من الإدارة، اضغط على زر الخريطة للتوجه لموقع العميل:
            </p>

            {assignedCustomers.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs">
                لم يتم تعيين محطات معينة لهذه الرحلة، يمكنك إصدار الفاتورة عند الوصول.
              </div>
            ) : (
              <div className="space-y-3">
                {assignedCustomers.map((c) => {
                  const isDelivered = c.delivery_status === 'delivered';
                  const navUrl = c.latitude && c.longitude 
                    ? `https://www.google.com/maps/dir/?api=1&destination=${c.latitude},${c.longitude}`
                    : null;

                  return (
                    <div 
                      key={c.trip_customer_id}
                      className={`p-4 rounded-2xl border transition-all ${
                        isDelivered 
                          ? 'border-emerald-200 bg-emerald-50/40' 
                          : 'border-slate-200 bg-white hover:border-blue-400'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                            <span>🏪 {c.business_name}</span>
                            {isDelivered && (
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                                تم التسليم ✓
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{c.customer_name}</div>
                          <div className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{c.address || 'موقع مسجل بالـ GPS'}</span>
                          </div>
                        </div>

                        {c.phone && (
                          <a
                            href={`tel:${c.phone}`}
                            className="p-2 bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 rounded-xl transition-colors"
                            title="اتصال بالعميل"
                          >
                            <Phone className="w-4 h-4" />
                          </a>
                        )}
                      </div>

                      {/* Action buttons for this customer stop */}
                      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleNavigateToCustomer(c)}
                            className={`px-3 py-2 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer ${
                              targetStop?.trip_customer_id === c.trip_customer_id
                                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/20'
                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
                            }`}
                            title="متابعة خط السير المباشر نحو هذا العميل على الخريطة الداخلية"
                          >
                            <Compass className="w-3.5 h-3.5" />
                            <span>{targetStop?.trip_customer_id === c.trip_customer_id ? 'الملاحة نشطة بالخريطة ✓' : 'ملاحة بالخريطة الداخلية'}</span>
                          </button>

                          {navUrl && (
                            <a
                              href={navUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold rounded-xl flex items-center gap-1 transition-colors"
                              title="فتح كبديل في تطبيق خرائط Google الخارجي"
                            >
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                              <span className="hidden sm:inline">Google Maps</span>
                            </a>
                          )}
                        </div>

                        {!isDelivered && tripData.status === 'in_progress' && (
                          c.arrived_at ? (
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-1 rounded-lg">
                                📍 تم الوصول
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartInvoiceForCustomer(c)}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <ReceiptText className="w-3.5 h-3.5" />
                                <span>تسجيل تسليم وفاتورة</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={confirmingArrivalId === c.customer_id}
                              onClick={() => handleConfirmArrival(c)}
                              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="تأكيد الوصول إلى مقر العميل لتفعيل التعديل وتسليم الفاتورة"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              <span>{confirmingArrivalId === c.customer_id ? 'جاري التحقق من الموقع...' : '📍 تأكيد الوصول لمقر العميل'}</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: Custody Items List */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-sm">
                  {tripData.order_type === 'service' 
                    ? 'قطع الغيار المسلمة لخدمة الصيانة' 
                    : (tripData.order_type === 'both' ? 'أصناف العهدة وقطع الغيار المسلمة إليك' : 'أصناف العهدة المسلمة إليك')}
                </h3>
              </div>
              <span className="text-xs text-slate-400">{custody.length} أصناف</span>
            </div>

            {custody.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs">
                {tripData.order_type === 'service'
                  ? 'أمر شغل صيانة فقط - لا توجد قطع غيار مسجلة مسبقاً.'
                  : 'لا توجد أصناف عهدة مسجلة لك حالياً.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {custody.map((item) => (
                  <div 
                    key={item.product_id}
                    className="p-3 rounded-2xl border border-slate-100 bg-slate-50/60 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-900">{item.product_name}</div>
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                        <span>السعر الإلزامي: <b className="text-emerald-600">{item.unit_price} ج.م</b></span>
                        <span>•</span>
                        <span>المباع / المستهلك: {item.quantity_sold} {item.unit}</span>
                      </div>
                    </div>

                    <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-bold ${
                      item.quantity_remaining > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-600'
                    }`}>
                      المتبقي: {item.quantity_remaining} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* SECTION 3: Store HQ Return & Settlement Card (مرجع دائم للعودة وتسوية فواتير اليوم) */}
          {storeSettings && (
            <div className={`rounded-3xl border p-5 transition-all shadow-xs ${
              tripData.status === 'returned'
                ? 'bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100/60 border-amber-300 ring-2 ring-amber-300/40'
                : 'bg-white border-slate-200'
            }`}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">{storeSettings.name || 'المقر الرئيسي للمتجر'}</h3>
                    <p className="text-[11px] text-slate-500">{storeSettings.city ? `${storeSettings.city} • ` : ''}{storeSettings.address || 'وجهة العودة الدائمة لتسوية الفواتير'}</p>
                  </div>
                </div>

                {tripData.status === 'returned' && (
                  <span className="px-2.5 py-1 bg-amber-500 text-white text-[11px] font-bold rounded-full animate-pulse shadow-xs">
                    في طريق العودة
                  </span>
                )}
              </div>

              {/* Store Contact Phones */}
              <div className="flex flex-wrap gap-2 mb-4 pt-1">
                {storeSettings.phone && (
                  <a
                    href={`tel:${storeSettings.phone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-blue-600" />
                    <span>{storeSettings.phone}</span>
                  </a>
                )}
                {storeSettings.phone2 && (
                  <a
                    href={`tel:${storeSettings.phone2}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-blue-600" />
                    <span>{storeSettings.phone2}</span>
                  </a>
                )}
              </div>

              {/* Navigation Actions to Store HQ */}
              {storeSettings.lat && storeSettings.lng ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${storeSettings.lat},${storeSettings.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>بدء الملاحة للمقر (Google Maps)</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <a
                    href={`https://waze.com/ul?ll=${storeSettings.lat},${storeSettings.lng}&navigate=yes`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 bg-cyan-600 hover:bg-cyan-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>ملاحة Waze</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ) : (
                <p className="text-xs text-slate-400">إحداثيات المقر الرئيسي غير محددة من الإدارة.</p>
              )}
            </div>
          )}

          {/* Action: Pause Order Temporarily Until Completion */}
          {(tripData.status === 'in_progress' || tripData.status === 'returned') && (
            <button
              type="button"
              onClick={handlePauseTrip}
              disabled={pausingTrip}
              className="w-full py-3.5 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-black rounded-2xl text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 disabled:opacity-50"
            >
              <span>⏸️</span>
              <span>{pausingTrip ? 'جاري تعليق الأمر...' : 'تعليق أمر الشغل مؤقتاً حتى الإتمام (لفتح أمر آخر)'}</span>
            </button>
          )}

          {/* Action: Mark as Prepared Button */}
          {(tripData.status === 'in_progress' || tripData.status === 'returned') && (
            <button
              onClick={handlePrepareTrip}
              className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-black rounded-2xl text-sm shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
            >
              <Sparkles className="w-5 h-5 text-purple-200" />
              <span>🏁 إتمام وتجهيز أمر الشغل (تحويل إلى مجهز)</span>
            </button>
          )}

          {/* Prepared Status Alert Banner */}
          {tripData.status === 'prepared' && (
            <div className="bg-gradient-to-r from-purple-900/90 via-indigo-900/90 to-purple-950/90 border border-purple-500/40 text-purple-100 p-4 rounded-2xl space-y-1.5 text-xs shadow-md">
              <div className="flex items-center gap-2 font-black text-white text-sm">
                <Sparkles className="w-4 h-4 text-purple-300 animate-spin" />
                <span>أمر الشغل في حالة (مجهز) ✨</span>
              </div>
              <p className="text-purple-200 leading-relaxed">
                تم تسجيل إتمامك للعمل بنجاح، والأمر الآن بانتظار مراجعة المدير واعتماده النهائي إلى (مؤكد). لا يزال بإمكانك تعديل تقرير الفني أو مواصفات الجهاز حتى يتم التأكيد النهائي.
              </p>
            </div>
          )}

          {/* Confirmed Status Alert Banner */}
          {tripData.status === 'confirmed' && (
            <div className="bg-gradient-to-r from-emerald-900/90 via-teal-900/90 to-emerald-950/90 border border-emerald-500/40 text-emerald-100 p-4 rounded-2xl space-y-1.5 text-xs shadow-md">
              <div className="flex items-center gap-2 font-black text-white text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                <span>أمر الشغل مؤكد ومعتمد رسمياً ✅</span>
              </div>
              <p className="text-emerald-200 leading-relaxed">
                تم اعتماد وتأكيد أمر الشغل بنجاح، وتمت تسوية العمولة وصرفها لحسابك.
              </p>
            </div>
          )}

          {/* Return to Base Button */}
          {tripData.status === 'in_progress' && (
            <button
              onClick={handleReturnToBase}
              className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-2xl text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>أنهيت الأوردرات وأنا في طريق العودة للمقر</span>
            </button>
          )}

          {tripData.status === 'returned' && (
            <div className="bg-amber-100/90 border border-amber-300 text-amber-900 p-4 rounded-2xl text-center text-xs font-bold shadow-xs">
              🚩 تم تسجيل إشعار العودة للمقر. يرجى التوجه لمسؤول المخزن لتسوية العهدة والفواتير.
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
          <Package className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-800 text-base">لا توجد عهدة أو رحلة نشطة حالياً</h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            ستصلك بيانات الأوردرات واللوكيشنات والعهدة بمجرد اعتماد خروجك من قبل الإدارة.
          </p>
        </div>
      )}
      {/* Modal: Edit Maintenance Specs & Technician Report */}
      {isEditMaintenanceOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in font-sans">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-scale-up">
            <div className="bg-gradient-to-r from-indigo-600 to-indigo-800 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench className="w-5 h-5 text-indigo-200" />
                <h3 className="font-bold text-sm">تعديل بيانات ومواصفات جهاز الصيانة</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditMaintenanceOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMaintenance} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">موديل ونوع الجهاز *</label>
                <input
                  type="text"
                  required
                  value={mDeviceModel}
                  onChange={(e) => setMDeviceModel(e.target.value)}
                  placeholder="مثال: شاشة سامسونج 55 بوصة / مكيف شارب..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">الرقم التسلسلي (السيريال نامبر S/N)</label>
                <input
                  type="text"
                  value={mSerialNumber}
                  onChange={(e) => setMSerialNumber(e.target.value)}
                  placeholder="مثال: SN-98234729"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">حالة الصيانة الحالية *</label>
                <select
                  value={mStatus}
                  onChange={(e) => setMStatus(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="en_route">في الطريق إلى العميل</option>
                  <option value="received">تم الاستلام</option>
                  <option value="in_progress">قيد الفحص والإصلاح</option>
                  <option value="waiting_parts">بانتظار قطع غيار</option>
                  <option value="repaired">تم الإصلاح بنجاح</option>
                  <option value="delivered">تم التسليم للعميل</option>
                  <option value="unrepairable">تعذر الإصلاح</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">تقرير الفني وملاحظات الإصلاح</label>
                <textarea
                  rows="3"
                  value={mTechNotes}
                  onChange={(e) => setMTechNotes(e.target.value)}
                  placeholder="سجل ملاحظاتك الفنية، العطل المكتشف، قطع الغيار التي تم تغييرها..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                ></textarea>
              </div>

              <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 text-[11px] text-amber-800">
                💡 ملاحظة: لا يمكن تغيير سعر الصيانة مباشرة من هنا للحفاظ على سياسة التسعير، استخدم زر (طلب تعديل سعر الصيانة) لطلب موافقة المدير.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditMaintenanceOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingMaintenance}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {savingMaintenance ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Request Fee Change Approval from Manager */}
      {isRequestFeeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in font-sans">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-scale-up">
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-100" />
                <h3 className="font-bold text-sm">طلب موافقة المدير على تعديل سعر الصيانة</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRequestFeeOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSendFeeRequest} className="p-5 space-y-3.5 text-xs">
              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 flex items-center justify-between">
                <span className="text-slate-500 font-bold">السعر الحالي المسجل بأمر الشغل:</span>
                <span className="font-black font-mono text-slate-800 text-sm">{Number(tripData.service_fee || 0).toFixed(2)} ج.م</span>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">سعر ومصنعية الصيانة المقترح الجديد (ج.م) *</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={requestedFeeInput}
                  onChange={(e) => setRequestedFeeInput(e.target.value)}
                  placeholder="مثال: 150"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold font-mono text-slate-900"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">سبب تعديل السعر الموجه للمدير *</label>
                <input
                  type="text"
                  required
                  value={feeReasonInput}
                  onChange={(e) => setFeeReasonInput(e.target.value)}
                  placeholder="مثال: تبين وجود عطل إضافي في الباور أو فك معقد..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 text-[11px] text-amber-800">
                ⚡ سيصل إشعار لحظي للمدير على شاشته للموافقة على السعر أو تعديله، وستتحدث قيمة الفاتورة تلقائياً.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsRequestFeeOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={sendingFeeRequest}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {sendingFeeRequest ? 'جاري الإرسال...' : 'إرسال للمدير الآن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
