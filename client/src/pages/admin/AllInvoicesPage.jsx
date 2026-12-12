import React, { useState, useEffect, useMemo } from 'react';
import { 
  Receipt, ShoppingBag, ShoppingCart, RotateCcw, Wrench, 
  Search, Filter, Calendar, Printer, Eye, ArrowUpRight, 
  ArrowDownLeft, DollarSign, RefreshCw, FileText, CheckCircle2,
  Clock, AlertCircle, Edit, X, Tag, User, Building2, Package
} from 'lucide-react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import SearchableSelect from '../../components/SearchableSelect';
import ManagerActionModal from '../../components/ManagerActionModal';
import { useActionGuard } from '../../utils/actionGuard';
import { useDebounce } from '../../hooks/useDebounce';
import { printInvoiceDocument } from '../../utils/invoicePrinter';
import { formatPaymentMethodSummary, parsePaymentBreakdown, getPaymentMethodLabel } from '../../utils/paymentFormat';

export default function AllInvoicesPage() {
  const [transactions, setTransactions] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [summary, setSummary] = useState({
    totalSales: 0,
    totalPurchases: 0,
    totalReturns: 0,
    totalWorkOrders: 0,
    netFlow: 0
  });
  const [loading, setLoading] = useState(true);
  const [activeTypeTab, setActiveTypeTab] = useState('all'); // 'all' | 'sale' | 'purchase' | 'return' | 'work_order'
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');

  // View / Print Modal state
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [viewTx, setViewTx] = useState(null);
  const [loadingView, setLoadingView] = useState(false);

  // Edit Modal state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editTx, setEditTx] = useState(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Edit Form Fields
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState('cash');
  const [editPaymentStatus, setEditPaymentStatus] = useState('paid');
  const [editPaidAmount, setEditPaidAmount] = useState('');
  const [editDiscountAmount, setEditDiscountAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDueDate, setEditDueDate] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      const [txRes, custRes, suppRes] = await Promise.all([
        api.getAllTransactions(`?type=${activeTypeTab}&search=${encodeURIComponent(debouncedSearch)}`),
        api.getCustomers(),
        api.getSuppliers()
      ]);
      if (txRes.success) {
        setTransactions(txRes.transactions || []);
        if (txRes.summary) setSummary(txRes.summary);
      }
      if (custRes.success) setCustomers(custRes.customers || []);
      if (suppRes.success) setSuppliers(suppRes.suppliers || []);
    } catch (err) {
      console.error('Error loading transactions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTypeTab, debouncedSearch]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    loadData();
  };

  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => {
      if (statusFilter !== 'all' && t.payment_status !== statusFilter) return false;
      return true;
    });
  }, [transactions, statusFilter]);

  // 1. Open View & Print Modal
  const handleOpenView = async (tx) => {
    setViewTx(tx);
    setIsViewModalOpen(true);
    setLoadingView(true);
    try {
      if (tx.type === 'sale') {
        const res = await api.getInvoiceDetails(tx.id);
        if (res.success && res.invoice) {
          setViewTx({ ...tx, full: res.invoice, items: res.invoice.items });
        }
      } else if (tx.type === 'purchase') {
        const res = await api.getPurchaseDetails(tx.id);
        if (res.success && res.purchase) {
          setViewTx({ ...tx, full: res.purchase, items: res.items, serials: res.serials });
        }
      } else if (tx.type === 'return') {
        const res = await api.getReturnDetails(tx.id);
        if (res.success && res.returnInvoice) {
          setViewTx({ ...tx, full: res.returnInvoice, items: res.returnInvoice.items });
        }
      } else if (tx.type === 'work_order') {
        const res = await api.getTripDetails(tx.id);
        if (res.success) {
          setViewTx({ ...tx, full: res.trip || res, items: res.items });
        }
      }
    } catch (err) {
      console.error('Error fetching transaction full details:', err);
    } finally {
      setLoadingView(false);
    }
  };

  // 2. Print Receipt using unified printer engine (thermal & A4 with barcode)
  const handlePrint = (tx, options = {}) => {
    if (!tx) return;
    printInvoiceDocument({
      includeStoreHeader: options.includeStoreHeader,
      printerType: options.printerType,
      invoice: {
        invoice_number: tx.doc_number || tx.invoice_number || `INV-${tx.id}`,
        created_at: tx.date || tx.created_at,
        customer_name: tx.party_name || tx.customer_name || 'عميل نقدي',
        customer_phone: tx.party_phone || tx.customer_phone || '',
        rep_name: tx.rep_name || 'المقر الرئيسي',
        items: tx.items || [],
        subtotal: Math.abs(Number(tx.total_amount) || 0),
        total_amount: Math.abs(Number(tx.total_amount) || 0),
        paid_amount: Number(tx.paid_amount) || 0,
        remaining_amount: Number(tx.remaining_amount) || 0,
        payment_method: tx.payment_method || 'cash',
        payment_breakdown: tx.payment_breakdown || tx.full?.payment_breakdown || [],
        notes: tx.notes
      }
    });
  };

  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();

  const handleGuardedEdit = (tx) => {
    runGuardedAction({
      actionType: 'edit',
      resourceName: 'فاتورة / حركة مالية',
      resourceId: tx.id,
      resourceTitle: tx.doc_number,
      onAuthorized: () => handleOpenEdit(tx)
    });
  };

  // 3. Open Edit Modal
  const handleOpenEdit = async (tx) => {
    setEditTx(tx);
    setEditError('');
    setIsEditModalOpen(true);
    setLoadingEdit(true);

    try {
      if (tx.type === 'sale') {
        const res = await api.getInvoiceDetails(tx.id);
        const inv = res.success ? res.invoice : tx;
        setEditCustomerId(inv.customer_id ? String(inv.customer_id) : '');
        setEditPaymentMethod(inv.payment_method || 'cash');
        setEditPaymentStatus(inv.payment_status || 'paid');
        setEditPaidAmount(inv.paid_amount !== undefined ? String(inv.paid_amount) : '');
        setEditDiscountAmount(inv.discount_amount !== undefined ? String(inv.discount_amount) : '0');
        setEditNotes(inv.notes || '');
        setEditDueDate(inv.due_date || '');
      } else {
        setEditNotes(tx.notes || '');
        setEditPaymentMethod(tx.payment_method || 'cash');
        setEditPaymentStatus(tx.payment_status || 'paid');
        setEditPaidAmount(tx.paid_amount !== undefined ? String(tx.paid_amount) : '');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingEdit(false);
    }
  };

  // 4. Save Edit Form
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTx) return;

    setSubmittingEdit(true);
    setEditError('');

    try {
      if (editTx.type === 'sale') {
        const res = await api.updateInvoice(editTx.id, {
          customer_id: editCustomerId ? Number(editCustomerId) : null,
          payment_method: editPaymentMethod,
          payment_status: editPaymentStatus,
          paid_amount: editPaidAmount !== '' ? Number(editPaidAmount) : undefined,
          discount_amount: editDiscountAmount !== '' ? Number(editDiscountAmount) : 0,
          due_date: editDueDate || null,
          notes: editNotes
        });

        if (res.success) {
          setIsEditModalOpen(false);
          await loadData();
        } else {
          setEditError(res.message || 'فشل في تحديث بيانات الفاتورة');
        }
      } else {
        // Generic notes update or notice
        alert('يمكنك تعديل فواتير الشراء والمرتجعات من صفحاتها المتخصصة أو تم حفظ الملاحظات');
        setIsEditModalOpen(false);
      }
    } catch (err) {
      console.error(err);
      setEditError(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const getTypeBadge = (type) => {
    switch (type) {
      case 'sale':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <ShoppingCart className="w-3 h-3" />
            <span>فاتورة بيع</span>
          </span>
        );
      case 'purchase':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
            <ShoppingBag className="w-3 h-3" />
            <span>فاتورة شراء</span>
          </span>
        );
      case 'return':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <RotateCcw className="w-3 h-3" />
            <span>مرتجع مبيعات</span>
          </span>
        );
      case 'work_order':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
            <Wrench className="w-3 h-3" />
            <span>أمر شغل / صيانة</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
            <Receipt className="w-3 h-3" />
            <span>{type}</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">سجل الفواتير والحركات المجمع</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              دفتر الأستاذ الموحد: فواتير البيع، الشراء، المرتجعات، وأوامر الشغل مع إمكانية المعاينة والطباعة والتعديل
            </p>
          </div>
        </div>

        <button
          onClick={loadData}
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>تحديث السجل</span>
        </button>
      </div>

      {/* 2. Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">إجمالي المبيعات</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShoppingCart className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-black text-emerald-700 mt-2 font-mono">
            {summary.totalSales.toLocaleString('ar-EG')} <span className="text-[10px] font-sans text-slate-400">ج.م</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">إجمالي المشتريات</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-black text-indigo-700 mt-2 font-mono">
            {summary.totalPurchases.toLocaleString('ar-EG')} <span className="text-[10px] font-sans text-slate-400">ج.م</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">إجمالي المرتجعات</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-black text-rose-700 mt-2 font-mono">
            {summary.totalReturns.toLocaleString('ar-EG')} <span className="text-[10px] font-sans text-slate-400">ج.م</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">صافي التدفق</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className={`text-xl font-black mt-2 font-mono ${summary.netFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
            {summary.netFlow.toLocaleString('ar-EG')} <span className="text-[10px] font-sans text-slate-400">ج.م</span>
          </div>
        </div>
      </div>

      {/* 3. Type Tabs & Filter Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
        {/* Type Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            onClick={() => setActiveTypeTab('all')}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTypeTab === 'all' 
                ? 'bg-slate-900 text-white shadow-xs' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            📋 كل الحركات والفواتير
          </button>
          <button
            onClick={() => setActiveTypeTab('sale')}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTypeTab === 'sale' 
                ? 'bg-emerald-600 text-white shadow-xs' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>فواتير البيع</span>
          </button>
          <button
            onClick={() => setActiveTypeTab('purchase')}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTypeTab === 'purchase' 
                ? 'bg-indigo-600 text-white shadow-xs' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>فواتير الشراء</span>
          </button>
          <button
            onClick={() => setActiveTypeTab('return')}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTypeTab === 'return' 
                ? 'bg-rose-600 text-white shadow-xs' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>فواتير المرتجع</span>
          </button>
          <button
            onClick={() => setActiveTypeTab('work_order')}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTypeTab === 'work_order' 
                ? 'bg-amber-600 text-white shadow-xs' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>أوامر الشغل والرحلات</span>
          </button>
        </div>

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row items-center gap-3 pt-2 border-t border-slate-100">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
            <input
              type="text"
              placeholder="بحث برقم المستند، العميل، المورد، المندوب، أو الملاحظات..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pr-10 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          <button
            type="submit"
            className="w-full sm:w-auto px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer"
          >
            تطبيق البحث
          </button>
        </form>
      </div>

      {/* 4. Transactions Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs font-bold">جاري تحميل سجل الفواتير والحركات...</div>
        ) : filteredTransactions.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-700">لا توجد حركات مسجلة تطابق البحث</div>
            <p className="text-xs text-slate-400 mt-1">جرب تغيير نوع الفاتورة أو شروط البحث</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200/80">
                <tr>
                  <th className="py-3 px-4">نوع الحركة</th>
                  <th className="py-3 px-4">رقم المستند</th>
                  <th className="py-3 px-4">الطرف المعني (عميل / مورد)</th>
                  <th className="py-3 px-4">المسؤول / المندوب</th>
                  <th className="py-3 px-4 text-center">طريقة الدفع</th>
                  <th className="py-3 px-4 text-center">إجمالي القيمة</th>
                  <th className="py-3 px-4 text-center">المدفوع / المحصل</th>
                  <th className="py-3 px-4 text-center">التاريخ</th>
                  <th className="py-3 px-4 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.map((t, idx) => {
                  const amountColor = t.type === 'sale' 
                    ? 'text-emerald-700' 
                    : t.type === 'purchase' 
                    ? 'text-indigo-700' 
                    : t.type === 'return' 
                    ? 'text-rose-700' 
                    : 'text-amber-700';

                  return (
                    <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        {getTypeBadge(t.type)}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                        {t.doc_number}
                        {t.is_direct_sale === 1 && (
                          <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-md mr-1.5 font-sans">
                            كاشير POS
                          </span>
                        )}
                        {t.type === 'sale' && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md mr-1 font-sans ${
                            t.sale_type === 'wholesale' 
                              ? 'bg-blue-100 text-blue-800' 
                              : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {t.sale_type === 'wholesale' ? 'جملة 🏢' : 'قطاعي 🛒'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{t.party_name}</div>
                        {t.party_business && (
                          <div className="text-[10px] text-slate-500">{t.party_business}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-medium">
                        {t.rep_name}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="text-[11px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full inline-block font-bold">
                          {formatPaymentMethodSummary(t.payment_method, t.payment_breakdown)}
                        </span>
                      </td>
                      <td className={`py-3.5 px-4 text-center font-black font-mono text-sm ${amountColor}`}>
                        {Math.abs(Number(t.total_amount) || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono text-slate-700">
                        {Number(t.paid_amount || 0).toLocaleString('ar-EG')} ج.م
                        {Number(t.remaining_amount) > 0 && (
                          <div className="text-[10px] text-rose-600 font-bold">
                            متبقي: {Number(t.remaining_amount).toLocaleString('ar-EG')} ج.م
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-500 font-mono text-[11px]">
                        {new Date(t.date).toLocaleDateString('ar-EG')}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenView(t)}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1"
                            title="معاينة وتفاصيل وطباعة"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض وطباعة</span>
                          </button>
                          
                          <button
                            onClick={() => handleGuardedEdit(t)}
                            className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 border border-amber-200"
                            title="تعديل بيانات الفاتورة"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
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

      {/* ======================================================= */}
      {/* MODAL 1: VIEW & PRINT DETAILS (عرض وطباعة الفاتورة)     */}
      {/* ======================================================= */}
      <Modal
        isOpen={isViewModalOpen}
        onClose={() => setIsViewModalOpen(false)}
        title={viewTx ? `تفاصيل المستند (${viewTx.doc_number})` : 'معاينة الفاتورة'}
        maxWidth="max-w-3xl"
      >
        {loadingView ? (
          <div className="p-8 text-center text-slate-400 text-xs font-bold">جاري تحميل بيانات الفاتورة...</div>
        ) : viewTx && (
          <div className="space-y-4">
            {/* Header info */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 text-xs">
              <div>
                <span className="text-slate-400 font-bold block">نوع المستند:</span>
                <span className="font-bold text-slate-800">{getTypeBadge(viewTx.type)}</span>
              </div>
              <div>
                <span className="text-slate-400 font-bold block">الطرف المعني:</span>
                <span className="font-bold text-slate-900">{viewTx.party_name}</span>
              </div>
              <div>
                <span className="text-slate-400 font-bold block">المسؤول:</span>
                <span className="font-bold text-slate-700">{viewTx.rep_name}</span>
              </div>
              <div className="text-left font-mono">
                <span className="text-slate-400 font-bold block">التاريخ:</span>
                <span className="font-bold text-slate-700">{new Date(viewTx.date).toLocaleString('ar-EG')}</span>
              </div>
            </div>

            {/* Location display if available */}
            {Boolean(viewTx.customer_location_name || viewTx.supplier_location_name || viewTx.customer_location_address || viewTx.supplier_location_address) && (
              <div className="bg-blue-50/70 p-3 rounded-2xl border border-blue-200/80 text-xs text-blue-950 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-blue-600 font-bold">📍 موقع / فرع المعاملة:</span>
                  <span className="font-bold">{viewTx.customer_location_name || viewTx.supplier_location_name || 'المقر الرئيسي'}</span>
                </div>
                {(viewTx.customer_location_address || viewTx.supplier_location_address) && (
                  <span className="text-slate-600 font-medium">({viewTx.customer_location_address || viewTx.supplier_location_address})</span>
                )}
              </div>
            )}

            {/* Items Table if available */}
            {viewTx.items && viewTx.items.length > 0 && (
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="p-2.5">الصنف / البيان</th>
                      <th className="p-2.5 text-center">الكمية</th>
                      <th className="p-2.5 text-center">السعر</th>
                      <th className="p-2.5 text-left">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewTx.items.map((it, idx) => {
                      const itemTotal = it.total_price || it.total_cost || it.total_refund || ((it.quantity || 1) * (it.unit_price || it.unit_cost || 0));
                      const serials = it.serial_numbers ? (Array.isArray(it.serial_numbers) ? it.serial_numbers : [it.serial_numbers]) : [];

                      return (
                        <tr key={idx}>
                          <td className="p-2.5">
                            <div className="font-bold text-slate-800">{it.product_name || it.name}</div>
                            {serials.length > 0 && (
                              <div className="text-[10px] text-indigo-700 font-mono mt-0.5 flex items-center gap-1">
                                <Tag className="w-2.5 h-2.5" />
                                <span>سيريال: {serials.join(', ')}</span>
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-center font-bold">{it.quantity || 1} {it.unit || ''}</td>
                          <td className="p-2.5 text-center font-mono">{Number(it.unit_price || it.unit_cost || 0).toLocaleString('ar-EG')} ج.م</td>
                          <td className="p-2.5 text-left font-black font-mono text-slate-900">{Number(itemTotal).toLocaleString('ar-EG')} ج.م</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Financial Summary */}
            <div className="bg-slate-900 text-white p-4 rounded-2xl space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">إجمالي قيمة الفاتورة:</span>
                <span className="text-base font-black font-mono text-white">{Math.abs(Number(viewTx.total_amount) || 0).toLocaleString('ar-EG')} ج.م</span>
              </div>
              <div className="flex items-center justify-between text-emerald-400 font-bold">
                <span>المبلغ المسدد / المحصل ({getPaymentMethodLabel(viewTx.payment_method)}):</span>
                <span className="font-mono">{Number(viewTx.paid_amount || 0).toLocaleString('ar-EG')} ج.م</span>
              </div>
              {viewTx.payment_method === 'split' && parsePaymentBreakdown(viewTx.payment_breakdown || viewTx.full?.payment_breakdown).length > 0 && (
                <div className="bg-slate-800/80 rounded-xl p-2 space-y-1 text-[11px] border border-slate-700">
                  {parsePaymentBreakdown(viewTx.payment_breakdown || viewTx.full?.payment_breakdown).map((leg, i) => (
                    <div key={i} className="flex items-center justify-between text-slate-200">
                      <span>• {getPaymentMethodLabel(leg.method)}</span>
                      <span className="font-mono font-bold text-emerald-300">{Number(leg.amount).toLocaleString('ar-EG')} ج.م</span>
                    </div>
                  ))}
                </div>
              )}
              {Number(viewTx.remaining_amount) > 0 && (
                <div className="flex items-center justify-between text-amber-400 font-bold border-t border-white/10 pt-1.5">
                  <span>المتبقي على الحساب (آجل):</span>
                  <span className="font-mono">{Number(viewTx.remaining_amount).toLocaleString('ar-EG')} ج.م</span>
                </div>
              )}
            </div>

            {viewTx.notes && (
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-600 border border-slate-200/60">
                <b className="text-slate-800">ملاحظات: </b> {viewTx.notes}
              </div>
            )}

            {/* Buttons */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsViewModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => handlePrint(viewTx)}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة الفاتورة</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrint(viewTx, { includeStoreHeader: false })}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
                title="طباعة بدون اسم المقر وعنوانه"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة بدون المقر</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrint(viewTx, { printerType: 'a4' })}
                className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
                title="طباعة بتصميم مستند A4 كامل"
              >
                <FileText className="w-4 h-4" />
                <span>طباعة A4</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ======================================================= */}
      {/* MODAL 2: EDIT TRANSACTION (تعديل بيانات الفاتورة)        */}
      {/* ======================================================= */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={editTx ? `تعديل الفاتورة (${editTx.doc_number})` : 'تعديل الفاتورة'}
        maxWidth="max-w-lg"
      >
        {loadingEdit ? (
          <div className="p-8 text-center text-slate-400 text-xs font-bold">جاري تحميل بيانات الفاتورة للتعديل...</div>
        ) : editTx && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            {editError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            {editTx.type === 'sale' ? (
              <>
                {/* Customer selection */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">العميل صاحب الفاتورة</label>
                  <SearchableSelect
                    options={[
                      { value: '', label: '-- عميل نقدي عام (بدون حساب) --' },
                      ...customers.map(c => ({
                        value: c.id,
                        label: `${c.name} ${c.business_name ? `(${c.business_name})` : ''}`,
                        sublabel: c.phone || c.address || ''
                      }))
                    ]}
                    value={editCustomerId}
                    onChange={(val) => setEditCustomerId(val ? String(val) : '')}
                    placeholder="-- اختر العميل --"
                    searchPlaceholder="ابحث باسم العميل أو الشركة..."
                    clearable={false}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">طريقة الدفع</label>
                    <SearchableSelect
                      options={[
                        { value: 'cash', label: '💵 نقداً (كاش)' },
                        { value: 'credit', label: '⏳ آجل على الحساب' },
                        { value: 'partial', label: '⚖️ سداد جزئي' },
                        { value: 'instapay', label: '📱 إنستاباي' },
                        { value: 'vodafone_cash', label: '📱 فودافون كاش' }
                      ]}
                      value={editPaymentMethod}
                      onChange={(val) => setEditPaymentMethod(val || 'cash')}
                      placeholder="طريقة الدفع"
                      searchPlaceholder="ابحث في طرق الدفع..."
                      clearable={false}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">حالة السداد</label>
                    <SearchableSelect
                      options={[
                        { value: 'paid', label: 'مدفوع بالكامل ✓' },
                        { value: 'partial', label: 'سداد جزئي ⏳' },
                        { value: 'credit', label: 'آجل بالكامل ❌' }
                      ]}
                      value={editPaymentStatus}
                      onChange={(val) => setEditPaymentStatus(val || 'paid')}
                      placeholder="حالة السداد"
                      searchPlaceholder="ابحث في الحالات..."
                      clearable={false}
                    />
                  </div>
                </div>

                {editPaymentStatus === 'partial' && (
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">المبلغ المحصل الآن (ج.م)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={editPaidAmount}
                      onChange={(e) => setEditPaidAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold font-mono"
                      placeholder="أدخل المبلغ المحصل فعلياً..."
                    />
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">قيمة الخصم المعتمد (ج.م)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editDiscountAmount}
                    onChange={(e) => setEditDiscountAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold font-mono"
                    placeholder="0.00"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">تاريخ استحقاق المتبقي (اختياري)</label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
              </>
            ) : (
              <div className="p-3 bg-amber-50 text-amber-800 rounded-xl text-xs">
                ℹ️ لتعديل الأصناف والكميات الكاملة لفواتير الشراء والمرتجعات يرجى استخدام شاشات المشتريات والمرتجعات المخصصة لحماية سلامة المخازن والسيريالات.
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">ملاحظات الفاتورة:</label>
              <textarea
                rows="2"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                placeholder="أدخل أي ملاحظات للتعديل..."
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingEdit}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submittingEdit ? 'جاري الحفظ...' : 'حفظ تعديلات الفاتورة'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manager Action Authorization Guard Modal */}
      <ManagerActionModal {...guardModal} onClose={closeGuardModal} />

    </div>
  );
}
