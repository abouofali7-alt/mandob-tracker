import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import StatusChangeModal from '../../components/StatusChangeModal';
import ManagerActionModal from '../../components/ManagerActionModal';
import SupplierLocationsModal from '../../components/SupplierLocationsModal';
import { Warehouse } from 'lucide-react';
import { useActionGuard } from '../../utils/actionGuard';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  Building2, Plus, Search, Edit2, Trash2, Phone, MapPin, 
  DollarSign, FileText, CheckCircle2, AlertCircle, Printer, 
  ShoppingBag, ArrowDownLeft, Clock, RefreshCw, X, Receipt
} from 'lucide-react';

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [statusModalSupplier, setStatusModalSupplier] = useState(null);

  // Modals State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    company_name: '',
    phone: '',
    phone2: '',
    address: '',
    initial_balance: 0,
    notes: '',
    status: 'active',
    status_note: ''
  });
  const [formError, setFormError] = useState('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Supplier Ledger Modal
  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerData, setLedgerData] = useState(null);

  // Payment Voucher Modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [locationsModalOpen, setLocationsModalOpen] = useState(false);
  const [selectedSuppForLocations, setSelectedSuppForLocations] = useState(null);
  const [paymentSupplier, setPaymentSupplier] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  const loadSuppliers = async () => {
    setLoading(true);
    try {
      const res = await api.getSuppliers();
      if (res.success) {
        setSuppliers(res.suppliers || []);
      }
    } catch (err) {
      console.error('Error fetching suppliers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  const handleOpenAdd = () => {
    setEditingSupplier(null);
    setFormData({
      name: '',
      company_name: '',
      phone: '',
      phone2: '',
      address: '',
      initial_balance: 0,
      notes: '',
      status: 'active',
      status_note: ''
    });
    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (supplier) => {
    setEditingSupplier(supplier);
    setFormData({
      name: supplier.name || '',
      company_name: supplier.company_name || '',
      phone: supplier.phone || '',
      phone2: supplier.phone2 || '',
      address: supplier.address || '',
      initial_balance: supplier.balance || 0,
      notes: supplier.notes || '',
      status: supplier.status || 'active',
      status_note: supplier.status_note || ''
    });
    setFormError('');
    setIsModalOpen(true);
  };

  // Index of current editing supplier in suppliers list
  const currentSuppIndex = useMemo(() => {
    if (!editingSupplier || !suppliers || suppliers.length === 0) return -1;
    return suppliers.findIndex(s => s.id === editingSupplier.id);
  }, [editingSupplier, suppliers]);

  // Previous supplier target
  const previousSupplierTarget = useMemo(() => {
    if (!suppliers || suppliers.length === 0) return null;
    if (!editingSupplier) {
      // On new supplier form: previous supplier is the last supplier added
      return suppliers[suppliers.length - 1];
    }
    // On existing supplier: previous supplier is the one before it in array
    if (currentSuppIndex > 0) {
      return suppliers[currentSuppIndex - 1];
    }
    return null;
  }, [suppliers, editingSupplier, currentSuppIndex]);

  const isPreviousDisabled = !previousSupplierTarget;

  const handlePreviousSupplier = () => {
    if (!previousSupplierTarget) return;
    setSaveSuccessMsg('');
    handleOpenEdit(previousSupplierTarget);
  };

  const handleSwitchToNew = () => {
    setSaveSuccessMsg('');
    handleOpenAdd();
  };

  const handleSaveAndNext = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setFormError('');
    setSaveSuccessMsg('');

    if (!formData.name.trim()) {
      setFormError('اسم المورد مطلوب');
      return;
    }

    setSubmitting(true);
    try {
      if (editingSupplier) {
        await api.updateSupplier(editingSupplier.id, formData);
        const updatedName = formData.name;
        const freshRes = await api.getSuppliers();
        const freshList = freshRes.suppliers || [];
        setSuppliers(freshList);

        const idx = freshList.findIndex(s => s.id === editingSupplier.id);
        if (idx !== -1 && idx < freshList.length - 1) {
          const nextSupp = freshList[idx + 1];
          handleOpenEdit(nextSupp);
          setSaveSuccessMsg(`تم تحديث بيانات المورد (${updatedName}) بنجاح. انتقلت للمورد التالي في السجل.`);
        } else {
          handleOpenAdd();
          setSaveSuccessMsg(`تم تحديث المورد (${updatedName}) بنجاح! جاهز الآن لإضافة مورد جديد.`);
        }
      } else {
        await api.addSupplier(formData);
        const savedName = formData.name;
        const freshRes = await api.getSuppliers();
        const freshList = freshRes.suppliers || [];
        setSuppliers(freshList);

        handleOpenAdd();
        setSaveSuccessMsg(`✅ تم حفظ المورد "${savedName}" بنجاح! تم تفريغ النموذج لإضافة المورد التالي مباشرة.`);
      }
    } catch (err) {
      setFormError(err.message || 'فشل في حفظ بيانات المورد');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAndClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setFormError('');
    setSaveSuccessMsg('');

    if (!formData.name.trim()) {
      setFormError('اسم المورد مطلوب');
      return;
    }

    setSubmitting(true);
    try {
      if (editingSupplier) {
        await api.updateSupplier(editingSupplier.id, formData);
      } else {
        await api.addSupplier(formData);
      }
      setIsModalOpen(false);
      setEditingSupplier(null);
      await loadSuppliers();
    } catch (err) {
      setFormError(err.message || 'فشل في حفظ بيانات المورد');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = handleSaveAndNext;

  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();

  const handleGuardedEdit = (supplier) => {
    runGuardedAction({
      actionType: 'edit',
      resourceName: 'مورد',
      resourceId: supplier.id,
      resourceTitle: supplier.company_name || supplier.name,
      onAuthorized: () => handleOpenEdit(supplier)
    });
  };

  const handleGuardedDelete = (supplier) => {
    runGuardedAction({
      actionType: 'delete',
      resourceName: 'مورد',
      resourceId: supplier.id,
      resourceTitle: supplier.company_name || supplier.name,
      onAuthorized: () => handleDelete(supplier.id, supplier.company_name || supplier.name)
    });
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`هل أنت متأكد من حذف المورد (${name})؟`)) return;
    try {
      const res = await api.deleteSupplier(id);
      if (res.success) {
        await loadSuppliers();
      } else {
        alert(res.message || 'فشل في حذف المورد');
      }
    } catch (err) {
      alert(err.message || 'لا يمكن حذف المورد لوجود فواتير مرتبطة به');
    }
  };

  const handleOpenLedger = async (supplier) => {
    setLedgerLoading(true);
    setLedgerData(null);
    setLedgerModalOpen(true);
    try {
      const res = await api.getSupplierLedger(supplier.id);
      if (res.success) {
        setLedgerData(res);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleOpenPayment = (supplier) => {
    setPaymentSupplier(supplier);
    setPayAmount(supplier.balance > 0 ? String(supplier.balance) : '');
    setPayMethod('cash');
    setPayNotes('');
    setPaymentModalOpen(true);
  };

  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    if (!payAmount || Number(payAmount) <= 0) {
      alert('يرجى إدخال مبلغ صحيح');
      return;
    }

    setPaying(true);
    try {
      const res = await api.recordSupplierPayment(paymentSupplier.id, {
        amount: Number(payAmount),
        payment_method: payMethod,
        notes: payNotes
      });

      if (res.success) {
        setPaymentModalOpen(false);
        await loadSuppliers();
      } else {
        alert(res.message || 'فشل في تسجيل سند الصرف');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setPaying(false);
    }
  };

  const statusCounts = React.useMemo(() => {
    return {
      all: suppliers.length,
      active: suppliers.filter(s => (s.status || 'active') === 'active').length,
      inactive: suppliers.filter(s => s.status === 'inactive').length
    };
  }, [suppliers]);

  const filteredSuppliers = suppliers.filter(s => {
    const status = s.status || 'active';
    if (statusFilter !== 'all' && status !== statusFilter) return false;

    const q = (debouncedSearch || '').trim().toLowerCase();
    if (!q) return true;
    return (
      (s.name && s.name.toLowerCase().includes(q)) ||
      (s.company_name && s.company_name.toLowerCase().includes(q)) ||
      (s.phone && s.phone.includes(q)) ||
      (s.address && s.address.toLowerCase().includes(q))
    );
  });

  const totalPayables = suppliers.reduce((sum, s) => sum + (Number(s.balance) || 0), 0);
  const suppliersWithDebtCount = suppliers.filter(s => s.balance > 0).length;

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shadow-xs">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">إدارة الموردين والشركات الموردة</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              دليل الموردين، كشوف الحسابات الجارية، وسندات صرف الدفعات والمستحقات الآجلة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadSuppliers}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            onClick={handleOpenAdd}
            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-md shadow-amber-500/25 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مورد جديد</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي الموردين</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{suppliers.length} <span className="text-xs font-normal text-slate-400">مورد</span></div>
          <div className="text-[11px] text-blue-600 font-medium mt-1">شركات وتجار جملة مسجلين</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي المستحقات والديون للموردين</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-rose-600">{totalPayables.toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-rose-600 font-medium mt-1">رصيد آجل بانتظار سداد الدفعات</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">موردون لهم مستحقات جارية</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-600">{suppliersWithDebtCount} <span className="text-xs font-normal text-slate-400">مورد</span></div>
          <div className="text-[11px] text-slate-500 mt-1">حسابات نشطة غير مقفلة</div>
        </div>
      </div>

      {/* 3. Search Bar & Status Filter Ribbon */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم المورد، اسم الشركة، رقم الهاتف، أو العنوان..."
            className="w-full pr-9 pl-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:outline-hidden focus:ring-2 focus:ring-amber-500"
          />
        </div>

        {/* Status Filter Ribbon */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          <span className="text-xs font-bold text-slate-500 ml-1">تصفية الحالة:</span>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              statusFilter === 'all'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span>الكل</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${statusFilter === 'all' ? 'bg-amber-700/60 text-white' : 'bg-slate-200 text-slate-700'}`}>
              {statusCounts.all}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('active')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              statusFilter === 'active'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/60'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>النشط فقط</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${statusFilter === 'active' ? 'bg-emerald-700/60 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
              {statusCounts.active}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('inactive')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              statusFilter === 'inactive'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/60'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            <span>غير النشط</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${statusFilter === 'inactive' ? 'bg-rose-700/60 text-white' : 'bg-rose-100 text-rose-800'}`}>
              {statusCounts.inactive}
            </span>
          </button>
        </div>
      </div>

      {/* 4. Suppliers Grid */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200">
          <RefreshCw className="w-8 h-8 text-amber-600 animate-spin mx-auto mb-2" />
          <p className="text-xs">جاري تحميل قائمة الموردين...</p>
        </div>
      ) : filteredSuppliers.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200 space-y-3">
          <Building2 className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-700">لا يوجد موردون مطابقون للبحث</h3>
          <p className="text-xs max-w-sm mx-auto">
            اضغط على زر "إضافة مورد جديد" أعلاه لتسجيل بيانات أول مورد أو شركة توريد.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSuppliers.map((s) => {
            const hasDebt = s.balance > 0;

            return (
              <div 
                key={s.id} 
                className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:border-amber-300 transition-all flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-base text-slate-900">{s.company_name || s.name}</h3>
                      {s.company_name && <div className="text-xs text-slate-500 mt-0.5 font-medium">المسؤول: {s.name}</div>}
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                        hasDebt ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}>
                        {hasDebt ? `مستحق له: ${Number(s.balance).toLocaleString('ar-EG')} ج.م` : 'خالص ✓'}
                      </span>

                      {/* Clickable Status Badge */}
                      <button
                        type="button"
                        onClick={() => setStatusModalSupplier(s)}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-all shadow-2xs hover:scale-105 cursor-pointer ${
                          (s.status || 'active') === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                        }`}
                        title="اضغط لتغيير حالة المورد (نشط / غير نشط) مع تسجيل السبب"
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${ (s.status || 'active') === 'active' ? 'bg-emerald-500' : 'bg-rose-500' }`} />
                        <span>{(s.status || 'active') === 'active' ? 'نشط' : 'غير نشط'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Status Note Banner (if present) */}
                  {s.status_note && (
                    <div className={`mt-2.5 p-2 rounded-xl text-[11px] font-medium flex items-start gap-1.5 ${
                      (s.status || 'active') === 'active' 
                        ? 'bg-emerald-50/70 text-emerald-800 border border-emerald-100' 
                        : 'bg-rose-50/70 text-rose-800 border border-rose-100'
                    }`}>
                      <span className="font-bold shrink-0">سبب الحالة:</span>
                      <span className="truncate">{s.status_note}</span>
                    </div>
                  )}

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                    {s.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono" dir="ltr">{s.phone}</span>
                        {s.phone2 && <span className="font-mono text-slate-400" dir="ltr">/ {s.phone2}</span>}
                      </div>
                    )}
                    {s.address && (
                      <div className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{s.address}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 pt-1">
                      <ShoppingBag className="w-3.5 h-3.5 text-slate-400" />
                      <span>إجمالي فواتير التوريد: {s.total_purchases_count || 0} فواتير ({Number(s.total_purchases_amount || 0).toLocaleString('ar-EG')} ج.م)</span>
                    </div>
                  </div>
                </div>

                {/* Registered Locations List */}
                {s.locations && s.locations.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100">
                    <div className="text-[10px] font-bold text-slate-400 mb-1 flex items-center justify-between">
                      <span>مستودعات ومواقع المورد ({s.locations.length}):</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {s.locations.map((loc, lIdx) => (
                        <span
                          key={loc.id || lIdx}
                          className={`text-[10px] px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 ${
                            loc.is_default
                              ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Warehouse className="w-2.5 h-2.5 text-indigo-600" />
                          <span className="truncate max-w-[130px]">{loc.name}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSuppForLocations(s);
                        setLocationsModalOpen(true);
                      }}
                      className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                      title="إدارة مستودعات ومواقع المورد (إضافة موقع ثانٍ أو ثالث)"
                    >
                      <Warehouse className="w-3.5 h-3.5 text-indigo-600" />
                      <span>المواقع ({s.locations?.length || 1})</span>
                    </button>

                    <button
                      onClick={() => handleOpenLedger(s)}
                      className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>كشف حساب</span>
                    </button>

                    <button
                      onClick={() => handleOpenPayment(s)}
                      className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>سند صرف</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleGuardedEdit(s)}
                      className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                      title="تعديل بيانات المورد"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleGuardedDelete(s)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                      title="حذف المورد"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: ADD / EDIT SUPPLIER                                        */}
      {/* =================================================================== */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingSupplier ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          {saveSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}
          {editingSupplier && (
            <div className="p-3 bg-indigo-50/80 rounded-2xl border border-indigo-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                  <Warehouse className="w-4 h-4 text-indigo-600" />
                  <span>مواقع ومستودعات هذا المورد ({editingSupplier.locations?.length || 1}):</span>
                </div>
                <div className="text-[11px] text-indigo-700 mt-0.5">
                  يمكنك إضافة مستودع ثانٍ أو مصنع أو فرع توريد للمورد
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSuppForLocations(editingSupplier);
                  setLocationsModalOpen(true);
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إدارة المواقع</span>
              </button>
            </div>
          )}
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">اسم المورد المسؤول *</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              placeholder="مثال: المهندس وائل سالم"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">اسم الشركة / المعرض</label>
            <input
              type="text"
              value={formData.company_name}
              onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              placeholder="مثال: شركة تكنو مصر للأجهزة"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">رقم الهاتف الأساسي</label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
                placeholder="010XXXXXXXX"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">هاتف إضافي</label>
              <input
                type="tel"
                value={formData.phone2}
                onChange={(e) => setFormData({ ...formData, phone2: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
                placeholder="011XXXXXXXX"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">العنوان أو المقر</label>
            <input
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              placeholder="مثال: باب اللوق - مول السستاني"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700">
                {editingSupplier ? 'رصيد المورد الحالي / تعديل الرصيد (ج.م)' : 'رصيد افتتاحي سابق للمورد (إن وجد) ج.م'}
              </label>
              {editingSupplier && (
                <span className="text-[10px] text-amber-600 font-semibold bg-amber-50 px-2 py-0.5 rounded-md">
                  تعديل مباشر للرصيد
                </span>
              )}
            </div>
            <input
              type="number"
              step="0.5"
              min="0"
              value={formData.initial_balance !== undefined ? formData.initial_balance : (formData.balance || '')}
              onChange={(e) => setFormData({ 
                ...formData, 
                initial_balance: e.target.value,
                balance: e.target.value 
              })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-800"
              placeholder="0.00"
            />
            {editingSupplier && (
              <p className="text-[10px] text-slate-400 mt-1">
                تعديل هذا الرقم سيغير رصيد المورد المستحق مباشرة في كشف الحساب والتقارير.
              </p>
            )}
          </div>

          {/* Status Selection & Reason */}
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
            <label className="text-xs font-bold text-slate-700 block">حالة المورد</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, status: 'active' })}
                className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  formData.status === 'active'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                ✓ نشط
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, status: 'inactive' })}
                className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  formData.status === 'inactive'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                ✕ غير نشط
              </button>
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">
                سبب الحالة / ملاحظة التغيير {formData.status === 'inactive' && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                value={formData.status_note || ''}
                onChange={(e) => setFormData({ ...formData, status_note: e.target.value })}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                placeholder={formData.status === 'inactive' ? 'مثال: تم إيقاف التعامل مؤقتاً لتأخر التسليم...' : 'مثال: تم اعتماد المورد للطلبيات الجديدة...'}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">ملاحظات</label>
            <textarea
              rows="2"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
              placeholder="أي ملاحظات حول مواعيد التوريد وطرق السداد..."
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            {/* Left: Previous Supplier Button */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviousSupplier}
                disabled={isPreviousDisabled}
                className={`px-3 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  isPreviousDisabled
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 shadow-xs active:scale-95'
                }`}
                title={editingSupplier ? 'الانتقال للمورد السابق في القائمة' : 'استعراض آخر مورد تمت إضافته'}
              >
                <span>⬅️ السابق</span>
                {previousSupplierTarget && (
                  <span className="hidden md:inline font-mono text-[10px] bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded">
                    ({previousSupplierTarget.name})
                  </span>
                )}
              </button>

              {editingSupplier && (
                <button
                  type="button"
                  onClick={handleSwitchToNew}
                  className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  title="الخروج من المورد السابق وبدء إضافة مورد جديد"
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
                onClick={() => { setIsModalOpen(false); setEditingSupplier(null); setSaveSuccessMsg(''); }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs cursor-pointer"
              >
                إغلاق
              </button>

              <button
                type="button"
                onClick={handleSaveAndClose}
                disabled={submitting}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
                title="حفظ المورد الحالي وإغلاق النافذة"
              >
                💾 حفظ وإنهاء
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer transition-all"
                title={editingSupplier ? 'حفظ التعديلات والانتقال للتالي' : 'حفظ المورد الحالي وتفريغ النموذج لإضافة المورد التالي مباشرة'}
              >
                <span>{submitting ? 'جاري الحفظ...' : (editingSupplier ? 'التالي (تحديث ومتابعة) ➡️' : 'التالي (حفظ وإضافة التالي) ➡️')}</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: SUPPLIER LEDGER STATEMENT (كشف حساب المورد)                 */}
      {/* =================================================================== */}
      <Modal
        isOpen={ledgerModalOpen}
        onClose={() => setLedgerModalOpen(false)}
        title={`كشف حساب المورد: ${ledgerData?.supplier?.company_name || ledgerData?.supplier?.name || ''}`}
        maxWidth="max-w-3xl"
      >
        {ledgerLoading ? (
          <div className="p-8 text-center text-slate-400">
            <RefreshCw className="w-8 h-8 text-amber-600 animate-spin mx-auto mb-2" />
            <p className="text-xs">جاري جلب كشف الحساب والعمليات...</p>
          </div>
        ) : ledgerData ? (
          <div className="space-y-4">
            
            {/* Printable Statement Container */}
            <div id="printable-supplier-ledger" className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-base font-black text-slate-900">كشف حساب مورد تفصيلي</h2>
                  <div className="text-slate-500 font-bold mt-0.5">
                    {ledgerData.supplier.company_name ? `${ledgerData.supplier.company_name} (${ledgerData.supplier.name})` : ledgerData.supplier.name}
                  </div>
                </div>

                <div className="text-left">
                  <div className="text-[11px] text-slate-400">الرصيد الدائن المستحق للمورد:</div>
                  <div className="text-xl font-black text-rose-600">
                    {Number(ledgerData.supplier.balance).toLocaleString('ar-EG')} ج.م
                  </div>
                </div>
              </div>

              {/* Transactions Timeline / Table */}
              <div className="space-y-3">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-indigo-600" />
                  <span>فواتير الشراء والتوريد:</span>
                </h4>

                {ledgerData.purchases.length === 0 ? (
                  <div className="text-slate-400 py-3 text-center bg-slate-50 rounded-xl">لا توجد فواتير شراء سابقة مسجلة.</div>
                ) : (
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                        <th className="py-2 px-3">رقم الفاتورة</th>
                        <th className="py-2 px-3">التاريخ</th>
                        <th className="py-2 px-3">الإجمالي</th>
                        <th className="py-2 px-3">المدفوع</th>
                        <th className="py-2 px-3 text-left">المتبقي الآجل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerData.purchases.map((p, pi) => (
                        <tr key={pi}>
                          <td className="py-2 px-3 font-mono font-bold text-indigo-700">{p.purchase_number}</td>
                          <td className="py-2 px-3 text-slate-500">{new Date(p.created_at).toLocaleDateString('ar-EG')}</td>
                          <td className="py-2 px-3 font-bold">{Number(p.total_amount).toLocaleString('ar-EG')} ج.م</td>
                          <td className="py-2 px-3 text-emerald-600 font-bold">{Number(p.paid_amount).toLocaleString('ar-EG')} ج.م</td>
                          <td className="py-2 px-3 text-left font-black text-rose-600">{Number(p.remaining_amount).toLocaleString('ar-EG')} ج.م</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5 pt-3">
                  <Receipt className="w-4 h-4 text-emerald-600" />
                  <span>سندات صرف الدفعات للمورد:</span>
                </h4>

                {ledgerData.payments.length === 0 ? (
                  <div className="text-slate-400 py-3 text-center bg-slate-50 rounded-xl">لا توجد سندات صرف دفعات مسجلة.</div>
                ) : (
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                        <th className="py-2 px-3">رقم السند</th>
                        <th className="py-2 px-3">التاريخ</th>
                        <th className="py-2 px-3">طريقة الصرف</th>
                        <th className="py-2 px-3">المبلغ المصروف</th>
                        <th className="py-2 px-3 text-left">ملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerData.payments.map((pm, pmi) => (
                        <tr key={pmi}>
                          <td className="py-2 px-3 font-mono font-bold">#PAY-{pm.id}</td>
                          <td className="py-2 px-3 text-slate-500">{new Date(pm.created_at).toLocaleDateString('ar-EG')}</td>
                          <td className="py-2 px-3 font-bold">{pm.payment_method === 'cash' ? '💵 نقداً' : (pm.payment_method === 'wallet' ? '📱 محفظة' : '📝 شيك')}</td>
                          <td className="py-2 px-3 text-emerald-700 font-black">{Number(pm.amount).toLocaleString('ar-EG')} ج.م</td>
                          <td className="py-2 px-3 text-left text-slate-500">{pm.notes || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة كشف الحساب</span>
              </button>
            </div>

          </div>
        ) : null}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: PAYMENT VOUCHER TO SUPPLIER (سند صرف دفعة)                  */}
      {/* =================================================================== */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title={`سند صرف دفعة للمورد: ${paymentSupplier?.company_name || paymentSupplier?.name || ''}`}
        maxWidth="max-w-md"
      >
        {paymentSupplier && (
          <form onSubmit={handleSubmitPayment} className="space-y-4">
            <div className="bg-amber-50 p-3.5 rounded-2xl border border-amber-200 text-xs flex items-center justify-between">
              <div>
                <span className="text-amber-800 font-bold block">الرصيد المستحق حالياً:</span>
                <span className="text-[11px] text-amber-600">مستحقات آجلة للمورد</span>
              </div>
              <span className="text-lg font-black text-rose-600">
                {Number(paymentSupplier.balance).toLocaleString('ar-EG')} ج.م
              </span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">مبلغ الدفعة المنصرفة *</label>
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
              <label className="text-xs font-bold text-slate-700 block mb-1">طريقة الصرف والسداد *</label>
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
              <label className="text-xs font-bold text-slate-700 block mb-1">ملاحظات السند / رقم الإيصال</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                placeholder="مثال: تحويل فودافون كاش - رقم الحوالة 88392"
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
                <span>{paying ? 'جاري التسجيل...' : 'تسجيل سند الصرف وتخفيض الرصيد'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manager Action Authorization Guard Modal */}
      <SupplierLocationsModal
        isOpen={locationsModalOpen}
        onClose={() => setLocationsModalOpen(false)}
        supplier={selectedSuppForLocations}
        onUpdated={loadSuppliers}
      />
      <ManagerActionModal {...guardModal} onClose={closeGuardModal} />

      {/* Status Change Modal with Audit Reason */}
      <StatusChangeModal
        isOpen={!!statusModalSupplier}
        onClose={() => setStatusModalSupplier(null)}
        entityType="supplier"
        item={statusModalSupplier}
        onSuccess={() => {
          setStatusModalSupplier(null);
          loadSuppliers();
        }}
      />

    </div>
  );
}
