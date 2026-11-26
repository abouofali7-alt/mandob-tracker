import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import { 
  Tag, Plus, Search, Printer, Share2, ArrowRightLeft, 
  CheckCircle2, Clock, XCircle, FileText, Calendar, 
  Trash2, Edit, AlertCircle, ShoppingCart, User, Phone,
  Building2, Check, RefreshCw, Layers, ShieldCheck, ChevronDown, Sparkles
} from 'lucide-react';

export default function CustomerOffersPage() {
  const [offers, setOffers] = useState([]);
  const [stats, setStats] = useState({
    total_offers: 0,
    pending_offers: 0,
    accepted_offers: 0,
    converted_offers: 0,
    expired_offers: 0,
    total_value: 0
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Products and Customers for creating offers
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [reserveForm, setReserveForm] = useState({
    deposit_amount: '',
    deposit_payment_method: 'cash',
    notes: ''
  });
  const [reservedSummary, setReservedSummary] = useState(null);
  const [showReservedDetails, setShowReservedDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  // Current Selected Offer
  const [selectedOffer, setSelectedOffer] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Form State
  const [editingOfferId, setEditingOfferId] = useState(null);
  const [formData, setFormData] = useState({
    customer_id: '',
    title: '',
    expiry_date: '',
    terms_conditions: 'الأسعار سارية حتى تاريخ انتهاء العرض. الدفع عند الاستلام. التسليم خلال 48 ساعة.',
    notes: '',
    items: []
  });

  // Convert to Invoice Form State
  const [convertForm, setConvertForm] = useState({
    payment_method: 'cash',
    payment_status: 'paid',
    paid_amount: '',
    due_date: ''
  });

  const loadReservedSummary = async () => {
    try {
      const res = await api.getReservedInventorySummary();
      if (res.success) {
        setReservedSummary(res);
      }
    } catch (e) {}
  };

  const loadOffers = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const queryStr = params.toString() ? `?${params.toString()}` : '';

      const res = await api.getOffers(queryStr);
      if (res.success) {
        setOffers(res.offers || []);
        if (res.stats) setStats(res.stats);
      }
    } catch (err) {
      console.error('Error loading offers:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadPrerequisites = async () => {
    try {
      const [custRes, prodRes] = await Promise.all([
        api.getCustomers(),
        api.getProducts()
      ]);
      if (custRes.success) setCustomers(custRes.customers || []);
      if (prodRes.success) setProducts(prodRes.products || []);
    } catch (err) {
      console.error('Error loading customers/products:', err);
    }
  };

  useEffect(() => {
    loadOffers();
  }, [statusFilter, search]);

  useEffect(() => {
    loadPrerequisites();
    loadReservedSummary();
  }, []);

  // Open Create Modal
  const handleOpenCreateModal = () => {
    setEditingOfferId(null);
    const defaultExpiry = new Date();
    defaultExpiry.setDate(defaultExpiry.getDate() + 15);
    const expiryStr = defaultExpiry.toISOString().slice(0, 10);

    setFormData({
      customer_id: '',
      title: 'عرض أسعار وتوريد بضائع',
      expiry_date: expiryStr,
      terms_conditions: 'الأسعار سارية حتى تاريخ انتهاء العرض. الدفع عند الاستلام. التسليم خلال 48 ساعة.',
      notes: '',
      items: [
        { product_id: '', quantity: 1, original_price: 0, offer_price: 0, discount_percent: 0, total_price: 0, notes: '' }
      ]
    });
    setActionError('');
    setIsFormModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = async (offer) => {
    try {
      setLoadingDetail(true);
      const res = await api.getOffer(offer.id);
      if (res.success && res.offer) {
        const o = res.offer;
        setEditingOfferId(o.id);
        setFormData({
          customer_id: o.customer_id,
          title: o.title || '',
          expiry_date: o.expiry_date || '',
          terms_conditions: o.terms_conditions || '',
          notes: o.notes || '',
          items: (o.items || []).map(i => ({
            product_id: i.product_id,
            quantity: i.quantity,
            original_price: i.original_price,
            offer_price: i.offer_price,
            discount_percent: i.discount_percent,
            total_price: i.total_price,
            notes: i.notes || ''
          }))
        });
        setActionError('');
        setIsFormModalOpen(true);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  // View / Print Modal
  const handleOpenViewModal = async (offer) => {
    try {
      setLoadingDetail(true);
      setSelectedOffer(offer);
      setIsViewModalOpen(true);
      const res = await api.getOffer(offer.id);
      if (res.success && res.offer) {
        setSelectedOffer(res.offer);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  // Open Convert Modal (Stage 3: Final Payment & Invoice Execution)
  const handleOpenConvertModal = (offer) => {
    setSelectedOffer(offer);
    const deposit = Number(offer.deposit_amount) || 0;
    const remainingDue = Math.max(0, Number(offer.total_amount) - deposit);

    setConvertForm({
      payment_method: 'cash',
      payment_status: 'paid',
      paid_amount: remainingDue,
      due_date: ''
    });
    setActionError('');
    setIsConvertModalOpen(true);
  };

  // Open Reserve Modal (Stage 2: Customer reserves offer & pays deposit)
  const handleOpenReserveModal = (offer) => {
    setSelectedOffer(offer);
    const suggestedDeposit = Math.round(Number(offer.total_amount) * 0.2);
    setReserveForm({
      deposit_amount: suggestedDeposit > 0 ? suggestedDeposit : '',
      deposit_payment_method: 'cash',
      notes: ''
    });
    setActionError('');
    setIsReserveModalOpen(true);
  };

  // Submit Reserve Offer with Deposit
  const handleSubmitReserve = async (e) => {
    e.preventDefault();
    if (!selectedOffer) return;
    try {
      setSubmitting(true);
      setActionError('');
      const res = await api.reserveOffer(selectedOffer.id, reserveForm);
      if (res.success) {
        setIsReserveModalOpen(false);
        setActionSuccess(res.message || 'تم حجز عرض السعر وتسجيل العربون بنجاح');
        setTimeout(() => setActionSuccess(''), 5000);
        loadOffers();
        loadReservedSummary();
      }
    } catch (err) {
      setActionError(err.message || 'فشل في حجز عرض السعر');
    } finally {
      setSubmitting(false);
    }
  };

  // Item change helpers in Form
  const handleItemProductChange = (index, productId) => {
    const prod = products.find(p => p.id === Number(productId));
    setFormData(prev => {
      const items = [...prev.items];
      if (prod) {
        const qty = items[index].quantity || 1;
        const origPrice = Number(prod.unit_price) || 0;
        const offerPrice = origPrice;
        items[index] = {
          ...items[index],
          product_id: prod.id,
          original_price: origPrice,
          offer_price: offerPrice,
          discount_percent: 0,
          total_price: offerPrice * qty
        };
      } else {
        items[index] = { ...items[index], product_id: '', original_price: 0, offer_price: 0, total_price: 0 };
      }
      return { ...prev, items };
    });
  };

  const handleItemQtyChange = (index, qtyVal) => {
    const qty = Math.max(1, parseInt(qtyVal, 10) || 1);
    setFormData(prev => {
      const items = [...prev.items];
      const cur = items[index];
      items[index] = {
        ...cur,
        quantity: qty,
        total_price: (cur.offer_price || 0) * qty
      };
      return { ...prev, items };
    });
  };

  const handleItemOfferPriceChange = (index, offerPriceVal) => {
    const offerPrice = Math.max(0, parseFloat(offerPriceVal) || 0);
    setFormData(prev => {
      const items = [...prev.items];
      const cur = items[index];
      const orig = cur.original_price || 0;
      const discPercent = orig > 0 ? Math.max(0, ((orig - offerPrice) / orig) * 100) : 0;
      items[index] = {
        ...cur,
        offer_price: offerPrice,
        discount_percent: Math.round(discPercent * 10) / 10,
        total_price: offerPrice * (cur.quantity || 1)
      };
      return { ...prev, items };
    });
  };

  const handleItemDiscountPercentChange = (index, percentVal) => {
    const discPercent = Math.max(0, Math.min(100, parseFloat(percentVal) || 0));
    setFormData(prev => {
      const items = [...prev.items];
      const cur = items[index];
      const orig = cur.original_price || 0;
      const offerPrice = Math.max(0, orig * (1 - discPercent / 100));
      items[index] = {
        ...cur,
        discount_percent: discPercent,
        offer_price: Math.round(offerPrice * 100) / 100,
        total_price: Math.round(offerPrice * (cur.quantity || 1) * 100) / 100
      };
      return { ...prev, items };
    });
  };

  const addItemRow = () => {
    setFormData(prev => ({
      ...prev,
      items: [
        ...prev.items,
        { product_id: '', quantity: 1, original_price: 0, offer_price: 0, discount_percent: 0, total_price: 0, notes: '' }
      ]
    }));
  };

  const removeItemRow = (index) => {
    setFormData(prev => {
      const items = prev.items.filter((_, idx) => idx !== index);
      return { ...prev, items: items.length > 0 ? items : [{ product_id: '', quantity: 1, original_price: 0, offer_price: 0, discount_percent: 0, total_price: 0, notes: '' }] };
    });
  };

  // Form Computed Totals
  const formSubtotal = useMemo(() => {
    return formData.items.reduce((sum, item) => sum + ((item.original_price || 0) * (item.quantity || 1)), 0);
  }, [formData.items]);

  const formGrandTotal = useMemo(() => {
    return formData.items.reduce((sum, item) => sum + (item.total_price || 0), 0);
  }, [formData.items]);

  const formTotalDiscount = Math.max(0, formSubtotal - formGrandTotal);

  // Submit Create or Edit Offer
  const handleSubmitOffer = async (e) => {
    e.preventDefault();
    setActionError('');
    if (!formData.customer_id) {
      setActionError('يرجى اختيار العميل');
      return;
    }
    const validItems = formData.items.filter(i => i.product_id);
    if (validItems.length === 0) {
      setActionError('يرجى إضافة صنف واحد على الأقل في العرض');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        ...formData,
        items: validItems
      };

      if (editingOfferId) {
        const res = await api.updateOffer(editingOfferId, payload);
        if (res.success) {
          setIsFormModalOpen(false);
          setActionSuccess('تم تحديث عرض السعر بنجاح');
          setTimeout(() => setActionSuccess(''), 4000);
          loadOffers();
        }
      } else {
        const res = await api.createOffer(payload);
        if (res.success) {
          setIsFormModalOpen(false);
          setActionSuccess('تم إنشاء عرض السعر بنجاح');
          setTimeout(() => setActionSuccess(''), 4000);
          loadOffers();
        }
      }
    } catch (err) {
      setActionError(err.message || 'حدث خطأ أثناء حفظ عرض السعر');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Convert to Invoice
  const handleConfirmConvert = async (e) => {
    e.preventDefault();
    if (!selectedOffer) return;
    try {
      setSubmitting(true);
      setActionError('');
      const res = await api.convertOfferToInvoice(selectedOffer.id, convertForm);
      if (res.success) {
        setIsConvertModalOpen(false);
        setActionSuccess(`تم تحويل العرض إلى فاتورة بيع بنجاح برقم (${res.invoice_number})`);
        setTimeout(() => setActionSuccess(''), 5000);
        loadOffers();
      }
    } catch (err) {
      setActionError(err.message || 'فشل في تحويل العرض إلى فاتورة');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Offer
  const handleDeleteOffer = async (id) => {
    if (!window.confirm('هل أنت متأكد من رغبتك في حذف هذا العرض؟')) return;
    try {
      const res = await api.deleteOffer(id);
      if (res.success) {
        loadOffers();
      }
    } catch (err) {
      alert(err.message || 'خطأ في حذف العرض');
    }
  };

  // Change Status
  const handleChangeStatus = async (id, newStatus) => {
    try {
      const res = await api.updateOfferStatus(id, newStatus);
      if (res.success) {
        loadOffers();
      }
    } catch (err) {
      alert(err.message || 'خطأ في تحديث الحالة');
    }
  };

  // Share via WhatsApp
  const handleShareWhatsApp = (offer) => {
    const customerPhone = offer.customer_phone ? offer.customer_phone.replace(/\D/g, '') : '';
    const phoneWithCountry = customerPhone.startsWith('0') ? `2${customerPhone}` : customerPhone;

    const itemsSummary = (offer.items || []).map((it, idx) => 
      `${idx + 1}. ${it.product_name} - كمية: ${it.quantity} بسعر ${it.offer_price} ج.م`
    ).join('%0A');

    const msg = `مرحباً ${offer.customer_name} 🌸%0A%0Aيسرنا تقديم عرض الأسعار الخاص بكم رقم (${offer.offer_number}):%0A${offer.title || ''}%0A%0A*تفاصيل البنود:*%0A${itemsSummary}%0A%0A*الإجمالي بعد الخصم:* ${offer.total_amount} ج.م%0A*ساري حتى:* ${offer.expiry_date || 'غير محدد'}%0A%0Aشكراً لتعاملكم معنا!`;

    const url = phoneWithCountry
      ? `https://wa.me/${phoneWithCountry}?text=${msg}`
      : `https://wa.me/?text=${msg}`;

    window.open(url, '_blank');
  };

  // Print Quotation
  const handlePrintQuotation = () => {
    window.print();
  };

  // Status Badge Helper
  const renderStatusBadge = (status, offer) => {
    switch (status) {
      case 'pending':
        return (
          <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-[11px] font-bold flex items-center gap-1">
            <Clock className="w-3 h-3 text-amber-500" />
            <span>ساري / قيد الانتظار</span>
          </span>
        );
      case 'reserved':
        return (
          <div className="flex flex-col gap-0.5">
            <span className="px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-lg text-[11px] font-black flex items-center gap-1">
              <Layers className="w-3 h-3 text-purple-600" />
              <span>محجوز بعربون</span>
            </span>
            {offer?.deposit_amount > 0 && (
              <span className="text-[10px] text-purple-700 font-extrabold pr-1">
                عربون: {offer.deposit_amount} ج.م
              </span>
            )}
          </div>
        );
      case 'accepted':
        return (
          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
            <span>معتمد / موافق عليه</span>
          </span>
        );
      case 'converted':
        return (
          <span className="px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-black flex items-center gap-1">
            <ShoppingCart className="w-3 h-3 text-blue-600" />
            <span>تم التحويل لفاتورة</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold flex items-center gap-1">
            <XCircle className="w-3 h-3 text-rose-500" />
            <span>مرفوض</span>
          </span>
        );
      case 'expired':
        return (
          <span className="px-2.5 py-1 bg-slate-100 text-slate-600 border border-slate-300 rounded-lg text-[11px] font-bold flex items-center gap-1">
            <Calendar className="w-3 h-3 text-slate-400" />
            <span>منتهي الصلاحية</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 bg-slate-50 text-slate-700 rounded-lg text-[11px] font-bold">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Quotation Print Styling */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #quotation-print-area, #quotation-print-area * {
            visibility: visible !important;
          }
          #quotation-print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 20px !important;
            background: white !important;
          }
        }
      `}</style>

      {/* Top Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5">
            <Tag className="w-7 h-7 text-indigo-600" />
            <span>عروض الأسعار والعملاء (Quotations & Offers)</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            إنشاء وإدارة عروض الأسعار والتخفيضات الرسمية للعملاء، طباعتها ومشاركتها، أو تحويلها إلى فواتير بيع بنقرة واحدة
          </p>
        </div>

        <button
          onClick={handleOpenCreateModal}
          className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 shadow-md transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>+ إنشاء عرض سعر جديد</span>
        </button>
      </div>

      {actionSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500 font-bold">إجمالي العروض</div>
          <div className="text-xl font-black text-slate-800 mt-1">{stats.total_offers}</div>
          <div className="text-[11px] text-indigo-600 font-bold mt-1">{Number(stats.total_value).toLocaleString()} ج.م</div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500 font-bold">عروض سارية</div>
          <div className="text-xl font-black text-amber-600 mt-1">{stats.pending_offers}</div>
          <div className="text-[11px] text-slate-400 mt-1">بانتظار الحجز أو الرد</div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-purple-200 shadow-xs bg-gradient-to-br from-white to-purple-50/40">
          <div className="text-xs text-purple-700 font-bold flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-purple-600" />
            <span>محجوزة بعربون</span>
          </div>
          <div className="text-xl font-black text-purple-700 mt-1">{stats.reserved_offers || 0}</div>
          <div className="text-[11px] text-purple-800 font-black mt-1">
            {Number(stats.total_deposits || 0).toLocaleString()} ج.م مقبوضة
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500 font-bold">عروض معتمدة</div>
          <div className="text-xl font-black text-emerald-600 mt-1">{stats.accepted_offers}</div>
          <div className="text-[11px] text-emerald-600 mt-1">وافق عليها العميل</div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500 font-bold">تحولت لفواتير مبيعات</div>
          <div className="text-xl font-black text-blue-600 mt-1">{stats.converted_offers}</div>
          <div className="text-[11px] text-blue-600 font-bold mt-1">مبيعات تمت بنجاح</div>
        </div>
      </div>

      {/* Reserved Inventory Alert Banner */}
      {reservedSummary && reservedSummary.summary?.total_reserved_items > 0 && (
        <div className={`p-4 rounded-3xl border transition-all ${
          reservedSummary.summary.critical_products_count > 0 
            ? 'bg-amber-50/90 border-amber-300 text-amber-900 shadow-xs' 
            : 'bg-purple-50/70 border-purple-200 text-purple-900 shadow-xs'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`p-2.5 rounded-2xl ${
                reservedSummary.summary.critical_products_count > 0 ? 'bg-amber-200 text-amber-900' : 'bg-purple-200 text-purple-900'
              }`}>
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <div className="font-black text-sm flex items-center gap-2">
                  <span>الأصناف المحجوزة بعربون في عروض الأسعار النشطة:</span>
                  <span className="px-2.5 py-0.5 bg-white/90 rounded-lg text-xs font-mono font-black border border-purple-200">
                    {reservedSummary.summary.total_reserved_items} صنف محجوز ({reservedSummary.summary.reserved_offers_count} عرض حجز)
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  البضاعة لا تزال في المخزن، ولكن النظام يحميها ويحذر المدير ويمنع الكاشير إذا اقترب المخزون من حد الحجز.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {reservedSummary.summary.critical_products_count > 0 && (
                <span className="px-3 py-1 bg-rose-100 text-rose-800 border border-rose-300 rounded-xl text-xs font-black flex items-center gap-1.5 animate-pulse">
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                  <span>{reservedSummary.summary.critical_products_count} صنف رصيده حرِج!</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowReservedDetails(!showReservedDetails)}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
              >
                <span>{showReservedDetails ? 'إخفاء التفاصيل' : 'عرض تفاصيل الحجز'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showReservedDetails ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* Details Table */}
          {showReservedDetails && (
            <div className="mt-3 pt-3 border-t border-slate-200/60 overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="text-slate-500 font-bold border-b border-slate-200/50">
                    <th className="py-2 px-2">المنتج</th>
                    <th className="py-2 px-2">الرصيد الكلي بالمخزن</th>
                    <th className="py-2 px-2">إجمالي المحجوز</th>
                    <th className="py-2 px-2">المتبقي الحر للبيع</th>
                    <th className="py-2 px-2">حالة الأمان</th>
                    <th className="py-2 px-2">عروض الحجز المرتبطة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reservedSummary.products.map(prod => (
                    <tr key={prod.product_id} className="hover:bg-white/50">
                      <td className="py-2 px-2 font-bold text-slate-800">
                        {prod.product_name}
                        {prod.product_code && <span className="text-[10px] text-slate-400 mr-1.5 font-mono">({prod.product_code})</span>}
                      </td>
                      <td className="py-2 px-2 font-mono font-bold text-slate-700">{prod.current_stock}</td>
                      <td className="py-2 px-2 font-mono font-bold text-purple-700">{prod.total_reserved_quantity}</td>
                      <td className="py-2 px-2 font-mono font-bold text-slate-700">{prod.free_stock}</td>
                      <td className="py-2 px-2">
                        {prod.is_critical ? (
                          <span className="px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-[10px] font-black">
                            حرِج (الرصيد يغطي المحجوز فقط!)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-bold">
                            آمن
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex flex-wrap gap-1">
                          {prod.offers.map((off, oIdx) => (
                            <span key={oIdx} className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] text-slate-700 font-medium">
                              {off.offer_number} ({off.quantity} قطع - {off.customer_name})
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'pending', label: 'سارية' },
            { id: 'reserved', label: '🔒 محجوزة بعربون' },
            { id: 'accepted', label: 'معتمدة' },
            { id: 'converted', label: 'تحولت لفواتير' },
            { id: 'expired', label: 'منتهية' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            placeholder="بحث برقم العرض، اسم العميل، الهاتف..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pr-9 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Offers Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
              <tr>
                <th className="py-3 px-4">رقم العرض</th>
                <th className="py-3 px-4">العميل</th>
                <th className="py-3 px-4">عنوان العرض</th>
                <th className="py-3 px-4">تاريخ السريان</th>
                <th className="py-3 px-4">الأصناف</th>
                <th className="py-3 px-4">الصافي</th>
                <th className="py-3 px-4">الحالة</th>
                <th className="py-3 px-4 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-slate-400">جاري تحميل عروض الأسعار...</td>
                </tr>
              ) : offers.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400">
                    لا توجد عروض أسعار مسجلة تطابق التصفية الحالية.<br />
                    اضغط على "+ إنشاء عرض سعر جديد" للبدء.
                  </td>
                </tr>
              ) : (
                offers.map((offer) => (
                  <tr key={offer.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-indigo-700">
                      {offer.offer_number}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-800">{offer.customer_name}</div>
                      {offer.business_name && (
                        <div className="text-[11px] text-slate-400">{offer.business_name}</div>
                      )}
                      {offer.customer_phone && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">{offer.customer_phone}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-slate-700">
                      {offer.title || 'عرض أسعار'}
                    </td>
                    <td className="py-3.5 px-4 text-[11px]">
                      <div className="text-slate-600">من: {offer.issue_date}</div>
                      <div className="text-amber-700 font-bold">إلى: {offer.expiry_date || 'مفتوح'}</div>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-slate-700">
                      {offer.items_count} صنف
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-extrabold text-slate-900 text-sm">{offer.total_amount} ج.م</div>
                      {offer.discount_amount > 0 && (
                        <div className="text-[10px] text-emerald-600 font-bold">
                          وفر: {offer.discount_amount} ج.م
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {renderStatusBadge(offer.status, offer)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-center gap-1.5">
                        {/* View & Print */}
                        <button
                          onClick={() => handleOpenViewModal(offer)}
                          className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                          title="معاينة وطباعة عرض السعر"
                        >
                          <Printer className="w-4 h-4" />
                        </button>

                        {/* WhatsApp Share */}
                        <button
                          onClick={() => handleShareWhatsApp(offer)}
                          className="p-1.5 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                          title="مشاركة عبر الواتساب"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>

                        {/* Stage 2: Reserve with Deposit */}
                        {offer.status === 'pending' && (
                          <button
                            onClick={() => handleOpenReserveModal(offer)}
                            className="px-2 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-[11px] font-black flex items-center gap-1 transition-colors cursor-pointer"
                            title="حجز كمية المنتجات ودفع عربون للعميل"
                          >
                            <Layers className="w-3.5 h-3.5 text-purple-600" />
                            <span>حجز بعربون</span>
                          </button>
                        )}

                        {/* Stage 3: Convert to Invoice / Complete Payment */}
                        {offer.status !== 'converted' && (
                          <button
                            onClick={() => handleOpenConvertModal(offer)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-colors cursor-pointer ${
                              offer.status === 'reserved'
                                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs hover:from-emerald-700 hover:to-teal-700'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                            }`}
                            title={offer.status === 'reserved' ? 'استكمال باقي الفاتورة وتخصيم المخزن رسمياً' : 'تحويل هذا العرض إلى فاتورة مبيعات مباشرة'}
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            <span>{offer.status === 'reserved' ? 'استكمال الفاتورة' : 'تحويل لفاتورة'}</span>
                          </button>
                        )}

                        {/* Edit */}
                        {offer.status !== 'converted' && (
                          <button
                            onClick={() => handleOpenEditModal(offer)}
                            className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="تعديل"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                        )}

                        {/* Delete */}
                        {offer.status !== 'converted' && (
                          <button
                            onClick={() => handleDeleteOffer(offer.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Create / Edit Offer */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={editingOfferId ? 'تعديل عرض السعر' : 'إنشاء عرض سعر جديد للعميل'}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleSubmitOffer} className="space-y-4">
          {actionError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Customer & Title Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">العميل المستهدف *</label>
              <select
                required
                value={formData.customer_id}
                onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              >
                <option value="">-- اختر العميل --</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.business_name ? `(${c.business_name})` : ''} {c.is_offer_eligible ? '✨ (مؤهل للعروض)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">عنوان / وصف العرض</label>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="مثال: عرض أسعار توريد مستلزمات"
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ انتهاء السريان</label>
              <input
                type="date"
                value={formData.expiry_date}
                onChange={(e) => setFormData({ ...formData, expiry_date: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              />
            </div>
          </div>

          {/* Items Table Builder */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-600" />
                <span>أصناف وبنود عرض السعر:</span>
              </label>
              <button
                type="button"
                onClick={addItemRow}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة صنف آخر</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {formData.items.map((item, idx) => (
                <div 
                  key={idx} 
                  className="p-3 bg-white border border-slate-200 rounded-xl grid grid-cols-12 gap-2 items-center text-xs"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label className="text-[10px] text-slate-400 font-bold block mb-1">الصنف</label>
                    <select
                      value={item.product_id}
                      onChange={(e) => handleItemProductChange(idx, e.target.value)}
                      className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold outline-none"
                    >
                      <option value="">-- اختر الصنف --</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} (السعر الأصلي: {p.unit_price} ج.م)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-4 sm:col-span-2">
                    <label className="text-[10px] text-slate-400 font-bold block mb-1">الكمية</label>
                    <input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(e) => handleItemQtyChange(idx, e.target.value)}
                      className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-center outline-none"
                    />
                  </div>

                  <div className="col-span-4 sm:col-span-2">
                    <label className="text-[10px] text-slate-400 font-bold block mb-1">سعر العرض (ج.م)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={item.offer_price}
                      onChange={(e) => handleItemOfferPriceChange(idx, e.target.value)}
                      className="w-full p-1.5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-lg text-xs font-extrabold text-center outline-none"
                    />
                  </div>

                  <div className="col-span-4 sm:col-span-2">
                    <label className="text-[10px] text-slate-400 font-bold block mb-1">خصم (%)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      value={item.discount_percent}
                      onChange={(e) => handleItemDiscountPercentChange(idx, e.target.value)}
                      className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-center outline-none"
                    />
                  </div>

                  <div className="col-span-10 sm:col-span-1 text-center font-bold text-slate-800">
                    <span className="text-[10px] text-slate-400 block mb-1">الإجمالي</span>
                    <span>{item.total_price} ج.م</span>
                  </div>

                  <div className="col-span-2 sm:col-span-1 text-left">
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                      title="حذف الصنف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals Summary */}
            <div className="p-3 bg-white rounded-xl border border-slate-200 flex flex-wrap items-center justify-between text-xs font-bold">
              <div>
                <span>إجمالي القيمة الأصلية: </span>
                <span className="text-slate-500 line-through mr-1">{formSubtotal} ج.م</span>
              </div>
              <div>
                <span>قيمة الخصم والوفر: </span>
                <span className="text-emerald-600 mr-1">{formTotalDiscount} ج.م</span>
              </div>
              <div className="text-sm">
                <span>الصافي النهائي للعرض: </span>
                <span className="text-indigo-700 font-black mr-1">{formGrandTotal} ج.م</span>
              </div>
            </div>
          </div>

          {/* Terms & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الشروط والأحكام</label>
              <textarea
                rows="2"
                value={formData.terms_conditions}
                onChange={(e) => setFormData({ ...formData, terms_conditions: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none"
              ></textarea>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات إضافية</label>
              <textarea
                rows="2"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="ملاحظات تسليم، توريد، أو معلومات داخلية..."
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none"
              ></textarea>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setIsFormModalOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
            >
              {submitting ? 'جاري الحفظ...' : (editingOfferId ? 'حفظ التعديلات' : 'إنشاء وحفظ العرض')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: View & Official Quotation Print */}
      <Modal
        isOpen={isViewModalOpen}
        onClose={() => setIsViewModalOpen(false)}
        title={`معاينة عرض السعر (${selectedOffer?.offer_number || ''})`}
        maxWidth="max-w-3xl"
      >
        {selectedOffer && (
          <div className="space-y-4">
            <div className="flex items-center justify-between no-print border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                {renderStatusBadge(selectedOffer.status)}
                {selectedOffer.converted_invoice_number && (
                  <span className="text-xs text-blue-700 font-bold">
                    مرتبط بالفاتورة: {selectedOffer.converted_invoice_number}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleShareWhatsApp(selectedOffer)}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>مشاركة واتساب</span>
                </button>
                <button
                  onClick={handlePrintQuotation}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة عرض السعر</span>
                </button>
              </div>
            </div>

            {/* Printable Quotation Sheet */}
            <div id="quotation-print-area" className="p-6 bg-white border border-slate-200 rounded-2xl space-y-5 text-slate-800 text-xs">
              {/* Header */}
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-black text-slate-900">عرض أسعار وتوريد (Quotation)</h2>
                  <div className="font-mono text-indigo-700 font-bold mt-1">رقم العرض: {selectedOffer.offer_number}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">تاريخ الإصدار: {selectedOffer.issue_date}</div>
                  {selectedOffer.expiry_date && (
                    <div className="text-[11px] text-amber-700 font-bold mt-0.5">
                      ساري حتى: {selectedOffer.expiry_date}
                    </div>
                  )}
                </div>

                <div className="text-left">
                  <div className="font-black text-sm text-slate-900">المؤسسة / الشركة</div>
                  <div className="text-[11px] text-slate-500">نظام إدارة وتوزيع المبيعات</div>
                </div>
              </div>

              {/* Customer Box */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400 font-bold">مقدم إلى السيد/السادة: </span>
                  <span className="font-bold text-slate-900">{selectedOffer.customer_name}</span>
                </div>
                {selectedOffer.business_name && (
                  <div>
                    <span className="text-slate-400 font-bold">المنشأة: </span>
                    <span className="font-bold text-slate-800">{selectedOffer.business_name}</span>
                  </div>
                )}
                {selectedOffer.customer_phone && (
                  <div>
                    <span className="text-slate-400 font-bold">رقم الهاتف: </span>
                    <span className="font-mono text-slate-800">{selectedOffer.customer_phone}</span>
                  </div>
                )}
                {selectedOffer.customer_address && (
                  <div>
                    <span className="text-slate-400 font-bold">العنوان: </span>
                    <span className="text-slate-800">{selectedOffer.customer_address}</span>
                  </div>
                )}
              </div>

              {/* Items Table */}
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 font-bold">
                    <th className="py-2 px-3 border border-slate-200">#</th>
                    <th className="py-2 px-3 border border-slate-200">الصنف / الوصف</th>
                    <th className="py-2 px-3 border border-slate-200 text-center">الكمية</th>
                    <th className="py-2 px-3 border border-slate-200 text-center">السعر الأصلي</th>
                    <th className="py-2 px-3 border border-slate-200 text-center">سعر العرض</th>
                    <th className="py-2 px-3 border border-slate-200 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedOffer.items || []).map((it, idx) => (
                    <tr key={it.id || idx} className="border-b border-slate-200">
                      <td className="py-2 px-3 border border-slate-200 text-center font-bold text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-3 border border-slate-200 font-bold text-slate-900">
                        {it.product_name}
                        {it.product_code && <span className="font-mono text-[10px] text-slate-400 mr-2">({it.product_code})</span>}
                      </td>
                      <td className="py-2 px-3 border border-slate-200 text-center font-bold">{it.quantity}</td>
                      <td className="py-2 px-3 border border-slate-200 text-center text-slate-400 line-through">{it.original_price} ج.م</td>
                      <td className="py-2 px-3 border border-slate-200 text-center font-black text-indigo-700">{it.offer_price} ج.م</td>
                      <td className="py-2 px-3 border border-slate-200 text-left font-black">{it.total_price} ج.م</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals Summary */}
              <div className="flex justify-end">
                <div className="w-64 space-y-1.5 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                  <div className="flex justify-between text-slate-600 font-bold">
                    <span>الإجمالي قبل الخصم:</span>
                    <span>{selectedOffer.subtotal} ج.م</span>
                  </div>
                  {selectedOffer.discount_amount > 0 && (
                    <div className="flex justify-between text-emerald-600 font-bold">
                      <span>إجمالي الوفر والخصم:</span>
                      <span>- {selectedOffer.discount_amount} ج.م</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-900 font-black text-sm border-t border-slate-300 pt-1.5">
                    <span>الصافي المطلوب:</span>
                    <span className="text-indigo-700">{selectedOffer.total_amount} ج.م</span>
                  </div>
                </div>
              </div>

              {/* Terms and Conditions */}
              {selectedOffer.terms_conditions && (
                <div className="p-3 bg-slate-50/60 rounded-xl border border-slate-200/60">
                  <div className="font-bold text-slate-700 mb-1">الشروط والأحكام:</div>
                  <div className="text-slate-600 leading-relaxed text-[11px]">{selectedOffer.terms_conditions}</div>
                </div>
              )}

              {/* Signatures */}
              <div className="grid grid-cols-2 pt-6 text-center text-xs font-bold border-t border-slate-200">
                <div>
                  <div>توقيع واعتماد العميل</div>
                  <div className="mt-10 border-b border-dashed border-slate-400 w-36 mx-auto"></div>
                </div>
                <div>
                  <div>ختم وإدارة المبيعات</div>
                  <div className="mt-10 border-b border-dashed border-slate-400 w-36 mx-auto"></div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Convert Offer to Sales Invoice (Stage 3) */}
      <Modal
        isOpen={isConvertModalOpen}
        onClose={() => setIsConvertModalOpen(false)}
        title={selectedOffer?.status === 'reserved' ? 'استكمال دفع الفاتورة وإصدارها رسمياً' : 'تحويل عرض السعر إلى فاتورة مبيعات مباشرة'}
        maxWidth="max-w-md"
      >
        {selectedOffer && (
          <form onSubmit={handleConfirmConvert} className="space-y-4">
            <div className="p-3 bg-blue-50 border border-blue-200 text-blue-900 rounded-xl text-xs">
              <div className="font-bold">سيتم إنشاء فاتورة مبيعات معتمدة فوراً:</div>
              <div className="mt-1 text-[11px]">
                رقم العرض: <strong>{selectedOffer.offer_number}</strong> للعميل: <strong>{selectedOffer.customer_name}</strong>
                <br />
                الإجمالي الصافي: <strong>{selectedOffer.total_amount} ج.م</strong>
                <br />
                سيتم خصم الكميات رسمياً من رصيد المخزن المتاح وإنهاء حالة الحجز.
              </div>
            </div>

            {/* Deposit details if reserved */}
            {Number(selectedOffer.deposit_amount) > 0 && (
              <div className="p-3 bg-purple-50 border border-purple-200 text-purple-900 rounded-xl text-xs space-y-1.5">
                <div className="flex justify-between font-bold">
                  <span>إجمالي قيمة العرض:</span>
                  <span>{selectedOffer.total_amount} ج.م</span>
                </div>
                <div className="flex justify-between font-bold text-purple-700">
                  <span>العربون المسدد عند الحجز:</span>
                  <span>- {selectedOffer.deposit_amount} ج.م ({selectedOffer.deposit_payment_method === 'cash' ? 'كاش نقداً' : selectedOffer.deposit_payment_method})</span>
                </div>
                <div className="flex justify-between font-black text-sm text-slate-900 border-t border-purple-200 pt-1.5">
                  <span>المتبقي للتحصيل الآن:</span>
                  <span className="text-emerald-700">
                    {Math.max(0, Number(selectedOffer.total_amount) - Number(selectedOffer.deposit_amount))} ج.م
                  </span>
                </div>
              </div>
            )}

            {actionError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">طريقة دفع المبلغ المتبقي</label>
              <select
                value={convertForm.payment_method}
                onChange={(e) => setConvertForm({ ...convertForm, payment_method: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              >
                <option value="cash">نقداً (كاش)</option>
                <option value="bank">تحويل بنكي / فودافون كاش / إنستاباي</option>
                <option value="credit">آجل / على الحساب</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">حالة السداد للمبلغ المتبقي</label>
              <select
                value={convertForm.payment_status}
                onChange={(e) => {
                  const remDue = Math.max(0, Number(selectedOffer.total_amount) - (Number(selectedOffer.deposit_amount) || 0));
                  setConvertForm({ 
                    ...convertForm, 
                    payment_status: e.target.value,
                    paid_amount: e.target.value === 'paid' ? remDue : (e.target.value === 'credit' ? 0 : convertForm.paid_amount)
                  });
                }}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              >
                <option value="paid">سداد باقي المبلغ بالكامل الآن</option>
                <option value="partial">سداد جزئي من المتبقي</option>
                <option value="credit">ترحيل المتبقي كآجل (على حساب العميل)</option>
              </select>
            </div>

            {convertForm.payment_status === 'partial' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">المبلغ المسدد الآن إضافياً (ج.م)</label>
                <input
                  type="number"
                  required
                  step="any"
                  max={Math.max(0, Number(selectedOffer.total_amount) - (Number(selectedOffer.deposit_amount) || 0))}
                  value={convertForm.paid_amount}
                  onChange={(e) => setConvertForm({ ...convertForm, paid_amount: e.target.value })}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConvertModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{submitting ? 'جاري التحويل...' : 'تأكيد إصدار الفاتورة وتخصيم المخزن'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Reserve Offer & Pay Deposit (Stage 2) */}
      <Modal
        isOpen={isReserveModalOpen}
        onClose={() => setIsReserveModalOpen(false)}
        title="حجز عرض السعر وتسجيل عربون العميل"
        maxWidth="max-w-md"
      >
        {selectedOffer && (
          <form onSubmit={handleSubmitReserve} className="space-y-4">
            <div className="p-3 bg-purple-50 border border-purple-200 text-purple-900 rounded-xl text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-purple-600" />
                <span>حجز عرض السعر رقم ({selectedOffer.offer_number})</span>
              </div>
              <div className="mt-1 text-[11px] text-purple-800">
                العميل: <strong>{selectedOffer.customer_name}</strong> | إجمالي العرض: <strong>{selectedOffer.total_amount} ج.م</strong>
                <br />
                سيتم تأكيد حجز كميات المنتجات لمنع بيعها بالخطأ، مع بقائها في المخزن حتى استكمال الفاتورة.
              </div>
            </div>

            {actionError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                مبلغ العربون المستلم (ج.م) *
              </label>
              <input
                type="number"
                required
                min="1"
                max={selectedOffer.total_amount}
                step="any"
                placeholder="أدخل مبلغ العربون..."
                value={reserveForm.deposit_amount}
                onChange={(e) => setReserveForm({ ...reserveForm, deposit_amount: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-black text-slate-800 outline-none focus:border-purple-600"
              />
              <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                <span>المتبقي بعد العربون:</span>
                <span className="font-bold text-slate-700">
                  {Math.max(0, Number(selectedOffer.total_amount) - (Number(reserveForm.deposit_amount) || 0))} ج.م
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">طريقة استلام العربون *</label>
              <select
                value={reserveForm.deposit_payment_method}
                onChange={(e) => setReserveForm({ ...reserveForm, deposit_payment_method: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
              >
                <option value="cash">نقداً (كاش في الدرج)</option>
                <option value="bank">تحويل بنكي / فودافون كاش / إنستاباي</option>
                <option value="card">فيزا / كارت بنكي</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات الحجز (اختياري)</label>
              <textarea
                rows="2"
                placeholder="مثال: تم دفع العربون بمعرفة العميل والاستلام المتوقع يوم الأحد..."
                value={reserveForm.notes}
                onChange={(e) => setReserveForm({ ...reserveForm, notes: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium outline-none"
              ></textarea>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsReserveModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <Layers className="w-4 h-4" />
                <span>{submitting ? 'جاري الحجز...' : 'تأكيد الحجز واستلام العربون'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
