import QRCode from 'qrcode';
import { printDeviceSticker, buildFullStickerQrPayload } from '../../utils/stickerPrinter';
import { printInvoiceDocument } from '../../utils/invoicePrinter';
import React, { useState, useEffect, useRef } from 'react';
import { api, socket } from '../../services/api';
import SearchableSelect from '../../components/SearchableSelect';
import { 
  ReceiptText, Users, Plus, Minus, CheckCircle2, AlertCircle, 
  MapPin, ShoppingCart, DollarSign, ArrowLeft, Building2, Printer, 
  Share2, Send, Percent, Sparkles, Clock, Check, X, ShieldAlert, Wrench, Edit3,
  Navigation, ExternalLink, PenTool, RotateCcw, QrCode
} from 'lucide-react';

export default function RepInvoicing({ setActiveTab, preSelectedCustomer }) {
  const [trip, setTrip] = useState(null);
  const [assignedCustomers, setAssignedCustomers] = useState([]);
  const [custody, setCustody] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(preSelectedCustomer?.customer_id || '');
  const [customerLocations, setCustomerLocations] = useState([]);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [quantities, setQuantities] = useState({});
  const [selectedSerials, setSelectedSerials] = useState({}); // { [productId]: string[] }
  const [storeSettings, setStoreSettings] = useState(null);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedInvoice, setCompletedInvoice] = useState(null);
  const [saleType, setSaleType] = useState('retail'); // 'retail' | 'wholesale'

  const getItemEffectivePrice = (item) => {
    if (!item) return 0;
    if (saleType === 'wholesale') {
      const wp = item.wholesale_price !== null && item.wholesale_price !== undefined ? Number(item.wholesale_price) : 0;
      return wp > 0 ? wp : Number(item.unit_price || 0);
    }
    return Number(item.unit_price || 0);
  };

  // Maintenance & Device Specs for Service Orders
  const [deviceModel, setDeviceModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [technicianNotes, setTechnicianNotes] = useState('');
  const [serviceFee, setServiceFee] = useState(0);
  const [servicesList, setServicesList] = useState([]);
  const [selectedServices, setSelectedServices] = useState([]);

  // The first invoice line means the technician has actually started working on the device.
  const stageAdvancedRef = useRef(false);
  const hasInvoiceLines =
    Object.values(quantities).some((qty) => Number(qty) > 0) || selectedServices.length > 0;

  useEffect(() => {
    if (!hasInvoiceLines || stageAdvancedRef.current) return;
    if (!trip || trip.category !== 'maintenance') return;
    stageAdvancedRef.current = true;
    api.advanceWorkOrderStage(trip.id, 'in_progress').catch(() => {});
  }, [hasInvoiceLines, trip]);
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('maintenance'); // 'maintenance' | 'all'
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');

  // Admin Completion Approval States (for field maintenance / service completion)
  const [completionRequestId, setCompletionRequestId] = useState(null);
  const [completionStatus, setCompletionStatus] = useState('none'); // 'none' | 'pending' | 'rejected'
  const [completionSummary, setCompletionSummary] = useState(null);

  // Customer Delivery Signature Pad States (after Admin approval)
  const sigCanvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const [hasDrawnSignature, setHasDrawnSignature] = useState(false);
  const [savingSignature, setSavingSignature] = useState(false);
  const [signatureError, setSignatureError] = useState('');
  const [confirmingArrival, setConfirmingArrival] = useState(false);

  // Service Fee Change Request States
  const [feeRequestId, setFeeRequestId] = useState(null);
  const [feeStatus, setFeeStatus] = useState('none'); // 'none' | 'pending' | 'approved' | 'modified' | 'rejected'
  const [requestedFeeAmount, setRequestedFeeAmount] = useState('');
  const [feeReason, setFeeReason] = useState('');
  const [requestingFee, setRequestingFee] = useState(false);
  const [isFeeModalOpen, setIsFeeModalOpen] = useState(false);
  const [adminFeeNotes, setAdminFeeNotes] = useState('');

  // --------------------------------------------------------------------------
  // Discount Approval States & Real-time Sync
  // --------------------------------------------------------------------------
  const [requestedDiscount, setRequestedDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [discountRequestId, setDiscountRequestId] = useState(null);
  const [discountStatus, setDiscountStatus] = useState('none'); // 'none' | 'pending' | 'approved' | 'modified' | 'rejected'
  const [approvedDiscountAmount, setApprovedDiscountAmount] = useState(0);
  const [adminDiscountNotes, setAdminDiscountNotes] = useState('');
  const [requestingDiscount, setRequestingDiscount] = useState(false);

  const [completedQrUrl, setCompletedQrUrl] = useState('');

  const clearSignatureCanvas = () => {
    const canvas = sigCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawnSignature(false);
    setSignatureError('');
  };

  // Generate QR code automatically & reset/init signature canvas when form loads or invoice completes
  useEffect(() => {
    if (completedInvoice) {
      const qrText = buildFullStickerQrPayload({
        serialNumber: completedInvoice.serial_number,
        deviceModel: completedInvoice.device_model,
        customerName: completedInvoice.business_name || completedInvoice.customer_name,
        customerPhone: completedInvoice.customer_phone || activeCustomer?.phone,
        repName: completedInvoice.rep_name,
        orderNumber: completedInvoice.trip_id,
        invoiceNumber: completedInvoice.invoice_number,
        services: completedInvoice.selected_services || [],
        items: completedInvoice.items || [],
        maintenanceNotes: completedInvoice.maintenance_notes || completedInvoice.technician_notes || '',
        serviceFee: Number(completedInvoice.service_fee || 0),
        totalAmount: Number(completedInvoice.total_amount || 0),
        date: new Date(completedInvoice.created_at || Date.now()).toLocaleDateString('ar-EG')
      });
      QRCode.toDataURL(qrText, {
        width: 260,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' }
      })
        .then(url => setCompletedQrUrl(url))
        .catch(err => console.error('Error generating completed invoice QR:', err));
    } else {
      setCompletedQrUrl('');
      setTimeout(() => clearSignatureCanvas(), 50);
    }
  }, [completedInvoice]);

  const getCanvasPoint = (e) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const handleSigStart = (e) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    isDrawingRef.current = true;
    setHasDrawnSignature(true);
    setSignatureError('');
  };

  const handleSigMove = (e) => {
    if (!isDrawingRef.current) return;
    if (e.cancelable) e.preventDefault();
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleSigEnd = () => {
    isDrawingRef.current = false;
  };

  const handleSaveSignatureAndPrint = async () => {
    if (!completedInvoice) return;
    setSignatureError('');

    let updatedInvoice = completedInvoice;
    if (!completedInvoice.customer_signature) {
      if (!hasDrawnSignature) {
        setSignatureError('يرجى توقيع العميل في خانة الاستلام أولاً قبل الطباعة');
        return;
      }
      const canvas = sigCanvasRef.current;
      if (!canvas) return;
      const dataUrl = canvas.toDataURL('image/png');
      setSavingSignature(true);
      try {
        const res = await api.saveInvoiceSignature(completedInvoice.id, dataUrl);
        if (res && res.success) {
          updatedInvoice = {
            ...completedInvoice,
            customer_signature: res.customer_signature || dataUrl
          };
          setCompletedInvoice(updatedInvoice);
        } else {
          setSignatureError(res?.message || 'تعذر حفظ توقيع العميل');
          setSavingSignature(false);
          return;
        }
      } catch (err) {
        setSignatureError(err.message || 'تعذر حفظ توقيع العميل');
        setSavingSignature(false);
        return;
      } finally {
        setSavingSignature(false);
      }
    }

    handlePrintPDF(updatedInvoice);
  };

  const handlePrintCompletedSticker = () => {
    if (!completedInvoice) return;
    printDeviceSticker({
      serialNumber: completedInvoice.serial_number,
      deviceModel: completedInvoice.device_model,
      customerName: completedInvoice.business_name || completedInvoice.customer_name,
      customerPhone: completedInvoice.customer_phone || activeCustomer?.phone,
      repName: completedInvoice.rep_name,
      orderNumber: completedInvoice.trip_id,
      invoiceNumber: completedInvoice.invoice_number,
      services: completedInvoice.selected_services || [],
      items: completedInvoice.items || [],
      maintenanceNotes: completedInvoice.maintenance_notes || completedInvoice.technician_notes || '',
      serviceFee: Number(completedInvoice.service_fee || 0),
      totalAmount: Number(completedInvoice.total_amount || 0),
      date: new Date(completedInvoice.created_at || Date.now()).toLocaleDateString('ar-EG'),
      qrDataUrl: completedQrUrl
    });
  };


  const loadData = async () => {
    try {
      const savedTripId = sessionStorage.getItem('rep_selected_trip_id');
      const [tripRes, storeRes, servicesRes, catalogRes] = await Promise.all([
        api.getMyActiveTrip(savedTripId ? Number(savedTripId) : null),
        api.getStoreSettings().catch(() => null),
        api.getServices().catch(() => null),
        api.getCatalogProducts().catch(() => null)
      ]);

      if (servicesRes && servicesRes.success && Array.isArray(servicesRes.services)) {
        setServicesList(servicesRes.services);
      }
      if (catalogRes && catalogRes.success && Array.isArray(catalogRes.products)) {
        setCatalogProducts(catalogRes.products.map(p => ({
          ...p,
          product_id: p.id,
          product_name: p.name,
          quantity_remaining: Number(p.stock_quantity || 0),
          is_extra_catalog: true
        })));
      }

      if (storeRes && storeRes.success) {
        setStoreSettings(storeRes.store || storeRes.settings);
      }

      if (tripRes.success && tripRes.trip) {
        setTrip(tripRes.trip);
        setServiceFee(Number(tripRes.trip.service_fee || 0));
        setDeviceModel(tripRes.trip.device_model || '');
        setSerialNumber(tripRes.trip.serial_number || '');
        setTechnicianNotes(tripRes.trip.technician_notes || '');
        if (tripRes.custody) setCustody(tripRes.custody);
        if (tripRes.assigned_customers) {
          setAssignedCustomers(tripRes.assigned_customers);
          if (!selectedCustomerId && tripRes.assigned_customers.length > 0) {
            const firstPending = tripRes.assigned_customers.find(c => c.delivery_status !== 'delivered');
            if (firstPending) {
              setSelectedCustomerId(firstPending.customer_id);
            }
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Fetch customer locations when selectedCustomerId changes
  useEffect(() => {
    if (!selectedCustomerId) {
      setCustomerLocations([]);
      setSelectedLocationId('');
      return;
    }

    api.getCustomerLocations(selectedCustomerId)
      .then(res => {
        if (res.success && Array.isArray(res.locations) && res.locations.length > 0) {
          setCustomerLocations(res.locations);
          const def = res.locations.find(l => l.is_default) || res.locations[0];
          setSelectedLocationId(def && def.id !== null && def.id !== undefined ? String(def.id) : '');
        } else {
          setCustomerLocations([]);
          setSelectedLocationId('');
        }
      })
      .catch(() => {
        setCustomerLocations([]);
        setSelectedLocationId('');
      });
  }, [selectedCustomerId]);

  // Listen to Admin Discount Decision & Fee Change Decision via WebSocket & Fallback Polling
  useEffect(() => {
    function onDiscountResponse(data) {
      if (discountRequestId && Number(data.id) === Number(discountRequestId)) {
        setDiscountStatus(data.status);
        setApprovedDiscountAmount(Number(data.approved_discount) || 0);
        setAdminDiscountNotes(data.admin_notes || '');
      }
    }

    function onFeeResponse(data) {
      if (feeRequestId && Number(data.id) === Number(feeRequestId)) {
        setFeeStatus(data.status);
        if (data.status === 'approved' || data.status === 'modified') {
          setServiceFee(Number(data.approved_fee) || 0);
        }
        setAdminFeeNotes(data.admin_notes || '');
      }
    }

    function onCompletionResponse(data) {
      if (completionRequestId && Number(data.request_id) === Number(completionRequestId)) {
        if (data.status === 'approved' && data.invoice) {
          setCompletionRequestId(null);
          setCompletionStatus('none');
          setCompletionSummary(null);
          setCompletedInvoice(data.invoice);
          setQuantities({});
          setSelectedSerials({});
          setSelectedServices([]);
          setNotes('');
          setRequestedDiscount('');
          setDiscountReason('');
          setDiscountRequestId(null);
          setDiscountStatus('none');
          setApprovedDiscountAmount(0);
          setFeeRequestId(null);
          setFeeStatus('none');
          setError('');
        } else if (data.status === 'rejected') {
          setCompletionRequestId(null);
          setCompletionStatus('rejected');
          setError(`رفض المدير تأكيد العملية${data.admin_notes ? `: ${data.admin_notes}` : ' — يرجى مراجعة البيانات والمحاولة مجدداً'}`);
        }
      }
    }

    socket.on('discount-response', onDiscountResponse);
    socket.on('fee-change-response', onFeeResponse);
    socket.on('rep-invoice-completion-responded', onCompletionResponse);

    let pollInterval = null;
    if (
      (discountRequestId && discountStatus === 'pending') ||
      (feeRequestId && feeStatus === 'pending') ||
      (completionRequestId && completionStatus === 'pending')
    ) {
      pollInterval = setInterval(async () => {
        try {
          if (discountRequestId && discountStatus === 'pending') {
            const res = await api.getDiscountStatus(discountRequestId);
            if (res.success && res.request && res.request.status !== 'pending') {
              setDiscountStatus(res.request.status);
              setApprovedDiscountAmount(Number(res.request.approved_discount) || 0);
              setAdminDiscountNotes(res.request.admin_notes || '');
            }
          }
          if (feeRequestId && feeStatus === 'pending') {
            const res = await api.getDiscountStatus(feeRequestId);
            if (res.success && res.request && res.request.status !== 'pending') {
              setFeeStatus(res.request.status);
              if (res.request.status === 'approved' || res.request.status === 'modified') {
                setServiceFee(Number(res.request.approved_value) || 0);
              }
              setAdminFeeNotes(res.request.admin_notes || '');
            }
          }
          if (completionRequestId && completionStatus === 'pending') {
            const res = await api.getActionRequestStatus(completionRequestId);
            if (res.success && res.request && res.request.status !== 'pending') {
              if (res.request.status === 'approved' || res.request.status === 'modified') {
                let committedInv = null;
                try {
                  const mod = typeof res.request.modifications === 'string'
                    ? JSON.parse(res.request.modifications)
                    : res.request.modifications;
                  committedInv = mod?.invoice || null;
                } catch (e) {}
                if (committedInv) {
                  setCompletionRequestId(null);
                  setCompletionStatus('none');
                  setCompletionSummary(null);
                  setCompletedInvoice(committedInv);
                  setQuantities({});
                  setSelectedSerials({});
                  setSelectedServices([]);
                  setNotes('');
                  setRequestedDiscount('');
                  setDiscountReason('');
                  setDiscountRequestId(null);
                  setDiscountStatus('none');
                  setApprovedDiscountAmount(0);
                  setFeeRequestId(null);
                  setFeeStatus('none');
                  setError('');
                }
              } else if (res.request.status === 'rejected') {
                setCompletionRequestId(null);
                setCompletionStatus('rejected');
                setError(`رفض المدير تأكيد العملية${res.request.admin_notes ? `: ${res.request.admin_notes}` : ''}`);
              }
            }
          }
        } catch (e) {}
      }, 2500);
    }

    return () => {
      socket.off('discount-response', onDiscountResponse);
      socket.off('fee-change-response', onFeeResponse);
      socket.off('rep-invoice-completion-responded', onCompletionResponse);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [discountRequestId, discountStatus, feeRequestId, feeStatus, completionRequestId, completionStatus]);

  const handleIncrement = (productId, maxAvailable) => {
    const current = quantities[productId] || 0;
    if (current < maxAvailable) {
      setQuantities({ ...quantities, [productId]: current + 1 });
    }
  };

  const handleDecrement = (productId) => {
    const current = quantities[productId] || 0;
    if (current > 0) {
      const nextQty = current - 1;
      setQuantities({ ...quantities, [productId]: nextQty });
      setSelectedSerials(prev => {
        const curList = prev[productId] || [];
        if (curList.length > nextQty) {
          return { ...prev, [productId]: curList.slice(0, nextQty) };
        }
        return prev;
      });
    }
  };

  const handleToggleRepSerial = (productId, sn) => {
    const requiredQty = quantities[productId] || 0;
    setSelectedSerials(prev => {
      const cur = prev[productId] || [];
      const exists = cur.includes(sn);
      if (exists) {
        return { ...prev, [productId]: cur.filter(s => s !== sn) };
      } else {
        if (cur.length >= requiredQty) {
          alert(`تم تحديد الحد الأقصى من السيريالات (${requiredQty}) لهذا الصنف. قم بزيادة الكمية إذا أردت اختيار المزيد.`);
          return prev;
        }
        return { ...prev, [productId]: [...cur, sn] };
      }
    });
  };

  const handleAutoSelectRepSerials = (item) => {
    const requiredQty = quantities[item.product_id] || 0;
    const available = item.available_serials || [];
    const chosen = available.slice(0, requiredQty);
    setSelectedSerials(prev => ({
      ...prev,
      [item.product_id]: chosen
    }));
  };

  const handleManualScanRepSerial = (item, inputVal) => {
    const clean = (inputVal || '').trim();
    if (!clean) return;
    const available = item.available_serials || [];
    if (!available.includes(clean)) {
      alert(`السيريال (${clean}) غير موجود في عهدتك الحالية لهذا الصنف`);
      return;
    }
    handleToggleRepSerial(item.product_id, clean);
  };

  const hasService = trip?.category === 'maintenance' || trip?.order_type === 'service' || trip?.order_type === 'both';
  const isServiceOnly = (trip?.order_type === 'service' || trip?.category === 'maintenance') && custody.length === 0;

  const filteredServices = servicesList.filter((s) => {
    const sType = s.service_type || 'general';
    if (serviceFilter === 'maintenance' && sType !== 'maintenance' && sType !== 'general') return false;
    if (serviceSearch.trim()) {
      const q = serviceSearch.trim().toLowerCase();
      return (
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.code && s.code.toLowerCase().includes(q)) ||
        (s.category && s.category.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleToggleService = (srv) => {
    if (!srv) return;
    const exists = selectedServices.some(item => Number(item.id) === Number(srv.id));
    const nextList = exists
      ? selectedServices.filter(item => Number(item.id) !== Number(srv.id))
      : [...selectedServices, srv];
    setSelectedServices(nextList);

    const nextFee = nextList.reduce((sum, item) => sum + Number(item.unit_price || 0), 0);
    setServiceFee(Math.round(nextFee * 100) / 100);

    // Sync service names neatly into technicianNotes without erasing custom diagnosis
    const serviceNamesText = nextList.map(item => item.name).join(' + ');
    setTechnicianNotes(prev => {
      const clean = (prev || '').trim();
      const stripped = clean.replace(/^خدمات الصيانة:\s*[^|\n]*(\s*\|\s*)?/, '').trim();
      if (!serviceNamesText) return stripped;
      return stripped ? `خدمات الصيانة: ${serviceNamesText} | ${stripped}` : `خدمات الصيانة: ${serviceNamesText}`;
    });
  };

  // Unified pool of selectable products: Custody items + Extra catalog products from Main Warehouse (locked Admin prices)
  const extraCatalogProducts = catalogProducts.filter(
    cp => !custody.some(c => Number(c.product_id) === Number(cp.product_id))
  );
  const allSelectableItems = [...custody, ...extraCatalogProducts];
  const filteredExtraProducts = extraCatalogProducts.filter(p => {
    if (!productSearch.trim()) return true;
    const q = productSearch.trim().toLowerCase();
    return (
      (p.product_name && p.product_name.toLowerCase().includes(q)) ||
      (p.code && p.code.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  });

  // Calculate gross total: spare parts / products + service fee (strictly Admin DB prices)
  const itemsSubtotal = allSelectableItems.reduce((sum, item) => {
    const qty = quantities[item.product_id] || 0;
    return sum + (qty * getItemEffectivePrice(item));
  }, 0);

  const currentServiceFee = hasService ? Number(serviceFee || 0) : 0;
  const subtotal = itemsSubtotal + currentServiceFee;

  const totalItemsCount = Object.values(quantities).reduce((sum, q) => sum + q, 0);

  // Effective discount based on admin decision
  const effectiveDiscount = (discountStatus === 'approved' || discountStatus === 'modified') 
    ? approvedDiscountAmount 
    : 0;

  const finalTotalAmount = Math.max(0, subtotal - effectiveDiscount);

  const activeCustomer = assignedCustomers.find(c => c.customer_id === Number(selectedCustomerId));
  const requiresArrivalFirst = Boolean(
    activeCustomer &&
    trip?.status === 'in_progress' &&
    !activeCustomer.arrived_at
  );

  const handleConfirmCustomerArrival = async () => {
    if (!trip?.id || !activeCustomer?.customer_id) return;
    setConfirmingArrival(true);
    setError('');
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
      const res = await api.arriveAtCustomer(trip.id, {
        customer_id: activeCustomer.customer_id,
        lat,
        lng
      });
      if (res.success) {
        await loadData();
      }
    } catch (err) {
      setError(err.message || 'تعذر تأكيد الوصول لمقر العميل');
    } finally {
      setConfirmingArrival(false);
    }
  };

  // Request Service Fee change approval from Admin
  const handleRequestFeeChange = async (e) => {
    e.preventDefault();
    const val = Number(requestedFeeAmount);
    if (isNaN(val) || val < 0) {
      setError('يرجى إدخال سعر صيانة صالح');
      return;
    }
    if (!trip?.id) return;

    setError('');
    setRequestingFee(true);
    try {
      const res = await api.requestFeeChange(trip.id, {
        requested_fee: val,
        reason: feeReason
      });
      if (res.success) {
        setFeeRequestId(res.request_id);
        setFeeStatus('pending');
        setIsFeeModalOpen(false);
      }
    } catch (err) {
      setError(err.message || 'فشل في إرسال طلب تعديل سعر الصيانة');
    } finally {
      setRequestingFee(false);
    }
  };

  // Request discount approval from Admin
  const handleRequestDiscount = async () => {
    const discVal = Number(requestedDiscount);
    if (!discVal || discVal <= 0) {
      setError('يرجى إدخال قيمة خصم صالحة أكبر من الصفر');
      return;
    }
    if (discVal > subtotal) {
      setError('لا يمكن أن تتجاوز قيمة الخصم إجمالي الفاتورة');
      return;
    }
    if (!selectedCustomerId) {
      setError('يرجى اختيار العميل أولاً');
      return;
    }

    setError('');
    setRequestingDiscount(true);
    try {
      const res = await api.requestDiscount({
        customer_id: Number(selectedCustomerId),
        subtotal,
        requested_discount: discVal,
        reason: discountReason
      });
      if (res.success) {
        setDiscountRequestId(res.request_id);
        setDiscountStatus('pending');
      }
    } catch (err) {
      setError(err.message || 'فشل في إرسال طلب الخصم');
    } finally {
      setRequestingDiscount(false);
    }
  };

  // Cancel discount request
  const handleCancelDiscount = async () => {
    if (discountRequestId && discountStatus === 'pending') {
      try {
        await api.cancelDiscountRequest(discountRequestId);
      } catch (e) {}
    }
    setDiscountRequestId(null);
    setDiscountStatus('none');
    setRequestedDiscount('');
    setDiscountReason('');
    setApprovedDiscountAmount(0);
    setAdminDiscountNotes('');
  };

  const handleSubmitInvoice = async (e) => {
    e.preventDefault();
    if (!selectedCustomerId) {
      setError('يرجى اختيار العميل المسند إليك');
      return;
    }

    if (requiresArrivalFirst) {
      setError('لا يمكن التعديل أو تسليم الفاتورة قبل الوصول إلى مقر العميل وتأكيد الوصول أولاً');
      return;
    }

    const itemsToSubmit = Object.keys(quantities)
      .filter(pId => quantities[pId] > 0)
      .map(pId => {
        const matchedItem = allSelectableItems.find(c => Number(c.product_id) === Number(pId));
        const isSerialized = matchedItem?.has_serial === 1;
        return {
          product_id: Number(pId),
          quantity: quantities[pId],
          serial_numbers: isSerialized ? (selectedSerials[pId] || []) : null
        };
      });

    // Check that serialized items have exact number of serials selected
    for (const it of itemsToSubmit) {
      const matchedItem = allSelectableItems.find(c => Number(c.product_id) === Number(it.product_id));
      if (matchedItem?.has_serial === 1) {
        const count = (it.serial_numbers || []).length;
        if (count !== it.quantity) {
          setError(`يرجى تحديد كافة السيريالات المطلوبة (${it.quantity}) المسلمة للعميل للصنف (${matchedItem.product_name}) - تم تحديد ${count} فقط`);
          return;
        }
      }
    }

    if (!hasService && itemsToSubmit.length === 0) {
      setError('يرجى تحديد كمية لمنتج واحد على الأقل تم تسليمه للعميل');
      return;
    }

    if (hasService && itemsToSubmit.length === 0 && currentServiceFee <= 0 && !trip?.pending_invoice_payload) {
      setError('يرجى تحديد قطع غيار / منتجات أو اختيار خدمة من جدول خدمات الصيانة');
      return;
    }

    if (hasService && !deviceModel.trim()) {
      setError('يرجى إدخال نوع ومواصفات الجهاز الذي تم فحصه / صيانته');
      return;
    }

    if (hasService && !hasDrawnSignature) {
      setSignatureError('لا يمكن إرسال إتمام أمر الشغل للمدير بدون توقيع العميل على الاستلام أولاً');
      setError('لا يمكن إرسال إتمام أمر الشغل للمدير بدون توقيع العميل على الاستلام أولاً');
      return;
    }

    // Check if rep entered discount but forgot to request approval
    if (Number(requestedDiscount) > 0 && discountStatus === 'none') {
      setError('لقد أدخلت قيمة خصم! يجب أولاً النقر على زر (طلب موافقة المدير على الخصم) واعتمادها قبل حفظ الفاتورة.');
      return;
    }

    if (discountStatus === 'pending') {
      setError('طلب الخصم قيد انتظار موافقة المدير حالياً، يرجى الانتظار لحين اتخاذ القرار أو إلغاء الخصم.');
      return;
    }

    if (feeStatus === 'pending') {
      setError('طلب تعديل سعر الصيانة قيد انتظار موافقة المدير حالياً، يرجى الانتظار لحين اتخاذ القرار.');
      return;
    }

    setError('');
    setSubmitting(true);

    let lat = null;
    let lng = null;

    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch (e) {}
    }

    try {
      const chosenLoc = customerLocations.find(l => String(l.id) === String(selectedLocationId));

      // For Maintenance / Service Work Orders: send confirmation + customer signature to Admin FIRST
      if (hasService) {
        const canvas = sigCanvasRef.current;
        const signatureDataUrl = canvas ? canvas.toDataURL('image/png') : '';
        if (!signatureDataUrl || !hasDrawnSignature) {
          setError('لا يمكن إرسال إتمام أمر الشغل للمدير بدون توقيع العميل على الاستلام');
          setSubmitting(false);
          return;
        }
        const res = await api.requestInvoiceCompletion({
          trip_id: trip?.id ? Number(trip.id) : null,
          customer_id: Number(selectedCustomerId),
          sale_type: saleType,
          items: itemsToSubmit,
          notes,
          lat,
          lng,
          discount_amount: effectiveDiscount,
          discount_request_id: discountRequestId,
          device_model: deviceModel.trim(),
          serial_number: serialNumber.trim(),
          technician_notes: technicianNotes.trim(),
          service_fee: currentServiceFee,
          selected_services: selectedServices.map(s => ({ id: s.id })),
          customer_signature: signatureDataUrl,
          customer_location_id: chosenLoc?.id ? Number(chosenLoc.id) : null,
          customer_location_name: chosenLoc?.name || 'المقر الرئيسي',
          customer_location_address: chosenLoc?.address || activeCustomer?.address || ''
        });

        if (res.success && res.pending_approval) {
          setCompletionRequestId(res.request_id);
          setCompletionStatus('pending');
          setCompletionSummary(res.summary || null);
        }
        return;
      }

      const res = await api.createInvoice({
        trip_id: trip?.id ? Number(trip.id) : null,
        customer_id: Number(selectedCustomerId),
        sale_type: saleType,
        items: itemsToSubmit,
        notes,
        lat,
        lng,
        discount_amount: effectiveDiscount,
        discount_request_id: discountRequestId,
        customer_location_id: chosenLoc?.id ? Number(chosenLoc.id) : null,
        customer_location_name: chosenLoc?.name || 'المقر الرئيسي',
        customer_location_address: chosenLoc?.address || activeCustomer?.address || ''
      });

      if (res.success) {
        setCompletedInvoice(res.invoice);
        setQuantities({});
        setSelectedSerials({});
        setSelectedServices([]);
        setNotes('');
        setRequestedDiscount('');
        setDiscountReason('');
        setDiscountRequestId(null);
        setDiscountStatus('none');
        setApprovedDiscountAmount(0);
        setFeeRequestId(null);
        setFeeStatus('none');
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ الفاتورة');
    } finally {
      setSubmitting(false);
    }
  };

  // Function to print / export invoice as PDF
  const handlePrintPDF = (inv) => {
    if (!inv) return;
    printInvoiceDocument({
      invoice: {
        invoice_number: inv.invoice_number,
        created_at: inv.created_at,
        customer_name: inv.business_name || inv.customer_name || 'عميل نقدي',
        customer_phone: inv.customer_phone || activeCustomer?.phone || '',
        rep_name: inv.rep_name,
        items: inv.items || [],
        service_fee: Number(inv.service_fee || 0),
        discount_amount: Number(inv.discount_amount || 0),
        subtotal: Number(inv.subtotal || inv.total_amount || 0),
        total_amount: Number(inv.total_amount || 0),
        paid_amount: Number(inv.paid_amount || inv.total_amount || 0),
        remaining_amount: Number(inv.remaining_amount || 0),
        payment_method: inv.payment_status === 'credit' ? 'آجل' : 'نقدي',
        device_model: inv.device_model || '',
        serial_number: inv.serial_number || '',
        maintenance_notes: inv.maintenance_notes || inv.technician_notes || '',
        customer_signature: inv.customer_signature || '',
        notes: inv.notes || inv.maintenance_notes
      }
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mb-3"></div>
        <div className="text-xs">جاري تحميل بيانات الفاتورة والعملاء المسندين...</div>
      </div>
    );
  }

  // View Invoice Receipt after creation
  if (completedInvoice) {
    return (
      <div className="max-w-md mx-auto space-y-4 pb-20 animate-fade-in">
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <div>
            <h2 className="text-lg font-black text-slate-900">تم تسجيل الفاتورة بنجاح!</h2>
            <p className="text-xs text-slate-500 mt-1">
              تم تحديث عهدة المندوب وإشعار إدارة النظام لحظياً
            </p>
          </div>

          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2 text-xs text-right">
            <div className="flex justify-between text-slate-500">
              <span>رقم الفاتورة:</span>
              <span className="font-mono font-bold text-slate-800">{completedInvoice.invoice_number}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>العميل:</span>
              <span className="font-bold text-slate-800">{completedInvoice.business_name} ({completedInvoice.customer_name})</span>
            </div>

            {completedInvoice.device_model && (
              <div className="flex justify-between text-indigo-900 bg-indigo-50/70 p-2 rounded-xl">
                <span>جهاز الصيانة:</span>
                <span className="font-bold">{completedInvoice.device_model} {completedInvoice.serial_number ? `(${completedInvoice.serial_number})` : ''}</span>
              </div>
            )}

            {completedInvoice.service_fee > 0 && (
              <div className="flex justify-between text-indigo-700 bg-indigo-50/70 p-2 rounded-xl">
                <span>مصنعية وخدمة الصيانة:</span>
                <span className="font-bold font-mono">{Number(completedInvoice.service_fee).toFixed(2)} ج.م</span>
              </div>
            )}

            {completedInvoice.discount_amount > 0 && (
              <>
                <div className="flex justify-between text-slate-500">
                  <span>الإجمالي قبل الخصم:</span>
                  <span className="font-bold font-mono text-slate-700">{Number(completedInvoice.subtotal).toFixed(2)} ج.م</span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>الخصم المعتمد من الإدارة:</span>
                  <span className="font-bold font-mono">- {Number(completedInvoice.discount_amount).toFixed(2)} ج.م</span>
                </div>
              </>
            )}
            <div className="flex justify-between text-slate-900 font-bold pt-2 border-t border-slate-200 text-sm">
              <span>المبلغ المطلوب تحصيله:</span>
              <span className="text-emerald-600 font-black font-mono">{Number(completedInvoice.total_amount).toFixed(2)} ج.م</span>
            </div>
          </div>

          
          {/* QR Code Sticker Card (Self-contained full data inside QR; prints QR only) */}
          <div className="bg-gradient-to-br from-emerald-50 via-teal-50 to-blue-50 border-2 border-dashed border-emerald-300 rounded-2xl p-4 text-center space-y-3">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-950">
              <QrCode className="w-4 h-4 text-emerald-600" />
              <span>ملصق الـ QR الذكي (يحمل كافة البيانات بداخله)</span>
            </div>

            <div className="bg-white border-2 border-slate-800 rounded-xl p-3 shadow-md max-w-[180px] mx-auto flex flex-col items-center justify-center">
              {completedQrUrl ? (
                <img src={completedQrUrl} alt="QR Code" className="w-32 h-32 object-contain" />
              ) : (
                <div className="w-32 h-32 bg-slate-100 flex items-center justify-center text-xs">QR</div>
              )}
            </div>

            <div className="text-[10px] text-emerald-800 font-semibold">
              يحمل رمز الـ QR كافة بيانات الأمر والعميل والجهاز والخدمات، وتُخرج الطباعة الـ QR فقط دون أي نصوص.
            </div>

            <button
              type="button"
              onClick={handlePrintCompletedSticker}
              className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-95 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة ملصق الـ QR فقط 🏷️</span>
            </button>
          </div>


          {/* Action Buttons */}
          {/* 🚗 زر مسار العودة للمقر الرئيسي */}
          {storeSettings?.lat && storeSettings?.lng ? (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${storeSettings.lat},${storeSettings.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3.5 bg-gradient-to-r from-blue-700 via-indigo-700 to-indigo-800 hover:from-blue-800 hover:to-indigo-900 active:scale-95 text-white font-black rounded-2xl text-xs shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer border border-blue-400/30"
            >
              <Navigation className="w-4 h-4 text-sky-300 animate-pulse" />
              <span>🚗 بدء مسار العودة للمقر الرئيسي (Google Maps)</span>
              <ExternalLink className="w-3.5 h-3.5 text-sky-200" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => alert('إحداثيات المقر الرئيسي غير محددة بعد في إعدادات النظام')}
              className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Navigation className="w-4 h-4 text-slate-400" />
              <span>🚗 مسار العودة للمقر (يرجى تحديد موقع الشركة من الإدارة)</span>
            </button>
          )}

          {/* Customer Delivery Signature Pad (توقيع العميل على الاستلام قبل الطباعة) */}
          <div className="bg-slate-50 border-2 border-indigo-200 rounded-2xl p-4 text-right space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-black text-indigo-950">
                <PenTool className="w-4 h-4 text-indigo-600" />
                <span>توقيع العميل على الاستلام والموافقة:</span>
              </div>
              {completedInvoice.customer_signature ? (
                <button
                  type="button"
                  onClick={() => {
                    setCompletedInvoice({ ...completedInvoice, customer_signature: '' });
                    setTimeout(() => clearSignatureCanvas(), 30);
                  }}
                  className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>إعادة التوقيع</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={clearSignatureCanvas}
                  className="text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>مسح</span>
                </button>
              )}
            </div>

            {completedInvoice.customer_signature ? (
              <div className="bg-white border border-emerald-300 rounded-xl p-2 text-center space-y-1">
                <img
                  src={completedInvoice.customer_signature}
                  alt="توقيع العميل"
                  className="max-h-28 mx-auto object-contain"
                />
                <div className="text-[11px] font-bold text-emerald-700">
                  ✓ تم اعتماد وحفظ توقيع العميل على الفاتورة
                </div>
              </div>
            ) : (
              <>
                <div className="bg-white border border-dashed border-slate-300 rounded-xl overflow-hidden">
                  <canvas
                    ref={sigCanvasRef}
                    width={360}
                    height={140}
                    style={{ touchAction: 'none' }}
                    onMouseDown={handleSigStart}
                    onMouseMove={handleSigMove}
                    onMouseUp={handleSigEnd}
                    onMouseLeave={handleSigEnd}
                    onTouchStart={handleSigStart}
                    onTouchMove={handleSigMove}
                    onTouchEnd={handleSigEnd}
                    className="w-full h-32 cursor-crosshair block"
                  />
                </div>
                <div className="text-[10px] text-slate-500 text-center">
                  يمرر العميل إصبعه أو الماوس داخل المربع لتوقيع استلام الجهاز / البضاعة
                </div>
              </>
            )}

            {signatureError && (
              <div className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5">
                {signatureError}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={savingSignature}
            onClick={handleSaveSignatureAndPrint}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl text-xs shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>
              {savingSignature
                ? 'جاري حفظ التوقيع...'
                : completedInvoice.customer_signature
                ? 'طباعة أو تحميل الفاتورة الموقعة (PDF)'
                : 'حفظ توقيع العميل وطباعة الفاتورة (PDF)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCompletedInvoice(null);
              loadData();
            }}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إصدار فاتورة جديدة لعميل آخر</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rep-home')}
            className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs transition-all cursor-pointer mt-2"
          >
            الرجوع لشاشة المحطات والعهدة
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <ReceiptText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">تسليم أوردر وإصدار فاتورة بيع {trip?.id ? <span className="font-mono text-blue-600 text-xs">(#أمر-{trip.id})</span> : ''}</h2>
            <div className="text-[11px] text-slate-400">الأسعار مقفلة والخصومات تتطلب موافقة الإدارة</div>
          </div>
        </div>

        <button
          onClick={() => setActiveTab('rep-home')}
          className="p-2 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </div>

      {trip && trip.status !== 'in_progress' && (
        <div className="p-4 bg-orange-50 border border-orange-200 text-orange-900 rounded-2xl text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            {trip.status === 'paused'
              ? `⏸️ أمر الشغل #${trip.id} معلق مؤقتاً حالياً. يجب استئنافه من شاشة العهدة قبل إصدار الفاتورة.`
              : `⏳ أمر الشغل #${trip.id} ليس في حالة التنفيذ الجارية حالياً (${trip.status}).`}
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('rep-home')}
            className="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
          >
            العودة لشاشة العهدة والأوامر
          </button>
        </div>
      )}

      {requiresArrivalFirst && (
        <div className="p-4 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-2xl text-xs space-y-2.5 shadow-sm">
          <div className="font-black flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
            <span>لا يمكن التعديل أو تسليم الفاتورة إلا بعد الوصول إلى مقر العميل</span>
          </div>
          <p className="text-[11px] text-amber-800">
            اضغط على الزر أدناه لتأكيد وصولك الفعلي إلى موقع العميل ({activeCustomer?.business_name || activeCustomer?.customer_name}) قبل العمل على الفاتورة.
          </p>
          <button
            type="button"
            disabled={confirmingArrival}
            onClick={handleConfirmCustomerArrival}
            className="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-xs cursor-pointer disabled:opacity-50"
          >
            {confirmingArrival ? 'جاري تأكيد الموقع...' : '📍 تأكيد الوصول إلى مقر العميل الآن'}
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Waiting Card while Admin reviews Customer details + Device Specs + Maintenance Pricing */}
      {completionStatus === 'pending' && (
        <div className="bg-gradient-to-br from-indigo-900 via-slate-900 to-blue-950 text-white p-5 rounded-3xl border border-indigo-400/40 shadow-2xl space-y-3 animate-fade-in">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6 text-amber-300 animate-spin" />
            </div>
            <div>
              <h3 className="font-black text-sm text-white">بانتظار تأكيد وموافقة المدير العام...</h3>
              <p className="text-[11px] text-indigo-200 mt-0.5">
                تم إرسال بيانات العميل ورقم أمر الشغل ومواصفات الجهاز وأسعار الصيانة للمدير للمراجعة والاتصال بالعميل.
              </p>
            </div>
          </div>

          {completionSummary && (
            <div className="bg-white/10 rounded-2xl p-3 text-xs space-y-1.5 border border-white/10">
              <div className="flex justify-between">
                <span className="text-indigo-200">أمر الشغل / العميل:</span>
                <span className="font-bold">#أمر-{completionSummary.trip_id} • {completionSummary.business_name || completionSummary.customer_name}</span>
              </div>
              {completionSummary.device_model && (
                <div className="flex justify-between">
                  <span className="text-indigo-200">الجهاز:</span>
                  <span className="font-bold">{completionSummary.device_model} {completionSummary.serial_number ? `(${completionSummary.serial_number})` : ''}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-indigo-200">إجمالي الفاتورة المطلوب:</span>
                <span className="font-mono font-black text-emerald-300">{Number(completionSummary.total_amount || 0).toFixed(2)} ج.م</span>
              </div>
            </div>
          )}

          <div className="text-[11px] text-amber-200 text-center font-bold">
            ستفتح نافذة الفاتورة وتوقيع العميل تلقائياً فور موافقة المدير ⚡
          </div>

          <button
            type="button"
            onClick={() => {
              setCompletionStatus('none');
              setCompletionRequestId(null);
            }}
            className="w-full py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            إلغاء الانتظار وتعديل البيانات
          </button>
        </div>
      )}

      <form onSubmit={handleSubmitInvoice} className="space-y-4">
        {/* Sale Type Selector: Retail vs Wholesale */}
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span>نوع الفاتورة ونظام التسعير:</span>
            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
              saleType === 'wholesale' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
            }`}>
              {saleType === 'wholesale' ? 'أسعار الجملة 🏢' : 'أسعار القطاعي 🛒'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              type="button"
              onClick={() => setSaleType('retail')}
              className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                saleType === 'retail'
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>🛒 بيع قطاعي</span>
            </button>

            <button
              type="button"
              onClick={() => setSaleType('wholesale')}
              className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                saleType === 'wholesale'
                  ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>🏢 بيع جملة</span>
            </button>
          </div>
        </div>

        {/* Step 1: Assigned Customer Info (READ ONLY) */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2">
          <label className="block text-xs font-bold text-slate-700">1. العميل المسند إليك لهذه الرحلة</label>
          
          {assignedCustomers.length > 1 ? (
            <SearchableSelect
              options={assignedCustomers.map(c => ({
                value: c.customer_id,
                label: `${c.business_name} (${c.customer_name})`,
                sublabel: c.address || '',
                badge: c.delivery_status === 'delivered' ? '✓ تم تسليمه' : null,
                disabled: c.delivery_status === 'delivered'
              }))}
              value={selectedCustomerId}
              onChange={(val) => {
                setSelectedCustomerId(val ? String(val) : '');
                handleCancelDiscount();
              }}
              placeholder="-- اختر العميل من القائمة --"
              searchPlaceholder="ابحث في العملاء المسندين..."
              clearable={false}
            />
          ) : null}

          {/* Customer Branch / Location Selector */}
          {customerLocations.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="flex items-center gap-1 text-slate-600">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                  <span>تحديد موقع / فرع العميل المسلم له:</span>
                </span>
                {customerLocations.length > 1 && (
                  <span className="text-[10px] text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full font-bold">
                    {customerLocations.length} فروع
                  </span>
                )}
              </div>
              <SearchableSelect
                options={customerLocations.map(l => ({
                  value: l.id !== undefined && l.id !== null ? String(l.id) : '',
                  label: l.name || 'المقر الرئيسي',
                  sublabel: l.address || '',
                  badge: l.is_default ? 'الموقع الافتراضي' : null,
                  icon: <MapPin className="w-3.5 h-3.5 text-blue-500" />
                }))}
                value={selectedLocationId}
                onChange={(val) => setSelectedLocationId(val ? String(val) : '')}
                placeholder="-- اختر فرع أو موقع العميل --"
                searchPlaceholder="ابحث في فروع العميل..."
                clearable={false}
              />
            </div>
          )}

          {activeCustomer ? (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-1">
              <div className="font-bold text-sm text-slate-900">🏪 {activeCustomer.business_name}</div>
              <div className="text-slate-600">المسؤول: <b>{activeCustomer.customer_name}</b> • هاتف: {activeCustomer.phone || 'غير مسجل'}</div>
              <div className="text-slate-400 flex items-center gap-1 text-[11px]">
                <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                <span>العنوان: {activeCustomer.address || 'موقع مسجل بالخريطة'}</span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-amber-600 bg-amber-50 p-2.5 rounded-xl">
              ⚠️ لا يوجد عملاء معينين لهذه الرحلة من قبل الإدارة.
            </div>
          )}
        </div>

        {/* Step 1.5: Maintenance Device Specs & Tech Report (Shown ONLY if order_type === 'service' or 'both') */}
        {hasService && (
          <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white p-4 sm:p-5 rounded-3xl border border-indigo-500/30 shadow-xl space-y-3.5 animate-fade-in">
            <div className="flex items-center justify-between border-b border-indigo-800/80 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/30 text-indigo-300 flex items-center justify-center border border-indigo-400/30">
                  <Wrench className="w-4 h-4 text-indigo-200" />
                </div>
                <div>
                  <h3 className="font-bold text-xs sm:text-sm">بيانات جهاز الصيانة وأمر الشغل</h3>
                  <div className="text-[10px] text-indigo-200">يمكنك مراجعة وتعديل بيانات الجهاز والملاحظات الفنية</div>
                </div>
              </div>
              <span className="text-[10px] bg-indigo-400/20 text-indigo-200 border border-indigo-400/30 px-2 py-0.5 rounded-full font-bold">
                {trip?.order_type === 'both' ? 'بضاعة وصيانة' : 'صيانة فقط'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-bold text-indigo-200 block mb-1">موديل ونوع الجهاز *</label>
                <input
                  type="text"
                  value={deviceModel}
                  onChange={(e) => setDeviceModel(e.target.value)}
                  placeholder="مثال: شاشة سامسونج 55 / ثلاجة إل جي..."
                  className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-xl text-xs font-bold text-white placeholder:text-white/40 focus:bg-white/15"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-indigo-200 block mb-1">الرقم التسلسلي (السيريال نامبر S/N)</label>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="مثال: SN-12345678"
                  className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-xl text-xs font-mono font-bold text-amber-300 placeholder:text-white/40 focus:bg-white/15"
                />
              </div>
            </div>

            {trip?.maintenance_notes && (
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10 text-xs">
                <span className="font-bold text-amber-300 text-[11px] block">شكوى / عطل العميل:</span>
                <span className="text-slate-200 text-xs mt-0.5 block">{trip.maintenance_notes}</span>
              </div>
            )}

            <div>
              <label className="text-[10px] font-bold text-indigo-200 block mb-1">تقرير الفني وملاحظات الإصلاح (ستظهر بالفاتورة)</label>
              <textarea
                rows="2"
                value={technicianNotes}
                onChange={(e) => setTechnicianNotes(e.target.value)}
                placeholder="اكتب تقرير الصيانة، الأعطال التي تم إصلاحها، والقطع المستبدلة..."
                className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-xl text-xs text-white placeholder:text-white/40 focus:bg-white/15"
              ></textarea>
            </div>

            {/* Maintenance Services Table Picker (جدول خدمات الصيانة لتحديد التسعير من قاعدة البيانات) */}
            <div className="bg-black/30 rounded-2xl p-3.5 border border-white/15 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-white flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-emerald-400" />
                    <span>اختيار خدمات وتسعير الصيانة (جدول الخدمات)</span>
                  </div>
                  <div className="text-[10px] text-indigo-200">اختر خدمة صيانة أو أكثر لحساب التسعير تلقائياً</div>
                </div>
                <div className="flex gap-1 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setServiceFilter('maintenance')}
                    className={`px-2 py-1 rounded-lg border cursor-pointer transition ${
                      serviceFilter === 'maintenance'
                        ? 'bg-emerald-500 border-emerald-400 text-white'
                        : 'bg-white/10 border-white/15 text-indigo-100'
                    }`}
                  >
                    صيانة فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => setServiceFilter('all')}
                    className={`px-2 py-1 rounded-lg border cursor-pointer transition ${
                      serviceFilter === 'all'
                        ? 'bg-emerald-500 border-emerald-400 text-white'
                        : 'bg-white/10 border-white/15 text-indigo-100'
                    }`}
                  >
                    كل الخدمات ({servicesList.length})
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                placeholder="ابحث في جدول خدمات الصيانة..."
                className="w-full px-3 py-1.5 bg-white/10 border border-white/20 rounded-xl text-xs text-white placeholder:text-white/40"
              />

              {filteredServices.length > 0 ? (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-white/15 divide-y divide-white/10 bg-slate-950/50">
                  {filteredServices.map(srv => {
                    const isPicked = selectedServices.some(item => Number(item.id) === Number(srv.id));
                    return (
                      <div
                        key={srv.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition ${
                          isPicked ? 'bg-emerald-500/20' : 'hover:bg-white/5'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-white truncate">{srv.name}</div>
                          {srv.code && <div className="text-[9px] text-indigo-300 font-mono">{srv.code}</div>}
                        </div>
                        <div className="font-mono font-black text-emerald-300 shrink-0">
                          {Number(srv.unit_price || 0).toLocaleString()} ج.م
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleService(srv)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition shrink-0 ${
                            isPicked
                              ? 'bg-emerald-500 text-white'
                              : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                        >
                          {isPicked ? '✓ محددة' : '+ اختيار'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-2.5 text-center text-[11px] text-indigo-200 bg-white/5 rounded-xl">
                  لا توجد خدمات مطابقة في هذا التصنيف حالياً
                </div>
              )}

              {selectedServices.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedServices.map(s => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/25 border border-emerald-400/40 rounded-lg text-[10px] font-bold text-emerald-100"
                    >
                      <span>{s.name} ({Number(s.unit_price || 0)} ج.م)</span>
                      <button
                        type="button"
                        onClick={() => handleToggleService(s)}
                        className="text-rose-300 hover:text-white cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Service Fee Box inside Maintenance Card (Locked to Admin-configured prices) */}
            <div className="bg-black/35 rounded-2xl p-3.5 border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-300">سعر ومصنعية خدمة الصيانة:</div>
                  <div className="text-xl font-black font-mono text-emerald-400 mt-0.5">
                    {currentServiceFee.toFixed(2)} ج.م
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 rounded-xl text-[10px] font-bold">
                  🔒 أسعار معتمدة من الإدارة
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Select Items from Custody */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-700">
              {trip?.order_type === 'both' 
                ? '2. حدد قطع الغيار والأصناف المسلمة (من عهدتك)' 
                : (trip?.order_type === 'service' 
                    ? '2. قطع الغيار المستهلكة في الصيانة (اختياري إذا تم استخدام قطع)' 
                    : '2. حدد الكميات المباعة (من عهدتك المسلمة)')}
            </label>
            <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-bold">الأسعار مقفلة</span>
          </div>

          {custody.length === 0 ? (
            <div className="text-center py-3 text-slate-400 text-xs bg-slate-50 rounded-xl border border-dashed border-slate-200">
              {trip?.order_type === 'service' || trip?.category === 'maintenance'
                ? 'لا توجد قطع عهدة مسبقة — يمكنك إضافة منتجات أو قطع غيار لأمر الشغل أدناه بأسعار الإدارة.'
                : '⚠️ لا توجد عهدة مسجلة لك — يمكنك إضافة منتجات من المخزن أدناه.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {custody.map(item => {
                const qty = quantities[item.product_id] || 0;
                const canAdd = qty < item.quantity_remaining;
                const isSerialized = item.has_serial === 1;
                const itemSelectedSerials = selectedSerials[item.product_id] || [];
                const serialsComplete = itemSelectedSerials.length === qty;

                return (
                  <div 
                    key={item.product_id}
                    className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                          <span>{item.product_name}</span>
                          {isSerialized && (
                            <span className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded-md font-mono border border-amber-200 font-bold">
                              🔢 مسلسل
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          السعر: <b>{getItemEffectivePrice(item).toFixed(2)} ج.م</b>
                          {saleType === 'wholesale' && <span className="text-[10px] text-blue-600 font-bold mr-1">(جملة)</span>}
                          • المتبقي بالعهدة: <b>{item.quantity_remaining}</b>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 bg-white px-2 py-1 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => handleDecrement(item.product_id)}
                          disabled={qty <= 0}
                          className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 flex items-center justify-center font-bold text-slate-700 transition-colors cursor-pointer"
                        >
                          <Minus className="w-4 h-4" />
                        </button>

                        <span className="w-8 text-center font-bold text-sm text-slate-900">
                          {qty}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleIncrement(item.product_id, item.quantity_remaining)}
                          disabled={!canAdd}
                          className="w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 flex items-center justify-center font-bold text-white transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Serial Numbers Selection when qty > 0 */}
                    {isSerialized && qty > 0 && (
                      <div className="pt-2 border-t border-slate-200 bg-amber-50/50 rounded-xl p-2.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-1.5 font-bold text-slate-700">
                            <span>السيريالات المسلمة للعميل:</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                              serialsComplete
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}>
                              محدد {itemSelectedSerials.length} من {qty}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAutoSelectRepSerials(item)}
                            className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold text-[10px] cursor-pointer"
                          >
                            تحديد أول {qty} تلقائياً
                          </button>
                        </div>

                        {/* Barcode input for scanning device serial */}
                        <input
                          type="text"
                          placeholder="امسح الباركود أو اكتب السيريال ثم اضغط Enter..."
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleManualScanRepSerial(item, e.target.value);
                              e.target.value = '';
                            }
                          }}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                        />

                        {/* Available serials in rep custody */}
                        {(!item.available_serials || item.available_serials.length === 0) ? (
                          <div className="text-[11px] text-rose-600 font-semibold py-1">
                            ⚠️ لا توجد سيريالات متاحة في عهدتك لهذا الصنف!
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1 bg-white rounded-lg border border-slate-200">
                            {item.available_serials.map(sn => {
                              const isPicked = itemSelectedSerials.includes(sn);
                              return (
                                <button
                                  key={sn}
                                  type="button"
                                  onClick={() => handleToggleRepSerial(item.product_id, sn)}
                                  className={`px-2 py-1 rounded-md text-xs font-mono font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                    isPicked
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                                  }`}
                                >
                                  {isPicked && <Check className="w-3 h-3" />}
                                  <span>{sn}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Extra Products from Company Catalog (for Rep adding products directly to Work Order at locked Admin prices) */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <ShoppingCart className="w-3.5 h-3.5 text-indigo-600" />
                <span>إضافة منتجات / قطع غيار إضافية لأمر الشغل</span>
              </div>
              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                الأسعار محددة من الإدارة 🔒
              </span>
            </div>

            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="ابحث باسم الصنف أو الكود لإضافته لأمر الشغل..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500"
            />

            {filteredExtraProducts.length > 0 ? (
              <div className="max-h-60 overflow-y-auto space-y-2 pr-0.5">
                {filteredExtraProducts.map(item => {
                  const qty = quantities[item.product_id] || 0;
                  const canAdd = qty < item.quantity_remaining;
                  const isSerialized = item.has_serial === 1;
                  const itemSelectedSerials = selectedSerials[item.product_id] || [];
                  const serialsComplete = itemSelectedSerials.length === qty;

                  return (
                    <div
                      key={`cat-${item.product_id}`}
                      className={`p-2.5 rounded-xl border space-y-2 transition ${
                        qty > 0 ? 'bg-indigo-50/70 border-indigo-300' : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs text-slate-900 truncate flex items-center gap-1.5">
                            <span>{item.product_name}</span>
                            {isSerialized && (
                              <span className="text-[9px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded border border-amber-200 font-mono">
                                مسلسل
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            السعر المحدد: <b className="text-emerald-700">{getItemEffectivePrice(item).toFixed(2)} ج.م</b>
                            {' • '}المتاح بالمخزن: <b>{item.quantity_remaining}</b>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 bg-white px-1.5 py-1 rounded-xl border border-slate-200">
                          <button
                            type="button"
                            onClick={() => handleDecrement(item.product_id)}
                            disabled={qty <= 0}
                            className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 flex items-center justify-center font-bold text-slate-700 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-6 text-center font-bold text-xs text-slate-900">{qty}</span>
                          <button
                            type="button"
                            onClick={() => handleIncrement(item.product_id, item.quantity_remaining)}
                            disabled={!canAdd}
                            className="w-7 h-7 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 flex items-center justify-center font-bold text-white cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isSerialized && qty > 0 && (
                        <div className="pt-2 border-t border-indigo-200 bg-amber-50/60 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-700">
                              السيريالات المحددة: {itemSelectedSerials.length} من {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAutoSelectRepSerials(item)}
                              className="px-2 py-0.5 bg-blue-600 text-white rounded text-[10px] font-bold cursor-pointer"
                            >
                              تحديد أول {qty}
                            </button>
                          </div>
                          {(item.available_serials || []).length > 0 ? (
                            <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                              {item.available_serials.map(sn => {
                                const isPicked = itemSelectedSerials.includes(sn);
                                return (
                                  <button
                                    key={sn}
                                    type="button"
                                    onClick={() => handleToggleRepSerial(item.product_id, sn)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                                      isPicked
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-white text-slate-700 border border-slate-200'
                                    }`}
                                  >
                                    {sn}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-[10px] text-rose-600 font-bold">
                              ⚠️ لا توجد سيريالات متاحة بالمخزن لهذا الصنف!
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[11px] text-slate-400 text-center py-2">
                لا توجد منتجات إضافية مطابقة للبحث
              </div>
            )}
          </div>
        </div>

        {/* Step 3: Discount Approval Workflow (خصم بإذن الأدمن) */}
        {subtotal > 0 && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Percent className="w-4 h-4 text-amber-600" />
                <span>3. خصم خاص على الفاتورة (يتطلب إذن الإدارة)</span>
              </label>
              {discountStatus === 'approved' && (
                <span className="text-[11px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                  <Check className="w-3 h-3" /> تم القبول
                </span>
              )}
              {discountStatus === 'modified' && (
                <span className="text-[11px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> تم تعديل القيمة
                </span>
              )}
              {discountStatus === 'rejected' && (
                <span className="text-[11px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                  <X className="w-3 h-3" /> تم الرفض
                </span>
              )}
            </div>

            {/* If no request or rejected, allow entering discount and requesting approval */}
            {(discountStatus === 'none' || discountStatus === 'rejected') && (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">قيمة الخصم المطلوب (ج.م) *</label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max={subtotal}
                      value={requestedDiscount}
                      onChange={(e) => setRequestedDiscount(e.target.value)}
                      placeholder="مثال: 50"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">سبب الخصم (اختياري)</label>
                    <input
                      type="text"
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder="مثال: عميل مميز أو كمية كبيرة..."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                    />
                  </div>
                </div>

                {Number(requestedDiscount) > 0 && (
                  <button
                    type="button"
                    onClick={handleRequestDiscount}
                    disabled={requestingDiscount}
                    className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{requestingDiscount ? 'جاري إرسال الطلب...' : 'إرسال طلب موافقة المدير على الخصم ⚡'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Pending State Card */}
            {discountStatus === 'pending' && (
              <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl space-y-2 animate-pulse">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                    <Clock className="w-4 h-4 text-amber-600 animate-spin" />
                    <span>بانتظار موافقة المدير لحظياً على خصم ({requestedDiscount} ج.م)...</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelDiscount}
                    className="text-[11px] text-rose-600 hover:underline font-bold cursor-pointer"
                  >
                    إلغاء الطلب
                  </button>
                </div>
                <div className="text-[11px] text-amber-700">
                  تم إرسال إشعار فوري لشاشة المدير بالطلب، ستتحدث الشاشة تلقائياً فور اتخاذ قراره.
                </div>
              </div>
            )}

            {/* Approved State Card */}
            {discountStatus === 'approved' && (
              <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl space-y-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-emerald-800 font-black text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>تمت موافقة المدير على الخصم بالكامل ({approvedDiscountAmount} ج.م)!</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelDiscount}
                    className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    إلغاء وتعديل
                  </button>
                </div>
                <div className="text-[11px] text-emerald-700">
                  تم تطبيق الخصم وخصمه من إجمالي الفاتورة المطلوب تحصيله.
                </div>
              </div>
            )}

            {/* Modified State Card */}
            {discountStatus === 'modified' && (
              <div className="bg-blue-50 border border-blue-200 p-3.5 rounded-xl space-y-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-blue-900 font-black text-xs">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    <span>قام المدير بتعديل قيمة الخصم المسموح بها إلى ({approvedDiscountAmount} ج.م)!</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelDiscount}
                    className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
                {adminDiscountNotes && (
                  <div className="text-[11px] text-blue-700 font-semibold">
                    ملاحظة المدير: {adminDiscountNotes}
                  </div>
                )}
                <div className="text-[11px] text-blue-600">
                  تم اعتماد وتطبيق القيمة المعدلة على صافي الفاتورة.
                </div>
              </div>
            )}

            {/* Rejected State Card */}
            {discountStatus === 'rejected' && (
              <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl space-y-1">
                <div className="flex items-center gap-1.5 text-rose-800 font-bold text-xs">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  <span>رفضت الإدارة تطبيق الخصم {adminDiscountNotes ? `(${adminDiscountNotes})` : ''}</span>
                </div>
                <div className="text-[11px] text-rose-600">
                  يرجى تسليم الأوردر بالسعر الرسمي الأصلي، أو إدخال قيمة أخرى وإرسال طلب جديد.
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 4: Notes */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <label className="block text-xs font-bold text-slate-700 mb-1">4. ملاحظات على الاستلام (اختياري)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: تم الاستلام والدفع كاش..."
            className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
          />
        </div>

        {/* Step 5: Required Customer Delivery Signature BEFORE submitting to Admin */}
        {hasService && (
          <div className="bg-white p-4 rounded-2xl border-2 border-indigo-200 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-black text-indigo-950">
                <PenTool className="w-4 h-4 text-indigo-600" />
                <span>5. توقيع العميل على الاستلام (مطلوب قبل الإرسال للمدير) *</span>
              </div>
              <button
                type="button"
                onClick={clearSignatureCanvas}
                className="text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>مسح التوقيع</span>
              </button>
            </div>

            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl overflow-hidden">
              <canvas
                ref={sigCanvasRef}
                width={360}
                height={140}
                style={{ touchAction: 'none' }}
                onMouseDown={handleSigStart}
                onMouseMove={handleSigMove}
                onMouseUp={handleSigEnd}
                onMouseLeave={handleSigEnd}
                onTouchStart={handleSigStart}
                onTouchMove={handleSigMove}
                onTouchEnd={handleSigEnd}
                className="w-full h-32 cursor-crosshair block bg-white"
              />
            </div>

            <div className="flex items-center justify-between text-[10.5px]">
              <span className={hasDrawnSignature ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                {hasDrawnSignature ? '✓ تم التقاط توقيع العميل' : '⚠️ يرجى توقيع العميل داخل الخانة لتفعيل زر الإرسال للمدير'}
              </span>
              <span className="text-slate-400">باللمس أو الماوس</span>
            </div>

            {signatureError && (
              <div className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5">
                {signatureError}
              </div>
            )}
          </div>
        )}

        {/* Invoice Summary & Big Submit Button */}
        <div className="bg-slate-900 text-white p-5 rounded-3xl shadow-xl space-y-3">
          {hasService && (
            <div className="flex justify-between items-center text-xs text-indigo-300 border-b border-slate-800 pb-2">
              <span className="font-bold flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                <span>مصنعية وخدمة الصيانة:</span>
              </span>
              <span className="font-mono font-bold text-white text-sm">{currentServiceFee.toFixed(2)} ج.م</span>
            </div>
          )}

          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400">عدد قطع الغيار / المنتجات:</span>
            <b className="text-slate-200">{totalItemsCount} قطعة</b>
          </div>

          <div className="flex justify-between items-center text-xs text-slate-400">
            <span>إجمالي قطع الغيار:</span>
            <span className="font-mono text-slate-300 font-bold">{itemsSubtotal.toFixed(2)} ج.م</span>
          </div>

          <div className="flex justify-between items-center text-xs text-slate-300 pt-1 border-t border-slate-800">
            <span>الإجمالي الكلي قبل الخصم:</span>
            <span className="font-mono text-slate-200 font-bold">{subtotal.toFixed(2)} ج.م</span>
          </div>

          {effectiveDiscount > 0 && (
            <div className="flex justify-between items-center text-xs text-rose-400 pt-1">
              <span>الخصم المعتمد من الإدارة:</span>
              <span className="font-mono font-bold">- {effectiveDiscount.toFixed(2)} ج.م</span>
            </div>
          )}

          <div className="flex justify-between items-center text-sm pt-2 border-t border-slate-800">
            <span className="font-semibold text-slate-300">الصافي النهائي المطلوب تحصيله:</span>
            <span className="text-2xl font-black text-emerald-400 font-mono">{finalTotalAmount.toFixed(2)} ج.م</span>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              requiresArrivalFirst ||
              completionStatus === 'pending' ||
              (!hasService && totalItemsCount === 0) ||
              (hasService && totalItemsCount === 0 && currentServiceFee === 0 && !trip?.pending_invoice_payload) ||
              (hasService && !hasDrawnSignature) ||
              !selectedCustomerId ||
              discountStatus === 'pending'
            }
            className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-2xl text-sm shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>
              {submitting
                ? 'جاري الإرسال...'
                : completionStatus === 'pending'
                ? 'بانتظار موافقة وتأكيد المدير...'
                : discountStatus === 'pending'
                ? 'بانتظار رد المدير على الخصم...'
                : hasService && !hasDrawnSignature
                ? 'وقّع العميل أولاً لإرسال الإتمام للمدير'
                : hasService
                ? 'إتمام العملية وإرسال للمدير للتأكيد'
                : 'إتمام الفاتورة وتأكيد تسليم الأوردر للآدمن'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
