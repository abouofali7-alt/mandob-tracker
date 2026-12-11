import React, { useState, useEffect, useRef } from 'react';
import MaintenanceBarcodeModal from '../../components/MaintenanceBarcodeModal';
import EditWorkOrderModal from '../../components/EditWorkOrderModal';
import QRScannerModal from '../../components/QRScannerModal';
import ErrorBoundary from '../../components/ErrorBoundary';
import SearchableSelect from '../../components/SearchableSelect';
import { api, socket } from '../../services/api';
import { useDebounce } from '../../hooks/useDebounce';
import mapboxgl from 'mapbox-gl';
import { getMapboxTokenSync } from '../../services/mapboxConfig';
import { reverseGeocodeCoordinates } from '../../services/egyptianLocations';
import 'mapbox-gl/dist/mapbox-gl.css';
import { 
  ClipboardList, Truck, Package, Users, User, CheckCircle2, AlertTriangle, 
  Clock, DollarSign, Plus, Search, ChevronRight, X, Phone, MapPin, 
  Radio, ShieldCheck, ArrowRight, FileCheck, RefreshCw, Eye, Lock,
  Calendar, Layers, Check, ExternalLink, UserPlus, Wrench, Sparkles,
  Crosshair, Loader2, QrCode, Smartphone, History, Tag, Camera, Trash2, LogOut,
  Briefcase, Percent, Star, CheckCircle
} from 'lucide-react';

const DEFAULT_MAPBOX_TOKEN = getMapboxTokenSync() || '';

export const WORK_ORDER_CATEGORIES = [
  { id: 'maintenance', label: 'صيانة', icon: '🔧', color: 'blue', desc: 'إصلاح وفحص أجهزة ومعدات' },
  { id: 'installation', label: 'تركيب', icon: '🛠️', color: 'emerald', desc: 'تركيب وتشغيل أنظمة جديدة' },
  { id: 'setup', label: 'تجهيزات', icon: '📦', color: 'purple', desc: 'تجهيز وتمديد بنية تحتية' },
  { id: 'inspection', label: 'معاينات', icon: '🔍', color: 'amber', desc: 'معاينة ورفع مقاسات وفحص' }
];

export const getCategoryBadge = (category) => {
  switch (category) {
    case 'installation':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <span>🛠️ تركيب</span>
        </span>
      );
    case 'setup':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
          <span>📦 تجهيزات</span>
        </span>
      );
    case 'inspection':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
          <span>🔍 معاينات</span>
        </span>
      );
    case 'maintenance':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
          <span>🔧 صيانة</span>
        </span>
      );
  }
};

export const getTripRequiredAmount = (trip) => {
  if (!trip) return 0;
  // If invoices exist for this order, the net invoice sales is the exact final amount closed with the customer
  if (trip.invoices && trip.invoices.length > 0) {
    return Number(trip.total_sales_amount || 0);
  }
  // If total_sales_amount has been recorded (> 0), use it
  if (Number(trip.total_sales_amount || 0) > 0) {
    return Number(trip.total_sales_amount);
  }
  // If no invoice yet and order has a maintenance service fee, return that service fee
  if (trip.order_type === 'service' || trip.order_type === 'both') {
    return Number(trip.service_fee || 0);
  }
  return 0;
};

export default function WorkPlanPage({ setActiveTab, pendingWorkOrderDraft, onConsumeWorkOrderDraft }) {
  // Main Data States
  const [activeTrips, setActiveTrips] = useState([]);
  const [historyTrips, setHistoryTrips] = useState([]);
  const [reps, setReps] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [mapboxToken, setMapboxToken] = useState(DEFAULT_MAPBOX_TOKEN);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [attendanceNotice, setAttendanceNotice] = useState(null);

  // Filter & Search
  const [statusFilter, setStatusFilter] = useState('all'); // all, in_progress, returned, pending_start, prepared, confirmed, settled
  const [categoryFilter, setCategoryFilter] = useState('all'); // all, maintenance, installation, setup, inspection
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [isSearchScannerOpen, setIsSearchScannerOpen] = useState(false);

  // Modals States
  const [isNewPlanOpen, setIsNewPlanOpen] = useState(false);
  const [detailsTrip, setDetailsTrip] = useState(null);
  const [settleTripModal, setSettleTripModal] = useState(null);
  const [isQuickAddRepOpen, setIsQuickAddRepOpen] = useState(false);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [barcodeTripModal, setBarcodeTripModal] = useState(null);
  const [editTripModal, setEditTripModal] = useState(null);
  const [promoteTripModal, setPromoteTripModal] = useState(null);
  const [promoteTargetCategory, setPromoteTargetCategory] = useState('setup');
  const [promoteServiceFee, setPromoteServiceFee] = useState('');
  const [promoteNotes, setPromoteNotes] = useState('');
  const [promoteVehicleId, setPromoteVehicleId] = useState('');
  const [submittingPromote, setSubmittingPromote] = useState(false);

  // Maintenance Device fields in New Work Order
  const [deviceModel, setDeviceModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [maintenanceStatus, setMaintenanceStatus] = useState('en_route');
  const [deviceSerialHistoryInfo, setDeviceSerialHistoryInfo] = useState(null);
  const [checkingSerial, setCheckingSerial] = useState(false);

  // --------------------------------------------------------------------------
  // New Work Order (أمر شغل جديد) Form State
  // --------------------------------------------------------------------------
  const [orderCustomer, setOrderCustomer] = useState(null); // Selected Customer object
  const [orderCustomerLocationId, setOrderCustomerLocationId] = useState('');
  const [custSearchTerm, setCustSearchTerm] = useState('');
  const [isSearchingCustDropdown, setIsSearchingCustDropdown] = useState(false);

  // Auto-select default customer location when customer changes in new work order modal
  useEffect(() => {
    if (orderCustomer && orderCustomer.locations && orderCustomer.locations.length > 0) {
      const defLoc = orderCustomer.locations.find(l => l.is_default) || orderCustomer.locations[0];
      setOrderCustomerLocationId(defLoc && defLoc.id !== null && defLoc.id !== undefined ? String(defLoc.id) : '');
    } else {
      setOrderCustomerLocationId('');
    }
  }, [orderCustomer]);

  const [workOrderCategory, setWorkOrderCategory] = useState(''); // '' | 'maintenance' | 'installation' | 'setup' | 'inspection'
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [stockSource, setStockSource] = useState('main'); // 'main' | 'vehicle'
  const [vehicleStockMap, setVehicleStockMap] = useState({}); // { productId: quantity }
  const [linkedInvoiceDraft, setLinkedInvoiceDraft] = useState(null);
  const [assignedRepsList, setAssignedRepsList] = useState([]); // [{ rep_id, name, phone, employment_type, commission_type, commission_value, is_primary }]
  const [maintenanceNotes, setMaintenanceNotes] = useState('');
  const [serviceFee, setServiceFee] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [serviceSearchQuery, setServiceSearchQuery] = useState('');
  const [serviceTypeFilter, setServiceTypeFilter] = useState('matching'); // 'matching' | 'maintenance' | 'setup' | 'installation' | 'all'
  const [selectedServiceIds, setSelectedServiceIds] = useState([]);

  const [newPlanItems, setNewPlanItems] = useState([]);
  const [newPlanRepId, setNewPlanRepId] = useState('');
  const [repSearchTerm, setRepSearchTerm] = useState('');
  const [newPlanNotes, setNewPlanNotes] = useState('');

  const [submittingPlan, setSubmittingPlan] = useState(false);
  const [planError, setPlanError] = useState('');
  const [planSuccess, setPlanSuccess] = useState('');
  const [cancelledDraftNotice, setCancelledDraftNotice] = useState('');

  // --------------------------------------------------------------------------
  // New Customer Modal Form State (مع الخريطة والـ Geocoding)
  // --------------------------------------------------------------------------
  const [newCustData, setNewCustData] = useState({
    name: '',
    business_name: '',
    phone: '',
    address: '',
    latitude: 30.0444,
    longitude: 31.2357,
    notes: ''
  });
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState([]);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [custError, setCustError] = useState('');
  const [submittingCust, setSubmittingCust] = useState(false);

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  // Quick Add Rep Form State
  const [newRepName, setNewRepName] = useState('');
  const [newRepUsername, setNewRepUsername] = useState('');
  const [newRepPassword, setNewRepPassword] = useState('');
  const [newRepPhone, setNewRepPhone] = useState('');
  const [submittingRep, setSubmittingRep] = useState(false);

  // Settlement Form State
  const [settleReturns, setSettleReturns] = useState({});
  const [settleVehicleReturns, setSettleVehicleReturns] = useState({});
  const [settleCash, setSettleCash] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [submittingSettle, setSubmittingSettle] = useState(false);
  const [settleError, setSettleError] = useState('');

  // 1. Initial Load & Socket listeners
  const loadAllData = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const [activeRes, histRes, repsRes, prodRes, custRes, cfgRes, vehRes] = await Promise.all([
        api.getActiveTrips(),
        api.getTripHistory(),
        api.getReps(),
        api.getProducts(),
        api.getCustomers(),
        api.getTrackingConfig().catch(() => ({ success: false })),
        api.getSideVehicles().catch(() => ({ success: false, vehicles: [] }))
      ]);

      if (activeRes.success) setActiveTrips(activeRes.trips || []);
      if (histRes.success) setHistoryTrips(histRes.trips || []);
      if (repsRes.success) setReps(repsRes.reps || []);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (custRes.success) setCustomers(custRes.customers || []);
      if (cfgRes?.success && cfgRes.mapboxToken) setMapboxToken(cfgRes.mapboxToken);
      if (vehRes?.success) setVehicles(vehRes.vehicles || []);
    } catch (err) {
      console.error('Error loading work plan data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAllData();

    function onSocketUpdate() { loadAllData(true); }

    function onAttendanceChange(data) {
      loadAllData(true);
      if (data && data.type === 'clock_out') {
        const timeFormatted = data.time ? `الساعة ${data.time}` : '';
        setAttendanceNotice(`🔴 تنبيه انصراف: قام المندوب (${data.user_name || 'مندوب'}) بتسجيل الانصراف ${timeFormatted} وأصبح غير متاح لإسناد أوامر شغل جديدة.`);
        setTimeout(() => setAttendanceNotice(null), 12000);
      } else if (data && data.type === 'clock_in') {
        setAttendanceNotice(`🟢 المندوب (${data.user_name || 'مندوب'}) سجل حضوره بالعمل الآن وأصبح متاحاً.`);
        setTimeout(() => setAttendanceNotice(null), 6000);
      }
    }

    socket.on('trip-dispatched', onSocketUpdate);
    socket.on('trip-preparing', onSocketUpdate);
    socket.on('trip-preparation-ready', (data) => {
      if (data?.message) {
        setAttendanceNotice(`🔔 ${data.message}`);
        setTimeout(() => setAttendanceNotice(null), 12000);
      }
      loadAllData(true);
    });
    socket.on('trip-execution-confirmed', onSocketUpdate);
    socket.on('trip-promoted', onSocketUpdate);
    socket.on('trip-started', onSocketUpdate);
    socket.on('trip-paused', onSocketUpdate);
    socket.on('trip-resumed', onSocketUpdate);
    socket.on('trip-prepared', onSocketUpdate);
    socket.on('trip-confirmed', onSocketUpdate);
    socket.on('trip-settled', onSocketUpdate);
    socket.on('stock-request-updated', onSocketUpdate);
    socket.on('new-invoice', onSocketUpdate);
    socket.on('rep-returned-to-base', onSocketUpdate);
    socket.on('attendance_updated', onAttendanceChange);
    socket.on('rep_clocked_out', onAttendanceChange);

    return () => {
      socket.off('trip-dispatched', onSocketUpdate);
      socket.off('trip-preparing', onSocketUpdate);
      socket.off('trip-preparation-ready');
      socket.off('trip-execution-confirmed', onSocketUpdate);
      socket.off('trip-promoted', onSocketUpdate);
      socket.off('trip-started', onSocketUpdate);
      socket.off('trip-paused', onSocketUpdate);
      socket.off('trip-resumed', onSocketUpdate);
      socket.off('trip-prepared', onSocketUpdate);
      socket.off('trip-confirmed', onSocketUpdate);
      socket.off('trip-settled', onSocketUpdate);
      socket.off('stock-request-updated', onSocketUpdate);
      socket.off('new-invoice', onSocketUpdate);
      socket.off('rep-returned-to-base', onSocketUpdate);
      socket.off('attendance_updated', onAttendanceChange);
      socket.off('rep_clocked_out', onAttendanceChange);
    };
  }, []);

  // Filtered Services vs Products from products list
  const availableServices = products.filter(p => p.item_type === 'service');
  const availablePhysicalProducts = products.filter(p => p.item_type !== 'service');

  // Estimated Total for New Work Order (Service fee + products)
  const estimatedTotalAmount = (Number(serviceFee || 0)) + newPlanItems.reduce((acc, it) => {
    const p = products.find(prod => prod.id === it.product_id);
    return acc + ((p?.unit_price || 0) * (it.quantity || 1));
  }, 0);

  // Fetch selected vehicle stock map whenever selectedVehicleId is set (vehicle contents = rep custody)
  useEffect(() => {
    if (selectedVehicleId) {
      api.getSideWarehouse(selectedVehicleId)
        .then(res => {
          if (res?.success && Array.isArray(res.products)) {
            const map = {};
            res.products.forEach(p => {
              map[p.id] = Number(p.vehicle_stock_quantity ?? 0);
            });
            setVehicleStockMap(map);
          }
        })
        .catch(() => setVehicleStockMap({}));
    } else {
      setVehicleStockMap({});
    }
  }, [selectedVehicleId]);

  // Open New Work Order Modal
  const openNewWorkOrderModal = () => {
    setOrderCustomer(null);
    setOrderCustomerLocationId('');
    setCustSearchTerm('');
    setWorkOrderCategory('');
    setSelectedVehicleId('');
    setStockSource('main');
    setVehicleStockMap({});
    setLinkedInvoiceDraft(null);
    setAssignedRepsList([]);
    setMaintenanceNotes('');
    setServiceFee('');
    setSelectedServiceId('');
    setServiceSearchQuery('');
    setServiceTypeFilter('matching');
    setSelectedServiceIds([]);
    setDeviceModel('');
    setSerialNumber('');
    setMaintenanceStatus('en_route');
    setDeviceSerialHistoryInfo(null);
    setNewPlanItems([]);
    setInStockSerialsMap({});
    setNewPlanRepId('');
    setRepSearchTerm('');
    setNewPlanNotes('');
    setPlanError('');
    setPlanSuccess('');
    setCancelledDraftNotice('');
    setIsNewPlanOpen(true);
  };

  const handleCloseNewWorkOrderModal = () => {
    if (linkedInvoiceDraft?._isUnsavedInvoice) {
      setCancelledDraftNotice(
        `تم إلغاء أمر الشغل والتراجع عن المسودة (${linkedInvoiceDraft.invoice_number || 'فاتورة معلقة'}) — لم يتم حفظ الفاتورة أو خصم أي كمية من المخزن.`
      );
    }
    setLinkedInvoiceDraft(null);
    setIsNewPlanOpen(false);
  };

  // Pre-fill New Work Order modal when redirected from POS Cashier or Manager Approval
  useEffect(() => {
    if (!pendingWorkOrderDraft || loading) return;
    openNewWorkOrderModal();
    setLinkedInvoiceDraft(pendingWorkOrderDraft);

    const matchedCust = customers.find(c => Number(c.id) === Number(pendingWorkOrderDraft.customer_id));
    if (matchedCust) {
      setOrderCustomer(matchedCust);
    } else if (pendingWorkOrderDraft.customer_id) {
      setOrderCustomer({
        id: pendingWorkOrderDraft.customer_id,
        name: pendingWorkOrderDraft.customer_name || 'عميل',
        business_name: pendingWorkOrderDraft.business_name || '',
        locations: []
      });
    }
    if (pendingWorkOrderDraft.customer_location_id) {
      setTimeout(() => {
        setOrderCustomerLocationId(String(pendingWorkOrderDraft.customer_location_id));
      }, 0);
    }
    if (pendingWorkOrderDraft.notes) {
      setNewPlanNotes(pendingWorkOrderDraft.notes);
    }
    if (pendingWorkOrderDraft.vehicle_id) {
      setSelectedVehicleId(String(pendingWorkOrderDraft.vehicle_id));
      setStockSource(pendingWorkOrderDraft.stock_source === 'vehicle' ? 'vehicle' : 'main');
    } else if (pendingWorkOrderDraft.stock_source) {
      setStockSource(pendingWorkOrderDraft.stock_source);
    }

    const { bundles, totalInstallationFee, hasAnyInstallation } = getBundlesInstallationSummary(pendingWorkOrderDraft, []);
    if (bundles.length > 0 && hasAnyInstallation) {
      setWorkOrderCategory('installation');
      if (totalInstallationFee > 0) {
        setServiceFee(String(totalInstallationFee));
        const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
        setMaintenanceNotes(installLabel);
      }
    }

    if (onConsumeWorkOrderDraft) {
      onConsumeWorkOrderDraft();
    }
  }, [pendingWorkOrderDraft, loading, customers]);

  const getBundlesInstallationSummary = (sourceInvoiceDraft = linkedInvoiceDraft, sourcePlanItems = newPlanItems) => {
    const allSourceItems = [
      ...(sourceInvoiceDraft?.items || []).map(it => ({ ...it, fromInvoice: true })),
      ...(sourcePlanItems || []).map(it => ({ ...it, fromInvoice: false }))
    ];
    const bundles = [];
    let totalInstallationFee = 0;
    let totalRepInstallationCommission = 0;

    for (const item of allSourceItems) {
      const prod = products.find(p => Number(p.id) === Number(item.product_id));
      const isBundle = item.item_type === 'bundle' || prod?.item_type === 'bundle';
      if (!isBundle) continue;
      const qty = Number(item.quantity || 1);
      const unitInstallFee = Number(prod?.installation_fee ?? item.installation_fee ?? 0);
      const unitRepComm = Number(prod?.installation_rep_commission ?? item.installation_rep_commission ?? 0);
      const lineInstallFee = Math.round(unitInstallFee * qty * 100) / 100;
      const lineRepComm = Math.round(unitRepComm * qty * 100) / 100;
      totalInstallationFee += lineInstallFee;
      totalRepInstallationCommission += lineRepComm;
      bundles.push({
        product_id: item.product_id,
        name: prod?.name || item.product_name || 'سلة منتجات',
        qty,
        unitFee: unitInstallFee,
        lineFee: lineInstallFee,
        unitRepComm,
        lineRepComm,
        fromInvoice: item.fromInvoice
      });
    }

    const hasAnyInstallation = bundles.some(b => b.unitFee > 0 || b.unitRepComm > 0);
    return {
      bundles,
      totalInstallationFee: Math.round(totalInstallationFee * 100) / 100,
      totalRepInstallationCommission: Math.round(totalRepInstallationCommission * 100) / 100,
      hasAnyInstallation
    };
  };

  const syncAssignedRepsWithBundleCommission = (totalRepCommission, isInstallationContext) => {
    setAssignedRepsList(prev => prev.map(r => {
      if (isInstallationContext && totalRepCommission > 0) {
        if (r.commission_source === 'bundle_installation' || Number(r.commission_value || 0) === 0) {
          return {
            ...r,
            commission_type: 'fixed',
            commission_value: totalRepCommission,
            commission_source: 'bundle_installation'
          };
        }
      } else if (r.commission_source === 'bundle_installation') {
        return {
          ...r,
          commission_type: 'fixed',
          commission_value: 0,
          commission_source: 'default'
        };
      }
      return r;
    }));
  };

  const applyBundleInstallationFee = (mode = 'set') => {
    const { bundles, totalInstallationFee } = getBundlesInstallationSummary();
    if (totalInstallationFee <= 0) return;
    if (mode === 'add') {
      const current = Number(serviceFee || 0);
      setServiceFee(String(Math.round((current + totalInstallationFee) * 100) / 100));
    } else {
      setServiceFee(String(totalInstallationFee));
    }
    const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
    setMaintenanceNotes(prev => {
      if (!prev || !prev.trim() || prev.startsWith('تركيب:')) return installLabel;
      return prev.includes(installLabel) ? prev : `${prev} | ${installLabel}`;
    });
  };

  const handleSelectWorkOrderCategory = (catId) => {
    setWorkOrderCategory(catId);
    if (catId === 'installation') {
      const { bundles, totalInstallationFee, totalRepInstallationCommission, hasAnyInstallation } = getBundlesInstallationSummary();
      if (bundles.length > 0 && totalInstallationFee > 0) {
        setServiceFee(String(totalInstallationFee));
        const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
        setMaintenanceNotes(prev => (!prev || !prev.trim() || prev.startsWith('تركيب:')) ? installLabel : prev);
      }
      syncAssignedRepsWithBundleCommission(totalRepInstallationCommission, hasAnyInstallation);
    } else if (catId === 'maintenance' || catId === 'setup') {
      setServiceTypeFilter('matching');
      setServiceSearchQuery('');
      if (catId === 'maintenance') {
        setDeviceModel('');
        setSerialNumber('');
        setDeviceSerialHistoryInfo(null);
      }
    }
  };

  const filteredDbServices = availableServices.filter((s) => {
    const sType = s.service_type || 'general';
    if (serviceTypeFilter === 'matching') {
      if (workOrderCategory === 'maintenance' && sType !== 'maintenance' && sType !== 'general') return false;
      if (workOrderCategory === 'setup' && sType !== 'setup' && sType !== 'general') return false;
      if (workOrderCategory === 'installation' && sType !== 'installation' && sType !== 'general') return false;
    } else if (serviceTypeFilter !== 'all') {
      if (sType !== serviceTypeFilter) return false;
    }

    if (serviceSearchQuery.trim()) {
      const q = serviceSearchQuery.trim().toLowerCase();
      return (
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.code && s.code.toLowerCase().includes(q)) ||
        (s.category && s.category.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleApplyDbService = (serviceObj, mode = 'set') => {
    if (!serviceObj) return;
    const feeNum = Number(serviceObj.unit_price || 0);
    setSelectedServiceId(String(serviceObj.id));
    if (mode === 'add') {
      setSelectedServiceIds(prev => (prev.includes(serviceObj.id) ? prev : [...prev, serviceObj.id]));
      setServiceFee(prev => String(Math.round(((Number(prev || 0)) + feeNum) * 100) / 100));
      setMaintenanceNotes(prev => {
        const cleanPrev = (prev || '').trim();
        if (!cleanPrev) return serviceObj.name;
        return cleanPrev.includes(serviceObj.name) ? cleanPrev : `${cleanPrev} + ${serviceObj.name}`;
      });
    } else {
      setSelectedServiceIds([serviceObj.id]);
      setServiceFee(String(feeNum));
      setMaintenanceNotes(serviceObj.name);
    }
  };

  // Handlers for Multi-Rep Assignment & Commission in New Work Order
  const handleAddRepToOrder = (repId) => {
    if (!repId) return;
    const repObj = reps.find(r => r.id === Number(repId));
    if (!repObj) return;
    if (assignedRepsList.some(r => r.rep_id === repObj.id)) {
      alert('هذا المندوب مضاف بالفعل في أمر الشغل');
      return;
    }
    const { totalRepInstallationCommission, hasAnyInstallation } = getBundlesInstallationSummary();
    const useBundleInstallComm = hasAnyInstallation && totalRepInstallationCommission > 0 && (workOrderCategory === 'installation' || !workOrderCategory);
    const isFirst = assignedRepsList.length === 0;
    const isPiece = repObj.employment_type === 'piece_rate';
    const cType = useBundleInstallComm
      ? 'fixed'
      : (isPiece ? (repObj.default_commission_type || 'fixed') : 'fixed');
    const cVal = useBundleInstallComm
      ? totalRepInstallationCommission
      : (isPiece ? Number(repObj.default_commission_value || 0) : 0);

    setAssignedRepsList(prev => [...prev, {
      rep_id: repObj.id,
      name: repObj.name,
      phone: repObj.phone || '',
      employment_type: repObj.employment_type || 'salary',
      commission_type: cType,
      commission_value: cVal,
      commission_source: useBundleInstallComm ? 'bundle_installation' : 'default',
      is_primary: isFirst ? 1 : 0
    }]);
  };

  const handleRemoveRepFromOrder = (repId) => {
    setAssignedRepsList(prev => {
      const updated = prev.filter(r => r.rep_id !== repId);
      if (updated.length > 0 && !updated.some(r => r.is_primary)) {
        updated[0].is_primary = 1;
      }
      return updated;
    });
  };

  const handleSetPrimaryRep = (repId) => {
    setAssignedRepsList(prev => prev.map(r => ({
      ...r,
      is_primary: r.rep_id === repId ? 1 : 0
    })));
  };

  const handleUpdateRepCommission = (repId, field, val) => {
    setAssignedRepsList(prev => prev.map(r => {
      if (r.rep_id === repId) {
        return { ...r, [field]: val, commission_source: 'manual' };
      }
      return r;
    }));
  };

  // Manager confirms execution of a preparing / ready_to_confirm order -> notifies Reps to start
  const handleApproveExecution = async (trip) => {
    if (!window.confirm(`هل أنت متأكد من تأكيد أمر الشغل #${trip.id} وإرساله للمناديب للتنفيذ الفعلي والتوجه للعميل؟`)) return;
    try {
      const res = await api.approveTripExecution(trip.id);
      if (res.success) {
        alert(res.message);
        loadAllData(true);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء تأكيد أمر الشغل');
    }
  };

  // Open Promote Modal (inspection -> setup, setup -> installation)
  const handleOpenPromoteModal = (trip, targetCat) => {
    setPromoteTripModal(trip);
    setPromoteTargetCategory(targetCat);
    setPromoteServiceFee('');
    setPromoteNotes('');
    setPromoteVehicleId(trip.vehicle_id ? String(trip.vehicle_id) : '');
  };

  const handleConfirmPromote = async (e) => {
    e.preventDefault();
    if (!promoteTripModal) return;
    setSubmittingPromote(true);
    try {
      const res = await api.promoteTripStage(promoteTripModal.id, {
        target_category: promoteTargetCategory,
        service_fee: Number(promoteServiceFee || 0),
        maintenance_notes: promoteNotes.trim(),
        vehicle_id: promoteVehicleId ? Number(promoteVehicleId) : null,
        initial_status: 'preparing'
      });
      if (res.success) {
        alert(res.message);
        setPromoteTripModal(null);
        loadAllData(true);
      }
    } catch (err) {
      alert(err.message || 'فشل في تحويل مرحلة أمر الشغل');
    } finally {
      setSubmittingPromote(false);
    }
  };

  // Manager Confirms the Prepared Order (post-execution settlement & piece-rate payout)
  const handleConfirmTrip = async (trip) => {
    if (!window.confirm(`هل أنت متأكد من اعتماد وتأكيد أمر الشغل #${trip.id}؟\nسيتم احتساب عمولات المناديب وصرف عمولة مناديب القطعة فورياً.`)) return;
    try {
      const res = await api.confirmTrip(trip.id);
      if (res.success) {
        alert(res.message);
        loadAllData(true);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء اعتماد وتأكيد أمر الشغل');
    }
  };

  // Prepare Order (Convert to prepared)
  const handlePrepareTrip = async (trip) => {
    try {
      const res = await api.prepareTrip(trip.id);
      if (res.success) {
        alert(res.message);
        loadAllData(true);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء تجهيز أمر الشغل');
    }
  };

  // Pause Order (Suspend work order until completion)
  const handlePauseTrip = async (trip) => {
    const reason = window.prompt(`سبب تعليق أمر الشغل #${trip.id} مؤقتاً (اختياري):`, 'تعليق مؤقت لحين استكمال العمل');
    if (reason === null) return;
    try {
      const res = await api.pauseTrip(trip.id, { reason });
      if (res.success) {
        alert(res.message);
        loadAllData(true);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء تعليق أمر الشغل');
    }
  };

  // Resume Order (Re-activate a paused work order)
  const handleResumeTrip = async (trip) => {
    try {
      const res = await api.resumeTrip(trip.id, {});
      if (res.success) {
        alert(res.message);
        loadAllData(true);
      }
    } catch (err) {
      if (err.data?.has_active_trip) {
        const proceed = window.confirm(`${err.data.message}\nهل تريد تعليق الأمر المفتوح حالياً (#${err.data.active_trip_id}) تلقائياً واستئناف هذا الأمر؟`);
        if (proceed) {
          try {
            const retry = await api.resumeTrip(trip.id, { pause_active: true });
            if (retry.success) {
              alert(retry.message);
              loadAllData(true);
            }
          } catch (retryErr) {
            alert(retryErr.message || 'حدث خطأ أثناء استئناف أمر الشغل');
          }
        }
        return;
      }
      alert(err.message || 'حدث خطأ أثناء استئناف أمر الشغل');
    }
  };

  // --------------------------------------------------------------------------
  // Mapbox Interactive Picker in New Customer Modal
  // --------------------------------------------------------------------------
  const handleNewCustMapLocationPicked = async (lat, lng) => {
    setNewCustData(prev => ({
      ...prev,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6))
    }));

    try {
      const res = await reverseGeocodeCoordinates(lat, lng);
      if (res && res.address) {
        setNewCustData(prev => ({
          ...prev,
          address: res.address,
          business_name: prev.business_name || res.placeName
        }));
        setPlaceQuery(res.address);
      }
    } catch (err) {
      console.warn('Reverse geocode error:', err);
    }
  };

  useEffect(() => {
    if (!isAddCustomerOpen) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
      return;
    }

    const timer = setTimeout(() => {
      if (!mapContainerRef.current) return;

      const token = mapboxToken?.trim().startsWith('pk.') 
        ? mapboxToken.trim() 
        : getMapboxTokenSync();

      if (!token || !token.startsWith('pk.')) {
        console.warn('WorkPlanPage: Waiting for valid Mapbox token...');
        return;
      }

      mapboxgl.accessToken = token;

      try {
        const initialLng = Number(newCustData.longitude) || 31.2357;
        const initialLat = Number(newCustData.latitude) || 30.0444;

        const map = new mapboxgl.Map({
          container: mapContainerRef.current,
          style: 'mapbox://styles/mapbox/streets-v12',
          center: [initialLng, initialLat],
          zoom: 14
        });

        map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-left');

        const marker = new mapboxgl.Marker({ draggable: true, color: '#2563eb' })
          .setLngLat([initialLng, initialLat])
          .addTo(map);

        marker.on('dragend', () => {
          const lngLat = marker.getLngLat();
          handleNewCustMapLocationPicked(lngLat.lat, lngLat.lng);
        });

        map.on('click', (e) => {
          marker.setLngLat(e.lngLat);
          handleNewCustMapLocationPicked(e.lngLat.lat, e.lngLat.lng);
        });

        mapRef.current = map;
        markerRef.current = marker;
      } catch (err) {
        console.error('Error initializing map in WorkPlanPage:', err);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [isAddCustomerOpen, mapboxToken]);

  // Place Autocomplete Search for New Customer
  useEffect(() => {
    if (!placeQuery.trim() || placeQuery.trim().length < 2) {
      setPlaceResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingPlace(true);
      try {
        const token = mapboxToken?.trim().startsWith('pk.') ? mapboxToken.trim() : DEFAULT_MAPBOX_TOKEN;
        const mapboxUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(placeQuery.trim())}.json?country=eg&language=ar&access_token=${token}`;
        const res = await fetch(mapboxUrl);
        if (res.ok) {
          const data = await res.json();
          if (data.features && data.features.length > 0) {
            setPlaceResults(data.features.map(f => ({
              id: f.id,
              place_name: f.place_name_ar || f.place_name,
              center: f.center
            })));
            setIsSearchingPlace(false);
            return;
          }
        }

        // Fallback to OpenStreetMap
        const osmRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(placeQuery.trim())}&countrycodes=eg&limit=5`);
        if (osmRes.ok) {
          const osmData = await osmRes.json();
          setPlaceResults(osmData.map((item, idx) => ({
            id: `osm-${idx}`,
            place_name: item.display_name,
            center: [Number(item.lon), Number(item.lat)]
          })));
        }
      } catch (e) {
        console.error('Geocoding error:', e);
      } finally {
        setIsSearchingPlace(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [placeQuery, mapboxToken]);

  const handleSelectPlaceResult = (result) => {
    const [lng, lat] = result.center;
    setNewCustData(prev => ({
      ...prev,
      address: prev.address ? prev.address : result.place_name.split(',')[0],
      longitude: Number(lng.toFixed(6)),
      latitude: Number(lat.toFixed(6))
    }));
    setPlaceResults([]);
    setPlaceQuery('');

    if (mapRef.current && markerRef.current) {
      mapRef.current.flyTo({ center: [lng, lat], zoom: 15, duration: 1500 });
      markerRef.current.setLngLat([lng, lat]);
    }
  };

  const handleGetDeviceLocation = () => {
    if (!navigator.geolocation) return alert('الـ GPS غير مدعوم في متصفحك');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (mapRef.current && markerRef.current) {
          mapRef.current.flyTo({ center: [longitude, latitude], zoom: 16, duration: 1200 });
          markerRef.current.setLngLat([longitude, latitude]);
        }
        handleNewCustMapLocationPicked(latitude, longitude);
      },
      () => alert('تعذر جلب موقعك الحالي، يرجى تفعيل إذن الموقع.')
    );
  };

  // Submit New Customer and auto-select
  const handleSaveNewCustomer = async (e) => {
    e.preventDefault();
    setCustError('');
    if (!newCustData.name || !newCustData.phone) {
      setCustError('اسم العميل ورقم الهاتف حقول مطلوبة');
      return;
    }

    setSubmittingCust(true);
    try {
      const res = await api.createCustomer(newCustData);
      if (res.success && res.customer) {
        setCustomers(prev => [...prev, res.customer]);
        setOrderCustomer(res.customer); // Auto-select for work order!
        setIsAddCustomerOpen(false);
        setNewCustData({
          name: '',
          business_name: '',
          phone: '',
          address: '',
          latitude: 30.0444,
          longitude: 31.2357,
          notes: ''
        });
      } else {
        setCustError(res.message || 'فشل في حفظ العميل');
      }
    } catch (err) {
      setCustError(err.message || 'خطأ في إنشاء العميل');
    } finally {
      setSubmittingCust(false);
    }
  };

  // Helper: available quantity for extra custody items based on stockSource ('main' | 'vehicle')
  const getAvailableStockForPlan = (prod) => {
    if (!prod) return 0;
    if (stockSource === 'vehicle' && selectedVehicleId) {
      return Number(vehicleStockMap[prod.id] ?? 0);
    }
    return Number(prod.stock_quantity || 0);
  };

  // In-stock serials cache: { [productId]: string[] }
  const [inStockSerialsMap, setInStockSerialsMap] = useState({});
  const [loadingSerialsFor, setLoadingSerialsFor] = useState({});

  const loadSerialsForProduct = async (productId) => {
    if (inStockSerialsMap[productId] || loadingSerialsFor[productId]) return;
    setLoadingSerialsFor(prev => ({ ...prev, [productId]: true }));
    try {
      const wh = (stockSource === 'vehicle' && selectedVehicleId) ? 'side' : 'main';
      const vehId = (stockSource === 'vehicle' && selectedVehicleId) ? selectedVehicleId : '';
      const res = await api.getInStockSerials(productId, wh, vehId);
      if (res && res.success) {
        setInStockSerialsMap(prev => ({ ...prev, [productId]: res.serials || [] }));
      }
    } catch (e) {
      console.error('Error loading serials for product:', e);
    } finally {
      setLoadingSerialsFor(prev => ({ ...prev, [productId]: false }));
    }
  };

  const handleAddProductToPlan = (productId) => {
    const pId = Number(productId);
    const prod = products.find(p => p.id === pId);
    if (!prod) return;

    if (prod.has_serial === 1) {
      loadSerialsForProduct(pId);
    }

    const maxAvail = getAvailableStockForPlan(prod);
    const exists = newPlanItems.find(i => i.product_id === pId);
    const nextPlanItems = exists
      ? newPlanItems.map(i => i.product_id === pId ? { ...i, quantity: Math.min(maxAvail, i.quantity + 1) } : i)
      : [...newPlanItems, { product_id: pId, quantity: 1, serial_numbers: [] }];

    setNewPlanItems(nextPlanItems);

    const addedBundleHasInstall = prod.item_type === 'bundle' && (Number(prod.installation_fee || 0) > 0 || Number(prod.installation_rep_commission || 0) > 0);
    const { bundles, totalInstallationFee, totalRepInstallationCommission, hasAnyInstallation } = getBundlesInstallationSummary(linkedInvoiceDraft, nextPlanItems);

    if (addedBundleHasInstall || (workOrderCategory === 'installation' && hasAnyInstallation)) {
      if (addedBundleHasInstall) {
        setWorkOrderCategory('installation');
      }
      if (totalInstallationFee > 0) {
        setServiceFee(String(totalInstallationFee));
        const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
        setMaintenanceNotes(prev => (!prev || !prev.trim() || prev.startsWith('تركيب:')) ? installLabel : prev);
      }
      syncAssignedRepsWithBundleCommission(totalRepInstallationCommission, true);
    }
  };

  const handleRemoveProductFromPlan = (productId) => {
    const nextPlanItems = newPlanItems.filter(i => i.product_id !== productId);
    setNewPlanItems(nextPlanItems);

    const { bundles, totalInstallationFee, totalRepInstallationCommission, hasAnyInstallation } = getBundlesInstallationSummary(linkedInvoiceDraft, nextPlanItems);
    if (workOrderCategory === 'installation') {
      if (totalInstallationFee > 0) {
        setServiceFee(String(totalInstallationFee));
        const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
        setMaintenanceNotes(prev => (!prev || prev.trim().startsWith('تركيب:')) ? installLabel : prev);
      } else if (bundles.length === 0) {
        setServiceFee('');
        setMaintenanceNotes(prev => (prev && prev.trim().startsWith('تركيب:')) ? '' : prev);
      }
      syncAssignedRepsWithBundleCommission(totalRepInstallationCommission, hasAnyInstallation);
    }
  };

  const handleUpdateItemQty = (productId, newQty) => {
    const prod = products.find(p => p.id === productId);
    const maxQty = prod ? Math.max(1, getAvailableStockForPlan(prod)) : 9999;
    const clampedQty = Math.max(1, Math.min(maxQty, Number(newQty) || 1));
    const nextPlanItems = newPlanItems.map(i => {
      if (i.product_id === productId) {
        const curSerials = i.serial_numbers || [];
        const nextSerials = curSerials.length > clampedQty ? curSerials.slice(0, clampedQty) : curSerials;
        return { ...i, quantity: clampedQty, serial_numbers: nextSerials };
      }
      return i;
    });
    setNewPlanItems(nextPlanItems);

    if (prod?.item_type === 'bundle' && (workOrderCategory === 'installation' || Number(prod.installation_fee || 0) > 0 || Number(prod.installation_rep_commission || 0) > 0)) {
      const { bundles, totalInstallationFee, totalRepInstallationCommission, hasAnyInstallation } = getBundlesInstallationSummary(linkedInvoiceDraft, nextPlanItems);
      if (workOrderCategory === 'installation' && hasAnyInstallation) {
        if (totalInstallationFee > 0) {
          setServiceFee(String(totalInstallationFee));
          const installLabel = `تركيب: ${bundles.map(b => `${b.name}${b.qty > 1 ? ` (×${b.qty})` : ''}`).join(' + ')}`;
          setMaintenanceNotes(prev => (!prev || !prev.trim() || prev.startsWith('تركيب:')) ? installLabel : prev);
        }
        syncAssignedRepsWithBundleCommission(totalRepInstallationCommission, true);
      }
    }
  };

  const handleToggleSerialSelection = (productId, serialNumber) => {
    setNewPlanItems(prev => prev.map(item => {
      if (item.product_id !== productId) return item;
      const cur = item.serial_numbers || [];
      const exists = cur.includes(serialNumber);
      if (exists) {
        return { ...item, serial_numbers: cur.filter(s => s !== serialNumber) };
      } else {
        if (cur.length >= item.quantity) {
          alert(`تم تحديد الحد الأقصى من السيريالات (${item.quantity}) لهذا الصنف. قم بزيادة الكمية إذا أردت اختيار المزيد.`);
          return item;
        }
        return { ...item, serial_numbers: [...cur, serialNumber] };
      }
    }));
  };

  const handleAutoSelectSerials = (productId) => {
    const available = inStockSerialsMap[productId] || [];
    setNewPlanItems(prev => prev.map(item => {
      if (item.product_id !== productId) return item;
      const needed = item.quantity;
      const chosen = available.slice(0, needed);
      return { ...item, serial_numbers: chosen };
    }));
  };

  const handleClearSerials = (productId) => {
    setNewPlanItems(prev => prev.map(item => {
      if (item.product_id !== productId) return item;
      return { ...item, serial_numbers: [] };
    }));
  };

  const handleAddManualSerial = (productId, inputSerial) => {
    const clean = (inputSerial || '').trim();
    if (!clean) return;
    const available = inStockSerialsMap[productId] || [];
    if (!available.includes(clean)) {
      alert(`السيريال (${clean}) غير متاح في رصيد المخزن الرئيسي الحالي لهذا الصنف`);
      return;
    }
    handleToggleSerialSelection(productId, clean);
  };

  // Dynamic lookup on serial number to check prior device maintenance
  const handleSerialChange = (val) => {
    setSerialNumber(val);
    const clean = val ? val.trim() : '';
    if (clean.length >= 3) {
      setCheckingSerial(true);
      api.getDeviceHistory(clean)
        .then(res => {
          if (res.success && res.total_orders_count > 0) {
            setDeviceSerialHistoryInfo(res);
            if (!deviceModel && res.device_model) {
              setDeviceModel(res.device_model);
            }
          } else {
            setDeviceSerialHistoryInfo(null);
          }
        })
        .catch(() => setDeviceSerialHistoryInfo(null))
        .finally(() => setCheckingSerial(false));
    } else {
      setDeviceSerialHistoryInfo(null);
    }
  };

  // Submit New Work Order (أمر الشغل الجديد)
  const handleCreateWorkOrder = async (e) => {
    e.preventDefault();
    setPlanError('');
    setPlanSuccess('');

    if (!orderCustomer) {
      setPlanError('يرجى تحديد العميل المستهدف لأمر الشغل أولاً');
      return;
    }

    if (!workOrderCategory) {
      setPlanError('يرجى الضغط على نوع أمر الشغل (صيانة / تركيب / تجهيزات / معاينات) لفتح الكارت وتحديد التفاصيل');
      return;
    }

    const invoiceItemsCount = (linkedInvoiceDraft?.items || []).length;
    const hasPhysicalItems = newPlanItems.length > 0 || invoiceItemsCount > 0;
    const hasVehicleCustody = Boolean(selectedVehicleId);
    const hasServiceDetails = Boolean(maintenanceNotes.trim()) || Number(serviceFee || 0) > 0;

    if (workOrderCategory === 'installation' && !hasServiceDetails && !hasPhysicalItems && !hasVehicleCustody) {
      setPlanError('يرجى تحديد السلة / الأصناف المطلوب تركيبها أو تفاصيل التركيب');
      return;
    }

    // Validate that extra serialized items have all serials assigned
    for (const item of newPlanItems) {
      const prod = products.find(p => p.id === item.product_id);
      if (prod && prod.has_serial === 1) {
        const serials = item.serial_numbers || [];
        if (serials.length !== item.quantity) {
          setPlanError(`يرجى تحديد كافة السيريالات المطلوبة (${item.quantity}) للصنف (${prod.name}) - تم تحديد ${serials.length} فقط`);
          return;
        }
      }
    }

    if (assignedRepsList.length === 0) {
      setPlanError('يرجى اختيار مندوب أو فني واحد على الأقل لإسناد أمر الشغل');
      return;
    }

    // Check availability for salary reps
    for (const ar of assignedRepsList) {
      const chosenRep = reps.find(r => r.id === ar.rep_id);
      if (chosenRep && chosenRep.employment_type !== 'piece_rate') {
        if (chosenRep.is_clocked_out === 1) {
          setPlanError(`❌ لا يمكن إسناد أمر الشغل للمندوب (${chosenRep.name}) لأنه قام بتسجيل الانصراف لهذا اليوم.`);
          return;
        }
        if (chosenRep.is_on_leave === 1) {
          setPlanError(`❌ لا يمكن إسناد أمر الشغل للمندوب (${chosenRep.name}) لوجود إجازة رسمية معتمدة له اليوم.`);
          return;
        }
      }
    }

    setSubmittingPlan(true);
    try {
      const customerIds = [orderCustomer.id];
      const invoiceItemsPayload = (linkedInvoiceDraft?.items || []).map(i => ({
        product_id: i.product_id,
        quantity: i.quantity,
        serial_numbers: i.serial_numbers || [],
        from_invoice: true
      }));
      const extraItemsPayload = newPlanItems.map(i => ({
        product_id: i.product_id,
        quantity: i.quantity,
        serial_numbers: i.serial_numbers || [],
        from_invoice: false
      }));
      const itemsPayload = [...invoiceItemsPayload, ...extraItemsPayload];

      const computedOrderType = (workOrderCategory === 'maintenance' || workOrderCategory === 'setup' || workOrderCategory === 'inspection')
        ? ((itemsPayload.length > 0 || hasVehicleCustody) ? 'both' : 'service')
        : (hasServiceDetails && itemsPayload.length > 0)
        ? 'both'
        : itemsPayload.length > 0
        ? 'products'
        : 'service';

      const selectedLoc = orderCustomer?.locations?.find(l => String(l.id) === String(orderCustomerLocationId));
      const locId = selectedLoc?.id || (orderCustomerLocationId ? Number(orderCustomerLocationId) : null);
      const locName = selectedLoc?.name || 'المقر الرئيسي';
      const locAddress = selectedLoc?.address || orderCustomer?.address || '';

      const primaryRep = assignedRepsList.find(r => r.is_primary) || assignedRepsList[0];

      const effectiveStockSrc = (stockSource === 'vehicle' && selectedVehicleId) ? 'vehicle' : 'main';
      const pendingInvoicePayload = (linkedInvoiceDraft?._isUnsavedInvoice && linkedInvoiceDraft?.pending_invoice_payload)
        ? {
            ...linkedInvoiceDraft.pending_invoice_payload,
            stock_source: effectiveStockSrc,
            vehicle_id: effectiveStockSrc === 'vehicle' && selectedVehicleId ? Number(selectedVehicleId) : null
          }
        : null;

      const dispatchBody = {
        rep_id: Number(primaryRep.rep_id),
        assigned_reps: assignedRepsList,
        category: workOrderCategory,
        items: itemsPayload,
        customer_ids: customerIds,
        notes: newPlanNotes,
        order_type: computedOrderType,
        maintenance_notes: maintenanceNotes,
        service_fee: Number(serviceFee || 0),
        device_model: workOrderCategory === 'maintenance' ? '' : deviceModel.trim(),
        serial_number: workOrderCategory === 'maintenance' ? '' : serialNumber.trim(),
        maintenance_status: maintenanceStatus,
        customer_location_id: locId,
        customer_location_name: locName,
        customer_location_address: locAddress,
        vehicle_id: selectedVehicleId ? Number(selectedVehicleId) : null,
        stock_source: effectiveStockSrc,
        linked_invoice_id: linkedInvoiceDraft?._isUnsavedInvoice ? null : (linkedInvoiceDraft?.invoice_id || null),
        linked_invoice_number: linkedInvoiceDraft?._isUnsavedInvoice ? '' : (linkedInvoiceDraft?.invoice_number || ''),
        pending_invoice_payload: pendingInvoicePayload,
        action_request_id: linkedInvoiceDraft?.action_request_id || null,
        initial_status: 'preparing'
      };

      let res = await api.dispatchTrip(dispatchBody);

      if (res && res.requires_admin_confirmation && pendingInvoicePayload) {
        const proceed = window.confirm(res.message);
        if (proceed) {
          res = await api.dispatchTrip({
            ...dispatchBody,
            pending_invoice_payload: {
              ...pendingInvoicePayload,
              confirmed_reserved_stock: true
            }
          });
        } else {
          setSubmittingPlan(false);
          return;
        }
      }

      if (res.success) {
        setPlanSuccess(res.message || '🚀 تم اعتماد أمر الشغل بنجاح وإرساله للمناديب وإشعارهم في الميدان!');
        await loadAllData(true);
        setTimeout(() => {
          setIsNewPlanOpen(false);
        }, 1200);
      } else {
        setPlanError(res.message || 'فشل في اعتماد أمر الشغل');
      }
    } catch (err) {
      setPlanError(err.message || 'حدث خطأ في الخادم أثناء اعتماد أمر الشغل');
    } finally {
      setSubmittingPlan(false);
    }
  };

  // Quick Add Rep Handler
  const handleQuickAddRep = async (e) => {
    e.preventDefault();
    if (!newRepName || !newRepUsername || !newRepPassword) {
      alert('الاسم واسم المستخدم وكلمة المرور مطلوبة');
      return;
    }
    setSubmittingRep(true);
    try {
      const res = await api.createRep({
        name: newRepName,
        username: newRepUsername,
        password: newRepPassword,
        phone: newRepPhone
      });
      if (res.success) {
        alert('✅ تم تسجيل المندوب بنجاح!');
        const updatedReps = await api.getReps();
        if (updatedReps.success) {
          setReps(updatedReps.reps || []);
          if (res.repId) setNewPlanRepId(res.repId.toString());
        }
        setIsQuickAddRepOpen(false);
        setNewRepName('');
        setNewRepUsername('');
        setNewRepPassword('');
        setNewRepPhone('');
      } else {
        alert(res.message || 'فشل في تسجيل المندوب');
      }
    } catch (err) {
      alert(err.message || 'خطأ في إنشاء المندوب');
    } finally {
      setSubmittingRep(false);
    }
  };

  // --------------------------------------------------------------------------
  // Settlement Handlers
  // --------------------------------------------------------------------------
  const openSettlementModal = (trip) => {
    setSettleTripModal(trip);
    setSettleNotes('');
    setSettleError('');

    const initReturns = {};
    (trip.items || []).forEach(item => {
      const expected = item.from_invoice === 1 ? 0 : Math.max(0, item.quantity_given - item.quantity_sold);
      initReturns[item.product_id] = expected;
    });
    setSettleReturns(initReturns);

    const initVehReturns = {};
    (trip.vehicle_items || []).forEach(vi => {
      initVehReturns[vi.product_id] = Number(vi.quantity_remaining || 0);
    });
    setSettleVehicleReturns(initVehReturns);

    const initialCash = getTripRequiredAmount(trip);
    setSettleCash(initialCash.toString());
  };

  const handleConfirmSettlement = async (e) => {
    e.preventDefault();
    if (!settleTripModal) return;

    setSettleError('');
    setSubmittingSettle(true);

    const returnsArray = (settleTripModal.items || []).map(item => ({
      product_id: item.product_id,
      quantity_returned: Number(settleReturns[item.product_id] || 0)
    }));
    const vehicleReturnsArray = (settleTripModal.vehicle_items || []).map(vi => ({
      product_id: vi.product_id,
      quantity_returned: Number(settleVehicleReturns[vi.product_id] ?? 0)
    }));

    try {
      const res = await api.settleTrip(
        settleTripModal.id,
        returnsArray,
        Number(settleCash || 0),
        settleNotes,
        vehicleReturnsArray
      );

      if (res.success) {
        alert('🎉 تم تقفيل أمر الشغل والرحلة بنجاح، وتم إرجاع البضاعة المتبقية للمخزن!');
        setSettleTripModal(null);
        await loadAllData(true);
      } else {
        setSettleError(res.message || 'فشل في تقفيل الرحلة');
      }
    } catch (err) {
      setSettleError(err.message || 'خطأ في عملية التقفيل');
    } finally {
      setSubmittingSettle(false);
    }
  };

  // Helper for Order Type Badge
  const getOrderTypeBadge = (type) => {
    switch (type) {
      case 'service':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Wrench className="w-3 h-3" />
            <span>خدمة صيانة</span>
          </span>
        );
      case 'both':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
            <Sparkles className="w-3 h-3" />
            <span>صيانة + أصناف</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
            <Package className="w-3 h-3" />
            <span>أصناف / بضاعة</span>
          </span>
        );
    }
  };

  // Helper for Status Badge
  const getStatusBadge = (status) => {
    switch (status) {
      case 'preparing':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
            <span>📦 قيد التجهيز عند المناديب</span>
          </span>
        );
      case 'ready_to_confirm':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-indigo-100 text-indigo-900 border border-indigo-300 animate-pulse">
            <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
            <span>🔔 تم التجهيز (بانتظار تأكيد المدير)</span>
          </span>
        );
      case 'in_progress':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping"></span>
            في الميدان
          </span>
        );
      case 'paused':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-800 border border-orange-300">
            ⏸️ معلق مؤقتاً حتى الإتمام
          </span>
        );
      case 'prepared':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs animate-pulse">
            <span className="w-2 h-2 rounded-full bg-purple-600"></span>
            <span>✨ مجهز (بانتظار التأكيد)</span>
          </span>
        );
      case 'confirmed':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-900 border border-emerald-300 shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>✅ مؤكد ومعتمد</span>
          </span>
        );
      case 'returned':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse">
            🚩 عاد للمقر (جاهز للتقفيل)
          </span>
        );
      case 'pending_start':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
            ⏳ بانتظار الانطلاق
          </span>
        );
      case 'settled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-800 border border-slate-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-slate-600" />
            تم التقفيل والتسوية
          </span>
        );
      default:
        return <span className="text-xs text-slate-500">{status}</span>;
    }
  };

  // All Trips & Filtering
  const allTrips = [...activeTrips, ...historyTrips];
  const filteredTrips = allTrips.filter((t) => {
    const matchesStatus = statusFilter === 'all' ? true : t.status === statusFilter;
    const matchesCategory = categoryFilter === 'all' ? true : (t.category || 'maintenance') === categoryFilter;
    const q = (debouncedSearchQuery || '').trim().toLowerCase();
    const matchesSearch = 
      !q ||
      t.rep_name?.toLowerCase().includes(q) ||
      t.rep_phone?.includes(q) ||
      t.id.toString().includes(q) ||
      t.serial_number?.toLowerCase().includes(q) ||
      t.device_model?.toLowerCase().includes(q) ||
      t.maintenance_notes?.toLowerCase().includes(q) ||
      t.assigned_reps?.some(r => r.rep_name?.toLowerCase().includes(q) || r.rep_phone?.includes(q)) ||
      t.assigned_customers?.some(c => 
        c.customer_name?.toLowerCase().includes(q) ||
        c.business_name?.toLowerCase().includes(q)
      );
    return matchesStatus && matchesCategory && matchesSearch;
  });

  // KPI Calculations
  const activeRepsCount = activeTrips.filter(t => t.status === 'in_progress' || t.status === 'returned').length;
  const totalAssignedOrders = allTrips.reduce((acc, t) => acc + (t.assigned_customers?.length || 0), 0);
  const deliveredOrdersCount = allTrips.reduce((acc, t) => {
    const delivered = (t.assigned_customers || []).filter(c => c.delivery_status === 'delivered').length;
    return acc + delivered;
  }, 0);
  const totalSalesVolume = allTrips.reduce((acc, t) => acc + getTripRequiredAmount(t), 0);
  const totalCashCollected = allTrips.reduce((acc, t) => acc + Number(t.cash_collected || 0), 0);
  const deliveryRate = totalAssignedOrders > 0 ? Math.round((deliveredOrdersCount / totalAssignedOrders) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* 1. TOP HEADER & NEW WORK ORDER BUTTON */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <ClipboardList className="w-7 h-7 text-blue-600" />
            <span>خطة العمل وأوامر الشغل</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            إصدار ومتابعة أوامر الشغل للمناديب (صيانة / أصناف)، تتبع خطوط السير، وتقفيل الفواتير.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => loadAllData(true)}
            disabled={refreshing}
            className="p-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-2xl shadow-xs transition-colors cursor-pointer"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          {/* RENAME TO: أمر شغل جديد */}
          {/* Quick Scan Barcode Button */}
          <button
            type="button"
            onClick={() => setIsSearchScannerOpen(true)}
            className="px-4 py-2.5 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-300 font-bold text-xs sm:text-sm rounded-2xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
            title="مسح باركود جهاز والبحث الفوري عنه"
          >
            <Camera className="w-4 h-4 text-blue-600" />
            <span>مسح باركود جهاز</span>
          </button>

          <button
            onClick={openNewWorkOrderModal}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-md shadow-blue-500/25 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>أمر شغل جديد</span>
          </button>
        </div>
      </div>

      {/* Cancelled Deferred Draft Confirmation Banner */}
      {cancelledDraftNotice && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-2xl shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-xs sm:text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{cancelledDraftNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCancelledDraftNotice('')}
            className="p-1 hover:bg-amber-100 rounded-lg text-amber-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Real-time Socket Attendance Alert Banner */}
      {attendanceNotice && (
        <div className="p-3.5 bg-gradient-to-r from-rose-600 via-rose-700 to-red-700 text-white rounded-2xl shadow-lg border border-rose-400 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center gap-2.5 font-bold text-xs sm:text-sm">
            <LogOut className="w-5 h-5 shrink-0 animate-bounce" />
            <span>{attendanceNotice}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setAttendanceNotice(null)}
            className="p-1 hover:bg-white/20 rounded-lg text-white/80 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Quick Summary of Clocked-out / Unavailable Reps Today */}
      {reps.some(r => r.is_clocked_out === 1) && (
        <div className="p-3 bg-rose-50/80 border border-rose-200 rounded-2xl flex items-center justify-between gap-3 flex-wrap text-xs">
          <div className="flex items-center gap-2 font-bold text-rose-900">
            <div className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping"></div>
            <LogOut className="w-4 h-4 text-rose-600" />
            <span>مناديب سجلوا انصرافهم اليوم (غير متاحين لإسناد أوامر شغل جديدة):</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {reps.filter(r => r.is_clocked_out === 1).map(r => {
              const outTime = r.today_clock_out ? (r.today_clock_out.includes(' ') ? r.today_clock_out.split(' ')[1] : r.today_clock_out) : '';
              return (
                <span key={r.id} className="bg-white px-2.5 py-1 rounded-xl border border-rose-200 text-rose-700 font-bold flex items-center gap-1.5 shadow-2xs">
                  <span>🚗 {r.name}</span>
                  {outTime && (
                    <span className="text-[10px] bg-rose-100 text-rose-800 px-1.5 py-0.2 rounded font-mono font-medium">
                      انصراف: {outTime}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI DASHBOARD CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">مناديب في الميدان</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{activeRepsCount} <span className="text-xs font-normal text-slate-400">مندوب</span></div>
          <div className="text-[11px] text-blue-600 font-medium mt-1">أوامر شغل قيد التنفيذ</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">نسبة إنجاز الأوردرات</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600">{deliveryRate}%</div>
          <div className="text-[11px] text-slate-500 mt-1">
            تم تنفيذ <b>{deliveredOrdersCount}</b> من أصل <b>{totalAssignedOrders}</b> أمر شغل
          </div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي المبيعات والخدمات</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{totalSalesVolume.toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-indigo-600 font-medium mt-1">فواتير مبيعات + رسوم صيانة</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">النقدية المحصلة فعلياً</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <FileCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-700">{totalCashCollected.toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-amber-600 font-medium mt-1">المستلم والمورد بالخزينة</div>
        </div>
      </div>

      {/* FILTER & SEARCH BAR */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs space-y-3">
        {/* Row 1: Category Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 shrink-0">
            <Layers className="w-4 h-4 text-blue-600" />
            <span>تصنيف أمر الشغل:</span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none flex-wrap">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                categoryFilter === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              الكل (جميع الأقسام)
            </button>
            {WORK_ORDER_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  categoryFilter === cat.id
                    ? 'bg-blue-600 text-white shadow-xs ring-2 ring-blue-300'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Status Tabs & Search Box */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto w-full md:w-auto pb-1 md:pb-0 scrollbar-none">
            {[
              { id: 'all', label: 'الكل' },
              { id: 'ready_to_confirm', label: '🔔 جاهز للتأكيد' },
              { id: 'preparing', label: '📦 قيد التجهيز' },
              { id: 'pending_start', label: '⏳ بانتظار التنفيذ' },
              { id: 'in_progress', label: 'في الميدان' },
              { id: 'paused', label: '⏸️ معلق حتى الإتمام' },
              { id: 'returned', label: 'عاد للمقر' },
              { id: 'prepared', label: '✨ مجهز نهائي' },
              { id: 'confirmed', label: '✅ مؤكد ومعتمد' },
              { id: 'settled', label: 'مقفلة / منتهية' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="بحث بالمندوب، العميل، السيريال، أو العطل..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:bg-white font-medium"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsSearchScannerOpen(true)}
              className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
              title="مسح باركود / QR جهاز للبحث الفوري"
            >
              <Camera className="w-4 h-4 text-blue-600" />
              <span>مسح كود</span>
            </button>
          </div>
        </div>
      </div>

      {/* WORK ORDERS LIST */}
      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-500 space-y-3">
          <div className="animate-spin w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full mx-auto"></div>
          <p className="text-xs">جاري تحميل أوامر الشغل...</p>
        </div>
      ) : filteredTrips.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 space-y-3 shadow-xs">
          <ClipboardList className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-700 text-sm">لا توجد أوامر شغل مطابقة للبحث أو الفلتر</h3>
          <p className="text-xs max-w-sm mx-auto">
            يمكنك تسجيل أمر شغل جديد وتحديد العميل ونوع العمل (صيانة / أصناف) بالضغط على زر "أمر شغل جديد" أعلاه.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredTrips.map((trip) => {
            const stopsCount = trip.assigned_customers?.length || 0;
            const deliveredCount = (trip.assigned_customers || []).filter(c => c.delivery_status === 'delivered').length;
            const progressPct = stopsCount > 0 ? Math.round((deliveredCount / stopsCount) * 100) : 0;
            const isSettled = trip.status === 'settled';
            const customerObj = trip.assigned_customers?.[0] || null;

            return (
              <div 
                key={trip.id}
                className={`bg-white rounded-3xl border p-5 sm:p-6 transition-all shadow-xs hover:shadow-md space-y-4 ${
                  trip.status === 'returned'
                    ? 'border-amber-300 bg-amber-50/15'
                    : isSettled
                    ? 'border-slate-200 bg-slate-50/40 opacity-95'
                    : 'border-slate-200'
                }`}
              >
                {/* 1. TOP HEADER: Rep Info, Order #, Badges & Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm shadow-xs shrink-0 ${
                      trip.order_type === 'service' ? 'bg-indigo-600 text-white' :
                      trip.order_type === 'both' ? 'bg-purple-600 text-white' :
                      isSettled ? 'bg-slate-200 text-slate-700' : 'bg-blue-600 text-white'
                    }`}>
                      {trip.order_type === 'service' ? <Wrench className="w-5 h-5" /> : <Truck className="w-5 h-5" />}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 text-base">{trip.rep_name}</span>
                        <span className="text-xs font-mono font-bold text-slate-400">#أمر-{trip.id}</span>
                        {getCategoryBadge(trip.category)}
                        {getOrderTypeBadge(trip.order_type)}
                        {getStatusBadge(trip.status)}

                        {/* Rep Attendance & Clock-out Availability Badge */}
                        {(() => {
                          const repInfo = reps.find(r => r.id === trip.rep_id);
                          const isClockedOut = trip.rep_is_clocked_out === 1 || repInfo?.is_clocked_out === 1;
                          const isOnLeave = trip.rep_is_on_leave === 1 || repInfo?.is_on_leave === 1;

                          if (isClockedOut) {
                            const rawTime = repInfo?.today_clock_out || trip.rep_clock_out || '';
                            const outTime = rawTime.includes(' ') ? rawTime.split(' ')[1] : rawTime;
                            return (
                              <span 
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs animate-pulse"
                                title={`المندوب مسجل انصرافه لليوم ${outTime ? `الساعة ${outTime}` : ''} وغير متاح`}
                              >
                                <LogOut className="w-3 h-3 text-rose-600" />
                                <span>غير متاح (تم تسجيل الانصراف {outTime ? `الساعة ${outTime}` : ''})</span>
                              </span>
                            );
                          }
                          if (isOnLeave) {
                            return (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                                <span>🏖️ غير متاح (إجازة رسمية)</span>
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>

                      {/* Multi-Rep Team Badges */}
                      {trip.assigned_reps && trip.assigned_reps.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                          <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-blue-600" />
                            <span>فريق العمل ({trip.assigned_reps.length}):</span>
                          </span>
                          {trip.assigned_reps.map((ar) => (
                            <span 
                              key={ar.rep_id} 
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-bold border ${
                                ar.is_primary ? 'bg-blue-50 text-blue-900 border-blue-200 shadow-2xs' : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              <span>{ar.rep_name || ar.name}</span>
                              {ar.is_primary ? <span className="text-[9px] bg-blue-600 text-white px-1 rounded font-bold">مسئول رئيسي</span> : null}
                              {ar.employment_type === 'piece_rate' && (
                                <span className="text-[9px] bg-amber-100 text-amber-800 px-1 rounded font-bold">بالقطعة</span>
                              )}
                              <span className="text-[9px] text-slate-500 font-mono">
                                {ar.commission_type === 'percent' ? `${ar.commission_value}%` : `${ar.commission_value} ج.م`}
                              </span>
                              {ar.is_settled ? (
                                <span className="text-[9px] text-emerald-700 font-bold">✓ تم الصرف</span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-3 flex-wrap font-medium">
                        {trip.rep_phone && (
                          <a href={`tel:${trip.rep_phone}`} className="hover:text-blue-600 flex items-center gap-1 font-mono">
                            <Phone className="w-3 h-3 text-slate-400" />
                            <span>{trip.rep_phone}</span>
                          </a>
                        )}
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>خروج: {new Date(trip.start_time || trip.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          <span>{new Date(trip.created_at).toLocaleDateString('ar-EG')}</span>
                        </span>
                        {trip.vehicle_name && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold text-[10px]">
                            🚐 العربية: {trip.vehicle_name}
                          </span>
                        )}
                        {trip.linked_invoice_number && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[10px] font-mono">
                            🧾 فاتورة #{trip.linked_invoice_number}
                          </span>
                        )}
                        {trip.status === 'paused' && trip.paused_reason && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 text-orange-800 border border-orange-200 font-bold text-[10px]">
                            سبب التعليق: {trip.paused_reason}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Prominent Action Buttons Bar */}
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    {/* Pause Button when in_progress or returned */}
                    {(trip.status === 'in_progress' || trip.status === 'returned') && (
                      <button
                        onClick={() => handlePauseTrip(trip)}
                        className="px-3 py-2 bg-orange-50 hover:bg-orange-100 active:scale-95 text-orange-800 text-xs font-bold rounded-xl transition-all flex items-center gap-1 cursor-pointer border border-orange-200 shadow-xs"
                        title="تعليق أمر الشغل مؤقتاً حتى يتاح للمندوب فتح أمر شغل آخر"
                      >
                        <span>⏸️ تعليق</span>
                      </button>
                    )}

                    {/* Resume Button when paused */}
                    {trip.status === 'paused' && (
                      <button
                        onClick={() => handleResumeTrip(trip)}
                        className="px-3 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                        title="استئناف العمل على هذا الأمر المعلق"
                      >
                        <span>▶️ استئناف</span>
                      </button>
                    )}

                    {/* Manager Execution Confirm Button (releases preparing / ready_to_confirm order to Rep execution) */}
                    {(trip.status === 'preparing' || trip.status === 'ready_to_confirm') && (
                      <button
                        onClick={() => handleApproveExecution(trip)}
                        className={`px-3.5 py-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 active:scale-95 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer ${
                          trip.status === 'ready_to_confirm' ? 'ring-2 ring-indigo-300 animate-pulse' : ''
                        }`}
                        title="تأكيد أمر الشغل وإرسال إشعار للمندوب بوجود أمر شغل يجب تنفيذه"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>تأكيد أمر الشغل للتنفيذ 🚀</span>
                      </button>
                    )}

                    {/* Stage Promotion Buttons: inspection -> setup, setup -> installation */}
                    {(['confirmed', 'settled', 'returned', 'prepared'].includes(trip.status) || trip.maintenance_status === 'delivered' || (trip.invoices || []).length > 0) &&
                     trip.category === 'inspection' && (
                      <button
                        onClick={() => handleOpenPromoteModal(trip, 'setup')}
                        className="px-3 py-2 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                        title="تحويل نفس أمر الشغل من معاينة إلى تجهيزات"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>تحويل إلى تجهيز 🛠️</span>
                      </button>
                    )}

                    {(['confirmed', 'settled', 'returned', 'prepared'].includes(trip.status) || trip.maintenance_status === 'delivered' || (trip.invoices || []).length > 0) &&
                     trip.category === 'setup' && (
                      <button
                        onClick={() => handleOpenPromoteModal(trip, 'installation')}
                        className="px-3 py-2 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                        title="تحويل نفس أمر الشغل من تجهيزات إلى تركيب"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>تحويل إلى تركيب 🚀</span>
                      </button>
                    )}

                    {/* Manager Approval & Confirmation Button */}
                    {trip.status === 'prepared' && (
                      <button
                        onClick={() => handleConfirmTrip(trip)}
                        className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-95 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer ring-2 ring-emerald-300 animate-pulse"
                        title="اعتماد وتأكيد أمر الشغل وصرف عمولات المناديب بالقطعة فورياً"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>اعتماد وتأكيد أمر الشغل ✅</span>
                      </button>
                    )}

                    {/* Quick Prepare Button if in_progress or returned */}
                    {(trip.status === 'in_progress' || trip.status === 'returned') && (
                      <button
                        onClick={() => handlePrepareTrip(trip)}
                        className="px-3 py-2 bg-purple-50 hover:bg-purple-100 active:scale-95 text-purple-800 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-purple-200 shadow-xs"
                        title="تحويل أمر الشغل لحالة (مجهز) للمراجعة والتعديل قبل التأكيد النهائي"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                        <span>إتمام وتجهيز</span>
                      </button>
                    )}

                    {/* Barcode & Device History Modal Button */}
                    <button
                      onClick={() => setBarcodeTripModal(trip)}
                      className="px-3.5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                      title="توليد وطباعة الباركود وسجل صيانة الجهاز"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>الباركود والكارت</span>
                    </button>

                    {/* Edit Work Order Button */}
                    <button
                      onClick={() => setEditTripModal(trip)}
                      className="px-3 py-2 bg-amber-50 hover:bg-amber-100 active:scale-95 text-amber-800 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-amber-200 shadow-xs"
                      title="تعديل أمر الشغل وبيانات الصيانة"
                    >
                      <Wrench className="w-3.5 h-3.5 text-amber-600" />
                      <span>تعديل</span>
                    </button>

                    {/* Details Button */}
                    <button
                      onClick={() => setDetailsTrip(trip)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>التفاصيل</span>
                    </button>

                    {/* Settlement Button */}
                    {!isSettled && (
                      <button
                        onClick={() => openSettlementModal(trip)}
                        className={`px-3 py-2 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                          trip.status === 'returned'
                            ? 'bg-amber-500 hover:bg-amber-600 ring-2 ring-amber-300'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>تقفيل وتسوية</span>
                      </button>
                    )}

                    {/* Live Tracking Icon */}
                    {!isSettled && setActiveTab && (
                      <button
                        onClick={() => setActiveTab('mapbox-tracking')}
                        className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl transition-colors cursor-pointer"
                        title="تتبع مباشر على الخريطة"
                      >
                        <Radio className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. MIDDLE GRID: Structured 3-Column Info Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  
                  {/* Customer Card */}
                  <div className="bg-slate-50/80 rounded-2xl p-3.5 border border-slate-200/80 space-y-1.5 text-xs">
                    <span className="text-slate-400 font-bold text-[11px] flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-blue-600" />
                      بيانات العميل المستهدف
                    </span>
                    {customerObj ? (
                      <div>
                        <div className="font-bold text-slate-900 text-sm">
                          {customerObj.business_name || customerObj.customer_name}
                        </div>
                        <div className="text-slate-600 mt-0.5 flex items-center gap-1">
                          <span className="font-semibold">{customerObj.customer_name}</span>
                          {customerObj.phone && (
                            <span className="font-mono text-slate-500" dir="ltr">({customerObj.phone})</span>
                          )}
                        </div>
                        {Boolean(trip.customer_location_name || customerObj.customer_location_name) && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100/80 text-blue-900 border border-blue-200 text-[10px] font-bold mt-1">
                            <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                            <span>الموقع: {trip.customer_location_name || customerObj.customer_location_name}</span>
                          </div>
                        )}
                        {(trip.customer_location_address || customerObj.customer_location_address || customerObj.address) && (
                          <div className="text-slate-500 mt-1 flex items-start gap-1 text-[11px] leading-relaxed">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                            <span>{trip.customer_location_address || customerObj.customer_location_address || customerObj.address}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-slate-400 italic py-1">عميل غير محدد بأمر الشغل</div>
                    )}
                  </div>

                  {/* Device & Serial Specs Card */}
                  <div className="bg-indigo-50/50 rounded-2xl p-3.5 border border-indigo-100 space-y-1.5 text-xs">
                    <span className="text-indigo-900 font-bold text-[11px] flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                        مواصفات الجهاز والسيريال
                      </span>
                      {trip.maintenance_status && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                          {trip.maintenance_status === 'en_route' ? 'في الطريق للعميل' :
                    trip.maintenance_status === 'received' ? 'استلام بالموقع' :
                           trip.maintenance_status === 'under_inspection' ? 'فحص وتشخيص' :
                           trip.maintenance_status === 'in_progress' ? 'جاري الإصلاح' :
                           trip.maintenance_status === 'waiting_parts' ? 'بانتظار قطع غيار' :
                           trip.maintenance_status === 'repaired' ? 'تم الإصلاح' :
                           trip.maintenance_status === 'delivered' ? 'تم التسليم' : trip.maintenance_status}
                        </span>
                      )}
                    </span>

                    <div>
                      <div className="font-bold text-slate-900">
                        {trip.device_model || (trip.order_type === 'service' ? 'جهاز صيانة' : 'أمر بضاعة')}
                      </div>

                      {trip.serial_number ? (
                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-mono font-bold text-blue-700 bg-white px-2 py-0.5 rounded border border-blue-200">
                            S/N: {trip.serial_number}
                          </span>
                          {trip.device_orders_count > 0 && (
                            <button
                              type="button"
                              onClick={() => setBarcodeTripModal(trip)}
                              className="text-[10px] font-bold text-purple-700 bg-purple-100/70 hover:bg-purple-200/70 px-2 py-0.5 rounded-full border border-purple-200 transition-colors cursor-pointer"
                              title="اضغط لعرض السجل التاريخي"
                            >
                              {trip.device_orders_count} صيانة مسجلة
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">بدون سيريال مسجل</span>
                      )}
                    </div>

                    {trip.service_fee > 0 && (
                      <div className="pt-1 text-[11px] text-emerald-700 font-bold">
                        رسوم الكشف والمصنعية: {trip.service_fee} ج.م
                      </div>
                    )}
                  </div>

                  {/* Financials & Delivery Progress Card */}
                  <div className="bg-slate-50/80 rounded-2xl p-3.5 border border-slate-200/80 flex flex-col justify-between text-xs space-y-2">
                    <span className="text-slate-400 font-bold text-[11px] flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                      الماليات ونسبة الإنجاز
                    </span>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 block">إجمالي المستحق:</span>
                        <span className="font-black text-slate-900 font-mono text-sm">
                          {getTripRequiredAmount(trip).toLocaleString()} ج.م
                        </span>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 block">المحصل فعلياً:</span>
                        <span className="font-black text-emerald-700 font-mono text-sm">
                          {Number(trip.cash_collected || 0).toLocaleString()} ج.م
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-500 font-medium">حالة التوصيل</span>
                        <span className="font-bold text-slate-800 font-mono">{deliveredCount} / {stopsCount} ({progressPct}%)</span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-500 ${progressPct === 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                          style={{ width: `${progressPct}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>

                </div>

                {/* 3. Maintenance Notes (Full width without truncation) */}
                {trip.maintenance_notes && (
                  <div className="bg-amber-50/60 rounded-2xl p-3.5 border border-amber-200/80 text-xs">
                    <span className="font-bold text-amber-900 block mb-1 flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-amber-700" />
                      تفاصيل وتشخيص الصيانة وملاحظات الفني:
                    </span>
                    <p className="text-slate-700 bg-white/80 p-2.5 rounded-xl border border-amber-100/80 whitespace-pre-wrap leading-relaxed">
                      {trip.maintenance_notes}
                    </p>
                  </div>
                )}

                {/* 4. Attached Products / Spare Parts Badges */}
                {trip.items && trip.items.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap text-xs pt-1">
                    <span className="text-slate-500 font-semibold flex items-center gap-1">
                      <Package className="w-3.5 h-3.5 text-slate-400" />
                      الأصناف وقطع الغيار:
                    </span>
                    {trip.items.map((it, idx) => (
                      <span key={idx} className="bg-slate-100 text-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 font-medium flex items-center gap-1">
                        <span>{it.product_name || it.name}</span>
                        <span className="bg-blue-100 text-blue-800 font-mono text-[10px] px-1.5 py-0.2 rounded font-bold">
                          ×{it.quantity_given || it.quantity} {it.unit || 'قطعة'}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. MODAL: أمر شغل جديد (NEW WORK ORDER MODAL)                           */}
      {/* ===================================================================== */}
      {isNewPlanOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[92vh] flex flex-col my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">إصدار أمر شغل جديد</h3>
                  <p className="text-xs text-slate-500">حدد العميل، نوع العملية (صيانة / أصناف)، وأسند العمل للمندوب</p>
                </div>
              </div>
              <button type="button" onClick={handleCloseNewWorkOrderModal} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWorkOrder} className="space-y-5 overflow-y-auto py-4 flex-1">
              {planError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold">
                  {planError}
                </div>
              )}
              {planSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl font-bold">
                  {planSuccess}
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* STEP 1: البحث عن العميل أولاً مع زر إضافة عميل جديد              */}
              {/* ------------------------------------------------------------- */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-blue-600" />
                    <span>1. تحديد العميل المستهدف *</span>
                  </label>

                  {/* زر إضافة عميل جديد */}
                  <button
                    type="button"
                    onClick={() => setIsAddCustomerOpen(true)}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-xl flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة عميل جديد باللوكيشن</span>
                  </button>
                </div>

                {!orderCustomer ? (
                  /* Customer Search Box & Live Dropdown */
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="ابحث بالاسم أو اسم المحل أو رقم الهاتف..."
                        value={custSearchTerm}
                        onChange={(e) => {
                          setCustSearchTerm(e.target.value);
                          setIsSearchingCustDropdown(true);
                        }}
                        onFocus={() => setIsSearchingCustDropdown(true)}
                        className="w-full pr-9 pl-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden font-medium"
                      />
                    </div>

                    {isSearchingCustDropdown && (
                      <div className="absolute top-full right-0 left-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-52 overflow-y-auto z-30 p-1.5 divide-y divide-slate-100">
                        {customers
                          .filter(c => 
                            !custSearchTerm.trim() ||
                            c.name?.toLowerCase().includes(custSearchTerm.toLowerCase()) ||
                            c.business_name?.toLowerCase().includes(custSearchTerm.toLowerCase()) ||
                            c.phone?.includes(custSearchTerm) ||
                            c.address?.toLowerCase().includes(custSearchTerm.toLowerCase())
                          )
                          .slice(0, 15)
                          .map(c => (
                            <div
                              key={c.id}
                              onClick={() => {
                                setOrderCustomer(c);
                                setIsSearchingCustDropdown(false);
                                setCustSearchTerm('');
                              }}
                              className="p-2.5 hover:bg-blue-50/80 rounded-xl cursor-pointer transition-colors flex items-center justify-between text-xs"
                            >
                              <div>
                                <div className="font-bold text-slate-900">{c.business_name || c.name}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">{c.name} • {c.address || 'موقع مسجل بالخريطة'}</div>
                              </div>
                              <div className="text-left font-mono text-[11px] text-slate-400">
                                {c.phone}
                              </div>
                            </div>
                          ))}

                        {customers.filter(c => 
                          !custSearchTerm.trim() ||
                          c.name?.toLowerCase().includes(custSearchTerm.toLowerCase()) ||
                          c.business_name?.toLowerCase().includes(custSearchTerm.toLowerCase()) ||
                          c.phone?.includes(custSearchTerm)
                        ).length === 0 && (
                          <div className="p-4 text-center text-slate-400 text-xs">
                            لم يتم العثور على هذا العميل، يمكنك الضغط على "إضافة عميل جديد" أعلاه.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Selected Customer Card */
                  <div className="p-3 bg-white border-2 border-blue-500/80 rounded-2xl shadow-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0">
                          🏢
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-900">
                            {orderCustomer.business_name || orderCustomer.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                            <span>{orderCustomer.name}</span>
                            <span>•</span>
                            <span className="font-mono">{orderCustomer.phone}</span>
                            <span>•</span>
                            <span className="truncate max-w-xs">{orderCustomer.address || 'العنوان محدد بالإحداثيات'}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setOrderCustomer(null);
                          setOrderCustomerLocationId('');
                        }}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer shrink-0"
                      >
                        تغيير العميل
                      </button>
                    </div>

                    {/* Customer Location Selector */}
                    {orderCustomer.locations && orderCustomer.locations.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                          <span className="flex items-center gap-1.5 text-blue-900">
                            <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span>موقع أو فرع العميل لتنفيذ أمر الشغل:</span>
                          </span>
                          {orderCustomer.locations.length > 1 && (
                            <span className="text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-bold">
                              {orderCustomer.locations.length} مواقع وفروع مسجلة
                            </span>
                          )}
                        </div>

                        <SearchableSelect
                          options={orderCustomer.locations.map(l => ({
                            value: l.id !== undefined && l.id !== null ? String(l.id) : '',
                            label: l.name || 'المقر الرئيسي',
                            sublabel: l.address || orderCustomer.address || '',
                            badge: l.is_default ? 'الموقع الافتراضي' : null,
                            icon: <MapPin className="w-3.5 h-3.5 text-blue-600" />
                          }))}
                          value={orderCustomerLocationId}
                          onChange={(val) => setOrderCustomerLocationId(val ? String(val) : '')}
                          placeholder="-- اختر موقع أو فرع العميل --"
                          searchPlaceholder="ابحث في فروع ومواقع العميل..."
                          clearable={false}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Linked Invoice Banner when converted from Cashier */}
              {linkedInvoiceDraft && (
                <div className="p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 border-2 border-emerald-300 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 text-xs font-black text-emerald-900 flex-wrap">
                      <FileCheck className="w-4 h-4 text-emerald-600" />
                      <span>
                        {linkedInvoiceDraft._isUnsavedInvoice
                          ? `🧾 مسودة فاتورة معلقة لأمر الشغل (${linkedInvoiceDraft.invoice_number})`
                          : `🧾 فاتورة كاشير محولة لأمر شغل: #${linkedInvoiceDraft.invoice_number}`}
                      </span>
                      {linkedInvoiceDraft._isUnsavedInvoice && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                          ⏳ لن تُحفظ الفاتورة أو يُخصم المخزون إلا بحفظ أمر الشغل
                        </span>
                      )}
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        (linkedInvoiceDraft._isUnsavedInvoice ? stockSource : linkedInvoiceDraft.stock_source) === 'vehicle'
                          ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                          : 'bg-slate-100 text-slate-700 border-slate-300'
                      }`}>
                        {(linkedInvoiceDraft._isUnsavedInvoice ? stockSource : linkedInvoiceDraft.stock_source) === 'vehicle'
                          ? `🚐 خصم من العربية${linkedInvoiceDraft.vehicle_name ? `: ${linkedInvoiceDraft.vehicle_name}` : ''}`
                          : '🏢 خصم من المقر الرئيسي'}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-black text-emerald-700 bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200">
                      إجمالي الفاتورة: {Number(linkedInvoiceDraft.total_amount || 0).toLocaleString()} ج.م
                    </span>
                  </div>
                  {linkedInvoiceDraft.items && linkedInvoiceDraft.items.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {linkedInvoiceDraft.items.map((it, idx) => {
                        const prod = products.find(p => Number(p.id) === Number(it.product_id));
                        const isBundle = it.item_type === 'bundle' || prod?.item_type === 'bundle';
                        const installFee = Number(prod?.installation_fee ?? it.installation_fee ?? 0);
                        const repInstallComm = Number(prod?.installation_rep_commission ?? it.installation_rep_commission ?? 0);
                        return (
                          <span key={idx} className={`text-[11px] font-bold bg-white px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                            isBundle ? 'border-purple-300 text-purple-900' : 'border-emerald-200 text-slate-800'
                          }`}>
                            <span>{it.product_name} × {it.quantity}</span>
                            {isBundle && (
                              <span className="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.2 rounded font-bold">
                                سلة
                                {installFee > 0 ? ` • تركيب: ${(installFee * Number(it.quantity || 1)).toLocaleString()} ج.م` : ''}
                                {repInstallComm > 0 ? ` • عمولة المندوب: ${(repInstallComm * Number(it.quantity || 1)).toLocaleString()} ج.م` : ''}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <div className="text-[10px] text-emerald-800 font-bold">
                    {linkedInvoiceDraft._isUnsavedInvoice
                      ? 'ℹ️ لن يتم حفظ الفاتورة في الحسابات أو خصم الكميات/السيريالات إلا عند الضغط على حفظ واعتماد أمر الشغل.'
                      : '✓ أصناف هذه الفاتورة مخصومة ومفوترة مسبقاً — اختر التصنيف والعربية والمندوب بالأسفل لاعتماد أمر الشغل فوراً.'}
                  </div>
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* تحديد العربية الخارجة مع أمر الشغل ومصدر سحب الأصناف            */}
              {/* ------------------------------------------------------------- */}
              <div className="bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-200 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-indigo-600" />
                    <span>العربية الخارجة مع أمر الشغل (المخزن الجانبي)</span>
                  </label>
                  {selectedVehicleId && (
                    <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-bold">
                      تم تحديد عربية ✓
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={selectedVehicleId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedVehicleId(val);
                      if (!val) setStockSource('main');
                      setInStockSerialsMap({});
                      setNewPlanItems(prev => prev.map(it => ({ ...it, serial_numbers: [] })));
                    }}
                    className="w-full p-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">-- بدون تحديد عربية معينة (المقر الرئيسي) --</option>
                    {vehicles.map(v => (
                      <option key={v.id} value={v.id}>
                        🚐 {v.name} {v.plate_number ? `(${v.plate_number})` : ''} — رصيد: {v.total_pieces || 0} قطعة
                      </option>
                    ))}
                  </select>

                  {selectedVehicleId && (
                    <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-indigo-200 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setStockSource('main');
                          setInStockSerialsMap({});
                          setNewPlanItems(prev => prev.map(it => ({ ...it, serial_numbers: [] })));
                        }}
                        className={`flex-1 py-1.5 px-2 rounded-lg transition-all cursor-pointer ${
                          stockSource === 'main' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        🏢 سحب من المقر
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockSource('vehicle');
                          setInStockSerialsMap({});
                          setNewPlanItems(prev => prev.map(it => ({ ...it, serial_numbers: [] })));
                        }}
                        className={`flex-1 py-1.5 px-2 rounded-lg transition-all cursor-pointer ${
                          stockSource === 'vehicle' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        🚐 سحب من العربية
                      </button>
                    </div>
                  )}
                </div>

                {stockSource === 'vehicle' && selectedVehicleId && linkedInvoiceDraft && (() => {
                  const missingNotes = [];
                  for (const it of linkedInvoiceDraft.items || []) {
                    const prod = products.find(p => Number(p.id) === Number(it.product_id));
                    if (!prod || prod.item_type === 'service') continue;
                    const qty = Number(it.quantity || 1);
                    if (prod.item_type === 'bundle' && Array.isArray(prod.bundle_items)) {
                      for (const bi of prod.bundle_items) {
                        if (bi.item_type === 'service') continue;
                        const reqQty = (Number(bi.quantity) || 1) * qty;
                        const vehQty = Number(vehicleStockMap[bi.product_id] ?? 0);
                        if (vehQty < reqQty) {
                          missingNotes.push(`${bi.name} (مطلوب ${reqQty}، بالعربية ${vehQty})`);
                        }
                      }
                    } else {
                      const vehQty = Number(vehicleStockMap[prod.id] ?? 0);
                      if (vehQty < qty) {
                        missingNotes.push(`${prod.name} (مطلوب ${qty}، بالعربية ${vehQty})`);
                      }
                    }
                  }
                  if (missingNotes.length === 0) return null;
                  return (
                    <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-[11px] font-bold text-amber-900 space-y-1">
                      <div>⚠️ نقص بضاعة بالعربية المختارة — سيكتمل حفظ أمر الشغل تلقائياً ويُرسل إشعار للمندوب بطلب تحويل النواقص من المقر مع السريالات:</div>
                      <div className="text-[10px] text-amber-800">{missingNotes.join(' • ')}</div>
                    </div>
                  );
                })()}
              </div>

              {/* ------------------------------------------------------------- */}
              {/* تصنيف وقسم أمر الشغل (صيانة / تركيب / تجهيزات / معاينات)     */}
              {/* عند الضغط على أي اختيار يفتح الكارت الخاص به مباشرة             */}
              {/* ------------------------------------------------------------- */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-800">
                    2. اختر نوع وقسم أمر الشغل (يفتح الكارت الخاص باختيارك) *
                  </label>
                  {!workOrderCategory && (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      اضغط للاختيار
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {WORK_ORDER_CATEGORIES.map((cat) => {
                    const isSelected = workOrderCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectWorkOrderCategory(cat.id)}
                        className={`p-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20 ring-2 ring-blue-400'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="text-base">{cat.icon}</span>
                        <span>{cat.label}</span>
                        <span className={`text-[9px] font-normal ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                          {cat.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Category-Specific Card (opens based on selected category button) */}
              {workOrderCategory && (
                <div className={`p-4 rounded-2xl border space-y-3 animate-fade-in ${
                  workOrderCategory === 'maintenance' ? 'bg-indigo-50/60 border-indigo-200' :
                  workOrderCategory === 'installation' ? 'bg-emerald-50/60 border-emerald-200' :
                  workOrderCategory === 'setup' ? 'bg-purple-50/60 border-purple-200' :
                  'bg-amber-50/60 border-amber-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      {workOrderCategory === 'maintenance' && <><Wrench className="w-4 h-4 text-indigo-600" /><span>🔧 كارت تفاصيل الصيانة والمصنعية</span></>}
                      {workOrderCategory === 'installation' && <><Sparkles className="w-4 h-4 text-emerald-600" /><span>🛠️ كارت تفاصيل التركيب والتشغيل</span></>}
                      {workOrderCategory === 'setup' && <><Package className="w-4 h-4 text-purple-600" /><span>📦 كارت تفاصيل التجهيزات والتمديدات</span></>}
                      {workOrderCategory === 'inspection' && <><Search className="w-4 h-4 text-amber-600" /><span>🔍 كارت تفاصيل المعاينة ورفع المقاسات</span></>}
                    </span>
                    {availableServices.length > 0 && (
                      <span className="text-[10px] text-slate-600 font-bold">
                        ({availableServices.length} خدمات مسجلة متاحة)
                      </span>
                    )}
                  </div>

                  {/* Bundle Auto Installation Fee Panel (when category is 'installation') */}
                  {workOrderCategory === 'installation' && (() => {
                    const { bundles, totalInstallationFee, totalRepInstallationCommission } = getBundlesInstallationSummary();
                    if (bundles.length === 0) return null;
                    return (
                      <div className="p-3 bg-white rounded-xl border-2 border-emerald-300 space-y-2 shadow-2xs">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-black text-emerald-900">
                            <span>🧺 رسوم التركيب وعمولة المندوب لسلات المنتجات المختارة:</span>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-mono font-black text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                              التركيب: {totalInstallationFee.toLocaleString()} ج.م
                            </span>
                            {totalRepInstallationCommission > 0 && (
                              <span className="text-xs font-mono font-black text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200">
                                👷 عمولة المندوب: {totalRepInstallationCommission.toLocaleString()} ج.م
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {bundles.map((b, bIdx) => (
                            <span key={bIdx} className="text-[11px] font-bold bg-emerald-50/70 text-emerald-950 px-2.5 py-1 rounded-lg border border-emerald-200">
                              {b.name} (×{b.qty}) ← تركيب: <span className="font-mono text-emerald-700">{b.lineFee.toLocaleString()} ج.م</span>
                              {b.lineRepComm > 0 && (
                                <span className="text-amber-800"> | عمولة المندوب: <span className="font-mono">{b.lineRepComm.toLocaleString()} ج.م</span></span>
                              )}
                            </span>
                          ))}
                        </div>
                        {totalInstallationFee > 0 ? (
                          <div className="flex items-center gap-2 pt-1 flex-wrap">
                            <button
                              type="button"
                              onClick={() => applyBundleInstallationFee('set')}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold cursor-pointer transition-all shadow-xs"
                            >
                              ✓ تعيين قيمة التركيب ({totalInstallationFee.toLocaleString()} ج.م)
                            </button>
                            <button
                              type="button"
                              onClick={() => applyBundleInstallationFee('add')}
                              className="px-3 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-xl text-[11px] font-bold cursor-pointer transition-all border border-emerald-300"
                            >
                              + جمعها على التكلفة الحالية
                            </button>
                          </div>
                        ) : (
                          <div className="text-[10px] text-amber-700 font-bold">
                            ⚠️ لم يتم تحديد قيمة تركيب لهذه السلة في صفحة المنتجات بعد (القيمة المسجلة: 0 ج.م).
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Interactive Database Table Picker for Maintenance & Setup Services */}
                  {(workOrderCategory === 'maintenance' || workOrderCategory === 'setup') ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5 shadow-2xs">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                          <span>📋 جدول خدمات {workOrderCategory === 'maintenance' ? 'الصيانة' : 'التجهيزات'} المسجلة من الداتا بيز</span>
                          <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-bold">
                            {filteredDbServices.length} خدمة
                          </span>
                        </label>
                        <input
                          type="text"
                          value={serviceSearchQuery}
                          onChange={(e) => setServiceSearchQuery(e.target.value)}
                          placeholder="بحث باسم الخدمة أو الكود..."
                          className="w-full sm:w-52 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-medium outline-none focus:bg-white focus:border-indigo-400"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-bold">
                        {[
                          { id: 'matching', label: workOrderCategory === 'maintenance' ? '✨ خدمات الصيانة والعامة' : '✨ خدمات التجهيزات والعامة' },
                          { id: 'maintenance', label: '🔧 صيانة فقط' },
                          { id: 'setup', label: '📦 تجهيزات فقط' },
                          { id: 'all', label: `كل الخدمات المسجلة (${availableServices.length})` }
                        ].map(tab => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setServiceTypeFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                              serviceTypeFilter === tab.id
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {filteredDbServices.length > 0 ? (
                        <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl">
                          <table className="w-full text-right border-collapse text-[11px]">
                            <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0">
                              <tr>
                                <th className="py-1.5 px-2.5">الخدمة</th>
                                <th className="py-1.5 px-2 text-center">التصنيف</th>
                                <th className="py-1.5 px-2 text-center">السعر</th>
                                <th className="py-1.5 px-2 text-center">اختيار</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredDbServices.map(s => {
                                const isPicked = selectedServiceIds.includes(s.id) || String(selectedServiceId) === String(s.id);
                                return (
                                  <tr key={s.id} className={`transition-colors ${isPicked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}`}>
                                    <td className="py-1.5 px-2.5 font-bold text-slate-800">
                                      <div>{s.name}</div>
                                      {s.code && <div className="text-[9px] text-slate-400 font-mono">{s.code}</div>}
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                        s.service_type === 'maintenance' ? 'bg-indigo-100 text-indigo-800' :
                                        s.service_type === 'setup' ? 'bg-purple-100 text-purple-800' :
                                        s.service_type === 'installation' ? 'bg-emerald-100 text-emerald-800' :
                                        'bg-slate-100 text-slate-600'
                                      }`}>
                                        {s.service_type === 'maintenance' ? 'صيانة' :
                                         s.service_type === 'setup' ? 'تجهيزات' :
                                         s.service_type === 'installation' ? 'تركيب' : 'عامة'}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-center font-mono font-black text-emerald-700">
                                      {Number(s.unit_price || 0).toLocaleString()} ج.م
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                      <div className="flex items-center justify-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleApplyDbService(s, 'set')}
                                          className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                                            isPicked
                                              ? 'bg-indigo-600 text-white'
                                              : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                          }`}
                                          title="تعيين هذه الخدمة في أمر الشغل"
                                        >
                                          {isPicked ? 'محددة ✓' : 'اختيار'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleApplyDbService(s, 'add')}
                                          className="px-1.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[10px] font-bold cursor-pointer"
                                          title="إضافة قيمتها على التكلفة الحالية"
                                        >
                                          +
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="p-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-[11px] text-slate-500 font-bold">
                          لا توجد خدمات مطابقة في هذا التصنيف حالياً. يمكنك إضافة خدمات صيانة أو تجهيزات من صفحة «الأصناف والمنتجات» أو اختيار «كل الخدمات المسجلة».
                        </div>
                      )}
                    </div>
                  ) : (
                    availableServices.length > 0 && (
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-1">اختر من الخدمات المسجلة مسبقاً (اختياري)</label>
                        <select
                          value={selectedServiceId}
                          onChange={(e) => {
                            const sId = e.target.value;
                            setSelectedServiceId(sId);
                            const s = availableServices.find(item => item.id.toString() === sId);
                            if (s) {
                              setMaintenanceNotes(s.name);
                              setServiceFee(s.unit_price.toString());
                            }
                          }}
                          className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-medium"
                        >
                          <option value="">-- اختر خدمة لتعبئة السعر والوصف تلقائياً --</option>
                          {availableServices.map(s => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.unit_price} ج.م)
                            </option>
                          ))}
                        </select>
                      </div>
                    )
                  )}

                  {/* Field Maintenance Notice (no device model or serial upfront for external site visits) */}
                  {workOrderCategory === 'maintenance' && (
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs text-indigo-900 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <Wrench className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span>صيانة ميدانية خارجية بمقر العميل</span>
                      </div>
                      <p className="text-[11px] text-indigo-700 leading-relaxed">
                        لا يتم تسجيل نوع الجهاز أو السيريال الآن. يقوم المندوب/الفني بفتح أمر الشغل عند العميل وإدخال مواصفات الجهاز وإضافة قطع الغيار من العهدة وتسعير الخدمة من جدول خدمات الصيانة، ثم يرسل لك إشعار تأكيد بالاتصال بالعميل قبل التوقيع والطباعة.
                      </p>
                    </div>
                  )}

                  {/* Device & Serial Inputs (shown for Installation only; Maintenance collects specs in the field) */}
                  {workOrderCategory === 'installation' && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">
                            {workOrderCategory === 'maintenance' ? 'مواصفات وموديل الجهاز' : 'النظام / الجهاز المطلوب تركيبه'}
                          </label>
                          <input
                            type="text"
                            placeholder={workOrderCategory === 'maintenance' ? 'مثال: لابتوب Dell G15 / مكيف شارب' : 'مثال: كاميرات هيك فيجن / جهاز بصمة / سيستم كامل'}
                            value={deviceModel}
                            onChange={(e) => setDeviceModel(e.target.value)}
                            className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">
                            الرقم التسلسلي (السيريال S/N)
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="مثال: SN-2024-8899 (اختياري)"
                              value={serialNumber}
                              onChange={(e) => handleSerialChange(e.target.value)}
                              className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-indigo-500 text-left"
                              dir="ltr"
                            />
                            {checkingSerial && (
                              <div className="absolute left-2.5 top-1/2 -translate-y-1/2">
                                <div className="w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Smart Device History Alert if found */}
                      {deviceSerialHistoryInfo && (
                        <div className="p-3 bg-gradient-to-r from-blue-100 to-indigo-100 border border-blue-300 text-blue-900 rounded-2xl text-xs flex items-center justify-between gap-2 shadow-xs">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 font-bold">
                              <History className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="font-bold text-blue-950">
                                جهاز مسجل مسبقاً! (تمت له {deviceSerialHistoryInfo.total_orders_count} عمليات صيانة سابقة)
                              </div>
                              <div className="text-[11px] text-blue-800">
                                العميل السابق: {deviceSerialHistoryInfo.customer?.customer_name || 'مسجل'} • الموديل: {deviceSerialHistoryInfo.device_model || 'غير محدد'}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setBarcodeTripModal(deviceSerialHistoryInfo.history[0])}
                            className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-xl text-[11px] shrink-0 transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>عرض كارت وسجل الجهاز</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {/* Site / Subject input for Setup & Inspection */}
                  {(workOrderCategory === 'setup' || workOrderCategory === 'inspection') && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        {workOrderCategory === 'inspection' ? 'نوع المعاينة / الموقع المستهدف' : 'بند التجهيز / المكان المطلوب تجهيزه'}
                      </label>
                      <input
                        type="text"
                        placeholder={workOrderCategory === 'inspection' ? 'مثال: معاينة موقع ورفع مقاسات كاميرات / معاينة تكييف...' : 'مثال: تمديد شبكة سويتشات وكابلات الدور الأول...'}
                        value={deviceModel}
                        onChange={(e) => setDeviceModel(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {workOrderCategory === 'maintenance' && (
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-1">حالة أمر الصيانة</label>
                        <select
                          value={maintenanceStatus}
                          onChange={(e) => setMaintenanceStatus(e.target.value)}
                          className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-indigo-900"
                        >
                          <option value="en_route">🚗 في الطريق إلى العميل</option>
                          <option value="under_inspection">🔍 فحص وتشخيص بالموقع</option>
                          <option value="in_progress">⚙️ جاري الإصلاح بالموقع</option>
                          <option value="waiting_parts">⏳ بانتظار قطع غيار</option>
                          <option value="repaired">✅ تم الإصلاح</option>
                          <option value="delivered">🚚 تم تسليم الجهاز للعميل</option>
                        </select>
                      </div>
                    )}

                    <div className={workOrderCategory !== 'maintenance' ? 'sm:col-span-2' : ''}>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        {workOrderCategory === 'maintenance' ? 'تكلفة خدمة الصيانة / المصنعية (ج.م)' :
                         workOrderCategory === 'installation' ? 'أجرة / تكلفة التركيب (ج.م - اختياري)' :
                         workOrderCategory === 'setup' ? 'تكلفة / رسوم التجهيز (ج.م - اختياري)' :
                         'رسوم المعاينة (ج.م - اختياري)'}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0.00"
                        value={serviceFee}
                        onChange={(e) => setServiceFee(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold font-mono text-emerald-600 text-xs focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      {workOrderCategory === 'maintenance' ? 'وصف العطل أو الصيانة المطلوبة بالتفصيل' :
                       workOrderCategory === 'installation' ? 'تفاصيل وتعليمات التركيب المطلوبة' :
                       workOrderCategory === 'setup' ? 'تفاصيل التجهيزات والخامات المطلوبة' :
                       'تفاصيل المعاينة والنقاط المطلوب فحصها'}
                    </label>
                    <textarea
                      value={maintenanceNotes}
                      onChange={(e) => setMaintenanceNotes(e.target.value)}
                      placeholder={
                        workOrderCategory === 'maintenance' ? 'اكتب العطل أو الصيانة المطلوبة...' :
                        workOrderCategory === 'installation' ? 'اكتب تفاصيل التركيب وموقع الأجهزة...' :
                        workOrderCategory === 'setup' ? 'اكتب تفاصيل التجهيز والتمديدات...' :
                        'اكتب المطلوب معاينته أو رفع مقاساته...'
                      }
                      rows="2"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    ></textarea>
                  </div>
                </div>
              )}

              {/* Vehicle Contents Summary (Vehicle stock IS the custody carried with the rep!) */}
              {selectedVehicleId && (() => {
                const chosenVeh = vehicles.find(v => String(v.id) === String(selectedVehicleId));
                const vehItems = products.filter(p => Number(vehicleStockMap[p.id] || 0) > 0);
                return (
                  <div className="bg-indigo-50/60 p-3.5 rounded-2xl border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-indigo-600" />
                        <span>محتويات العربية ({chosenVeh?.name || 'العربية المختارة'}) — عهدة المندوب</span>
                      </span>
                      <span className="text-[11px] font-bold bg-white text-indigo-700 px-2.5 py-0.5 rounded-full border border-indigo-200">
                        {vehItems.length} صنف ({vehItems.reduce((s, p) => s + Number(vehicleStockMap[p.id] || 0), 0)} قطعة)
                      </span>
                    </div>
                    {vehItems.length === 0 ? (
                      <div className="p-2.5 bg-white/80 border border-dashed border-indigo-200 rounded-xl text-[11px] text-slate-500 text-center">
                        لا توجد أصناف في هذه العربية حالياً (يمكنك شحن العربية من شاشة المخزن الجانبي في أي وقت).
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {vehItems.map(p => (
                          <span key={p.id} className="px-2.5 py-1 bg-white rounded-xl border border-indigo-200 text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <span>{p.name}</span>
                            <span className="font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">{vehicleStockMap[p.id]} {p.unit}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="text-[10px] font-bold text-indigo-800">
                      💡 محتويات هذه العربية تُحتسب تلقائياً كعهدة مع المندوب أثناء تنفيذ أمر الشغل، ويمكنك تقفيلها وتسويتها وقتما تشاء.
                    </div>
                  </div>
                );
              })()}

              {/* ------------------------------------------------------------- */}
              {/* STEP 3: إسناد المناديب والفنيين وتوزيع العمولات               */}
              {/* ------------------------------------------------------------- */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Users className="w-4 h-4 text-blue-600" />
                    <span>3. إسناد أمر الشغل للمناديب / الفنيين وتحديد العمولات ({assignedRepsList.length}) *</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">
                      إجمالي أمر الشغل المقدر: <b className="text-emerald-700 font-mono">{estimatedTotalAmount.toFixed(2)} ج.م</b>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsQuickAddRepOpen(true)}
                      className="text-[11px] text-blue-600 hover:underline flex items-center gap-1 font-semibold"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>تسجيل مندوب جديد</span>
                    </button>
                  </div>
                </div>

                {/* Dropdown to add rep to assignedRepsList */}
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <SearchableSelect
                      options={reps
                        .filter(r => !assignedRepsList.some(ar => ar.rep_id === r.id))
                        .map(r => {
                          const openCount = Number(r.open_trips_count || 0);
                          const pausedCount = Number(r.paused_trips_count || 0);
                          const isClockedOut = r.is_clocked_out === 1 || r.availability_status === 'clocked_out';
                          const isOnLeave = r.is_on_leave === 1 || r.availability_status === 'on_leave';
                          const isPiece = r.employment_type === 'piece_rate';

                          let badgeText = isPiece ? 'بالقطعة (حر)' : 'براتب شهري';
                          if (isClockedOut && !isPiece) badgeText += ' • مسجل انصراف';
                          if (isOnLeave && !isPiece) badgeText += ' • إجازة';
                          if (openCount > 0) badgeText += ` • لديه ${openCount} أمر مفتوح${pausedCount > 0 ? ` (${pausedCount} معلق)` : ''}`;

                          return {
                            value: r.id,
                            label: `${r.name} (${r.phone || 'بدون هاتف'})`,
                            sublabel: badgeText,
                            badge: openCount > 0 ? `${openCount} مفتوح` : (isPiece ? 'بالقطعة' : null)
                          };
                        })}
                      value=""
                      onChange={(val) => { if (val) handleAddRepToOrder(val); }}
                      placeholder="➕ اختر لإضافة مندوب أو فني لأمر الشغل..."
                      searchPlaceholder="ابحث باسم المندوب أو هاتفه..."
                      clearable={false}
                    />
                  </div>
                </div>

                {/* Empty state alert */}
                {assignedRepsList.length === 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>يجب اختيار مندوب أو فني واحد على الأقل لتنفيذ أمر الشغل. يمكن إضافة أكثر من مندوب معاً.</span>
                  </div>
                )}

                {/* Assigned Reps List with Commission Controls */}
                <div className="space-y-2.5">
                  {assignedRepsList.map((rep) => {
                    const isPiece = rep.employment_type === 'piece_rate';
                    const calculatedComm = rep.commission_type === 'percent'
                      ? ((estimatedTotalAmount * Number(rep.commission_value || 0)) / 100)
                      : Number(rep.commission_value || 0);

                    return (
                      <div
                        key={rep.rep_id}
                        className={`p-3 rounded-2xl border transition-all space-y-2.5 ${
                          rep.is_primary
                            ? 'bg-blue-50/60 border-blue-300 ring-1 ring-blue-300 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                              rep.is_primary ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'
                            }`}>
                              <User className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-slate-900 text-xs">{rep.name}</span>
                                {rep.is_primary ? (
                                  <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                                    <Star className="w-3 h-3 fill-current" />
                                    <span>المندوب الرئيسي</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryRep(rep.rep_id)}
                                    className="text-[10px] text-blue-600 hover:underline font-bold cursor-pointer"
                                  >
                                    تعيين كرئيسي
                                  </button>
                                )}
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                  isPiece
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {isPiece ? '⚡ مندوب بالقطعة' : '🏢 براتب شهري'}
                                </span>
                              </div>
                              {rep.phone && (
                                <div className="text-[11px] text-slate-400 font-mono">{rep.phone}</div>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveRepFromOrder(rep.rep_id)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer self-end sm:self-center"
                            title="إزالة المندوب من هذا الأمر"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Commission Settings per Rep */}
                        <div className="bg-slate-100/80 p-2.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                          <div className="flex items-center gap-2">
                            <Percent className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span className="font-bold text-slate-700 text-[11px]">عمولة المندوب من أمر الشغل:</span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <select
                              value={rep.commission_type || 'fixed'}
                              onChange={(e) => handleUpdateRepCommission(rep.rep_id, 'commission_type', e.target.value)}
                              className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                            >
                              <option value="fixed">مبلغ ثابت (ج.م)</option>
                              <option value="percent">نسبة مئوية (%)</option>
                            </select>

                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={rep.commission_value ?? 0}
                              onChange={(e) => handleUpdateRepCommission(rep.rep_id, 'commission_value', e.target.value)}
                              className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold font-mono text-center"
                              placeholder="القيمة"
                            />

                            <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200">
                              العمولة: <span className="font-mono">{calculatedComm.toFixed(2)}</span> ج.م
                            </div>
                          </div>
                        </div>

                        {rep.commission_source === 'bundle_installation' && Number(rep.commission_value || 0) > 0 && (
                          <div className="text-[10px] text-emerald-800 bg-emerald-50/90 p-1.5 rounded-lg border border-emerald-200 font-bold">
                            🛠️ تمت إضافة عمولة تركيب سلة المنتجات ({Number(rep.commission_value).toLocaleString()} ج.م) تلقائياً لهذا المندوب.
                          </div>
                        )}

                        {isPiece && (
                          <div className="text-[10px] text-amber-800 bg-amber-50/80 p-1.5 rounded-lg border border-amber-200 font-medium">
                            💡 مندوب بالقطعة: يُصرف هذا المبلغ فورياً لمحفظة المندوب عند اعتماد وتأكيد أمر الشغل، ولا يخضع للحضور والانصراف.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ------------------------------------------------------------- */}
              {/* STEP 4: تعليمات وملاحظات إضافية                                */}
              {/* ------------------------------------------------------------- */}
              <div>
                <label className="text-xs font-bold text-slate-800 block mb-1">
                  4. تعليمات وملاحظات إضافية للمندوب
                </label>
                <textarea
                  value={newPlanNotes}
                  onChange={(e) => setNewPlanNotes(e.target.value)}
                  placeholder="أي تعليمات بشأن موعد العميل أو الاتصال قبل الوصول..."
                  rows="2"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs focus:ring-2 focus:ring-blue-500"
                ></textarea>
              </div>

              {/* Modal Footer Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCloseNewWorkOrderModal}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingPlan}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingPlan ? 'جاري التجهيز...' : 'تجهيز أمر الشغل وإرساله للمناديب 📦'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. MODAL: إضافة عميل جديد باللوكيشن والخريطة (SUB-MODAL)               */}
      {/* ===================================================================== */}
      {isAddCustomerOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[90vh] flex flex-col my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">إضافة عميل جديد وتحديد اللوكيشن</h3>
                  <p className="text-[11px] text-slate-400">سيتم حفظ العميل وتحديده تلقائياً لأمر الشغل الجاري</p>
                </div>
              </div>
              <button onClick={() => setIsAddCustomerOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewCustomer} className="space-y-3.5 overflow-y-auto py-3 text-xs flex-1">
              {custError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold">
                  {custError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم العميل الشخصي *</label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: محمد السيد"
                    value={newCustData.name}
                    onChange={(e) => setNewCustData({ ...newCustData, name: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم المحل أو النشاط التجاري</label>
                  <input
                    type="text"
                    placeholder="مثال: صيدلية النور / كافيه الهدى"
                    value={newCustData.business_name}
                    onChange={(e) => setNewCustData({ ...newCustData, business_name: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">رقم الهاتف *</label>
                  <input
                    type="tel"
                    required
                    placeholder="01XXXXXXXXX"
                    value={newCustData.phone}
                    onChange={(e) => setNewCustData({ ...newCustData, phone: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">العنوان بالتفصيل</label>
                  <input
                    type="text"
                    placeholder="الشارع، رقم العمارة، علامة مميزة"
                    value={newCustData.address}
                    onChange={(e) => setNewCustData({ ...newCustData, address: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              {/* Geocoding Search & Map Picker */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                    <Crosshair className="w-3.5 h-3.5 text-blue-600" />
                    <span>تثبيت موقع العميل بدقة على الخريطة</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleGetDeviceLocation}
                    className="text-[10px] text-blue-600 font-bold hover:underline flex items-center gap-1"
                  >
                    <span>موقعي الحالي (GPS)</span>
                  </button>
                </div>

                {/* Autocomplete Search input */}
                <div className="relative">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="ابحث عن مكان أو منطقة (مثال: المعادي، الدقي...)"
                      value={placeQuery}
                      onChange={(e) => setPlaceQuery(e.target.value)}
                      className="w-full pr-8 pl-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] focus:ring-2 focus:ring-blue-500"
                    />
                    {isSearchingPlace && (
                      <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin absolute left-2.5 top-1/2 -translate-y-1/2" />
                    )}
                  </div>

                  {placeResults.length > 0 && (
                    <div className="absolute top-full right-0 left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-40 overflow-y-auto z-40 p-1 divide-y divide-slate-100">
                      {placeResults.map((res) => (
                        <div
                          key={res.id}
                          onClick={() => handleSelectPlaceResult(res)}
                          className="p-1.5 text-[11px] hover:bg-blue-50 rounded-lg cursor-pointer flex items-center gap-2"
                        >
                          <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                          <span className="truncate">{res.place_name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Mapbox Canvas */}
                <div 
                  ref={mapContainerRef} 
                  className="w-full h-44 rounded-2xl border border-slate-200 overflow-hidden shadow-inner relative"
                />
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                  <span>خط العرض: {newCustData.latitude}</span>
                  <span>خط الطول: {newCustData.longitude}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات إضافية عن العميل</label>
                <input
                  type="text"
                  placeholder="أي معلومات هامة للتوصيل أو التعامل..."
                  value={newCustData.notes}
                  onChange={(e) => setNewCustData({ ...newCustData, notes: e.target.value })}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddCustomerOpen(false)}
                  className="px-3.5 py-2 bg-slate-100 text-slate-600 rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingCust}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs"
                >
                  {submittingCust ? 'جاري الحفظ...' : 'حفظ واختيار العميل ✅'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. MODAL: QUICK ADD REPRESENTATIVE                                   */}
      {/* ===================================================================== */}
      {isQuickAddRepOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-blue-600" />
                <span>تسجيل مندوب أو فني جديد</span>
              </h3>
              <button onClick={() => setIsQuickAddRepOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddRep} className="space-y-3 text-xs">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: حسام الدين"
                  value={newRepName}
                  onChange={(e) => setNewRepName(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">اسم المستخدم للدخول (Username) *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: rep3"
                  value={newRepUsername}
                  onChange={(e) => setNewRepUsername(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">كلمة المرور *</label>
                <input
                  type="password"
                  required
                  placeholder="••••••"
                  value={newRepPassword}
                  onChange={(e) => setNewRepPassword(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">رقم الهاتف</label>
                <input
                  type="tel"
                  placeholder="01XXXXXXXXX"
                  value={newRepPhone}
                  onChange={(e) => setNewRepPhone(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsQuickAddRepOpen(false)}
                  className="px-3 py-2 bg-slate-100 text-slate-600 rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingRep}
                  className="px-4 py-2 bg-blue-600 text-white rounded-xl font-bold shadow-xs"
                >
                  {submittingRep ? 'جاري الحفظ...' : 'حفظ المندوب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5. MODAL: DETAILED WORK ORDER BREAKDOWN                               */}
      {/* ===================================================================== */}
      {detailsTrip && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[92vh] flex flex-col my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <Eye className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-slate-900 text-base">تفاصيل أمر الشغل</h3>
                    <span className="text-xs font-mono text-slate-400">#أمر-{detailsTrip.id}</span>
                    {getOrderTypeBadge(detailsTrip.order_type)}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    المندوب: <b className="text-slate-800">{detailsTrip.rep_name}</b> ({detailsTrip.rep_phone}) • {getStatusBadge(detailsTrip.status)}
                  </p>
                </div>
              </div>
              <button onClick={() => setDetailsTrip(null)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto py-4 flex-1 text-xs">
              {/* Maintenance Details if present */}
              {detailsTrip.maintenance_notes && (
                <div className="bg-indigo-50/80 p-4 rounded-2xl border border-indigo-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-indigo-900 flex items-center gap-1.5 text-sm">
                      <Wrench className="w-4 h-4 text-indigo-600" />
                      <span>بيانات وتفاصيل الصيانة</span>
                    </span>
                    {detailsTrip.service_fee > 0 && (
                      <span className="font-mono font-black text-indigo-900 text-sm">
                        قيمة المصنعية: {detailsTrip.service_fee} ج.م
                      </span>
                    )}
                  </div>
                  <p className="text-slate-800 text-xs leading-relaxed bg-white p-3 rounded-xl border border-indigo-100">
                    {detailsTrip.maintenance_notes}
                  </p>
                </div>
              )}

              {/* Customer Stops */}
              <div>
                <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 mb-2.5">
                  <MapPin className="w-4 h-4 text-blue-600" />
                  <span>محطات وأوردرات العملاء المسندة ({detailsTrip.assigned_customers?.length || 0})</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(detailsTrip.assigned_customers || []).map((stop, idx) => {
                    const isDelivered = stop.delivery_status === 'delivered';
                    return (
                      <div 
                        key={stop.trip_customer_id || idx}
                        className={`p-3 rounded-2xl border transition-all text-xs ${
                          isDelivered ? 'bg-emerald-50/60 border-emerald-200' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              <span className="font-mono text-slate-400 ml-1">#{idx + 1}</span>
                              {stop.business_name || stop.customer_name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">{stop.address || 'موقع مسجل بالـ GPS'}</div>
                          </div>

                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] shrink-0 ${
                            isDelivered ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                          }`}>
                            {isDelivered ? 'تم التنفيذ والتسليم' : 'قيد التنفيذ'}
                          </span>
                        </div>

                        {stop.phone && (
                          <div className="mt-2 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                            <a href={`tel:${stop.phone}`} className="text-blue-600 hover:underline flex items-center gap-1 font-mono">
                              <Phone className="w-3 h-3" />
                              <span>{stop.phone}</span>
                            </a>
                            {stop.invoice_id && (
                              <span className="text-emerald-700 font-mono text-[10px]">فاتورة #{stop.invoice_id}</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Vehicle Custody Inventory Breakdown */}
              {detailsTrip.vehicle_items && detailsTrip.vehicle_items.length > 0 && (
                <div>
                  <h4 className="font-bold text-indigo-950 text-sm flex items-center gap-1.5 mb-2.5">
                    <Truck className="w-4 h-4 text-indigo-600" />
                    <span>محتويات العربية المرافقة ({detailsTrip.vehicle_name || `عربية #${detailsTrip.vehicle_id}`}) — العهدة</span>
                  </h4>
                  <div className="border border-indigo-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-indigo-50 text-indigo-900 text-[11px]">
                        <tr>
                          <th className="p-2.5">الصنف</th>
                          <th className="p-2.5 text-center">المتبقي بالعربية</th>
                          <th className="p-2.5 text-center">المباع من العربية</th>
                          <th className="p-2.5 text-center">سعر الوحدة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {detailsTrip.vehicle_items.map((vi) => (
                          <tr key={vi.product_id} className="hover:bg-indigo-50/30">
                            <td className="p-2.5 font-sans font-bold text-slate-900">{vi.product_name}</td>
                            <td className="p-2.5 text-center text-indigo-700 font-bold">{vi.quantity_remaining} {vi.unit}</td>
                            <td className="p-2.5 text-center text-emerald-700 font-bold">{vi.quantity_sold || 0} {vi.unit}</td>
                            <td className="p-2.5 text-center text-slate-700 font-sans">{vi.unit_price} ج.م</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Custody Inventory Breakdown */}
              {detailsTrip.items && detailsTrip.items.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 mb-2.5">
                    <Package className="w-4 h-4 text-indigo-600" />
                    <span>أصناف وقطع غيار العهدة المسلمة</span>
                  </h4>

                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-100 text-slate-600 text-[11px]">
                        <tr>
                          <th className="p-2.5">الصنف</th>
                          <th className="p-2.5 text-center">المسلّم بالسيارة</th>
                          <th className="p-2.5 text-center">المباع فعلياً</th>
                          <th className="p-2.5 text-center">المتبقي بالسيارة</th>
                          <th className="p-2.5 text-center">المرتجع للمخزن</th>
                          <th className="p-2.5 text-center">سعر الوحدة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {detailsTrip.items.map((item) => {
                          const remaining = Math.max(0, item.quantity_given - item.quantity_sold);
                          return (
                            <tr key={item.id || item.product_id} className="hover:bg-slate-50/70">
                              <td className="p-2.5 font-sans font-bold text-slate-900">
                                {item.product_name}
                              </td>
                              <td className="p-2.5 text-center text-blue-700 font-bold">
                                {item.quantity_given} {item.unit}
                              </td>
                              <td className="p-2.5 text-center text-emerald-700 font-bold">
                                {item.quantity_sold} {item.unit}
                              </td>
                              <td className="p-2.5 text-center text-amber-700 font-bold">
                                {remaining} {item.unit}
                              </td>
                              <td className="p-2.5 text-center text-slate-600">
                                {item.quantity_returned != null ? `${item.quantity_returned} ${item.unit}` : '-'}
                              </td>
                              <td className="p-2.5 text-center text-slate-700 font-sans">
                                {item.unit_price} ج.م
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Invoices List */}
              {detailsTrip.invoices && detailsTrip.invoices.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 mb-2.5">
                    <FileCheck className="w-4 h-4 text-emerald-600" />
                    <span>فواتير أمر الشغل المسجلة ({detailsTrip.invoices.length})</span>
                  </h4>
                  <div className="space-y-2">
                    {detailsTrip.invoices.map((inv) => (
                      <div key={inv.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-2">
                            <span>فاتورة #{inv.invoice_number}</span>
                            <span className="text-slate-400 font-normal">({inv.customer_name})</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(inv.created_at).toLocaleString('ar-EG')}
                          </div>
                        </div>

                        <div className="text-left font-mono">
                          <div className="font-black text-emerald-700 text-sm">{inv.total_amount} ج.م</div>
                          <span className="text-[10px] text-slate-500">{inv.payment_status === 'paid' ? 'كاش مدفوع' : 'آجل'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between shrink-0">
              <div className="text-xs text-slate-600 font-medium">
                الإجمالي الكلي لأمر الشغل: <b className="text-slate-900 font-mono">{getTripRequiredAmount(detailsTrip).toLocaleString()} ج.م</b>
              </div>
              <button
                onClick={() => setDetailsTrip(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 6. MODAL: TRIP SETTLEMENT & CLOSING                                   */}
      {/* ===================================================================== */}
      {settleTripModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[90vh] flex flex-col my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">تقفيل أمر الشغل وتسوية الحساب</h3>
                  <p className="text-xs text-slate-500">
                    المندوب: <b className="text-slate-800">{settleTripModal.rep_name}</b> • #أمر-{settleTripModal.id}
                  </p>
                </div>
              </div>
              <button onClick={() => setSettleTripModal(null)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmSettlement} className="space-y-4 overflow-y-auto py-4 flex-1">
              {settleError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold">
                  {settleError}
                </div>
              )}

              {/* Maintenance summary in settlement if present */}
              {settleTripModal.service_fee > 0 && (
                <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl flex items-center justify-between text-xs">
                  <span className="font-bold text-indigo-900">رسوم خدمة الصيانة المستحقة:</span>
                  <span className="font-mono font-black text-indigo-900 text-sm">{settleTripModal.service_fee} ج.م</span>
                </div>
              )}

              {/* Vehicle Custody Returns (if work order has a vehicle with items) */}
              {settleTripModal.vehicle_items && settleTripModal.vehicle_items.length > 0 && (
                <div className="bg-indigo-50/50 border border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-indigo-600" />
                      <span>عهدة العربية الخارجة ({settleTripModal.vehicle_name || `عربية #${settleTripModal.vehicle_id}`})</span>
                    </label>
                    <div className="flex items-center gap-1.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          const next = {};
                          settleTripModal.vehicle_items.forEach(vi => { next[vi.product_id] = Number(vi.quantity_remaining || 0); });
                          setSettleVehicleReturns(next);
                        }}
                        className="px-2 py-1 bg-indigo-600 text-white rounded-lg cursor-pointer"
                      >
                        إرجاع الكل للمقر
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = {};
                          settleTripModal.vehicle_items.forEach(vi => { next[vi.product_id] = 0; });
                          setSettleVehicleReturns(next);
                        }}
                        className="px-2 py-1 bg-white text-indigo-800 border border-indigo-300 rounded-lg cursor-pointer"
                      >
                        إبقاء بالعربية (0)
                      </button>
                    </div>
                  </div>
                  <div className="border border-indigo-200 rounded-xl overflow-hidden bg-white">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-indigo-50 text-indigo-900 text-[11px]">
                        <tr>
                          <th className="p-2">الصنف بالعربية</th>
                          <th className="p-2 text-center">المتوفر بالعربية</th>
                          <th className="p-2 text-center">المرتجع للمقر *</th>
                          <th className="p-2 text-center">المتبقي بالعربية</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono text-xs">
                        {settleTripModal.vehicle_items.map(vi => {
                          const curQty = Number(vi.quantity_remaining || 0);
                          const retQty = Math.min(curQty, Math.max(0, Number(settleVehicleReturns[vi.product_id] ?? curQty)));
                          return (
                            <tr key={vi.product_id}>
                              <td className="p-2 font-sans font-bold text-slate-900">{vi.product_name}</td>
                              <td className="p-2 text-center font-bold text-indigo-700">{curQty}</td>
                              <td className="p-2 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  max={curQty}
                                  value={retQty}
                                  onChange={(e) => {
                                    const v = Math.min(curQty, Math.max(0, parseInt(e.target.value, 10) || 0));
                                    setSettleVehicleReturns(prev => ({ ...prev, [vi.product_id]: v }));
                                  }}
                                  className="w-16 p-1 text-center bg-white border border-indigo-300 rounded-lg font-bold"
                                />
                              </td>
                              <td className="p-2 text-center text-slate-600 font-bold">{curQty - retQty}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Inventory Returns (if products were given) */}
              {settleTripModal.items && settleTripModal.items.length > 0 && (
                <div>
                  <label className="text-xs font-bold text-slate-800 block mb-1.5">
                    1. مطابقة مرتجعات قطع الغيار والبضاعة للمخزن
                  </label>

                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-100 text-slate-600 text-[11px]">
                        <tr>
                          <th className="p-2">الصنف</th>
                          <th className="p-2 text-center">المسلّم</th>
                          <th className="p-2 text-center">المباع</th>
                          <th className="p-2 text-center">المتوقع إرجاعه</th>
                          <th className="p-2 text-center">المرتجع الفعلي *</th>
                          <th className="p-2 text-center">الفارق</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono text-xs">
                        {settleTripModal.items.map((item) => {
                          const isFromInv = Number(item.from_invoice) === 1;
                          const expected = isFromInv ? 0 : Math.max(0, item.quantity_given - item.quantity_sold);
                          const actualReturned = isFromInv ? 0 : Number(settleReturns[item.product_id] || 0);
                          const diff = isFromInv ? 0 : (actualReturned - expected);

                          return (
                            <tr key={item.product_id} className={`hover:bg-slate-50/50 ${isFromInv ? 'bg-emerald-50/30' : ''}`}>
                              <td className="p-2 font-sans font-bold text-slate-900">
                                <div>{item.product_name}</div>
                                {isFromInv && (
                                  <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold">
                                    🧾 من فاتورة الكاشير (مخصوم مسبقاً)
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-center text-slate-600">{item.quantity_given}</td>
                              <td className="p-2 text-center text-emerald-600 font-bold">{item.quantity_sold}</td>
                              <td className="p-2 text-center text-blue-600 font-bold">{expected}</td>
                              <td className="p-2 text-center">
                                {isFromInv ? (
                                  <span className="text-[11px] font-bold text-slate-400">0 (غير مرتجع)</span>
                                ) : (
                                  <input
                                    type="number"
                                    min="0"
                                    max={item.quantity_given}
                                    value={settleReturns[item.product_id] ?? expected}
                                    onChange={(e) => setSettleReturns({
                                      ...settleReturns,
                                      [item.product_id]: parseInt(e.target.value, 10) || 0
                                    })}
                                    className="w-16 p-1 text-center bg-white border border-slate-300 rounded-lg font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                                  />
                                )}
                              </td>
                              <td className="p-2 text-center">
                                {isFromInv ? (
                                  <span className="text-emerald-700 font-bold text-[11px]">مباع بالفاتورة ✅</span>
                                ) : diff === 0 ? (
                                  <span className="text-emerald-600 font-bold">مطابق ✅</span>
                                ) : diff < 0 ? (
                                  <span className="text-rose-600 font-bold">عجز ({Math.abs(diff)}) ❌</span>
                                ) : (
                                  <span className="text-blue-600 font-bold">زيادة (+{diff}) ⚠️</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Cash Reconciliation */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  مطابقة النقدية المحصلة من أمر الشغل
                </label>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[11px] text-slate-400 block">إجمالي المستحق (فواتير + صيانة):</span>
                    <span className="text-base font-black text-slate-900 font-mono">
                      {getTripRequiredAmount(settleTripModal).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1 font-bold">النقدية المستلمة فعلياً *:</span>
                    <input
                      type="number"
                      step="any"
                      required
                      value={settleCash}
                      onChange={(e) => setSettleCash(e.target.value)}
                      placeholder="0.00"
                      className="w-full p-2 bg-white border border-slate-300 rounded-xl text-sm font-black text-emerald-700 font-mono focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {(() => {
                  const expectedTotal = getTripRequiredAmount(settleTripModal);
                  const collected = Number(settleCash || 0);
                  const diff = collected - expectedTotal;

                  if (diff === 0) {
                    return (
                      <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl text-[11px] font-bold text-center">
                        ✅ التحصيل النقدي مطابق تماماً للمبلغ المستحق!
                      </div>
                    );
                  } else if (diff < 0) {
                    return (
                      <div className="p-2 bg-rose-100 text-rose-800 rounded-xl text-[11px] font-bold text-center">
                        ⚠️ يوجد عجز نقدي بمقدار {Math.abs(diff)} ج.م عن المستحق!
                      </div>
                    );
                  } else {
                    return (
                      <div className="p-2 bg-blue-100 text-blue-800 rounded-xl text-[11px] font-bold text-center">
                        ℹ️ تم استلام مبلغ فائض قدره +{diff} ج.م عن المستحق.
                      </div>
                    );
                  }
                })()}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-800 block mb-1">ملاحظات التقفيل والتسوية</label>
                <textarea
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="أي ملاحظات حول العجز أو التسوية أو حالة الصيانة..."
                  rows="2"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                ></textarea>
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettleTripModal(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingSettle}
                  className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs"
                >
                  {submittingSettle ? 'جاري التقفيل...' : 'اعتماد التقفيل وإغلاق أمر الشغل 🔒'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Maintenance Barcode & Device History Modal */}
      {barcodeTripModal && (
        <ErrorBoundary>
          <MaintenanceBarcodeModal
            trip={barcodeTripModal}
            onClose={() => setBarcodeTripModal(null)}
          />
        </ErrorBoundary>
      )}

      {/* Promote Work Order Modal (inspection -> setup, setup -> installation) */}
      {promoteTripModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    تحويل أمر الشغل #أمر-{promoteTripModal.id} إلى {promoteTargetCategory === 'setup' ? 'تجهيزات' : 'تركيب'}
                  </h3>
                  <p className="text-[11px] text-slate-400">ترقية نفس أمر الشغل للمرحلة التالية وإرسال إشعار للتجهيز</p>
                </div>
              </div>
              <button onClick={() => setPromoteTripModal(null)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPromote} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {promoteTargetCategory === 'setup'
                    ? 'تكلفة / رسوم التجهيز (ج.م - اختياري)'
                    : 'أجرة / تكلفة التركيب (ج.م - اختياري)'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="0.00 (اختياري)"
                  value={promoteServiceFee}
                  onChange={(e) => setPromoteServiceFee(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-emerald-700"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">العربية المرافقة (اختياري)</label>
                <select
                  value={promoteVehicleId}
                  onChange={(e) => setPromoteVehicleId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                >
                  <option value="">-- بدون عربية --</option>
                  {vehicles.map(v => (
                    <option key={v.id} value={v.id}>{v.name} {v.plate_number ? `(${v.plate_number})` : ''}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">تعليمات وملاحظات المرحلة الجديدة</label>
                <textarea
                  rows="3"
                  value={promoteNotes}
                  onChange={(e) => setPromoteNotes(e.target.value)}
                  placeholder={promoteTargetCategory === 'setup' ? 'تفاصيل التجهيز المطلوب بناءً على المعاينة...' : 'تفاصيل التركيب والسلال المطلوبة...'}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPromoteTripModal(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingPromote}
                  className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {submittingPromote ? 'جاري التحويل...' : 'تأكيد التحويل والتجهيز 📦'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Previous Work Order Modal */}
      {editTripModal && (
        <ErrorBoundary>
          <EditWorkOrderModal
            trip={editTripModal}
            reps={reps}
            customers={customers}
            products={products}
            onClose={() => setEditTripModal(null)}
            onUpdated={() => loadAllData(true)}
          />
        </ErrorBoundary>
      )}

      <QRScannerModal
        isOpen={isSearchScannerOpen}
        onClose={() => setIsSearchScannerOpen(false)}
        onScan={(serial) => {
          setIsSearchScannerOpen(false);
          setSearchQuery(serial);
        }}
        title="مسح باركود جهاز للبحث في أوامر الشغل"
      />
    </div>
  );
}
