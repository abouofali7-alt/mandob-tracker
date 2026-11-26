import React, { useState, useEffect, useMemo } from 'react';
import { api, socket } from '../../services/api';
import Modal from '../../components/Modal';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  Boxes, Package, Search, ArrowRightLeft, ArrowDownRight, 
  AlertCircle, CheckCircle2, DollarSign, RefreshCw, 
  Tag, Building2, Calendar, FileText, ArrowRight, ShieldCheck,
  TrendingDown, TrendingUp, Clock, Layers, ShieldAlert, Check, X, Send
} from 'lucide-react';

export default function SideWarehousePage() {
  const [products, setProducts] = useState([]);
  const [kpis, setKpis] = useState({
    totalItems: 0,
    totalPieces: 0,
    totalCostValue: 0,
    totalSalesValue: 0,
    lowStockAlertsCount: 0
  });
  const [transfers, setTransfers] = useState([]);
  const [stockRequests, setStockRequests] = useState([]);
  const [requestFilter, setRequestFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('stock'); // 'stock' | 'requests' | 'alerts' | 'all' | 'transfers'
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [deptFilter, setDeptFilter] = useState('all');

  // Transfer Modal State
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [transferQty, setTransferQty] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferDirection, setTransferDirection] = useState('side_to_main'); // 'side_to_main' | 'main_to_side'
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  const [transferError, setTransferError] = useState('');

  // Serials Modal State
  const [isSerialsModalOpen, setIsSerialsModalOpen] = useState(false);
  const [productSerials, setProductSerials] = useState([]);
  const [loadingSerials, setLoadingSerials] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [sideRes, trfRes, reqRes] = await Promise.all([
        api.getSideWarehouse(),
        api.getInventoryTransfers(),
        api.getStockRequests()
      ]);

      if (sideRes.success) {
        setProducts(sideRes.products || []);
        if (sideRes.kpis) setKpis(sideRes.kpis);
      }
      if (trfRes.success) {
        setTransfers(trfRes.transfers || []);
      }
      if (reqRes && reqRes.success) {
        setStockRequests(reqRes.requests || []);
      }
    } catch (err) {
      console.error('Error loading side warehouse data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onNewStockRequest(newReq) {
      setStockRequests(prev => [newReq, ...prev.filter(r => r.id !== newReq.id)]);
    }

    function onStockRequestUpdated() {
      loadData();
    }

    socket.on('new-stock-request', onNewStockRequest);
    socket.on('stock-request-updated', onStockRequestUpdated);

    return () => {
      socket.off('new-stock-request', onNewStockRequest);
      socket.off('stock-request-updated', onStockRequestUpdated);
    };
  }, []);

  // Unique departments for filter
  const departments = useMemo(() => {
    const set = new Set();
    products.forEach(p => {
      if (p.department) set.add(p.department);
      else if (p.category) set.add(p.category.split('>')[0].trim());
    });
    return Array.from(set);
  }, [products]);

  // Filtered products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      // Tab filter
      if (activeTab === 'stock' && Number(p.side_stock_quantity) <= 0) return false;
      if (activeTab === 'alerts') {
        const isLowInMain = Number(p.stock_quantity) <= (p.min_stock || 5);
        const hasSide = Number(p.side_stock_quantity) > 0;
        if (!isLowInMain || !hasSide) return false;
      }

      // Department filter
      if (deptFilter !== 'all') {
        const pDept = p.department || (p.category ? p.category.split('>')[0].trim() : '');
        if (pDept !== deptFilter) return false;
      }

      // Search filter
      if (!debouncedSearch.trim()) return true;
      const term = debouncedSearch.toLowerCase();
      return (
        p.name?.toLowerCase().includes(term) ||
        p.code?.toLowerCase().includes(term) ||
        p.barcode?.toLowerCase().includes(term)
      );
    });
  }, [products, activeTab, deptFilter, debouncedSearch]);

  const pendingRequestsCount = useMemo(() => {
    return stockRequests.filter(r => r.status === 'pending').length;
  }, [stockRequests]);

  const filteredRequests = useMemo(() => {
    return stockRequests.filter(r => {
      if (requestFilter !== 'all' && r.status !== requestFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          r.request_number?.toLowerCase().includes(q) ||
          r.product_name?.toLowerCase().includes(q) ||
          r.product_code?.toLowerCase().includes(q) ||
          r.requester_name?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [stockRequests, requestFilter, search]);

  const handleOpenTransfer = (product, direction = 'side_to_main') => {
    setSelectedProduct(product);
    setTransferDirection(direction);
    setTransferQty('');
    setTransferNotes('');
    setTransferError('');
    setIsTransferModalOpen(true);
  };

  const handleExecuteTransfer = async (e) => {
    e.preventDefault();
    setTransferError('');
    const qty = Number(transferQty);
    if (!qty || qty <= 0) {
      setTransferError('يرجى تحديد كمية صحيحة أكبر من صفر');
      return;
    }

    const fromWh = transferDirection === 'side_to_main' ? 'side' : 'main';
    const toWh = transferDirection === 'side_to_main' ? 'main' : 'side';

    setTransferSubmitting(true);
    try {
      const res = await api.requestStock({
        product_id: selectedProduct.id,
        from_warehouse: fromWh,
        to_warehouse: toWh,
        quantity: qty,
        notes: transferNotes || (transferDirection === 'side_to_main' ? 'طلب كمية من المخزن الجانبي إلى المقر الرئيسي' : 'تحويل فائض للمخزن الجانبي')
      });

      if (res.success) {
        setIsTransferModalOpen(false);
        alert(`تم إرسال طلب صرف الكمية بنجاح إلى أمين المخازن للموافقة والصرف ⏳\nرقم الطلب: ${res.request?.request_number || ''}`);
        loadData();
      } else {
        setTransferError(res.message || 'فشل في إرسال طلب الصرف');
      }
    } catch (err) {
      setTransferError(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setTransferSubmitting(false);
    }
  };

  const handleRespondStockRequest = async (requestId, action) => {
    let notes = '';
    if (action === 'reject') {
      const reason = window.prompt('يرجى إدخال سبب رفض طلب الصرف (اختياري):');
      if (reason === null) return;
      notes = reason.trim();
    } else {
      if (!window.confirm('هل أنت متأكد من الموافقة على صرف هذه الكمية وتحويلها للمقر الآن؟')) {
        return;
      }
    }

    setActionSubmitting(true);
    try {
      const res = await api.respondStockRequest(requestId, {
        action,
        notes: notes || (action === 'approve' ? 'تمت الموافقة وصرف الكمية' : 'تم الرفض')
      });
      if (res.success) {
        alert(action === 'approve' ? 'تم اعتماد وصرف الكمية بنجاح ✓' : 'تم رفض طلب الصرف ✕');
        loadData();
      } else {
        alert(res.message || 'فشل في تنفيذ الإجراء');
      }
    } catch (err) {
      alert(err.message || 'خطأ في الاتصال بالخادم');
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleOpenSerials = async (product) => {
    setSelectedProduct(product);
    setLoadingSerials(true);
    setIsSerialsModalOpen(true);
    try {
      const res = await api.getProductSerials(product.id);
      if (res.success) {
        // Filter only serials belonging to side warehouse
        const sideSerials = (res.serials || []).filter(s => s.warehouse === 'side');
        setProductSerials(sideSerials);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingSerials(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Header & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-br from-indigo-500 to-indigo-700 text-white rounded-2xl shadow-md shadow-indigo-200">
            <Boxes className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-800">المخزن الجانبي (الاحتياطي)</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              مستودع البضائع الاحتياطية — بضاعة لا تدخل في حسابات البيع المباشر أو أوامر المناديب إلا بالتحويل للمقر الرئيسي
            </p>
          </div>
        </div>

        <button
          onClick={loadData}
          disabled={loading}
          className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {/* 2. KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Total Distinct Items */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">أصناف بالمخزن</span>
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-800 font-mono mt-2">
            {kpis.totalItems} <span className="text-xs text-slate-400 font-sans">صنف</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">متوفرة برصيد فعلي</div>
        </div>

        {/* Total Pieces */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">إجمالي عدد القطع</span>
            <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-blue-700 font-mono mt-2">
            {kpis.totalPieces} <span className="text-xs text-slate-400 font-sans">قطعة</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">مخزونة احتياطياً</div>
        </div>

        {/* Total Cost Value */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">قيمة التكلفة الإجمالية</span>
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-700 font-mono mt-2">
            {Math.round(kpis.totalCostValue).toLocaleString('ar-EG')} <span className="text-xs text-slate-400 font-sans">ج.م</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">سعر الشراء الفعلي</div>
        </div>

        {/* Low Stock Alerts */}
        <div className={`p-4 rounded-2xl border shadow-xs transition-all ${
          kpis.lowStockAlertsCount > 0 
            ? 'bg-gradient-to-br from-amber-50 to-orange-50 border-amber-200' 
            : 'bg-white border-slate-200'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600">نقص مخزون المقر</span>
            <div className={`p-2 rounded-xl ${kpis.lowStockAlertsCount > 0 ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'}`}>
              <AlertCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-700 font-mono mt-2">
            {kpis.lowStockAlertsCount} <span className="text-xs text-slate-500 font-sans">تنبيه</span>
          </div>
          <div className="text-[11px] text-amber-800 font-bold mt-1">
            {kpis.lowStockAlertsCount > 0 ? 'أصناف مطلوب نقلها للمقر' : 'المقر الرئيسي مكتفٍ'}
          </div>
        </div>
      </div>

      {/* 3. Navigation Tabs & Search Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              onClick={() => setActiveTab('stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'stock' 
                  ? 'bg-white text-indigo-700 shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              📦 بضاعة المخزن الجانبي ({kpis.totalItems})
            </button>
            <button
              onClick={() => setActiveTab('requests')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'requests' 
                  ? 'bg-amber-600 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>طلبات الصرف والموافقات</span>
              {pendingRequestsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-500 text-white font-mono font-black animate-pulse">
                  {pendingRequestsCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('alerts')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'alerts' 
                  ? 'bg-amber-500 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>أصناف يطلبها المقر ({kpis.lowStockAlertsCount})</span>
            </button>
            <button
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'all' 
                  ? 'bg-white text-indigo-700 shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              🌐 جميع الأصناف ({products.length})
            </button>
            <button
              onClick={() => setActiveTab('transfers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                activeTab === 'transfers' 
                  ? 'bg-white text-indigo-700 shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>سجل التحويلات ({transfers.length})</span>
            </button>
          </div>

          {/* Search & Filters */}
          <div className="flex items-center gap-2 flex-1 sm:flex-initial">
            {activeTab === 'requests' ? (
              <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setRequestFilter('all')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    requestFilter === 'all' ? 'bg-white shadow-xs text-slate-800' : 'text-slate-500'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('pending')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    requestFilter === 'pending' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  معلق ({pendingRequestsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('approved')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    requestFilter === 'approved' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  تم الصرف
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('rejected')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    requestFilter === 'rejected' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  مرفوض
                </button>
              </div>
            ) : activeTab !== 'transfers' ? (
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
              >
                <option value="all">جميع الأقسام</option>
                {departments.map((d, i) => (
                  <option key={i} value={d}>{d}</option>
                ))}
              </select>
            ) : null}

            {/* Search input */}
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                placeholder={activeTab === 'requests' ? 'بحث برقم الطلب أو اسم الصنف أو الطالب...' : 'بحث باسم الصنف أو الكود...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4. Products Table (When activeTab !== 'transfers' && activeTab !== 'requests') */}
      {activeTab !== 'transfers' && activeTab !== 'requests' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          {loading ? (
            <div className="p-12 text-center text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2 text-indigo-500" />
              <p className="text-xs font-bold">جاري تحميل بيانات المخزن الجانبي...</p>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Boxes className="w-12 h-12 mx-auto mb-2 opacity-30 text-slate-500" />
              <p className="text-sm font-bold text-slate-600">لا توجد أصناف مطابقة في هذا التبويب</p>
              <p className="text-xs text-slate-400 mt-1">يمكنك إضافة رصيد للمخزن الجانبي عند شراء فاتورة جديدة أو تحويل كمية من المقر الرئيسي</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-3 px-4">الصنف والكود</th>
                    <th className="py-3 px-4">القسم / التصنيف</th>
                    <th className="py-3 px-4 text-center">المقر الرئيسي 🏢</th>
                    <th className="py-3 px-4 text-center bg-indigo-50/50 text-indigo-900">المخزن الجانبي 🏬</th>
                    <th className="py-3 px-4 text-center">سعر التكلفة</th>
                    <th className="py-3 px-4 text-center">القيمة بالمخزن</th>
                    <th className="py-3 px-4 text-center">إجراءات سريعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const sideQty = Number(p.side_stock_quantity) || 0;
                    const mainQty = Number(p.stock_quantity) || 0;
                    const minStock = Number(p.min_stock) || 5;
                    const isLowInMain = mainQty <= minStock;
                    const hasSideStock = sideQty > 0;
                    const totalVal = sideQty * (Number(p.purchase_price) || 0);

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* Name & Code */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            كود: {p.code} {p.barcode && `| باركود: ${p.barcode}`}
                          </div>
                        </td>

                        {/* Category */}
                        <td className="py-3 px-4 text-slate-600">
                          <span className="px-2 py-0.5 bg-slate-100 rounded-md text-[11px] font-bold">
                            {p.department || p.category || 'عام'}
                          </span>
                        </td>

                        {/* Main Branch Stock */}
                        <td className="py-3 px-4 text-center">
                          <span className={`font-mono font-bold px-2 py-0.5 rounded-full text-xs ${
                            mainQty === 0
                              ? 'bg-rose-100 text-rose-800'
                              : isLowInMain
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {mainQty} {p.unit}
                          </span>
                          {isLowInMain && (
                            <div className="text-[10px] text-amber-600 font-bold mt-0.5">
                              قارب على النفاد
                            </div>
                          )}
                        </td>

                        {/* Side Warehouse Stock */}
                        <td className="py-3 px-4 text-center bg-indigo-50/20">
                          <div className="flex items-center justify-center gap-1.5">
                            <span className={`font-mono font-black text-sm px-2.5 py-0.5 rounded-xl ${
                              hasSideStock 
                                ? 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200' 
                                : 'bg-slate-100 text-slate-400'
                            }`}>
                              {sideQty} {p.unit}
                            </span>
                          </div>
                          {p.has_serial && sideQty > 0 && (
                            <button
                              onClick={() => handleOpenSerials(p)}
                              className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold mt-1 flex items-center justify-center gap-1 mx-auto cursor-pointer"
                            >
                              <Tag className="w-3 h-3" />
                              <span>({p.side_serials_count || sideQty}) سيريال</span>
                            </button>
                          )}
                        </td>

                        {/* Cost Price */}
                        <td className="py-3 px-4 text-center font-mono font-bold text-slate-700">
                          {p.purchase_price ? `${p.purchase_price} ج.م` : '-'}
                        </td>

                        {/* Total Side Value */}
                        <td className="py-3 px-4 text-center font-mono font-bold text-emerald-700">
                          {totalVal > 0 ? `${Math.round(totalVal).toLocaleString('ar-EG')} ج.م` : '-'}
                        </td>

                        {/* Quick Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {sideQty > 0 ? (
                              <button
                                onClick={() => handleOpenTransfer(p, 'side_to_main')}
                                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-all"
                                title="تحويل كمية من المخزن الجانبي إلى المقر الرئيسي"
                              >
                                <span>تحويل للمقر</span>
                                <ArrowRight className="w-3.5 h-3.5 rotate-180" />
                              </button>
                            ) : (
                              <button
                                onClick={() => handleOpenTransfer(p, 'main_to_side')}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                title="إيداع فائض من المقر الرئيسي للمخزن الجانبي"
                              >
                                <span>إيداع بالمخزن</span>
                                <ArrowDownRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4.5 Stock Requests & Storekeeper Approvals (When activeTab === 'requests') */}
      {activeTab === 'requests' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>طلبات صرف وتحويل البضاعة بين المخازن (موافقات أمين المخازن)</span>
            </h3>
            <span className="text-xs text-slate-500 font-mono">
              إجمالي: {filteredRequests.length} طلب
            </span>
          </div>

          {filteredRequests.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <ShieldCheck className="w-12 h-12 mx-auto mb-2 opacity-30 text-emerald-500" />
              <p className="text-sm font-bold text-slate-600">لا توجد طلبات صرف مطابقة في هذا الفلتر</p>
              <p className="text-xs text-slate-400 mt-1">
                عند قيام المدير أو مسؤولي المخزون بطلب كمية من المستودع، تظهر الطلبات هنا فوراً لاعتمادها وصرفها
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-3 px-4">رقم الطلب</th>
                    <th className="py-3 px-4">الصنف</th>
                    <th className="py-3 px-4 text-center">الكمية المطلوبة</th>
                    <th className="py-3 px-4 text-center">مسار الصرف</th>
                    <th className="py-3 px-4">مقدم الطلب</th>
                    <th className="py-3 px-4">ملاحظات الطلب</th>
                    <th className="py-3 px-4 text-center">الحالة</th>
                    <th className="py-3 px-4 text-center">إجراء أمين المخازن</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-indigo-700">
                        <div>{r.request_number}</div>
                        <div className="text-[10px] text-slate-400 font-sans">
                          {r.created_at ? new Date(r.created_at).toLocaleString('ar-EG') : '-'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800">{r.product_name}</div>
                        <div className="text-[10px] font-mono text-slate-400">كود: {r.product_code}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          رصيد المستودع الحالي: <span className="font-bold font-mono">{r.side_stock_quantity || 0}</span> | رصيد المقر: <span className="font-bold font-mono">{r.stock_quantity || 0}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-black text-sm text-slate-900">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2 py-0.5 bg-slate-100 rounded-md text-[11px] font-bold text-slate-700">
                          {r.from_warehouse === 'side' ? '🏬 المخزن الجانبي' : '🏢 المقر الرئيسي'}
                          {' ➔ '}
                          {r.to_warehouse === 'main' ? '🏢 المقر الرئيسي' : '🏬 المخزن الجانبي'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-700">{r.requester_name || 'مسؤول المخزون'}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 text-[11px] max-w-xs">
                        {r.notes || '-'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                          r.status === 'pending' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                          r.status === 'approved' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                          'bg-rose-100 text-rose-800 border border-rose-200'
                        }`}>
                          {r.status === 'pending' && <Clock className="w-3 h-3 text-amber-600" />}
                          {r.status === 'approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                          {r.status === 'rejected' && <X className="w-3 h-3 text-rose-600" />}
                          <span>
                            {r.status === 'pending' ? 'معلق بانتظار الصرف' :
                             r.status === 'approved' ? 'تمت الموافقة والصرف' : 'مرفوض'}
                          </span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {r.status === 'pending' ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              disabled={actionSubmitting}
                              onClick={() => handleRespondStockRequest(r.id, 'approve')}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors disabled:opacity-50"
                              title="اعتماد وصرف الكمية وتحويلها للمقر فوراً"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>موافقة وصرف</span>
                            </button>
                            <button
                              type="button"
                              disabled={actionSubmitting}
                              onClick={() => handleRespondStockRequest(r.id, 'reject')}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                              title="رفض طلب الصرف"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500">
                            <div>بواسطة: <span className="font-bold text-slate-700">{r.storekeeper_name || 'أمين المخازن'}</span></div>
                            {r.storekeeper_notes && (
                              <div className="text-[10px] text-slate-400 italic mt-0.5">"{r.storekeeper_notes}"</div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. Transfer Movement Logs (When activeTab === 'transfers') */}
      {activeTab === 'transfers' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-600" />
              <span>سجل التحويلات وحركات المخزن الجانبي</span>
            </h3>
            <span className="text-xs text-slate-500 font-mono">آخر 200 حركة</span>
          </div>

          {transfers.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <RefreshCw className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-xs font-bold">لا توجد حركات نقل مسجلة حتى الآن</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-3 px-4">رقم الحركة</th>
                    <th className="py-3 px-4">الصنف</th>
                    <th className="py-3 px-4 text-center">الكمية</th>
                    <th className="py-3 px-4 text-center">مسار النقل</th>
                    <th className="py-3 px-4 text-center">النوع</th>
                    <th className="py-3 px-4">الملاحظات</th>
                    <th className="py-3 px-4 text-center">المسؤول والتاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transfers.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-indigo-700">
                        {t.transfer_number}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800">{t.product_name}</div>
                        <div className="text-[10px] font-mono text-slate-400">كود: {t.product_code}</div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-black text-slate-900">
                        {t.quantity} {t.unit}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2 py-0.5 bg-slate-100 rounded-md text-[11px] font-bold text-slate-700">
                          {t.from_warehouse === 'side' ? '🏬 المخزن الجانبي' : t.from_warehouse === 'main' ? '🏢 المقر الرئيسي' : t.from_warehouse}
                          {' ➔ '}
                          {t.to_warehouse === 'main' ? '🏢 المقر الرئيسي' : t.to_warehouse === 'side' ? '🏬 المخزن الجانبي' : t.to_warehouse}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          t.transfer_type === 'transfer' ? 'bg-blue-50 text-blue-700' :
                          t.transfer_type === 'purchase_split' ? 'bg-emerald-50 text-emerald-700' :
                          t.transfer_type === 'settlement' ? 'bg-amber-50 text-amber-700' :
                          'bg-slate-100 text-slate-600'
                        }`}>
                          {t.transfer_type === 'transfer' ? 'تحويل بين مخازن' :
                           t.transfer_type === 'purchase_split' ? 'توريد مشتريات' :
                           t.transfer_type === 'settlement' ? 'تسوية جرد' : 'تعديل رصيد'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 text-[11px]">
                        {t.notes || '-'}
                      </td>
                      <td className="py-3 px-4 text-center text-slate-400 font-mono text-[10px]">
                        <div>{t.user_name || 'المدير'}</div>
                        <div>{t.created_at ? new Date(t.created_at).toLocaleString('ar-EG') : '-'}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: TRANSFER STOCK */}
      <Modal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        title={`تحويل بضاعة: ${selectedProduct?.name || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleExecuteTransfer} className="space-y-4 text-xs">
          {transferError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold">
              {transferError}
            </div>
          )}

          {/* Current Stock Preview */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-2 gap-2 text-center">
            <div className="bg-white p-2 rounded-xl border border-blue-100">
              <span className="text-[11px] text-slate-500 font-bold block">🏢 المقر الرئيسي (متاح للبيع):</span>
              <span className="text-base font-black font-mono text-blue-700">
                {selectedProduct?.stock_quantity} {selectedProduct?.unit}
              </span>
            </div>
            <div className="bg-white p-2 rounded-xl border border-indigo-100">
              <span className="text-[11px] text-slate-500 font-bold block">🏬 المخزن الجانبي (احتياطي):</span>
              <span className="text-base font-black font-mono text-indigo-700">
                {selectedProduct?.side_stock_quantity || 0} {selectedProduct?.unit}
              </span>
            </div>
          </div>

          {/* Direction Selector */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">اتجاه التحويل *</label>
            <div className="space-y-2">
              <label className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                transferDirection === 'side_to_main'
                  ? 'border-blue-500 bg-blue-50/60 ring-2 ring-blue-200'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}>
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modalDir"
                    checked={transferDirection === 'side_to_main'}
                    onChange={() => setTransferDirection('side_to_main')}
                    className="text-blue-600"
                  />
                  <span className="font-bold text-slate-800">📥 طلب بضاعة من المخزن الجانبي إلى المقر الرئيسي</span>
                </div>
                <span className="text-[10px] font-mono text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded">
                  متاح: {selectedProduct?.side_stock_quantity || 0}
                </span>
              </label>

              <label className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                transferDirection === 'main_to_side'
                  ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}>
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modalDir"
                    checked={transferDirection === 'main_to_side'}
                    onChange={() => setTransferDirection('main_to_side')}
                    className="text-indigo-600"
                  />
                  <span className="font-bold text-slate-800">📤 تحويل فائض من المقر الرئيسي إلى المخزن الجانبي</span>
                </div>
                <span className="text-[10px] font-mono text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded">
                  متاح: {selectedProduct?.stock_quantity || 0}
                </span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">الكمية المراد نقلها *</label>
            <input
              type="number"
              min="1"
              max={transferDirection === 'side_to_main' ? (selectedProduct?.side_stock_quantity || 0) : (selectedProduct?.stock_quantity || 0)}
              required
              placeholder="أدخل عدد القطع..."
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-center font-bold text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات التحويل (اختياري)</label>
            <input
              type="text"
              placeholder="سبب التحويل، اسم المستلم..."
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:border-blue-500"
            />
          </div>

          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <span>سيتم إرسال طلب صرف معلق لأمين المخازن، ولن تتغير الأرصدة إلا بعد اعتماده وصرفه.</span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsTransferModalOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={transferSubmitting}
              className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold shadow-md cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{transferSubmitting ? 'جاري إرسال الطلب...' : 'إرسال طلب الصرف لأمين المخازن ⏳'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: SERIALS IN SIDE WAREHOUSE */}
      <Modal
        isOpen={isSerialsModalOpen}
        onClose={() => setIsSerialsModalOpen(false)}
        title={`سيريالات المخزن الجانبي للصنف: ${selectedProduct?.name || ''}`}
        maxWidth="max-w-lg"
      >
        <div className="space-y-3 text-xs">
          {loadingSerials ? (
            <div className="p-8 text-center text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
              <span>جاري استرجاع السيريالات...</span>
            </div>
          ) : productSerials.length === 0 ? (
            <div className="p-8 text-center text-slate-400">
              <Tag className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <span>لا توجد أرقام سيريال مسجلة بالمخزن الجانبي لهذا الصنف</span>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                  <tr className="font-bold text-slate-600">
                    <th className="p-2.5">رقم السيريال</th>
                    <th className="p-2.5 text-center">الموقع</th>
                    <th className="p-2.5 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productSerials.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-bold text-indigo-700">
                        {s.serial_number}
                      </td>
                      <td className="p-2.5 text-center font-bold text-indigo-600">
                        🏬 المخزن الجانبي
                      </td>
                      <td className="p-2.5 text-center">
                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-bold text-[10px]">
                          متاح بالمخزن ✓
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
