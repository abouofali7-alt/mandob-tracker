import React, { useState, useEffect, useRef, useMemo } from 'react';
import mapboxgl from 'mapbox-gl';
import { getMapboxTokenSync, getGeocodingUrl } from '../../services/mapboxConfig';
import { geocodeEgyptianAddress, reverseGeocodeCoordinates } from '../../services/egyptianLocations';
import 'mapbox-gl/dist/mapbox-gl.css';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import StatusChangeModal from '../../components/StatusChangeModal';
import ManagerActionModal from '../../components/ManagerActionModal';
import CustomerLocationsModal from '../../components/CustomerLocationsModal';
import { useActionGuard } from '../../utils/actionGuard';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  MapPin, Plus, Search, Edit2, Trash2, Phone, Building2, 
  Crosshair, CheckCircle2, Navigation, Compass, FileText, 
  Receipt, DollarSign, Clock, Printer, ShoppingBag, AlertCircle, Sparkles,
  Layers, Tag, Filter, CheckSquare, Square, Settings, X, FolderPlus,
  Download, FileSpreadsheet, Calendar, ChevronDown, ChevronUp, RefreshCw
} from 'lucide-react';
import { 
  printCustomerStatementDocument, 
  exportCustomerLedgerToCsv, 
  exportCustomersListToCsv 
} from '../../utils/customerStatementPrinter';

const DEFAULT_MAPBOX_TOKEN = getMapboxTokenSync();

function getCustomerCategories(c) {
  if (!c || !c.purchased_categories) return [];
  if (Array.isArray(c.purchased_categories)) {
    return c.purchased_categories.map(s => String(s || '').trim()).filter(Boolean);
  }
  if (typeof c.purchased_categories === 'string') {
    return c.purchased_categories.split(',').map(s => s.trim()).filter(Boolean);
  }
  return [];
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    business_name: '',
    phone: '',
    additional_phones: [],
    address: '',
    latitude: 30.0444,
    longitude: 31.2357,
    notes: '',
    target_invoices_count: '',
    target_invoices_amount: '',
    location_basket: '',
    status: 'active',
    status_note: ''
  });
  const [error, setError] = useState('');

  // Status Filter & Status Change Modal State
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [statusModalCustomer, setStatusModalCustomer] = useState(null);

  // Location Baskets & Product Categories Filter State
  const [locationBaskets, setLocationBaskets] = useState([]);
  const [productCategories, setProductCategories] = useState([]);
  const [selectedBasket, setSelectedBasket] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedCustIds, setSelectedCustIds] = useState([]);
  const [bulkBasketSelect, setBulkBasketSelect] = useState('');
  const [basketActionLoading, setBasketActionLoading] = useState(false);

  // Manage Baskets Modal State
  const [isBasketManagerModalOpen, setIsBasketManagerModalOpen] = useState(false);
  const [newBasketInput, setNewBasketInput] = useState('');
  const [editingBasketName, setEditingBasketName] = useState(null); // string
  const [renameBasketValue, setRenameBasketValue] = useState('');

  // Quick Assign Basket Modal State
  const [quickBasketCustomer, setQuickBasketCustomer] = useState(null);
  const [quickBasketChoice, setQuickBasketChoice] = useState('');
  const [customNewBasketName, setCustomNewBasketName] = useState('');

  // Place Geocoding search in modal
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState([]);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [mapboxToken, setMapboxToken] = useState('');

  // Mapbox mini map refs
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  const loadCustomers = async () => {
    try {
      const [custRes, cfgRes] = await Promise.all([
        api.getCustomers(),
        api.getTrackingConfig()
      ]);
      if (custRes.success) {
        setCustomers(custRes.customers || []);
        if (custRes.location_baskets) setLocationBaskets(custRes.location_baskets);
        if (custRes.product_categories) setProductCategories(custRes.product_categories);
      }
      if (cfgRes.success && cfgRes.mapboxToken) {
        setMapboxToken(cfgRes.mapboxToken);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleOpenAdd = () => {
    setEditingCustomer(null);
    setFormData({
      name: '',
      business_name: '',
      phone: '',
      additional_phones: [],
      address: '',
      latitude: 30.0444,
      longitude: 31.2357,
      notes: '',
      balance: '',
      initial_balance: '',
      target_invoices_count: '',
      target_invoices_amount: '',
      location_basket: selectedBasket !== 'all' && selectedBasket !== 'unassigned' ? selectedBasket : '',
      status: 'active',
      status_note: ''
    });
    setPlaceQuery('');
    setPlaceResults([]);
    setError('');
    setIsModalOpen(true);
  };

  const handleAddPhone = () => {
    setFormData(prev => ({
      ...prev,
      additional_phones: [...(prev.additional_phones || []), '']
    }));
  };

  const handleRemovePhone = (index) => {
    setFormData(prev => ({
      ...prev,
      additional_phones: (prev.additional_phones || []).filter((_, i) => i !== index)
    }));
  };

  const handlePhoneChange = (index, val) => {
    setFormData(prev => {
      const updated = [...(prev.additional_phones || [])];
      updated[index] = val;
      return { ...prev, additional_phones: updated };
    });
  };

  const handleOpenEdit = (customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name || '',
      business_name: customer.business_name || '',
      phone: customer.phone || '',
      additional_phones: Array.isArray(customer.additional_phones) ? [...customer.additional_phones] : [],
      address: customer.address || '',
      latitude: customer.latitude || 30.0444,
      longitude: customer.longitude || 31.2357,
      notes: customer.notes || '',
      balance: customer.balance !== undefined ? customer.balance : 0,
      initial_balance: customer.balance !== undefined ? customer.balance : 0,
      target_invoices_count: customer.target_invoices_count != null ? customer.target_invoices_count : '',
      target_invoices_amount: customer.target_invoices_amount != null ? customer.target_invoices_amount : '',
      location_basket: customer.location_basket || '',
      status: customer.status || 'active',
      status_note: customer.status_note || ''
    });
    setPlaceQuery('');
    setPlaceResults([]);
    setError('');
    setIsModalOpen(true);
  };

  // Location Basket Actions
  const handleCreateBasket = async (nameOverride) => {
    const bName = (nameOverride || newBasketInput).trim();
    if (!bName) return;
    setBasketActionLoading(true);
    try {
      const res = await api.addCustomerBasket(bName);
      if (res.success) {
        setNewBasketInput('');
        await loadCustomers();
        setSelectedBasket(bName);
      }
    } catch (err) {
      alert(err.message || 'فشل في إنشاء سلة الموقع');
    } finally {
      setBasketActionLoading(false);
    }
  };

  const handleRenameBasket = async (oldName, newName) => {
    if (!newName.trim() || newName.trim() === oldName) return;
    setBasketActionLoading(true);
    try {
      const res = await api.renameCustomerBasket(oldName, newName.trim());
      if (res.success) {
        if (selectedBasket === oldName) setSelectedBasket(newName.trim());
        setEditingBasketName(null);
        await loadCustomers();
      }
    } catch (err) {
      alert(err.message || 'فشل في تعديل اسم السلة');
    } finally {
      setBasketActionLoading(false);
    }
  };

  const handleDeleteBasket = async (bName) => {
    if (!window.confirm(`هل أنت متأكد من حذف سلة الموقع "${bName}"؟ سيتم إلغاء تعيينها من كافة العملاء.`)) return;
    setBasketActionLoading(true);
    try {
      const res = await api.deleteCustomerBasket(bName);
      if (res.success) {
        if (selectedBasket === bName) setSelectedBasket('all');
        await loadCustomers();
      }
    } catch (err) {
      alert(err.message || 'فشل في حذف السلة');
    } finally {
      setBasketActionLoading(false);
    }
  };

  const handleBulkAssignBasket = async (targetBasket) => {
    if (!selectedCustIds.length) return;
    setBasketActionLoading(true);
    try {
      const res = await api.bulkAssignCustomerBasket(selectedCustIds, targetBasket || null);
      if (res.success) {
        setSelectedCustIds([]);
        setBulkBasketSelect('');
        await loadCustomers();
      }
    } catch (err) {
      alert(err.message || 'فشل في تعيين السلة للعملاء المحددين');
    } finally {
      setBasketActionLoading(false);
    }
  };

  const handleQuickAssignCustomerBasket = async (customer, newBasket) => {
    try {
      const res = await api.updateCustomer(customer.id, {
        name: customer.name,
        location_basket: newBasket || ''
      });
      if (res.success) {
        setQuickBasketCustomer(null);
        await loadCustomers();
      }
    } catch (err) {
      alert(err.message || 'فشل في تحديث سلة العميل');
    }
  };

  const handleToggleSelectCustomer = (id) => {
    setSelectedCustIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    if (selectedCustIds.length === filteredCustomers.length) {
      setSelectedCustIds([]);
    } else {
      setSelectedCustIds(filteredCustomers.map(c => c.id));
    }
  };

  const handleMapLocationPicked = async (lat, lng) => {
    setFormData(prev => ({
      ...prev,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6))
    }));

    try {
      const res = await reverseGeocodeCoordinates(lat, lng);
      if (res && res.address) {
        setFormData(prev => ({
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

  // Initialize and update Mapbox interactive location picker in Modal
  useEffect(() => {
    if (!isModalOpen) {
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
        : DEFAULT_MAPBOX_TOKEN;

      mapboxgl.accessToken = token;

      const initialLng = Number(formData.longitude) || 31.2357;
      const initialLat = Number(formData.latitude) || 30.0444;

      const map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: 'mapbox://styles/mapbox/streets-v12',
        center: [initialLng, initialLat],
        zoom: 14
      });

      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-left');

      const marker = new mapboxgl.Marker({
        draggable: true,
        color: '#2563eb'
      })
        .setLngLat([initialLng, initialLat])
        .addTo(map);

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat();
        handleMapLocationPicked(lngLat.lat, lngLat.lng);
      });

      map.on('click', (e) => {
        marker.setLngLat(e.lngLat);
        handleMapLocationPicked(e.lngLat.lat, e.lngLat.lng);
      });

      mapRef.current = map;
      markerRef.current = marker;
    }, 150);

    return () => clearTimeout(timer);
  }, [isModalOpen, mapboxToken]);

  // Place Geocoding Autocomplete Search (Mapbox + Nominatim Fallback)
  useEffect(() => {
    if (!placeQuery.trim() || placeQuery.trim().length < 2) {
      setPlaceResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingPlace(true);
      try {
        const token = mapboxToken?.trim().startsWith('pk.')
          ? mapboxToken.trim()
          : DEFAULT_MAPBOX_TOKEN;

        // 1. Mapbox Geocoding (Egypt-focused, Arabic)
        const mapboxUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(placeQuery.trim())}.json?country=eg&language=ar&access_token=${token}`;
        const res = await fetch(mapboxUrl);
        if (res.ok) {
          const data = await res.json();
          if (data.features && data.features.length > 0) {
            setPlaceResults(data.features.map(f => ({
              id: f.id,
              name: f.text || f.place_name,
              fullName: f.place_name,
              lng: f.center[0],
              lat: f.center[1]
            })));
            setIsSearchingPlace(false);
            return;
          }
        }

        // 2. OpenStreetMap Nominatim Fallback
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(placeQuery.trim())}&countrycodes=eg&accept-language=ar&limit=5`;
        const nomRes = await fetch(nomUrl);
        if (nomRes.ok) {
          const nomData = await nomRes.json();
          setPlaceResults(nomData.map((item, idx) => ({
            id: `nom-${idx}`,
            name: item.display_name.split(',')[0],
            fullName: item.display_name,
            lng: parseFloat(item.lon),
            lat: parseFloat(item.lat)
          })));
        }
      } catch (e) {
        console.warn('Place search error:', e);
      } finally {
        setIsSearchingPlace(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [placeQuery, mapboxToken]);

  const handleSelectPlace = (place) => {
    setFormData(prev => ({
      ...prev,
      latitude: Number(place.lat.toFixed(6)),
      longitude: Number(place.lng.toFixed(6)),
      address: prev.address ? prev.address : place.fullName,
      business_name: prev.business_name ? prev.business_name : place.name
    }));

    if (mapRef.current && markerRef.current) {
      mapRef.current.flyTo({ center: [place.lng, place.lat], zoom: 16 });
      markerRef.current.setLngLat([place.lng, place.lat]);
    }

    setPlaceResults([]);
    setPlaceQuery('');
  };


  // Customer Ledger Modal State
  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerData, setLedgerData] = useState(null);
  const [ledgerCustomer, setLedgerCustomer] = useState(null);
  const [ledgerStartDate, setLedgerStartDate] = useState('');
  const [ledgerEndDate, setLedgerEndDate] = useState('');
  const [ledgerFilterPreset, setLedgerFilterPreset] = useState('all');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);

  // Customer Payment Collection Modal State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [locationsModalOpen, setLocationsModalOpen] = useState(false);
  const [selectedCustForLocations, setSelectedCustForLocations] = useState(null);
  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  const handleOpenCustomerLedger = async (customer, customStart, customEnd) => {
    if (!customer) return;
    setLedgerCustomer(customer);
    setLedgerLoading(true);
    setLedgerModalOpen(true);
    const start = customStart !== undefined ? customStart : ledgerStartDate;
    const end = customEnd !== undefined ? customEnd : ledgerEndDate;
    try {
      const res = await api.getCustomerLedger(customer.id, {
        startDate: start || undefined,
        endDate: end || undefined
      });
      if (res.success) {
        setLedgerData(res);
      }
    } catch (err) {
      console.error('Error loading customer ledger:', err);
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleApplyDatePreset = (preset) => {
    setLedgerFilterPreset(preset);
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    let start = '';
    let end = todayStr;

    if (preset === 'all') {
      start = '';
      end = '';
    } else if (preset === 'this_month') {
      const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
      start = firstDay.toISOString().slice(0, 10);
    } else if (preset === 'last_30_days') {
      const past30 = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
      start = past30.toISOString().slice(0, 10);
    } else if (preset === 'this_year') {
      start = `${today.getFullYear()}-01-01`;
    }

    setLedgerStartDate(start);
    setLedgerEndDate(end);

    if (ledgerCustomer) {
      handleOpenCustomerLedger(ledgerCustomer, start, end);
    }
  };

  const handlePrintStatement = () => {
    if (!ledgerData || !ledgerData.customer) return;
    printCustomerStatementDocument({
      customer: ledgerData.customer,
      transactions: ledgerData.transactions || [],
      summary: ledgerData.summary || {},
      dateRange: ledgerData.dateRange || { startDate: ledgerStartDate, endDate: ledgerEndDate },
      autoPrint: true
    });
  };

  const handleExportStatementCsv = () => {
    if (!ledgerData || !ledgerData.customer) return;
    exportCustomerLedgerToCsv({
      customer: ledgerData.customer,
      transactions: ledgerData.transactions || [],
      summary: ledgerData.summary || {},
      dateRange: ledgerData.dateRange || { startDate: ledgerStartDate, endDate: ledgerEndDate }
    });
  };

  const handleExportCustomersData = (scope = 'all') => {
    setIsExportMenuOpen(false);
    const listToExport = scope === 'filtered' ? filteredCustomers : customers;
    exportCustomersListToCsv(listToExport);
  };

  const handleOpenCustomerPayment = (customer) => {
    setPaymentCustomer(customer);
    setPayAmount(customer.balance > 0 ? String(customer.balance) : '');
    setPayMethod('cash');
    setPayNotes('');
    setPaymentModalOpen(true);
  };

  const handleSubmitCustomerPayment = async (e) => {
    e.preventDefault();
    if (!payAmount || Number(payAmount) <= 0) {
      alert('يرجى إدخال مبلغ صحيح');
      return;
    }

    setPaying(true);
    try {
      const res = await api.recordCustomerPayment(paymentCustomer.id, {
        amount: Number(payAmount),
        payment_method: payMethod,
        notes: payNotes
      });

      if (res.success) {
        setPaymentModalOpen(false);
        await loadCustomers();
      } else {
        alert(res.message || 'فشل في تسجيل سند التحصيل');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setPaying(false);
    }
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      alert('المتصفح لا يدعم تحديد الموقع الجغرافي');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setFormData((prev) => ({
          ...prev,
          latitude: lat,
          longitude: lng
        }));
        if (mapRef.current && markerRef.current) {
          mapRef.current.flyTo({ center: [lng, lat], zoom: 16 });
          markerRef.current.setLngLat([lng, lat]);
        }
        handleMapLocationPicked(lat, lng);
      },
      (err) => {
        alert('تعذر جلب موقعك، تأكد من إعطاء إذن الموقع للمتصفح');
      },
      { enableHighAccuracy: true }
    );
  };

  // Index of current editing customer in customers list
  const currentCustIndex = useMemo(() => {
    if (!editingCustomer || !customers || customers.length === 0) return -1;
    return customers.findIndex(c => c.id === editingCustomer.id);
  }, [editingCustomer, customers]);

  // Previous customer target
  const previousCustomerTarget = useMemo(() => {
    if (!customers || customers.length === 0) return null;
    if (!editingCustomer) {
      // On new customer form: previous customer is the last customer added
      return customers[customers.length - 1];
    }
    // On existing customer: previous customer is the one before it in array
    if (currentCustIndex > 0) {
      return customers[currentCustIndex - 1];
    }
    return null;
  }, [customers, editingCustomer, currentCustIndex]);

  const isPreviousDisabled = !previousCustomerTarget;

  const handlePreviousCustomer = () => {
    if (!previousCustomerTarget) return;
    setSaveSuccessMsg('');
    handleOpenEdit(previousCustomerTarget);
  };

  const handleSwitchToNew = () => {
    setSaveSuccessMsg('');
    handleOpenAdd();
  };

  const handleSaveAndNext = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setSaveSuccessMsg('');

    if (!formData.name.trim()) {
      setError('يرجى إدخال اسم العميل');
      return;
    }

    try {
      setIsSubmitting(true);
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, formData);
        const updatedName = formData.name;
        const freshRes = await api.getCustomers();
        const freshList = freshRes.customers || [];
        setCustomers(freshList);

        const idx = freshList.findIndex(c => c.id === editingCustomer.id);
        if (idx !== -1 && idx < freshList.length - 1) {
          const nextCust = freshList[idx + 1];
          handleOpenEdit(nextCust);
          setSaveSuccessMsg(`تم تحديث بيانات العميل (${updatedName}) بنجاح. انتقلت للعميل التالي في السجل.`);
        } else {
          handleOpenAdd();
          setSaveSuccessMsg(`تم تحديث العميل (${updatedName}) بنجاح! جاهز الآن لإضافة عميل جديد.`);
        }
      } else {
        await api.addCustomer(formData);
        const savedName = formData.name;
        const freshRes = await api.getCustomers();
        const freshList = freshRes.customers || [];
        setCustomers(freshList);

        handleOpenAdd();
        setSaveSuccessMsg(`✅ تم حفظ العميل "${savedName}" بنجاح! تم تفريغ النموذج لإضافة العميل التالي مباشرة.`);
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ البيانات');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAndClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setSaveSuccessMsg('');

    if (!formData.name.trim()) {
      setError('يرجى إدخال اسم العميل');
      return;
    }

    try {
      setIsSubmitting(true);
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, formData);
      } else {
        await api.addCustomer(formData);
      }
      setIsModalOpen(false);
      setEditingCustomer(null);
      loadCustomers();
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ البيانات');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = handleSaveAndNext;

  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();

  const handleGuardedEdit = (customer) => {
    runGuardedAction({
      actionType: 'edit',
      resourceName: 'عميل',
      resourceId: customer.id,
      resourceTitle: customer.name,
      onAuthorized: () => handleOpenEdit(customer)
    });
  };

  const handleGuardedDelete = (customer) => {
    runGuardedAction({
      actionType: 'delete',
      resourceName: 'عميل',
      resourceId: customer.id,
      resourceTitle: customer.name,
      onAuthorized: () => handleDelete(customer.id)
    });
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا العميل؟')) return;
    try {
      const res = await api.deleteCustomer(id);
      if (res.success) loadCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  // Basket counts memo
  const basketCounts = useMemo(() => {
    const counts = { all: customers.length, unassigned: 0 };
    customers.forEach(c => {
      const b = (c.location_basket || '').trim();
      if (!b) {
        counts.unassigned = (counts.unassigned || 0) + 1;
      } else {
        counts[b] = (counts[b] || 0) + 1;
      }
    });
    return counts;
  }, [customers]);

  // Category counts memo
  const categoryCounts = useMemo(() => {
    const counts = { all: customers.length };
    customers.forEach(c => {
      const cats = getCustomerCategories(c);
      cats.forEach(cat => {
        counts[cat] = (counts[cat] || 0) + 1;
      });
    });
    return counts;
  }, [customers]);

  // Status counts memo
  const statusCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    customers.forEach(c => {
      if ((c.status || 'active') === 'inactive') inactive++;
      else active++;
    });
    return { all: customers.length, active, inactive };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    return customers.filter(c => {
      // 0. Status filter
      const custStatus = c.status || 'active';
      if (statusFilter === 'active' && custStatus !== 'active') return false;
      if (statusFilter === 'inactive' && custStatus !== 'inactive') return false;

      // 1. Basket filter
      if (selectedBasket === 'unassigned') {
        if ((c.location_basket || '').trim() !== '') return false;
      } else if (selectedBasket !== 'all') {
        if ((c.location_basket || '').trim() !== selectedBasket) return false;
      }

      // 2. Category filter
      if (selectedCategory !== 'all') {
        const cats = getCustomerCategories(c);
        if (!cats.includes(selectedCategory)) return false;
      }

      // 3. Search query filter
      const q = (debouncedSearch || '').trim().toLowerCase();
      if (!q) return true;
      const allPhones = [c.phone, ...(Array.isArray(c.additional_phones) ? c.additional_phones : [])].filter(Boolean).join(' ');
      return (
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.business_name && c.business_name.toLowerCase().includes(q)) ||
        allPhones.includes(q) ||
        (c.address && c.address.toLowerCase().includes(q)) ||
        ((c.location_basket || '').toLowerCase().includes(q))
      );
    });
  }, [customers, debouncedSearch, selectedBasket, selectedCategory, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">إدارة العملاء ونقاط البيع</h2>
            <div className="text-xs text-slate-500">
              تسجيل العملاء والمحلات وتثبيت مواقعهم الجغرافية بالاسم والخريطة المباشرة
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
          {/* Export Customers Data Button with Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsExportMenuOpen(!isExportMenuOpen)}
              className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold rounded-xl text-xs shadow-2xs transition-all flex items-center gap-2 cursor-pointer"
              title="سحب وتصدير بيانات العملاء إلى ملف Excel / CSV مع دعم الحروف العربية الكامل"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              <span>سحب داتا العملاء (Excel)</span>
              <ChevronDown className="w-3.5 h-3.5 text-emerald-600" />
            </button>

            {isExportMenuOpen && (
              <div 
                className="absolute left-0 mt-1.5 w-64 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 p-2 text-xs space-y-1 animate-in fade-in"
                onMouseLeave={() => setIsExportMenuOpen(false)}
              >
                <div className="px-2.5 py-1 text-[11px] font-bold text-slate-400 border-b border-slate-100">
                  خيارات تصدير داتا العملاء:
                </div>
                <button
                  type="button"
                  onClick={() => handleExportCustomersData('all')}
                  className="w-full text-right px-3 py-2 rounded-xl hover:bg-slate-50 font-bold text-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>تصدير كافة العملاء</span>
                  </span>
                  <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded-full text-slate-600 font-mono">
                    {customers.length}
                  </span>
                </button>

                {filteredCustomers.length !== customers.length && (
                  <button
                    type="button"
                    onClick={() => handleExportCustomersData('filtered')}
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-emerald-50 font-bold text-emerald-900 flex items-center justify-between cursor-pointer border-t border-slate-100"
                  >
                    <span className="flex items-center gap-2">
                      <Filter className="w-4 h-4 text-emerald-600" />
                      <span>تصدير المعروضين بالفلترة</span>
                    </span>
                    <span className="text-[10px] bg-emerald-100 px-2 py-0.5 rounded-full text-emerald-800 font-mono">
                      {filteredCustomers.length}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Quick General Customer Ledger Button */}
          <button
            type="button"
            onClick={() => {
              if (customers.length > 0) {
                handleOpenCustomerLedger(ledgerCustomer || customers[0]);
              } else {
                setLedgerModalOpen(true);
              }
            }}
            className="px-3.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-bold rounded-xl text-xs shadow-2xs transition-all flex items-center gap-2 cursor-pointer"
            title="فتح كشف حساب تفصيلي للعملاء مع إمكانية التحديد والطباعة وحفظ PDF"
          >
            <Receipt className="w-4 h-4 text-amber-600" />
            <span>كشف حساب العملاء</span>
          </button>

          {/* Add New Customer */}
          <button
            onClick={handleOpenAdd}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة عميل جديد</span>
          </button>
        </div>
      </div>


      {/* KPI Receivables & Customers Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي العملاء والمحلات</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{customers.length} <span className="text-xs font-normal text-slate-400">نقطة بيع</span></div>
          <div className="text-[11px] text-blue-600 font-medium mt-1">مواقع مسجلة بالـ GPS</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي مديونيات العملاء (الآجل)</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-rose-600">
            {customers.reduce((sum, c) => sum + (Number(c.balance) || 0), 0).toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-400">ج.م</span>
          </div>
          <div className="text-[11px] text-rose-600 font-medium mt-1">مستحقات آجلة قيد التحصيل</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">عملاء عليهم مديونيات آجلة</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-600">
            {customers.filter(c => c.balance > 0).length} <span className="text-xs font-normal text-slate-400">عميل</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">حسابات آجلة نشطة</div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المحل، اسم المسؤول، رقم الهاتف، أو المنطقة..."
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-800"
          />
          <Search className="w-5 h-5 text-slate-400 absolute right-3 top-2.5" />
        </div>
      </div>

      {/* Filter Hub: Location Baskets & Product Categories */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        {/* Ribbon 0: Status Filter (نشط / غير نشط) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800">حالة التعامل:</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-slate-800 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                الكل ({statusCounts.all})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  statusFilter === 'active'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>النشط فقط ({statusCounts.active})</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('inactive')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  statusFilter === 'inactive'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>غير النشط ({statusCounts.inactive})</span>
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-400">
            انقر على شارة حالة أي عميل لتغييرها مع إبداء سبب الإيقاف أو التنشيط
          </div>
        </div>

        {/* Ribbon 1: Location Baskets (سلات وفئات المواقع الجغرافية) */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-800">
                سلات وفئات المواقع الجغرافية:
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                (تخصيص سلات مناطق لتجميع وفلترة العملاء بسهولة)
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsBasketManagerModalOpen(true)}
              className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              title="إدارة وتعديل وحذف سلات المواقع"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>إدارة السلات ({locationBaskets.length})</span>
            </button>
          </div>

          {/* Baskets Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedBasket('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedBasket === 'all'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200/60'
              }`}
            >
              <span>جميع المواقع</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                selectedBasket === 'all' ? 'bg-amber-800/40 text-amber-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {basketCounts.all || 0}
              </span>
            </button>

            {locationBaskets.map((b) => {
              const count = basketCounts[b.name] || 0;
              const isActive = selectedBasket === b.name;
              return (
                <button
                  key={b.name}
                  type="button"
                  onClick={() => setSelectedBasket(b.name)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-amber-50/80 text-amber-900 hover:bg-amber-100 border border-amber-200/80'
                  }`}
                >
                  <MapPin className="w-3 h-3" />
                  <span>{b.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isActive ? 'bg-amber-800/40 text-amber-100' : 'bg-amber-200/80 text-amber-900'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedBasket('unassigned')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedBasket === 'unassigned'
                  ? 'bg-slate-700 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-500 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>بدون سلة محددة</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                selectedBasket === 'unassigned' ? 'bg-slate-900 text-slate-200' : 'bg-slate-200 text-slate-600'
              }`}>
                {basketCounts.unassigned || 0}
              </span>
            </button>

            {/* Quick Add Basket Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateBasket();
              }}
              className="flex items-center gap-1 inline-flex mr-1"
            >
              <input
                type="text"
                value={newBasketInput}
                onChange={(e) => setNewBasketInput(e.target.value)}
                placeholder="+ إضافة سلة جديدة..."
                className="w-36 sm:w-44 px-2.5 py-1 bg-white border border-dashed border-amber-300 rounded-lg text-xs placeholder:text-amber-700/60 focus:border-amber-500 focus:outline-hidden"
              />
              {newBasketInput.trim() && (
                <button
                  type="submit"
                  disabled={basketActionLoading}
                  className="px-2 py-1 bg-amber-600 text-white rounded-lg text-xs font-bold hover:bg-amber-700 cursor-pointer"
                >
                  حفظ
                </button>
              )}
            </form>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3">
          {/* Ribbon 2: Product Categories Filter (أقسام المنتجات التي يشتريها العملاء) */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
                <Tag className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-800">
                فلترة حسب أقسام المنتجات التي يشترونها:
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                (استخراج تلقائي مباشر من فواتير المبيعات الفعلية)
              </span>
            </div>

            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="text-[11px] text-indigo-600 hover:text-indigo-800 font-bold underline cursor-pointer"
              >
                إلغاء فلترة القسم (عرض الكل)
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'all'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200/60'
              }`}
            >
              <span>جميع الأقسام</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                selectedCategory === 'all' ? 'bg-indigo-800/40 text-indigo-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {categoryCounts.all || 0}
              </span>
            </button>

            {productCategories.map((cat) => {
              const count = categoryCounts[cat] || 0;
              const isActive = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-indigo-50/70 text-indigo-900 hover:bg-indigo-100 border border-indigo-200/70'
                  }`}
                >
                  <Tag className="w-3 h-3" />
                  <span>{cat}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isActive ? 'bg-indigo-800/40 text-indigo-100' : 'bg-indigo-200/80 text-indigo-900'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}

            {productCategories.length === 0 && (
              <span className="text-xs text-slate-400 bg-slate-50 px-2.5 py-1 rounded-lg">
                لا توجد تصنيفات مشتريات مسجلة بالفواتير بعد
              </span>
            )}
          </div>
        </div>

        {/* Ribbon 3: Bulk Selection Bar (شريط التعيين الجماعي للسلات) */}
        <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 p-2.5 rounded-xl">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="text-xs font-bold text-slate-700 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs"
            >
              {selectedCustIds.length > 0 && selectedCustIds.length === filteredCustomers.length ? (
                <CheckSquare className="w-4 h-4 text-blue-600" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>
                {selectedCustIds.length > 0 && selectedCustIds.length === filteredCustomers.length
                  ? 'إلغاء تحديد الكل'
                  : 'تحديد كل العملاء المعروضين'}
              </span>
            </button>

            {selectedCustIds.length > 0 && (
              <span className="text-xs font-bold text-blue-700 bg-blue-100/70 px-2.5 py-1 rounded-lg">
                تم تحديد ({selectedCustIds.length}) عميل
              </span>
            )}
          </div>

          {selectedCustIds.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">تعيين في سلة:</span>
              <select
                value={bulkBasketSelect}
                onChange={(e) => setBulkBasketSelect(e.target.value)}
                className="bg-white border border-slate-200 text-xs rounded-lg px-2.5 py-1 font-bold text-slate-800"
              >
                <option value="">-- اختر السلة --</option>
                {locationBaskets.map(b => (
                  <option key={b.name} value={b.name}>{b.name}</option>
                ))}
                <option value="__CLEAR__">❌ إلغاء التعيين من السلة</option>
              </select>

              <button
                type="button"
                disabled={!bulkBasketSelect || basketActionLoading}
                onClick={() => handleBulkAssignBasket(bulkBasketSelect === '__CLEAR__' ? '' : bulkBasketSelect)}
                className="px-3 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1"
              >
                {basketActionLoading ? 'جاري التطبيق...' : 'تطبيق التعيين'}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCustIds([])}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="إلغاء التحديد"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Customers List Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCustomers.length === 0 ? (
          <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
            لا يوجد عملاء مطابقين للبحث.
          </div>
        ) : (
          filteredCustomers.map((c) => (
            <div key={c.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-blue-300 transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSelectCustomer(c.id)}
                      className="mt-0.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                      title="تحديد لإجراءات السلة الجماعية"
                    >
                      {selectedCustIds.includes(c.id) ? (
                        <CheckSquare className="w-5 h-5 text-blue-600" />
                      ) : (
                        <Square className="w-5 h-5 text-slate-300 hover:text-slate-500" />
                      )}
                    </button>
                    <div>
                      <h3 className="font-bold text-base text-slate-900 leading-tight">
                        {c.business_name ? c.business_name : c.name}
                      </h3>
                      <div className="text-xs text-slate-500 font-medium mt-0.5">
                        {c.business_name ? `المسؤول: ${c.name}` : 'عميل تجزئة / نقدي'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Status Pill with Click to Change */}
                    <button
                      type="button"
                      onClick={() => setStatusModalCustomer(c)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                        (c.status || 'active') === 'active'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 shadow-2xs'
                      }`}
                      title="انقر لتغيير حالة العميل (نشط / غير نشط) وإبداء السبب"
                    >
                      {(c.status || 'active') === 'active' ? (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          <span>نشط</span>
                        </>
                      ) : (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                          <span>غير نشط</span>
                        </>
                      )}
                    </button>

                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                      c.balance > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}>
                      {c.balance > 0 ? `آجل: ${Number(c.balance).toLocaleString('ar-EG')} ج.م` : 'خالص ✓'}
                    </span>
                  </div>
                </div>

                {/* Status Note Banner if exists */}
                {c.status_note && (
                  <div className="mt-2 text-[10px] text-slate-600 bg-slate-50 border border-slate-200/90 rounded-lg p-1.5 flex items-start gap-1">
                    <span className="font-bold text-amber-700 shrink-0">سبب الحالة:</span>
                    <span className="italic text-slate-700">{c.status_note}</span>
                  </div>
                )}

                {/* Location Basket Ribbon Badge */}
                <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                  {c.location_basket ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBasketCustomer(c);
                        setQuickBasketChoice(c.location_basket);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold rounded-lg border border-amber-200 transition-colors cursor-pointer"
                      title="انقر لتعديل سلة الموقع لهذا العميل"
                    >
                      <Layers className="w-3 h-3 text-amber-600" />
                      <span>سلة: {c.location_basket}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBasketCustomer(c);
                        setQuickBasketChoice('');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-50 hover:bg-amber-50 text-slate-400 hover:text-amber-800 text-[10px] font-medium rounded-lg border border-dashed border-slate-300 hover:border-amber-300 transition-colors cursor-pointer"
                      title="تعيين سلة موقع لهذا العميل"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>+ تعيين سلة موقع</span>
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-2 text-xs text-slate-600">
                  {/* Phone Numbers Display */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <a href={`tel:${c.phone}`} className="hover:text-blue-600 font-medium font-mono dir-ltr">
                          {c.phone || 'غير مسجل'}
                        </a>
                      </div>
                      {c.phone && (
                        <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">أساسي</span>
                      )}
                    </div>

                    {c.additional_phones && Array.isArray(c.additional_phones) && c.additional_phones.length > 0 && (
                      <div className="mr-5 flex flex-wrap gap-1 pt-0.5">
                        {c.additional_phones.map((p, pIdx) => (
                          <a
                            key={pIdx}
                            href={`tel:${p}`}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 px-2 py-0.5 rounded-md border border-slate-200 transition-colors"
                            title="اتصال بهذا الرقم الإضافي"
                          >
                            <Phone className="w-2.5 h-2.5 text-slate-400" />
                            <span>{p}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{c.address || 'لا يوجد عنوان نصي'}</span>
                  </div>
                  {c.latitude && c.longitude && (
                    <div className="text-[11px] font-mono text-blue-600 mt-1">
                      GPS: {Number(c.latitude).toFixed(4)}, {Number(c.longitude).toFixed(4)}
                    </div>
                  )}
                  {c.notes && (
                    <div className="text-slate-400 text-[11px] bg-slate-50 p-2 rounded-lg mt-2">
                      ملاحظة: {c.notes}
                    </div>
                  )}

                  {/* Customer Offer & Milestone Targets System */}
                  {(c.target_invoices_count > 0 || c.target_invoices_amount > 0) && (
                    <div className={`mt-2.5 p-2.5 rounded-xl border text-[11px] transition-all ${
                      c.is_offer_eligible
                        ? 'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-300 shadow-2xs'
                        : 'bg-indigo-50/70 border-indigo-200/80'
                    }`}>
                      <div className="flex items-center justify-between font-bold mb-1.5">
                        <span className="flex items-center gap-1 text-slate-800">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                          <span>نظام العروض والمستهدف:</span>
                        </span>
                        {c.is_offer_eligible ? (
                          <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-md text-[10px] font-black flex items-center gap-1 shadow-xs">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>مستحق للعرض ✨</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-indigo-700 font-semibold bg-white px-2 py-0.5 rounded border border-indigo-200">
                            قيد المتابعة
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        {c.target_invoices_count > 0 && (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-600">عدد الفواتير:</span>
                            <span className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                              (c.invoices_count || 0) >= c.target_invoices_count
                                ? 'text-emerald-700 bg-emerald-100'
                                : 'text-slate-700 bg-white/80'
                            }`}>
                              {c.invoices_count || 0} / {c.target_invoices_count} فاتورة
                            </span>
                          </div>
                        )}

                        {c.target_invoices_amount > 0 && (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-600">قيمة المشتريات:</span>
                            <span className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                              (c.total_invoices_amount || 0) >= c.target_invoices_amount
                                ? 'text-emerald-700 bg-emerald-100'
                                : 'text-slate-700 bg-white/80'
                            }`}>
                              {Number(c.total_invoices_amount || 0).toLocaleString('ar-EG')} / {Number(c.target_invoices_amount).toLocaleString('ar-EG')} ج.م
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Purchased Categories Badges */}
                  {getCustomerCategories(c).length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-slate-100">
                      <div className="text-[10px] font-bold text-slate-400 mb-1 flex items-center gap-1">
                        <Tag className="w-3 h-3 text-indigo-500" />
                        <span>أقسام يشتري منها:</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {getCustomerCategories(c).map((cat, catIdx) => (
                          <button
                            key={catIdx}
                            type="button"
                            onClick={() => setSelectedCategory(cat)}
                            className="text-[10px] bg-indigo-50/80 hover:bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md border border-indigo-100 font-semibold transition-colors cursor-pointer"
                            title={`تصفية العملاء حسب قسم: ${cat}`}
                          >
                            🏷️ {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Registered Locations List */}
              {c.locations && c.locations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-100">
                  <div className="text-[10px] font-bold text-slate-400 mb-1 flex items-center justify-between">
                    <span>الفروع والمواقع المسجلة ({c.locations.length}):</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {c.locations.map((loc, lIdx) => (
                      <span
                        key={loc.id || lIdx}
                        className={`text-[10px] px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 ${
                          loc.is_default
                            ? 'bg-blue-100 text-blue-800 border border-blue-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <MapPin className="w-2.5 h-2.5 text-blue-600" />
                        <span className="truncate max-w-[130px]">{loc.name}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustForLocations(c);
                      setLocationsModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                    title="إدارة فروع ومواقع العميل (إضافة فرع ثانٍ أو ثالث)"
                  >
                    <MapPin className="w-3.5 h-3.5 text-blue-600" />
                    <span>الفروع ({c.locations?.length || 1})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenCustomerLedger(c)}
                    className="px-2.5 py-1.5 text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                    title="كشف حساب تفصيلي للعميل مع الطباعة وحفظ PDF"
                  >
                    <Receipt className="w-3.5 h-3.5 text-amber-600" />
                    <span>كشف حساب</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleGuardedEdit(c)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    onClick={() => handleGuardedDelete(c)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Customer Modal with Place Search & Map Location Picker */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingCustomer ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {saveSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}
          {editingCustomer && (
            <div className="p-3 bg-blue-50/80 rounded-2xl border border-blue-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black text-blue-950 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-blue-600" />
                  <span>فروع ومواقع هذا العميل ({editingCustomer.locations?.length || 1}):</span>
                </div>
                <div className="text-[11px] text-blue-700 mt-0.5">
                  يمكنك إضافة فرع ثانٍ، ثالث، أو مستودع واختياره في فواتير البيع
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCustForLocations(editingCustomer);
                  setLocationsModalOpen(true);
                }}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إدارة الفروع والمواقع</span>
              </button>
            </div>
          )}
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-100 text-rose-700 text-xs rounded-xl">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">اسم المحل / الشركة (اختياري)</label>
              <input
                type="text"
                value={formData.business_name}
                onChange={(e) => setFormData({ ...formData, business_name: e.target.value })}
                placeholder="مثال: سوبر ماركت النصر (اختياري)"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">اسم الشخص المسؤول / العميل *</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="مثال: أ. محمود سعيد"
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">رقم الهاتف الأساسي</label>
                <input
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="01xxxxxxxxx"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">العنوان بالتفصيل</label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="الشارع، المنطقة، علامة مميزة"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                />
              </div>
            </div>

            {/* Additional Phone Numbers */}
            <div className="p-3 bg-slate-50/90 rounded-2xl border border-slate-200/90 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-blue-600" />
                  <span>أرقام هاتف إضافية للعميل ({formData.additional_phones?.length || 0})</span>
                </label>
                <button
                  type="button"
                  onClick={handleAddPhone}
                  className="text-xs text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-xl font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة رقم هاتف آخر</span>
                </button>
              </div>

              {formData.additional_phones && formData.additional_phones.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {formData.additional_phones.map((p, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={p}
                        onChange={(e) => handlePhoneChange(idx, e.target.value)}
                        placeholder={`رقم هاتف إضافي #${idx + 1} (مثال: 01xxxxxxxxx)`}
                        className="flex-1 p-2 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhone(idx)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl border border-rose-200 transition-colors cursor-pointer"
                        title="حذف هذا الرقم"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  يمكنك إضافة أكثر من رقم هاتف للتواصل (أرقام المشتريات، المحاسب، واتساب، أو الفرع).
                </div>
              )}
            </div>
          </div>

          {/* Interactive Place Search & Map Location Picker */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600" />
                <span>تحديد موقع العميل بدقة (بالبحث أو على الخريطة)</span>
              </label>
              <button
                type="button"
                onClick={handleDetectGPS}
                className="text-[11px] text-blue-600 hover:bg-blue-100 bg-white border border-blue-200 px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
              >
                <Crosshair className="w-3 h-3 text-blue-600" />
                <span>التقاط موقعي الحالي</span>
              </button>
            </div>

            {/* Place Autocomplete Search Input */}
            <div className="relative">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                <input
                  type="text"
                  value={placeQuery}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                  placeholder="ابحث باسم المكان أو الشارع لتحديده على الخريطة (مثال: مستشفى قصر العيني، مول العرب...)"
                  className="w-full pr-9 pl-4 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-blue-500"
                />
                {isSearchingPlace && (
                  <div className="absolute left-3 top-2.5">
                    <div className="animate-spin w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full"></div>
                  </div>
                )}
              </div>

              {/* Search Results Dropdown */}
              {placeResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-30 overflow-hidden divide-y divide-slate-100 max-h-48 overflow-y-auto">
                  {placeResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectPlace(item)}
                      className="w-full text-right p-2.5 hover:bg-blue-50 transition-colors flex items-center gap-2 cursor-pointer text-xs"
                    >
                      <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 truncate">{item.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">{item.fullName}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Embedded Mini Mapbox Map */}
            <div className="relative rounded-xl overflow-hidden border border-slate-200 shadow-inner">
              <div ref={mapContainerRef} className="w-full h-48" />
              <div className="absolute bottom-1.5 right-1.5 bg-slate-900/80 backdrop-blur-xs text-white text-[9px] px-2 py-0.5 rounded-md pointer-events-none">
                💡 انقر على الخريطة أو اسحب العلامة الزرقاء لتثبيت المكان بالضبط
              </div>
            </div>

            {/* Coordinates Readout */}
            <div className="grid grid-cols-2 gap-3" dir="ltr">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Latitude (خط العرض)</label>
                <input
                  type="number"
                  step="any"
                  value={formData.latitude || ''}
                  onChange={(e) => setFormData({ ...formData, latitude: parseFloat(e.target.value) || 0 })}
                  placeholder="30.0444"
                  className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Longitude (خط الطول)</label>
                <input
                  type="number"
                  step="any"
                  value={formData.longitude || ''}
                  onChange={(e) => setFormData({ ...formData, longitude: parseFloat(e.target.value) || 0 })}
                  placeholder="31.2357"
                  className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                {editingCustomer ? 'رصيد المديونية الحالي / تعديل الرصيد (ج.م)' : 'رصيد افتتاحي سابق / مديونية سابقة على العميل (إن وجد) ج.م'}
              </label>
              {editingCustomer && (
                <span className="text-[10px] text-rose-600 font-semibold bg-rose-50 px-2 py-0.5 rounded-md">
                  تعديل مباشر لرصيد الحساب
                </span>
              )}
            </div>
            <input
              type="number"
              step="0.5"
              min="0"
              value={formData.balance !== undefined ? formData.balance : ''}
              onChange={(e) => setFormData({ ...formData, balance: e.target.value, initial_balance: e.target.value })}
              placeholder="0.00"
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-800"
            />
            {editingCustomer && (
              <p className="text-[10px] text-slate-400 mt-1">
                تعديل هذا الرقم يغير مديونية العميل المتبقية مباشرة في كشف حسابه.
              </p>
            )}
          </div>

          {/* Offers & Rewards Qualification Targets */}
          <div className="p-3.5 bg-indigo-50/70 border border-indigo-200/90 rounded-2xl space-y-3">
            <div>
              <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5 mb-1">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>نظام استحقاق العروض والمكافآت للعميل (Offer Qualification Targets)</span>
              </label>
              <p className="text-[11px] text-indigo-700">
                حدد شروط استحقاق العميل للعروض والخصومات الخاصة (بعدد الفواتير، بقيمة المشتريات، أو كلاهما):
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  1. مستهدف عدد الفواتير (Target Invoices Count)
                </label>
                <input
                  type="number"
                  min="0"
                  value={formData.target_invoices_count !== undefined ? formData.target_invoices_count : ''}
                  onChange={(e) => setFormData({ ...formData, target_invoices_count: e.target.value })}
                  placeholder="مثال: 5 فواتير"
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-blue-500"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  يستحق العرض عند وصوله لهذا العدد من الفواتير
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  2. مستهدف قيمة الفواتير (Target Total Amount)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={formData.target_invoices_amount !== undefined ? formData.target_invoices_amount : ''}
                  onChange={(e) => setFormData({ ...formData, target_invoices_amount: e.target.value })}
                  placeholder="مثال: 10000 ج.م"
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-blue-500"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  يستحق العرض عند وصول إجمالي مشترياته لهذا المبلغ
                </span>
              </div>
            </div>

            <div className="text-[10px] text-indigo-700 bg-white/80 p-2 rounded-xl border border-indigo-100 flex items-center gap-1.5">
              <span>💡</span>
              <span>فور وصول العميل لأي من المستهدفين (العدد أو القيمة)، يظهر مؤشر استحقاق العرض ويتم إشعار الإدارة فورياً لتقديم عرض مخصص أو كود خصم.</span>
            </div>
          </div>

          {/* Location Basket Selector in Modal */}
          <div className="p-3 bg-amber-50/70 border border-amber-200/90 rounded-2xl space-y-2">
            <label className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-amber-600" />
              <span>سلة وفئة الموقع الجغرافي (Location Basket)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={formData.location_basket || ''}
                onChange={(e) => setFormData({ ...formData, location_basket: e.target.value })}
                className="w-full p-2.5 bg-white border border-amber-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="">-- بدون سلة موقع --</option>
                {locationBaskets.map(b => (
                  <option key={b.name} value={b.name}>{b.name}</option>
                ))}
              </select>

              <div className="flex items-center gap-1">
                <input
                  type="text"
                  placeholder="+ سلة جديدة إذا لم تكن بالقائمة"
                  id="modal-new-basket-input"
                  className="flex-1 p-2 bg-white border border-dashed border-amber-300 rounded-xl text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('modal-new-basket-input');
                    if (el && el.value.trim()) {
                      const nb = el.value.trim();
                      handleCreateBasket(nb);
                      setFormData(prev => ({ ...prev, location_basket: nb }));
                      el.value = '';
                    }
                  }}
                  className="px-2.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                >
                  إضافة
                </button>
              </div>
            </div>
            <p className="text-[10px] text-amber-700">
              تساعدك سلات المواقع على تصنيف وتجميع العملاء في مناطق جغرافية محددة وفلترتهم بنقرة واحدة.
            </p>
          </div>

          {/* Customer Status & Reason */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>حالة العميل (نشط / غير نشط):</span>
              </label>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                formData.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
              }`}>
                {formData.status === 'active' ? 'مفعل للتعامل' : 'موقوف عن التعامل'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormData(prev => ({ ...prev, status: 'active' }))}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  formData.status === 'active'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>نشط (Active)</span>
              </button>

              <button
                type="button"
                onClick={() => setFormData(prev => ({ ...prev, status: 'inactive' }))}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  formData.status === 'inactive'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>غير نشط (Inactive)</span>
              </button>
            </div>

            <div>
              <input
                type="text"
                value={formData.status_note || ''}
                onChange={(e) => setFormData(prev => ({ ...prev, status_note: e.target.value }))}
                placeholder={formData.status === 'inactive' ? 'سبب الإيقاف (مطلوب عند تغيير الحالة)...' : 'سبب أو ملاحظة الحالة (اختياري)...'}
                className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ملاحظات إضافية</label>
            <textarea
              rows="2"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="مثال: تفضيل الاستلام صباحاً..."
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            {/* Left: Previous Customer Button */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviousCustomer}
                disabled={isPreviousDisabled}
                className={`px-3.5 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  isPreviousDisabled
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 shadow-xs active:scale-95'
                }`}
                title={editingCustomer ? 'الانتقال للعميل السابق في القائمة' : 'استعراض آخر عميل تمت إضافته'}
              >
                <span>⬅️ السابق</span>
                {previousCustomerTarget && (
                  <span className="hidden md:inline font-mono text-[10px] bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded">
                    ({previousCustomerTarget.name})
                  </span>
                )}
              </button>

              {editingCustomer && (
                <button
                  type="button"
                  onClick={handleSwitchToNew}
                  className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  title="الخروج من العميل السابق وبدء إضافة عميل جديد"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جديد ✨</span>
                </button>
              )}
            </div>

            {/* Right: Next & Save & Close */}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => { setIsModalOpen(false); setEditingCustomer(null); setSaveSuccessMsg(''); }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs cursor-pointer"
              >
                إغلاق
              </button>

              <button
                type="button"
                onClick={handleSaveAndClose}
                disabled={isSubmitting}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
                title="حفظ العميل الحالي وإغلاق النافذة"
              >
                💾 حفظ وإنهاء
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer transition-all"
                title={editingCustomer ? 'حفظ التعديلات والانتقال للتالي' : 'حفظ العميل الحالي وتفريغ النموذج لإضافة العميل التالي مباشرة'}
              >
                <span>{isSubmitting ? 'جاري الحفظ...' : (editingCustomer ? 'التالي (تحديث ومتابعة) ➡️' : 'التالي (حفظ وإضافة التالي) ➡️')}</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: CUSTOMER LEDGER STATEMENT (كشف حساب العميل التفصيلي)        */}
      {/* =================================================================== */}
      <Modal
        isOpen={ledgerModalOpen}
        onClose={() => setLedgerModalOpen(false)}
        title="كشف حساب عميل تفصيلي (Detailed Customer Statement)"
        maxWidth="max-w-5xl"
      >
        <div className="space-y-4">
          {/* Top Bar: Customer Selector & Actions */}
          <div className="bg-slate-50 p-3 sm:p-4 rounded-2xl border border-slate-200 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex-1 flex flex-col sm:flex-row items-start sm:items-center gap-2">
              <label className="text-xs font-bold text-slate-700 shrink-0">اختيار العميل:</label>
              <select
                value={ledgerCustomer?.id || ''}
                onChange={(e) => {
                  const target = customers.find(c => String(c.id) === String(e.target.value));
                  if (target) handleOpenCustomerLedger(target);
                }}
                className="w-full sm:w-72 p-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-2xs focus:ring-2 focus:ring-blue-500"
              >
                {customers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.business_name ? `${c.business_name} (${c.name})` : c.name} {Number(c.balance) > 0 ? `[آجل: ${Number(c.balance).toLocaleString('ar-EG')} ج.م]` : '[خالص]'}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-end">
              <button
                type="button"
                onClick={handlePrintStatement}
                disabled={!ledgerData || ledgerLoading}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                title="فتح نافذة الطباعة الرسمية المجهزة للورق A4 أو حفظ الملف PDF"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة / حفظ PDF</span>
              </button>

              <button
                type="button"
                onClick={handleExportStatementCsv}
                disabled={!ledgerData || ledgerLoading}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                title="تصدير كشف حساب هذا العميل إلى ملف Excel (CSV) مع دعم الحروف العربية الكامل"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>تصدير Excel</span>
              </button>

              {ledgerCustomer && (
                <button
                  type="button"
                  onClick={() => handleOpenCustomerPayment(ledgerCustomer)}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                  title="تسجيل سند تحصيل وقبض نقدية من هذا العميل فورياً"
                >
                  <DollarSign className="w-4 h-4" />
                  <span>تحصيل نقدية</span>
                </button>
              )}
            </div>
          </div>

          {/* Customer Metadata Card */}
          {ledgerCustomer && (
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-black text-slate-900">
                    {ledgerCustomer.business_name ? `${ledgerCustomer.business_name} (${ledgerCustomer.name})` : ledgerCustomer.name}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                    <span>📞 {ledgerCustomer.phone || 'غير مسجل'}</span>
                    {ledgerCustomer.address && <span>• 📍 {ledgerCustomer.address}</span>}
                    {ledgerCustomer.location_basket && <span className="text-amber-700 font-semibold">• سلة: {ledgerCustomer.location_basket}</span>}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                  (ledgerCustomer.status || 'active') === 'active' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}>
                  {(ledgerCustomer.status || 'active') === 'active' ? 'نشط ✓' : 'غير نشط ⚠️'}
                </span>
                <span className={`px-3 py-1 rounded-xl text-xs font-black ${
                  Number(ledgerCustomer.balance) > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}>
                  الرصيد الآجل الحالي: {Number(ledgerCustomer.balance || 0).toLocaleString('ar-EG')} ج.م
                </span>
              </div>
            </div>
          )}

          {/* Date Filter & Presets Ribbon */}
          <div className="bg-amber-50/60 p-3 rounded-2xl border border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-amber-950 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-700" />
                <span>فترة الكشف:</span>
              </span>

              {[
                { id: 'all', label: 'كافة الحركات' },
                { id: 'this_month', label: 'هذا الشهر' },
                { id: 'last_30_days', label: 'آخر 30 يوم' },
                { id: 'this_year', label: 'هذا العام' }
              ].map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleApplyDatePreset(p.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    ledgerFilterPreset === p.id
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-slate-600 font-semibold">من:</span>
                <input
                  type="date"
                  value={ledgerStartDate}
                  onChange={(e) => {
                    setLedgerStartDate(e.target.value);
                    setLedgerFilterPreset('custom');
                  }}
                  className="px-2 py-1 bg-white border border-amber-200 rounded-lg text-xs font-mono font-bold text-slate-800"
                />
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[11px] text-slate-600 font-semibold">إلى:</span>
                <input
                  type="date"
                  value={ledgerEndDate}
                  onChange={(e) => {
                    setLedgerEndDate(e.target.value);
                    setLedgerFilterPreset('custom');
                  }}
                  className="px-2 py-1 bg-white border border-amber-200 rounded-lg text-xs font-mono font-bold text-slate-800"
                />
              </div>

              <button
                type="button"
                onClick={() => handleOpenCustomerLedger(ledgerCustomer, ledgerStartDate, ledgerEndDate)}
                disabled={ledgerLoading}
                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                title="تحديث كشف الحساب وتطبيق نطاق التاريخ المختار"
              >
                <RefreshCw className={`w-3 h-3 ${ledgerLoading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>
          </div>

          {ledgerLoading ? (
            <div className="p-12 text-center text-slate-400">
              <div className="animate-spin w-8 h-8 border-3 border-amber-600 border-t-transparent rounded-full mx-auto mb-2"></div>
              <p className="text-xs font-bold text-slate-600">جاري احتساب كشف الحساب التفصيلي والأرصدة التراكمية...</p>
            </div>
          ) : ledgerData ? (
            <div className="space-y-4">
              {/* Financial KPI Ribbon */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-center">
                <div className="bg-slate-50 p-2.5 sm:p-3 rounded-2xl border border-slate-200">
                  <div className="text-[11px] font-bold text-slate-500 mb-0.5">الرصيد السابق قبل الفترة</div>
                  <div className="text-base font-black text-slate-800 font-mono">
                    {Number(ledgerData.summary?.opening_balance || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal text-slate-400">ج.م</span>
                  </div>
                </div>

                <div className="bg-blue-50/80 p-2.5 sm:p-3 rounded-2xl border border-blue-200">
                  <div className="text-[11px] font-bold text-blue-800 mb-0.5">إجمالي المبيعات (مدين +)</div>
                  <div className="text-base font-black text-blue-700 font-mono">
                    {Number(ledgerData.summary?.total_debit || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal text-blue-400">ج.م</span>
                  </div>
                </div>

                <div className="bg-emerald-50/80 p-2.5 sm:p-3 rounded-2xl border border-emerald-200">
                  <div className="text-[11px] font-bold text-emerald-800 mb-0.5">إجمالي المسدد والمحصل (دائن -)</div>
                  <div className="text-base font-black text-emerald-700 font-mono">
                    {Number(ledgerData.summary?.total_credit || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal text-emerald-400">ج.م</span>
                  </div>
                </div>

                <div className="bg-rose-50/80 p-2.5 sm:p-3 rounded-2xl border border-rose-200">
                  <div className="text-[11px] font-bold text-rose-800 mb-0.5">صافي الرصيد المستحق (المتبقي)</div>
                  <div className="text-base font-black text-rose-700 font-mono">
                    {Number(ledgerData.summary?.closing_balance !== undefined ? ledgerData.summary.closing_balance : ledgerData.customer?.balance || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal text-rose-400">ج.م</span>
                  </div>
                </div>
              </div>

              {/* Transactions Ledger Table */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                        <th className="py-2.5 px-3 text-center">م</th>
                        <th className="py-2.5 px-3">التاريخ</th>
                        <th className="py-2.5 px-3">نوع الحركة</th>
                        <th className="py-2.5 px-3">رقم المرجع</th>
                        <th className="py-2.5 px-3">البيان والتفاصيل</th>
                        <th className="py-2.5 px-3 text-center">المسؤول</th>
                        <th className="py-2.5 px-3 text-left">مدين (+ مبيعات)</th>
                        <th className="py-2.5 px-3 text-left">دائن (- مسدد)</th>
                        <th className="py-2.5 px-3 text-left">الرصيد التراكمي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {/* Opening Balance Row if exists */}
                      {Number(ledgerData.summary?.opening_balance || 0) !== 0 && (
                        <tr className="bg-slate-50/90 font-bold">
                          <td className="py-2.5 px-3 text-center text-slate-400">-</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{ledgerData.dateRange?.startDate || '-'}</td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-md text-[10px] bg-slate-200 text-slate-700 font-bold">
                              رصيد سابق
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 font-mono">-</td>
                          <td className="py-2.5 px-3 text-slate-700">رصيد افتتاحي سابق حتى بداية الفترة المحددة</td>
                          <td className="py-2.5 px-3 text-center text-slate-400">-</td>
                          <td className="py-2.5 px-3 text-left font-mono font-bold text-blue-700">
                            {Number(ledgerData.summary.opening_balance) > 0 ? Number(ledgerData.summary.opening_balance).toLocaleString('ar-EG') : '0.00'}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono font-bold text-emerald-700">
                            {Number(ledgerData.summary.opening_balance) < 0 ? Math.abs(Number(ledgerData.summary.opening_balance)).toLocaleString('ar-EG') : '0.00'}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono font-black text-rose-700">
                            {Number(ledgerData.summary.opening_balance).toLocaleString('ar-EG')} ج.م
                          </td>
                        </tr>
                      )}

                      {(!ledgerData.transactions || ledgerData.transactions.length === 0) ? (
                        <tr>
                          <td colSpan="9" className="py-8 text-center text-slate-400">
                            لا توجد حركات مسجلة لهذا العميل خلال هذه الفترة.
                          </td>
                        </tr>
                      ) : (
                        ledgerData.transactions.map((tx, idx) => {
                          const isExpanded = expandedInvoiceId === tx.id;
                          return (
                            <React.Fragment key={tx.id || idx}>
                              <tr className={`hover:bg-slate-50/80 transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}`}>
                                <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                                <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                                  {tx.date ? new Date(tx.date).toLocaleDateString('ar-EG') : '-'}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  {tx.type === 'invoice' ? (
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                      فاتورة مبيعات
                                    </span>
                                  ) : tx.type === 'payment' ? (
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      سند تحصيل
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                      مرتجع مبيعات
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                                  {tx.ref}
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-slate-800 font-medium">
                                      {tx.notes || (tx.type === 'invoice' ? 'فاتورة بيع بضاعة' : 'سند قبض نقدية')}
                                    </span>
                                    {tx.items && tx.items.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setExpandedInvoiceId(isExpanded ? null : tx.id)}
                                        className="inline-flex items-center gap-0.5 text-[10px] text-blue-600 hover:text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 cursor-pointer font-bold"
                                        title="عرض تفاصيل أصناف هذه الفاتورة"
                                      >
                                        <span>الأصناف ({tx.items.length})</span>
                                        {isExpanded ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-center text-slate-600 whitespace-nowrap">
                                  {tx.user_name || 'الإدارة'}
                                </td>
                                <td className="py-2.5 px-3 text-left font-mono font-bold text-blue-700 whitespace-nowrap">
                                  {tx.debit > 0 ? `${Number(tx.debit).toLocaleString('ar-EG')} ج.م` : '-'}
                                </td>
                                <td className="py-2.5 px-3 text-left font-mono font-bold text-emerald-700 whitespace-nowrap">
                                  {tx.credit > 0 ? `${Number(tx.credit).toLocaleString('ar-EG')} ج.م` : '-'}
                                </td>
                                <td className="py-2.5 px-3 text-left font-mono font-black text-rose-700 whitespace-nowrap">
                                  {Number(tx.running_balance || 0).toLocaleString('ar-EG')} ج.م
                                </td>
                              </tr>

                              {/* Collapsible Invoice Items Breakdown */}
                              {isExpanded && tx.items && (
                                <tr className="bg-blue-50/40 border-b border-blue-100">
                                  <td colSpan="9" className="p-3">
                                    <div className="bg-white p-2.5 rounded-xl border border-blue-200 space-y-1.5">
                                      <div className="text-[11px] font-bold text-blue-900 flex items-center justify-between">
                                        <span>تفاصيل أصناف الفاتورة ({tx.ref}):</span>
                                        <span>إجمالي الأصناف: {tx.items.length}</span>
                                      </div>
                                      <table className="w-full text-right border-collapse text-[11px]">
                                        <thead>
                                          <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-semibold">
                                            <th className="py-1 px-2">الصنف</th>
                                            <th className="py-1 px-2 text-center">الكمية</th>
                                            <th className="py-1 px-2 text-left">سعر الوحدة</th>
                                            <th className="py-1 px-2 text-left">الإجمالي</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {tx.items.map((it, itIdx) => (
                                            <tr key={itIdx}>
                                              <td className="py-1 px-2 font-medium text-slate-800">{it.product_name || `صنف #${it.product_id}`}</td>
                                              <td className="py-1 px-2 text-center font-mono font-bold">{it.quantity}</td>
                                              <td className="py-1 px-2 text-left font-mono">{Number(it.unit_price).toLocaleString('ar-EG')} ج.م</td>
                                              <td className="py-1 px-2 text-left font-mono font-bold text-slate-900">{Number(it.total_price || (it.quantity * it.unit_price)).toLocaleString('ar-EG')} ج.م</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}

                      {/* Totals Summary Row */}
                      <tr className="bg-slate-100 font-black border-t-2 border-slate-300 text-xs">
                        <td colSpan="6" className="py-3 px-3 text-left">
                          الإجمالي العام للحركات والرصيد الختامي المستحق:
                        </td>
                        <td className="py-3 px-3 text-left font-mono text-blue-800 whitespace-nowrap">
                          {Number(ledgerData.summary?.total_debit || 0).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-3 px-3 text-left font-mono text-emerald-800 whitespace-nowrap">
                          {Number(ledgerData.summary?.total_credit || 0).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-3 px-3 text-left font-mono text-rose-700 whitespace-nowrap text-sm">
                          {Number(ledgerData.summary?.closing_balance !== undefined ? ledgerData.summary.closing_balance : ledgerData.customer?.balance || 0).toLocaleString('ar-EG')} ج.م
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Bottom Print & Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <div className="text-[11px] text-slate-400">
                  يمكنك حفظ الكشف كملف PDF باختيار "حفظ بتنسيق PDF" من شاشة الطباعة مباشرة.
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportStatementCsv}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>تصدير Excel (CSV)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintStatement}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة كشف الحساب / حفظ PDF</span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: PAYMENT COLLECTION (سند تحصيل وقبض نقدية من العميل)         */}
      {/* =================================================================== */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title={`سند تحصيل نقدية من: ${paymentCustomer?.business_name || paymentCustomer?.name || ''}`}
        maxWidth="max-w-md"
      >
        {paymentCustomer && (
          <form onSubmit={handleSubmitCustomerPayment} className="space-y-4">
            <div className="bg-amber-50 p-3.5 rounded-2xl border border-amber-200 text-xs flex items-center justify-between">
              <div>
                <span className="text-amber-800 font-bold block">المديونية الآجلة الحالية:</span>
                <span className="text-[11px] text-amber-600">مطلوب تحصيلها من العميل</span>
              </div>
              <span className="text-lg font-black text-rose-600">
                {Number(paymentCustomer.balance).toLocaleString('ar-EG')} ج.م
              </span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">المبلغ المحصل *</label>
              <div className="relative">
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 font-mono"
                  placeholder="0.00"
                />
                <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">ج.م</span>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">طريقة التحصيل *</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
              >
                <option value="cash">💵 نقداً (كاش)</option>
                <option value="wallet">📱 محفظة إلكترونية / انستاباي</option>
                <option value="cheque">📝 شيك بنكي</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">ملاحظات التحصيل / رقم الإيصال</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                placeholder="مثال: تحصيل دفعة أسبوعية نقداً"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="px-3.5 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={paying}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{paying ? 'جاري التحصيل...' : 'تسجيل سند التحصيل وتخفيض المديونية'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 4: MANAGE LOCATION BASKETS (إدارة وتعديل وحذف سلات المواقع)     */}
      {/* =================================================================== */}
      <Modal
        isOpen={isBasketManagerModalOpen}
        onClose={() => {
          setIsBasketManagerModalOpen(false);
          setEditingBasketName(null);
        }}
        title="إدارة وتعديل سلات وفئات المواقع الجغرافية"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-900 leading-relaxed">
            💡 يمكنك إنشاء سلات بأسماء المناطق الجغرافية (مثل: "مدينة نصر"، "الهرم وفيصل"، "الدلتا"، "التجمع والخامس")، وتعديل أسمائها أو حذفها في أي وقت.
          </div>

          {/* Add New Basket */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateBasket();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={newBasketInput}
              onChange={(e) => setNewBasketInput(e.target.value)}
              placeholder="اسم سلة الموقع الجديدة..."
              className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-blue-500"
            />
            <button
              type="submit"
              disabled={!newBasketInput.trim() || basketActionLoading}
              className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs cursor-pointer flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة</span>
            </button>
          </form>

          {/* List Baskets */}
          <div className="space-y-2 max-h-72 overflow-y-auto divide-y divide-slate-100">
            {locationBaskets.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs">
                لم يتم إنشاء أي سلات بعد. أنشئ سلتك الأولى الآن!
              </div>
            ) : (
              locationBaskets.map((b) => (
                <div key={b.name} className="pt-2 flex items-center justify-between gap-2">
                  {editingBasketName === b.name ? (
                    <div className="flex items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={renameBasketValue}
                        onChange={(e) => setRenameBasketValue(e.target.value)}
                        className="flex-1 p-1.5 bg-white border border-blue-400 rounded-lg text-xs font-bold text-slate-900"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameBasket(b.name, renameBasketValue)}
                        className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBasketName(null)}
                        className="px-2 py-1 bg-slate-100 text-slate-600 rounded-lg text-xs cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <Layers className="w-3.5 h-3.5 text-amber-600" />
                        <span className="text-xs font-bold text-slate-800">{b.name}</span>
                        <span className="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                          {basketCounts[b.name] || 0} عميل
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBasketName(b.name);
                            setRenameBasketValue(b.name);
                          }}
                          className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="تعديل اسم السلة"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBasket(b.name)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="حذف السلة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => {
                setIsBasketManagerModalOpen(false);
                setEditingBasketName(null);
              }}
              className="px-4 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold rounded-xl text-xs cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 5: QUICK ASSIGN CUSTOMER TO BASKET (تعيين سلة لعميل محدد)      */}
      {/* =================================================================== */}
      <Modal
        isOpen={!!quickBasketCustomer}
        onClose={() => setQuickBasketCustomer(null)}
        title={`تعيين سلة الموقع للعميل: ${quickBasketCustomer?.business_name || quickBasketCustomer?.name || ''}`}
        maxWidth="max-w-sm"
      >
        {quickBasketCustomer && (
          <div className="space-y-4">
            <div className="text-xs text-slate-600">
              اختر سلة وفئة الموقع الجغرافية التي ينتمي إليها هذا العميل:
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              <button
                type="button"
                onClick={() => handleQuickAssignCustomerBasket(quickBasketCustomer, '')}
                className={`w-full text-right p-2.5 rounded-xl text-xs font-bold border transition-colors flex items-center justify-between cursor-pointer ${
                  !quickBasketChoice
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                <span>بدون سلة (إلغاء التعيين)</span>
                {!quickBasketChoice && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </button>

              {locationBaskets.map((b) => {
                const isSelected = quickBasketChoice === b.name;
                return (
                  <button
                    key={b.name}
                    type="button"
                    onClick={() => handleQuickAssignCustomerBasket(quickBasketCustomer, b.name)}
                    className={`w-full text-right p-2.5 rounded-xl text-xs font-bold border transition-colors flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-amber-50/70 hover:bg-amber-100 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      <span>{b.name}</span>
                    </div>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-white" />}
                  </button>
                );
              })}
            </div>

            {/* Create new basket inline and assign */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="text-xs font-bold text-slate-700 block">أو إنشاء سلة جديدة وتعيينها له فوراً:</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customNewBasketName}
                  onChange={(e) => setCustomNewBasketName(e.target.value)}
                  placeholder="اسم سلة جديدة..."
                  className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
                <button
                  type="button"
                  disabled={!customNewBasketName.trim()}
                  onClick={async () => {
                    const nb = customNewBasketName.trim();
                    if (!nb) return;
                    await handleCreateBasket(nb);
                    await handleQuickAssignCustomerBasket(quickBasketCustomer, nb);
                    setCustomNewBasketName('');
                  }}
                  className="px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  تعيين
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setQuickBasketCustomer(null)}
                className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Customer Status Change with Reason Modal */}
      <StatusChangeModal
        isOpen={!!statusModalCustomer}
        onClose={() => setStatusModalCustomer(null)}
        entityType="customer"
        entityId={statusModalCustomer?.id}
        entityName={statusModalCustomer?.business_name || statusModalCustomer?.name || ''}
        currentStatus={statusModalCustomer?.status || 'active'}
        currentNote={statusModalCustomer?.status_note || ''}
        lastUpdatedAt={statusModalCustomer?.status_updated_at}
        onStatusUpdated={async () => {
          await loadCustomers();
        }}
      />

      {/* Manager Action Authorization Guard Modal */}
      <CustomerLocationsModal
        isOpen={locationsModalOpen}
        onClose={() => setLocationsModalOpen(false)}
        customer={selectedCustForLocations}
        onUpdated={loadCustomers}
      />
      <ManagerActionModal {...guardModal} onClose={closeGuardModal} />

    </div>
  );
}
