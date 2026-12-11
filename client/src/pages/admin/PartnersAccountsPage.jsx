import React, { useState, useEffect, useMemo } from 'react';
import { Calculator } from 'lucide-react';
import { 
  Building2, Users, Wallet, Landmark, ArrowUpRight, ArrowDownLeft, 
  Coins, Plus, RefreshCw, AlertCircle, CheckCircle2, Search, 
  FileText, TrendingUp, TrendingDown, DollarSign, Calendar, 
  Phone, Percent, Scale, Package, ShieldCheck, Edit, Trash2,
  X, Check, Printer, ChevronRight, Layers, ArrowRightLeft, Sparkles,
  Receipt, HandCoins, CreditCard, Smartphone, CheckCheck
} from 'lucide-react';
import { api, socket } from '../../services/api';
import Modal from '../../components/Modal';
import CashDrawerAndSafeSection from '../../components/CashDrawerAndSafeSection';

export default function PartnersAccountsPage() {
  const [hubData, setHubData] = useState(null);
  const [expensesHubData, setExpensesHubData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState('drawer'); // 'drawer' | 'partners' | 'expenses_advances' | 'treasury' | 'inventory_debts'

  // Expenses & Advances view subtab and filters
  const [expensesSubTab, setExpensesSubTab] = useState('advances'); // 'advances' | 'settlements' | 'tree'
  const [methodFilter, setMethodFilter] = useState('all');
  const [expenseSearch, setExpenseSearch] = useState('');

  // Modals state
  const [showPartnerModal, setShowPartnerModal] = useState(false);
  const [editingPartner, setEditingPartner] = useState(null);
  const [partnerForm, setPartnerForm] = useState({
    name: '',
    phone: '',
    share_percentage: '',
    initial_capital: '',
    notes: ''
  });
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

  const [showTxModal, setShowTxModal] = useState(false);
  const [selectedPartnerForTx, setSelectedPartnerForTx] = useState(null);
  const [txForm, setTxForm] = useState({
    type: 'withdrawal', // 'capital_deposit' | 'withdrawal' | 'profit_distribution'
    amount: '',
    payment_method: 'cash',
    notes: ''
  });

  const [showStatementModal, setShowStatementModal] = useState(false);
  const [selectedPartnerForStatement, setSelectedPartnerForStatement] = useState(null);
  const [statementData, setStatementData] = useState(null);
  const [statementLoading, setStatementLoading] = useState(false);

  // Direct Advance Modal State
  const [showDirectAdvanceModal, setShowDirectAdvanceModal] = useState(false);
  const [directAdvanceForm, setDirectAdvanceForm] = useState({
    employee_id: '',
    amount: '',
    advance_date: new Date().toISOString().slice(0, 10),
    payment_method: 'cash',
    reason: '',
    notes: ''
  });

  // Direct Salary Settlement Modal State
  const [showDirectSettlementModal, setShowDirectSettlementModal] = useState(false);
  const [directSettlementForm, setDirectSettlementForm] = useState({
    employee_id: '',
    month: new Date().toISOString().slice(0, 7),
    basic_salary: 0,
    total_commissions: 0,
    total_advances: 0,
    total_deductions: 0,
    net_salary: 0,
    paid_amount: '',
    payment_method: 'cash',
    notes: '',
    use_server_calculation: false
  });
  const [employeesList, setEmployeesList] = useState([]);

  const [actionLoading, setActionLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState(null);

  const loadHub = async () => {
    try {
      setLoading(true);
      setError(null);
      const [res, expRes, empRes] = await Promise.all([
        api.getPartnersHubOverview(),
        api.getExpensesHub(),
        api.getEmployees().catch(() => ({ success: false, employees: [] }))
      ]);

      if (res && res.success) {
        setHubData(res.hub);
      } else {
        setError(res?.message || 'فشل في تحميل بيانات المركز المالي');
      }

      if (expRes && expRes.success) {
        setExpensesHubData(expRes);
      }

      if (empRes && empRes.success) {
        setEmployeesList(empRes.employees || []);
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالسيرفر');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHub();

    const handleRealtimeUpdate = () => {
      loadHub();
    };

    socket.on('cash-drawer-updated', handleRealtimeUpdate);
    socket.on('employee-advances-updated', handleRealtimeUpdate);
    socket.on('salary-settled', handleRealtimeUpdate);
    socket.on('expenses_updated', handleRealtimeUpdate);

    return () => {
      socket.off('cash-drawer-updated', handleRealtimeUpdate);
      socket.off('employee-advances-updated', handleRealtimeUpdate);
      socket.off('salary-settled', handleRealtimeUpdate);
      socket.off('expenses_updated', handleRealtimeUpdate);
    };
  }, []);

  const triggerSuccess = (msg) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  const partnersList = hubData?.partners || [];

  // Index of current editing partner in partners list
  const currentPartnerIndex = useMemo(() => {
    if (!editingPartner || !partnersList || partnersList.length === 0) return -1;
    return partnersList.findIndex(p => p.id === editingPartner.id);
  }, [editingPartner, partnersList]);

  // Previous partner target
  const previousPartnerTarget = useMemo(() => {
    if (!partnersList || partnersList.length === 0) return null;
    if (!editingPartner) {
      // On new partner form: previous partner is the last partner added
      return partnersList[partnersList.length - 1];
    }
    // On existing partner: previous partner is the one before it in array
    if (currentPartnerIndex > 0) {
      return partnersList[currentPartnerIndex - 1];
    }
    return null;
  }, [partnersList, editingPartner, currentPartnerIndex]);

  const isPreviousDisabled = !previousPartnerTarget;

  const handleOpenAddPartner = () => {
    setEditingPartner(null);
    setPartnerForm({ name: '', phone: '', share_percentage: '', initial_capital: '', notes: '' });
    setSaveSuccessMsg('');
    setShowPartnerModal(true);
  };

  const handleOpenEditPartner = (partner) => {
    setEditingPartner(partner);
    setPartnerForm({
      name: partner.name || '',
      phone: partner.phone || '',
      share_percentage: partner.share_percentage || '',
      initial_capital: partner.initial_capital || '',
      notes: partner.notes || ''
    });
    setSaveSuccessMsg('');
    setShowPartnerModal(true);
  };

  const handlePreviousPartner = () => {
    if (!previousPartnerTarget) return;
    setSaveSuccessMsg('');
    handleOpenEditPartner(previousPartnerTarget);
  };

  const handleSwitchToNewPartner = () => {
    setSaveSuccessMsg('');
    handleOpenAddPartner();
  };

  // 1. Partner Add / Edit Next & Save Handlers
  const handlePartnerSaveAndNext = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!partnerForm.name.trim()) return;

    try {
      setActionLoading(true);
      setSaveSuccessMsg('');

      if (editingPartner) {
        await api.updatePartner(editingPartner.id, {
          name: partnerForm.name,
          phone: partnerForm.phone,
          share_percentage: parseFloat(partnerForm.share_percentage) || 0,
          notes: partnerForm.notes
        });
        const updatedName = partnerForm.name;
        const freshRes = await api.getPartnersHubOverview();
        if (freshRes && freshRes.success) {
          setHubData(freshRes.hub);
          const freshList = freshRes.hub?.partners || [];
          const idx = freshList.findIndex(p => p.id === editingPartner.id);
          if (idx !== -1 && idx < freshList.length - 1) {
            handleOpenEditPartner(freshList[idx + 1]);
            setSaveSuccessMsg(`تم تحديث بيانات الشريك (${updatedName}) بنجاح. انتقلت للشريك التالي.`);
          } else {
            handleOpenAddPartner();
            setSaveSuccessMsg(`تم تحديث الشريك (${updatedName}) بنجاح! جاهز الآن لإضافة شريك جديد.`);
          }
        }
      } else {
        await api.addPartner({
          name: partnerForm.name,
          phone: partnerForm.phone,
          share_percentage: parseFloat(partnerForm.share_percentage) || 0,
          initial_capital: parseFloat(partnerForm.initial_capital) || 0,
          notes: partnerForm.notes
        });
        const savedName = partnerForm.name;
        const freshRes = await api.getPartnersHubOverview();
        if (freshRes && freshRes.success) {
          setHubData(freshRes.hub);
        }
        handleOpenAddPartner();
        setSaveSuccessMsg(`✅ تم حفظ الشريك "${savedName}" بنجاح! تم تفريغ النموذج لإضافة الشريك التالي مباشرة.`);
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء حفظ الشريك');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePartnerSaveAndClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!partnerForm.name.trim()) return;

    try {
      setActionLoading(true);
      setSaveSuccessMsg('');

      if (editingPartner) {
        await api.updatePartner(editingPartner.id, {
          name: partnerForm.name,
          phone: partnerForm.phone,
          share_percentage: parseFloat(partnerForm.share_percentage) || 0,
          notes: partnerForm.notes
        });
        triggerSuccess('تم تحديث بيانات الشريك بنجاح');
      } else {
        await api.addPartner({
          name: partnerForm.name,
          phone: partnerForm.phone,
          share_percentage: parseFloat(partnerForm.share_percentage) || 0,
          initial_capital: parseFloat(partnerForm.initial_capital) || 0,
          notes: partnerForm.notes
        });
        triggerSuccess('تم إضافة الشريك بنجاح');
      }
      setShowPartnerModal(false);
      setEditingPartner(null);
      setPartnerForm({ name: '', phone: '', share_percentage: '', initial_capital: '', notes: '' });
      loadHub();
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء حفظ الشريك');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePartnerSubmit = handlePartnerSaveAndNext;

  // 2. Partner Delete
  const handleDeletePartner = async (partner) => {
    if (!window.confirm(`هل أنت متأكد من حذف الشريك (${partner.name})؟`)) return;
    try {
      setActionLoading(true);
      await api.deletePartner(partner.id);
      triggerSuccess('تم حذف الشريك بنجاح');
      loadHub();
    } catch (err) {
      alert(err.message || 'فشل في حذف الشريك');
    } finally {
      setActionLoading(false);
    }
  };

  // 3. Record Transaction Submit
  const handleTxSubmit = async (e) => {
    e.preventDefault();
    if (!selectedPartnerForTx || !txForm.amount) return;

    try {
      setActionLoading(true);
      await api.recordPartnerTransaction(selectedPartnerForTx.id, {
        type: txForm.type,
        amount: parseFloat(txForm.amount),
        payment_method: txForm.payment_method,
        notes: txForm.notes
      });
      triggerSuccess('تم تسجيل الحركة المالية بنجاح');
      setShowTxModal(false);
      setSelectedPartnerForTx(null);
      setTxForm({ type: 'withdrawal', amount: '', payment_method: 'cash', notes: '' });
      loadHub();
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء تسجيل الحركة');
    } finally {
      setActionLoading(false);
    }
  };

  // 4. View Statement
  const handleOpenStatement = async (partner) => {
    setSelectedPartnerForStatement(partner);
    setShowStatementModal(true);
    setStatementLoading(true);
    try {
      const res = await api.getPartnerTransactions(partner.id);
      if (res.success) {
        setStatementData(res);
      }
    } catch (err) {
      alert(err.message || 'فشل في تحميل كشف الحساب');
    } finally {
      setStatementLoading(false);
    }
  };

  // Direct Advance Submit
  const handleDirectAdvanceSubmit = async (e) => {
    e.preventDefault();
    if (!directAdvanceForm.employee_id) {
      alert('يرجى اختيار الموظف');
      return;
    }
    const amt = parseFloat(directAdvanceForm.amount);
    if (isNaN(amt) || amt <= 0) {
      alert('يرجى إدخال مبلغ صحيح للسلفة');
      return;
    }

    try {
      setActionLoading(true);
      await api.createEmployeeAdvance(directAdvanceForm.employee_id, {
        amount: amt,
        advance_date: directAdvanceForm.advance_date,
        payment_method: directAdvanceForm.payment_method,
        reason: directAdvanceForm.reason,
        notes: directAdvanceForm.notes
      });
      triggerSuccess(`تم تسجيل وصرف سلفة بقيمة ${amt} ج.م بنجاح`);
      setShowDirectAdvanceModal(false);
      setDirectAdvanceForm({
        employee_id: '',
        amount: '',
        advance_date: new Date().toISOString().slice(0, 10),
        payment_method: 'cash',
        reason: '',
        notes: ''
      });
      loadHub();
    } catch (err) {
      alert(err.message || 'فشل في تسجيل السلفة');
    } finally {
      setActionLoading(false);
    }
  };

  // Fill the settlement form from the server-computed payroll (attendance, commissions,
  // advances and deductions of the chosen month) instead of typing numbers by hand.
  const autoFillSettlement = async () => {
    if (!directSettlementForm.employee_id) {
      alert('يرجى اختيار الموظف أولاً');
      return;
    }
    try {
      setActionLoading(true);
      const res = await api.getEmployeePayroll(directSettlementForm.employee_id, directSettlementForm.month);
      if (!res || !res.success || !res.payroll) throw new Error('تعذر احتساب المرتب');
      const payroll = res.payroll;
      setDirectSettlementForm((prev) => ({
        ...prev,
        basic_salary: payroll.basic_salary,
        total_commissions: payroll.commissions_total,
        total_advances: payroll.advances_total,
        total_deductions: payroll.deductions_total,
        net_salary: payroll.net_salary,
        paid_amount: String(payroll.net_salary),
        use_server_calculation: true
      }));
      triggerSuccess(`تم الاحتساب من السجلات — الصافي ${payroll.net_salary.toLocaleString()} ج.م`);
    } catch (err) {
      alert(err.message || 'تعذر احتساب المرتب');
    } finally {
      setActionLoading(false);
    }
  };

  // Direct Settlement Submit
  const handleDirectSettlementSubmit = async (e) => {
    e.preventDefault();
    if (!directSettlementForm.employee_id) {
      alert('يرجى اختيار الموظف');
      return;
    }

    try {
      setActionLoading(true);
      const paid = parseFloat(directSettlementForm.paid_amount) || parseFloat(directSettlementForm.net_salary);
      await api.settleEmployeeSalary(directSettlementForm.employee_id, {
        month: directSettlementForm.month,
        basic_salary: parseFloat(directSettlementForm.basic_salary) || 0,
        total_commissions: parseFloat(directSettlementForm.total_commissions) || 0,
        total_advances: parseFloat(directSettlementForm.total_advances) || 0,
        total_deductions: parseFloat(directSettlementForm.total_deductions) || 0,
        net_salary: parseFloat(directSettlementForm.net_salary) || 0,
        use_server_calculation: directSettlementForm.use_server_calculation === true,
        paid_amount: paid,
        payment_method: directSettlementForm.payment_method,
        notes: directSettlementForm.notes
      });
      triggerSuccess('تم تقفيل وصرف مرتب الموظف بنجاح');
      setShowDirectSettlementModal(false);
      setDirectSettlementForm({
        employee_id: '',
        month: new Date().toISOString().slice(0, 7),
        basic_salary: 0,
        total_commissions: 0,
        total_advances: 0,
        total_deductions: 0,
        net_salary: 0,
        paid_amount: '',
        payment_method: 'cash',
        notes: ''
      });
      loadHub();
    } catch (err) {
      alert(err.message || 'فشل في تقفيل المرتب');
    } finally {
      setActionLoading(false);
    }
  };

  // Payment method badge helper
  const renderMethodBadge = (m) => {
    const lower = (m || 'cash').toLowerCase();
    if (lower.includes('safe') || lower.includes('خزن')) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-blue-50 text-blue-800 border border-blue-300">
          <Building2 className="w-3.5 h-3.5 text-blue-600" />
          <span>الخزنة الرئيسية</span>
        </span>
      );
    }
    if (lower.includes('instapay') || lower.includes('انستا')) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-purple-50 text-purple-800 border border-purple-300">
          <CreditCard className="w-3.5 h-3.5 text-purple-600" />
          <span>إنستاباي (InstaPay)</span>
        </span>
      );
    }
    if (lower.includes('vodafone') || lower.includes('wallet') || lower.includes('فودافون')) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-rose-50 text-rose-800 border border-rose-300">
          <Smartphone className="w-3.5 h-3.5 text-rose-600" />
          <span>فودافون كاش ومحافظ</span>
        </span>
      );
    }
    if (lower.includes('bank') || lower.includes('بنك')) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-indigo-50 text-indigo-800 border border-indigo-300">
          <Landmark className="w-3.5 h-3.5 text-indigo-600" />
          <span>تحويل بنكي</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-300">
        <Coins className="w-3.5 h-3.5 text-emerald-600" />
        <span>كاش من الدرج</span>
      </span>
    );
  };

  const treasury = hubData?.treasury || {};
  const receivables = hubData?.receivables || {};
  const payables = hubData?.payables || {};
  const inventory = hubData?.inventory || {};
  const netEquity = hubData?.net_equity || {};
  const partnersInfo = hubData?.partners || { list: [] };

  const totalShareAllocated = partnersInfo.total_share_percentage || 0;
  const availableShare = Math.max(0, 100 - totalShareAllocated);

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      {successMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-fade-in font-bold text-sm">
          <CheckCircle2 className="w-5 h-5 text-white" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">حسابات المكان والشركاء</h1>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                المركز المالي الموحد، السيولة النقدية، ديون السوق والموردين، وتقييم مخازن المقر
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch md:self-auto">
          <button
            onClick={loadHub}
            disabled={loading}
            className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl transition cursor-pointer flex items-center justify-center"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleOpenAddPartner}
            className="flex-1 md:flex-none px-5 py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-2xl shadow-md shadow-indigo-200 flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة شريك جديد</span>
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3 text-rose-800 text-sm font-bold">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
          <span>{error}</span>
          <button onClick={loadHub} className="mr-auto underline text-xs cursor-pointer">إعادة المحاولة</button>
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. EXECUTIVE FINANCIAL HUB - 6 LINKED ACCOUNTS CARDS                */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {/* Card 1: Liquidity & Treasury */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs hover:border-blue-300 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">السيولة النقدية والمحافظ</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {(treasury.total_liquid_funds || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>كاش: {(treasury.cash || 0).toLocaleString()}</span>
            <span>محافظ: {((treasury.instapay || 0) + (treasury.vodafone_cash || 0)).toLocaleString()}</span>
          </div>
        </div>

        {/* Card 2: Customer Receivables */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs hover:border-emerald-300 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">مستحقاتنا لدى العملاء</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600 tracking-tight">
            {(receivables.total || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>ديون في السوق</span>
            <span className="font-bold text-slate-700">{receivables.count || 0} عميل مدين</span>
          </div>
        </div>

        {/* Card 3: Supplier Payables */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs hover:border-rose-300 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">مستحقات الموردين علينا</span>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <TrendingDown className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-rose-600 tracking-tight">
            {(payables.total || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>التزامات واجبة الدفع</span>
            <span className="font-bold text-slate-700">{payables.count || 0} مورد دائن</span>
          </div>
        </div>

        {/* Card 4: Inventory Assets */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs hover:border-amber-300 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">بضاعة المخازن (بالتكلفة)</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Package className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {(inventory.total_cost_valuation || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>سعر البيع: {(inventory.total_retail_valuation || 0).toLocaleString()}</span>
            <span className="font-bold text-amber-700">{inventory.total_units || 0} قطعة</span>
          </div>
        </div>

        {/* Card 5: Expenses & Employee Advances */}
        <div 
          onClick={() => setActiveSubTab('expenses_advances')}
          className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs hover:border-amber-400 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500 group-hover:text-amber-700 transition">المصروفات وسلف الموظفين</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition">
              <Receipt className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-700 tracking-tight">
            {(expensesHubData?.grand_total || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-medium">
            <span title="سلف الموظفين">سلف: {(expensesHubData?.employee_advances?.total || 0).toLocaleString()}</span>
            <span title="مصروفات شجرة النفقات">نفقات: {(expensesHubData?.tree_expenses?.total || 0).toLocaleString()}</span>
            <span title="تقفيل المرتبات">رواتب: {(expensesHubData?.salary_settlements?.total || 0).toLocaleString()}</span>
          </div>
        </div>

        {/* Card 6: Net Business Equity */}
        <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 shadow-lg border border-indigo-900/50 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              صافي المركز المالي
            </span>
            <div className="w-9 h-9 rounded-xl bg-white/10 text-white flex items-center justify-center backdrop-blur-xs">
              <Scale className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight">
            {(netEquity.total || 0).toLocaleString()} <span className="text-xs font-normal text-indigo-200">ج.م</span>
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-indigo-300 font-medium">
            <span>حقوق الملكية الكلية</span>
            <span className="bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded-full">لحظي</span>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* NAVIGATION SUB-TABS                                                 */}
      {/* =================================================================== */}
      <div className="flex border-b border-slate-200 gap-6 overflow-x-auto">
        <button
          onClick={() => setActiveSubTab('drawer')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeSubTab === 'drawer' 
              ? 'border-indigo-600 text-indigo-600' 
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Coins className="w-4 h-4 text-emerald-600" />
          <span>دفتر يومية الدرج والخزنة الرئيسية</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            يومي
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('expenses_advances')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeSubTab === 'expenses_advances' 
              ? 'border-indigo-600 text-indigo-600 font-black' 
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Receipt className="w-4 h-4 text-amber-600" />
          <span>المصروفات وسلف الموظفين وطرق الدفع</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
            جديد
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('partners')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeSubTab === 'partners' 
              ? 'border-indigo-600 text-indigo-600' 
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>حسابات الشركاء ورؤوس الأموال ({partnersInfo.count || 0})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('treasury')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeSubTab === 'treasury' 
              ? 'border-indigo-600 text-indigo-600' 
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>المركز المالي الشامل والمحافظ</span>
        </button>

        <button
          onClick={() => setActiveSubTab('inventory_debts')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeSubTab === 'inventory_debts' 
              ? 'border-indigo-600 text-indigo-600' 
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>ربط المخازن والديون المتبادلة</span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* SUBTAB 1: PARTNERS MANAGEMENT & CAPITAL                             */}
      {/* =================================================================== */}
      {activeSubTab === 'partners' && (
        <div className="space-y-6">
          {/* Capital & Share Distribution Bar */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <div className="text-xs text-slate-400 font-bold">إجمالي رأس المال التأسيسي</div>
                <div className="text-xl font-black text-slate-900 mt-0.5">
                  {(partnersInfo.total_capital || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200 hidden md:block" />
              <div>
                <div className="text-xs text-slate-400 font-bold">إجمالي الأرصدة الحالية للشركاء</div>
                <div className="text-xl font-black text-indigo-600 mt-0.5">
                  {(partnersInfo.total_balances || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
              </div>
            </div>

            {/* Share progress */}
            <div className="w-full md:w-72">
              <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                <span className="text-slate-600">توزيع نسب الشراكة</span>
                <span className={`${totalShareAllocated === 100 ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {totalShareAllocated}% / 100%
                </span>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex">
                <div 
                  className="bg-indigo-600 h-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, totalShareAllocated)}%` }} 
                />
              </div>
              <div className="text-[10px] text-slate-400 mt-1 flex justify-between">
                <span>الموزع: {totalShareAllocated}%</span>
                <span>المتبقي: {availableShare.toFixed(2)}%</span>
              </div>
            </div>
          </div>

          {/* Partners Table / Cards */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="font-black text-base text-slate-900">سجل الشركاء والأنصبة</h2>
                <p className="text-xs text-slate-500">رؤوس الأموال، الحصص، المسحوبات، والأرصدة المستحقة</p>
              </div>
            </div>

            {partnersInfo.list.length === 0 ? (
              <div className="p-12 text-center">
                <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="font-bold text-slate-700">لا يوجد شركاء مسجلين بعد</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  قم بإضافة الشركاء لتحديد نسب رأس المال وتوزيع حصص الأرباح والمسحوبات بدقة.
                </p>
                <button
                  onClick={handleOpenAddPartner}
                  className="mt-4 px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  إضافة الشريك الأول
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/70 border-b border-slate-100 text-slate-500 font-bold text-xs">
                      <th className="p-4">الشريك</th>
                      <th className="p-4">نسبة الشراكة</th>
                      <th className="p-4">رأس المال المبدئي</th>
                      <th className="p-4">الرصيد الجاري الحالي</th>
                      <th className="p-4">الحصة التقديرية من صافي المكان</th>
                      <th className="p-4 text-center">الإجراءات والعمليات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partnersInfo.list.map((partner) => (
                      <tr key={partner.id} className={`transition-colors ${Number(partner.is_owner) === 1 ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-slate-50/50'}`}>
                        <td className="p-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-black text-slate-900">{partner.name}</span>
                            {Number(partner.is_owner) === 1 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                                👑 مالك المشروع والشريك الأول
                              </span>
                            )}
                          </div>
                          {partner.phone && (
                            <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5" dir="ltr">
                              <Phone className="w-3 h-3" />
                              <span>{partner.phone}</span>
                            </div>
                          )}
                        </td>

                        <td className="p-4">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 font-black text-xs">
                            <Percent className="w-3 h-3" />
                            <span>{partner.share_percentage}%</span>
                          </div>
                        </td>

                        <td className="p-4 font-bold text-slate-700">
                          {(partner.initial_capital || 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م</span>
                        </td>

                        <td className="p-4">
                          <div className={`font-black ${partner.current_balance >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {(partner.current_balance || 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {partner.current_balance >= 0 ? 'مستحق للشريك' : 'مسحوبات زائدة عليه'}
                          </div>
                        </td>

                        <td className="p-4">
                          <div className="font-black text-indigo-900">
                            {(partner.estimated_share_value || 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            بناءً على صافي المركز المالي
                          </div>
                        </td>

                        <td className="p-4">
                          <div className="flex items-center justify-center gap-1.5">
                            {/* Action: Record Transaction */}
                            <button
                              onClick={() => {
                                setSelectedPartnerForTx(partner);
                                setTxForm({ type: 'withdrawal', amount: '', payment_method: 'cash', notes: '' });
                                setShowTxModal(true);
                              }}
                              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="تسجيل حركة مالية للشريك"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>حركة مالية</span>
                            </button>

                            {/* Action: View Statement */}
                            <button
                              onClick={() => handleOpenStatement(partner)}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="كشف حساب الشريك"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>كشف حساب</span>
                            </button>

                            {/* Action: Edit */}
                            <button
                              onClick={() => handleOpenEditPartner(partner)}
                              className="p-1.5 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded-lg transition cursor-pointer"
                              title="تعديل الشريك"
                            >
                              <Edit className="w-4 h-4" />
                            </button>

                            {/* Action: Delete (not allowed for Project Owner / First Partner) */}
                            {Number(partner.is_owner) !== 1 && (
                              <button
                                onClick={() => handleDeletePartner(partner)}
                                className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                                title="حذف الشريك"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUBTAB: CASH DRAWER & MAIN SAFE & DAILY JOURNAL                     */}
      {/* =================================================================== */}
      {activeSubTab === 'drawer' && (
        <CashDrawerAndSafeSection />
      )}

      {/* =================================================================== */}
      {/* SUBTAB: EXPENSES, EMPLOYEE ADVANCES & SALARY SETTLEMENTS           */}
      {/* =================================================================== */}
      {activeSubTab === 'expenses_advances' && (
        <div className="space-y-6">
          
          {/* 1. Payment Method Breakdown Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">صرف كاش من الدرج</span>
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-900 tracking-tight">
                {(expensesHubData?.combined_by_method?.cash || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-emerald-600 font-bold mt-2">من عهدة الدرج اليومي</p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">صرف من الخزنة الرئيسية</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-blue-600 tracking-tight">
                {(expensesHubData?.combined_by_method?.safe || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-blue-600 font-bold mt-2">خصماً من رصيد الخزنة</p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">صرف فودافون كاش ومحافظ</span>
                <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-rose-600 tracking-tight">
                {(expensesHubData?.combined_by_method?.vodafone_cash || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-rose-600 font-bold mt-2">تحويلات محافظ إلكترونية</p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">صرف إنستاباي (InstaPay)</span>
                <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-purple-600 tracking-tight">
                {(expensesHubData?.combined_by_method?.instapay || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-purple-600 font-bold mt-2">تحويلات لحظية بنكية</p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">صرف تحويل بنكي رسمي</span>
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Landmark className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-indigo-600 tracking-tight">
                {(expensesHubData?.combined_by_method?.bank || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-indigo-600 font-bold mt-2">حسابات بنكية وشيكات</p>
            </div>
          </div>

          {/* 2. Main Section Container */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            
            {/* Header Toolbar */}
            <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
              
              {/* Nested Subtabs */}
              <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl text-xs font-black">
                <button
                  onClick={() => setExpensesSubTab('advances')}
                  className={`px-4 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                    expensesSubTab === 'advances'
                      ? 'bg-white text-teal-800 shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <HandCoins className="w-4 h-4 text-teal-600" />
                  <span>سلف الموظفين وطرق دفعها</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-teal-100 text-teal-800">
                    {expensesHubData?.employee_advances?.count || 0}
                  </span>
                </button>

                <button
                  onClick={() => setExpensesSubTab('settlements')}
                  className={`px-4 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                    expensesSubTab === 'settlements'
                      ? 'bg-white text-indigo-800 shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Users className="w-4 h-4 text-indigo-600" />
                  <span>تقفيل وصرف مرتبات الموظفين</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-indigo-100 text-indigo-800">
                    {expensesHubData?.salary_settlements?.count || 0}
                  </span>
                </button>

                <button
                  onClick={() => setExpensesSubTab('tree')}
                  className={`px-4 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                    expensesSubTab === 'tree'
                      ? 'bg-white text-amber-800 shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Receipt className="w-4 h-4 text-amber-600" />
                  <span>مصروفات شجرة النفقات</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800">
                    {expensesHubData?.tree_expenses?.count || 0}
                  </span>
                </button>
              </div>

              {/* Actions & Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                
                {/* Method Filter */}
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="all">كافة طرق الدفع</option>
                  <option value="cash">كاش من الدرج</option>
                  <option value="safe">الخزنة الرئيسية</option>
                  <option value="vodafone_cash">فودافون كاش ومحافظ</option>
                  <option value="instapay">إنستاباي</option>
                  <option value="bank">تحويل بنكي</option>
                </select>

                {/* Search */}
                <div className="relative w-48 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute right-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    placeholder="بحث بالاسم أو البيان..."
                    className="w-full pr-8 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Direct Action Buttons */}
                {expensesSubTab === 'advances' && (
                  <button
                    onClick={() => setShowDirectAdvanceModal(true)}
                    className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>تسجيل سلفة مباشرة</span>
                  </button>
                )}

                {expensesSubTab === 'settlements' && (
                  <button
                    onClick={() => setShowDirectSettlementModal(true)}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>تقفيل مرتب موظف</span>
                  </button>
                )}
              </div>
            </div>

            {/* Table Area */}
            <div className="overflow-x-auto">
              
              {/* 1. Advances Table */}
              {expensesSubTab === 'advances' && (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold">
                      <th className="p-3.5">#</th>
                      <th className="p-3.5">الموظف</th>
                      <th className="p-3.5">مبلغ السلفة</th>
                      <th className="p-3.5">طريقة الصرف المعتمدة</th>
                      <th className="p-3.5">تاريخ السلفة</th>
                      <th className="p-3.5">السبب والبيان</th>
                      <th className="p-3.5">ملاحظات الاعتماد</th>
                      <th className="p-3.5">حالة السلفة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(expensesHubData?.employee_advances?.list || []).filter(adv => {
                      const matchM = methodFilter === 'all' || (adv.payment_method || 'cash').toLowerCase().includes(methodFilter);
                      const q = expenseSearch.trim().toLowerCase();
                      const matchQ = !q || (adv.employee_name && adv.employee_name.toLowerCase().includes(q)) || (adv.reason && adv.reason.toLowerCase().includes(q));
                      return matchM && matchQ;
                    }).map((adv) => (
                      <tr key={adv.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-3.5 font-mono text-slate-400">#{adv.id}</td>
                        <td className="p-3.5 font-bold text-slate-800">
                          {adv.employee_name || 'موظف'}
                          {adv.employee_job_title && <span className="text-[10px] text-slate-400 block font-normal">{adv.employee_job_title}</span>}
                        </td>
                        <td className="p-3.5 font-black text-slate-900">
                          {(adv.amount || 0).toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">ج.م</span>
                        </td>
                        <td className="p-3.5">
                          {renderMethodBadge(adv.payment_method)}
                        </td>
                        <td className="p-3.5 text-slate-600 font-mono text-[11px]">
                          {adv.advance_date || (adv.created_at ? adv.created_at.slice(0, 10) : '-')}
                        </td>
                        <td className="p-3.5 text-slate-600 max-w-xs truncate" title={adv.reason}>
                          {adv.reason || '-'}
                        </td>
                        <td className="p-3.5 text-slate-500 max-w-xs truncate" title={adv.notes}>
                          {adv.notes || '-'}
                        </td>
                        <td className="p-3.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Check className="w-3 h-3" />
                            <span>مصروفة</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                    {(!expensesHubData?.employee_advances?.list || expensesHubData.employee_advances.list.length === 0) && (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-400">
                          <HandCoins className="w-8 h-8 mx-auto mb-1.5 opacity-30 text-slate-400" />
                          <span>لا توجد سلف موظفين مسجلة</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {/* 2. Salary Settlements Table */}
              {expensesSubTab === 'settlements' && (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold">
                      <th className="p-3.5">#</th>
                      <th className="p-3.5">الموظف</th>
                      <th className="p-3.5">الشهر</th>
                      <th className="p-3.5">الأساسي</th>
                      <th className="p-3.5">العمولات (+)</th>
                      <th className="p-3.5">السلف والخصومات (-)</th>
                      <th className="p-3.5">الصافي المنصرف</th>
                      <th className="p-3.5">طريقة الصرف</th>
                      <th className="p-3.5">تاريخ الصرف</th>
                      <th className="p-3.5">البيان</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(expensesHubData?.salary_settlements?.list || []).filter(set => {
                      const matchM = methodFilter === 'all' || (set.payment_method || 'cash').toLowerCase().includes(methodFilter);
                      const q = expenseSearch.trim().toLowerCase();
                      const matchQ = !q || (set.employee_name && set.employee_name.toLowerCase().includes(q)) || (set.month && set.month.includes(q));
                      return matchM && matchQ;
                    }).map((set) => (
                      <tr key={set.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-3.5 font-mono text-slate-400">#{set.id}</td>
                        <td className="p-3.5 font-bold text-slate-800">
                          {set.employee_name || 'موظف'}
                          {set.employee_job_title && <span className="text-[10px] text-slate-400 block font-normal">{set.employee_job_title}</span>}
                        </td>
                        <td className="p-3.5 font-mono font-bold text-indigo-700">
                          {set.month}
                        </td>
                        <td className="p-3.5 text-slate-600 font-medium">
                          {(set.basic_salary || 0).toLocaleString()} ج.م
                        </td>
                        <td className="p-3.5 text-emerald-600 font-bold">
                          +{(set.total_commissions || 0).toLocaleString()} ج.م
                        </td>
                        <td className="p-3.5 text-rose-600 font-bold">
                          -{((set.total_advances || 0) + (set.total_deductions || 0)).toLocaleString()} ج.م
                        </td>
                        <td className="p-3.5 font-black text-slate-900 text-sm">
                          {((set.paid_amount != null ? set.paid_amount : set.net_salary) || 0).toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">ج.م</span>
                        </td>
                        <td className="p-3.5">
                          {renderMethodBadge(set.payment_method)}
                        </td>
                        <td className="p-3.5 text-slate-600 font-mono text-[11px]">
                          {set.payment_date || (set.created_at ? set.created_at.slice(0, 10) : '-')}
                        </td>
                        <td className="p-3.5 text-slate-500 max-w-xs truncate" title={set.notes}>
                          {set.notes || `تقفيل مرتب شهر ${set.month}`}
                        </td>
                      </tr>
                    ))}
                    {(!expensesHubData?.salary_settlements?.list || expensesHubData.salary_settlements.list.length === 0) && (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-slate-400">
                          <Users className="w-8 h-8 mx-auto mb-1.5 opacity-30 text-slate-400" />
                          <span>لا توجد سجلات تقفيل مرتبات مسجلة</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {/* 3. Tree Expenses Table */}
              {expensesSubTab === 'tree' && (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold">
                      <th className="p-3.5">رقم المصروف</th>
                      <th className="p-3.5">البند والتصنيف</th>
                      <th className="p-3.5">البيان / العنوان</th>
                      <th className="p-3.5">المبلغ</th>
                      <th className="p-3.5">طريقة الصرف</th>
                      <th className="p-3.5">المستفيد</th>
                      <th className="p-3.5">التاريخ</th>
                      <th className="p-3.5">المسؤول</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(expensesHubData?.tree_expenses?.list || []).filter(exp => {
                      const matchM = methodFilter === 'all' || (exp.payment_method || 'cash').toLowerCase().includes(methodFilter);
                      const q = expenseSearch.trim().toLowerCase();
                      const matchQ = !q || (exp.title && exp.title.toLowerCase().includes(q)) || (exp.beneficiary_name && exp.beneficiary_name.toLowerCase().includes(q));
                      return matchM && matchQ;
                    }).map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-3.5 font-mono font-bold text-slate-500">{exp.expense_number || `#${exp.id}`}</td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-slate-100 text-slate-700">
                            {exp.main_category || 'عام'}
                          </span>
                        </td>
                        <td className="p-3.5 font-bold text-slate-800 max-w-xs truncate" title={exp.title}>
                          {exp.title}
                        </td>
                        <td className="p-3.5 font-black text-rose-700">
                          {(exp.amount || 0).toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">ج.م</span>
                        </td>
                        <td className="p-3.5">
                          {renderMethodBadge(exp.payment_method)}
                        </td>
                        <td className="p-3.5 text-slate-600">
                          {exp.beneficiary_name || '-'}
                        </td>
                        <td className="p-3.5 text-slate-600 font-mono text-[11px]">
                          {exp.expense_date || (exp.created_at ? exp.created_at.slice(0, 10) : '-')}
                        </td>
                        <td className="p-3.5 text-slate-500">
                          {exp.creator_name || 'مسؤول المصروفات'}
                        </td>
                      </tr>
                    ))}
                    {(!expensesHubData?.tree_expenses?.list || expensesHubData.tree_expenses.list.length === 0) && (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-400">
                          <Receipt className="w-8 h-8 mx-auto mb-1.5 opacity-30 text-slate-400" />
                          <span>لا توجد مصروفات مسجلة</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUBTAB 2: TREASURY & ELECTRONIC WALLETS                             */}
      {/* =================================================================== */}
      {activeSubTab === 'treasury' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {/* Cash Safe */}
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500">خزينة الكاش (المقر)</span>
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-900">
                {(treasury.cash || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                النقدية السائلة الفعلية في درج الكاشير والخزينة
              </p>
            </div>

            {/* Instapay */}
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500">حساب إنستاباي (Instapay)</span>
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-black text-xs">
                  IP
                </div>
              </div>
              <div className="text-2xl font-black text-indigo-600">
                {(treasury.instapay || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                التحويلات اللحظية المستلمة عبر إنستاباي
              </p>
            </div>

            {/* Vodafone Cash */}
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500">محفظة فودافون كاش</span>
                <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-black text-xs">
                  VF
                </div>
              </div>
              <div className="text-2xl font-black text-rose-600">
                {(treasury.vodafone_cash || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                رصيد المحافظ الإلكترونية الخاصة بالعمل
              </p>
            </div>

            {/* Bank Accounts */}
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500">الحسابات البنكية والشيكات</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Landmark className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-blue-600">
                {(treasury.bank || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                أرصدة المعاملات البنكية والشيكات المحصلة
              </p>
            </div>
          </div>

          <div className="bg-slate-50 rounded-3xl p-6 border border-slate-200 text-xs text-slate-600 space-y-2">
            <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>كيف يتم احتساب السيولة النقدية تلقائياً؟</span>
            </div>
            <p>
              يقوم النظام بربط الخزينة لحظياً بكافة العمليات: مبيعات الكاشير المباشرة + تحصيلات المناديب في الرحلات + سدادات ديون العملاء + إيداعات رؤوس أموال الشركاء، مخصوماً منها: مدفوعات المشتريات للموردين + المبالغ المستردة في مرتجع المبيعات + مسحوبات الشركاء.
            </p>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUBTAB 3: INVENTORY VALUATION & DEBTS ECOSYSTEM                     */}
      {/* =================================================================== */}
      {activeSubTab === 'inventory_debts' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Multi-Warehouse Valuation */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <Package className="w-5 h-5 text-indigo-600" />
                  <span>أصول بضاعة المخازن المتعددة</span>
                </h3>
                <span className="text-xs bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full font-bold">
                  {inventory.products_count || 0} صنف مسجل
                </span>
              </div>

              <div className="space-y-3 pt-2">
                <div className="p-4 bg-slate-50 rounded-2xl flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800 text-sm">المقر الرئيسي (المعرض)</div>
                    <div className="text-xs text-slate-500 mt-0.5">{inventory.main_stock_units || 0} قطعة متاحة للبيع المباشر والمناديب</div>
                  </div>
                  <div className="text-left font-black text-slate-900">
                    <div>{(inventory.main_cost_valuation || 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م (تكلفة)</span></div>
                    <div className="text-xs text-indigo-600 font-bold">{(inventory.main_retail_valuation || 0).toLocaleString()} ج.م (بيع)</div>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800 text-sm">المخزن الجانبي (المستودع الاحتياطي)</div>
                    <div className="text-xs text-slate-500 mt-0.5">{inventory.side_stock_units || 0} قطعة في الأمان والمخزون البديل</div>
                  </div>
                  <div className="text-left font-black text-slate-900">
                    <div>{(inventory.side_cost_valuation || 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">ج.م (تكلفة)</span></div>
                    <div className="text-xs text-indigo-600 font-bold">{(inventory.side_retail_valuation || 0).toLocaleString()} ج.م (بيع)</div>
                  </div>
                </div>

                <div className="p-4 bg-indigo-50/60 rounded-2xl flex items-center justify-between border border-indigo-100">
                  <span className="font-bold text-indigo-900 text-xs">إجمالي الربح التجاري الكامن في البضاعة:</span>
                  <span className="font-black text-indigo-900 text-sm">
                    {(inventory.potential_profit_margin || 0).toLocaleString()} ج.م
                  </span>
                </div>
              </div>
            </div>

            {/* Debts Ecosystem: Market Receivables vs Supplier Payables */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5 text-emerald-600" />
                  <span>توازن مديونيات السوق والموردين</span>
                </h3>
              </div>

              <div className="space-y-3 pt-2">
                <div className="p-4 bg-emerald-50/50 border border-emerald-100 rounded-2xl flex items-center justify-between">
                  <div>
                    <div className="font-bold text-emerald-900 text-sm">مستحقاتنا لدى العملاء (أصول متداولة)</div>
                    <div className="text-xs text-emerald-700 mt-0.5">{receivables.count || 0} عميل عليهم حسابات آجلة</div>
                  </div>
                  <div className="font-black text-emerald-700 text-base">
                    +{(receivables.total || 0).toLocaleString()} ج.م
                  </div>
                </div>

                <div className="p-4 bg-rose-50/50 border border-rose-100 rounded-2xl flex items-center justify-between">
                  <div>
                    <div className="font-bold text-rose-900 text-sm">مستحقات الموردين علينا (خصوم والتزامات)</div>
                    <div className="text-xs text-rose-700 mt-0.5">{payables.count || 0} مورد لهم مستحقات فواتير شراء</div>
                  </div>
                  <div className="font-black text-rose-700 text-base">
                    -{(payables.total || 0).toLocaleString()} ج.م
                  </div>
                </div>

                <div className="p-4 bg-slate-100 rounded-2xl flex items-center justify-between">
                  <span className="font-bold text-slate-700 text-xs">صافي فرق الديون (الفائض بالسوق):</span>
                  <span className={`font-black text-sm ${(receivables.total || 0) >= (payables.total || 0) ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {((receivables.total || 0) - (payables.total || 0)).toLocaleString()} ج.م
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: ADD / EDIT PARTNER                                         */}
      {/* =================================================================== */}
      {showPartnerModal && (
        <Modal
          isOpen={showPartnerModal}
          onClose={() => setShowPartnerModal(false)}
          title={editingPartner ? 'تعديل بيانات الشريك' : 'إضافة شريك جديد'}
        >
          <form onSubmit={handlePartnerSubmit} className="space-y-4">
            {saveSuccessMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center justify-between animate-fade-in">
                <span>{saveSuccessMsg}</span>
                <button
                  type="button"
                  onClick={() => setSaveSuccessMsg('')}
                  className="text-emerald-600 hover:text-emerald-900 font-black px-1.5 py-0.5 rounded cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">اسم الشريك بالكامل *</label>
              <input
                type="text"
                required
                value={partnerForm.name}
                onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                placeholder="مثال: أحمد عبد الله"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رقم الهاتف</label>
                <input
                  type="text"
                  value={partnerForm.phone}
                  onChange={(e) => setPartnerForm({ ...partnerForm, phone: e.target.value })}
                  placeholder="010..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600"
                  dir="ltr"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">نسبة الشراكة (%) *</label>
                  <span className="text-[10px] text-slate-400">المتاح: {availableShare.toFixed(2)}%</span>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  required
                  value={partnerForm.share_percentage}
                  onChange={(e) => setPartnerForm({ ...partnerForm, share_percentage: e.target.value })}
                  placeholder="مثال: 40"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600"
                />
              </div>
            </div>

            {!editingPartner && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رأس المال المبدئي عند التأسيس (ج.م)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={partnerForm.initial_capital}
                  onChange={(e) => setPartnerForm({ ...partnerForm, initial_capital: e.target.value })}
                  placeholder="0.00"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  سيتم تسجيله تلقائياً كأول إيداع في كشف حساب الشريك
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ملاحظات إضافية</label>
              <textarea
                rows={2}
                value={partnerForm.notes}
                onChange={(e) => setPartnerForm({ ...partnerForm, notes: e.target.value })}
                placeholder="أي شروط أو بنود شراكة خاصة..."
                className="w-full px-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600 resize-none"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreviousPartner}
                  disabled={isPreviousDisabled}
                  className={`px-3.5 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                    isPreviousDisabled
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                      : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 shadow-xs active:scale-95'
                  }`}
                  title={editingPartner ? 'الانتقال للشريك السابق' : 'استعراض آخر شريك تمت إضافته'}
                >
                  <span>⬅️ السابق</span>
                  {previousPartnerTarget && (
                    <span className="hidden md:inline font-mono text-[10px] bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded">
                      ({previousPartnerTarget.name})
                    </span>
                  )}
                </button>
                {editingPartner && (
                  <button
                    type="button"
                    onClick={handleSwitchToNewPartner}
                    className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>جديد ✨</span>
                  </button>
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setShowPartnerModal(false); setEditingPartner(null); setSaveSuccessMsg(''); }}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs cursor-pointer"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={handlePartnerSaveAndClose}
                  disabled={actionLoading}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
                >
                  💾 حفظ وإنهاء
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <span>{actionLoading ? 'جاري الحفظ...' : (editingPartner ? 'التالي (تحديث ومتابعة) ➡️' : 'التالي (حفظ وإضافة التالي) ➡️')}</span>
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* =================================================================== */}
      {/* MODAL 2: RECORD PARTNER TRANSACTION                                 */}
      {/* =================================================================== */}
      {showTxModal && selectedPartnerForTx && (
        <Modal
          isOpen={showTxModal}
          onClose={() => setShowTxModal(false)}
          title={`تسجيل حركة مالية للشريك: ${selectedPartnerForTx.name}`}
        >
          <form onSubmit={handleTxSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع الحركة المالية *</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setTxForm({ ...txForm, type: 'withdrawal' })}
                  className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition cursor-pointer ${
                    txForm.type === 'withdrawal'
                      ? 'border-rose-500 bg-rose-50/70 text-rose-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ArrowDownLeft className="w-4 h-4 text-rose-600" />
                  <span>مسحوبات شخصية (-)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTxForm({ ...txForm, type: 'capital_deposit' })}
                  className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition cursor-pointer ${
                    txForm.type === 'capital_deposit'
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                  <span>إيداع تمويل (+)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTxForm({ ...txForm, type: 'profit_distribution' })}
                  className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition cursor-pointer ${
                    txForm.type === 'profit_distribution'
                      ? 'border-indigo-500 bg-indigo-50/70 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Coins className="w-4 h-4 text-indigo-600" />
                  <span>توزيع أرباح (+)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">المبلغ (ج.م) *</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={txForm.amount}
                  onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                  placeholder="0.00"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600 font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">طريقة الصرف أو الإيداع *</label>
                <select
                  value={txForm.payment_method}
                  onChange={(e) => setTxForm({ ...txForm, payment_method: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600 font-bold"
                >
                  <option value="cash">💵 نقداً من الخزينة (كاش)</option>
                  <option value="instapay">⚡ تحويل إنستاباي (Instapay)</option>
                  <option value="vodafone_cash">📱 محفظة فودافون كاش</option>
                  <option value="bank">🏛️ تحويل بنكي / شيك</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">البيان / ملاحظات الحركة</label>
              <input
                type="text"
                value={txForm.notes}
                onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })}
                placeholder="مثال: سحب نقدي مصاريف خاصة، أو دفعة أرباح الربع الحالي..."
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-hidden focus:border-indigo-600"
              />
            </div>

            <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-500">
              الرصيد الحالي للشريك: <strong className="text-slate-900 font-black">{(selectedPartnerForTx.current_balance || 0).toLocaleString()} ج.م</strong>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTxModal(false)}
                className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-indigo-100 cursor-pointer disabled:opacity-50"
              >
                {actionLoading ? 'جاري التسجيل...' : 'تأكيد تسجيل الحركة'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* =================================================================== */}
      {/* MODAL 3: PARTNER STATEMENT OF ACCOUNT                               */}
      {/* =================================================================== */}
      {showStatementModal && selectedPartnerForStatement && (
        <Modal
          isOpen={showStatementModal}
          onClose={() => setShowStatementModal(false)}
          title={`كشف حساب الشريك: ${selectedPartnerForStatement.name}`}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            {/* Partner Info Summary */}
            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">الشريك</div>
                <div className="font-black text-slate-900 text-base">{selectedPartnerForStatement.name}</div>
                <div className="text-xs text-indigo-600 font-bold mt-0.5">نسبة الشراكة: {selectedPartnerForStatement.share_percentage}%</div>
              </div>

              <div>
                <div className="text-xs text-slate-400">رأس المال المبدئي</div>
                <div className="font-bold text-slate-800">{(selectedPartnerForStatement.initial_capital || 0).toLocaleString()} ج.م</div>
              </div>

              <div>
                <div className="text-xs text-slate-400">الرصيد الجاري الحالي</div>
                <div className={`font-black text-lg ${selectedPartnerForStatement.current_balance >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {(selectedPartnerForStatement.current_balance || 0).toLocaleString()} ج.م
                </div>
              </div>
            </div>

            {/* Transactions List */}
            {statementLoading ? (
              <div className="p-8 text-center text-slate-400">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                <span className="text-xs font-bold">جاري تحميل حركات الشريك...</span>
              </div>
            ) : !statementData?.transactions || statementData.transactions.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs font-bold">
                لا توجد حركات مسجلة لهذا الشريك حتى الآن
              </div>
            ) : (
              <div className="border border-slate-100 rounded-2xl overflow-hidden max-h-96 overflow-y-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-100 font-bold text-slate-500">
                    <tr>
                      <th className="p-3">التاريخ والوقت</th>
                      <th className="p-3">نوع الحركة</th>
                      <th className="p-3">طريقة الدفع</th>
                      <th className="p-3">المبلغ</th>
                      <th className="p-3">البيان / ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {statementData.transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/50">
                        <td className="p-3 text-slate-500 font-mono" dir="ltr">
                          {new Date(tx.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                        </td>

                        <td className="p-3">
                          {tx.type === 'capital_deposit' && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                              إيداع تمويل (+)
                            </span>
                          )}
                          {tx.type === 'withdrawal' && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold">
                              مسحوبات شخصية (-)
                            </span>
                          )}
                          {tx.type === 'profit_distribution' && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
                              توزيع أرباح (+)
                            </span>
                          )}
                        </td>

                        <td className="p-3 font-medium text-slate-700">
                          {tx.payment_method === 'cash' && 'نقدية (كاش)'}
                          {tx.payment_method === 'instapay' && 'إنستاباي'}
                          {tx.payment_method === 'vodafone_cash' && 'فودافون كاش'}
                          {tx.payment_method === 'bank' && 'حساب بنكي'}
                        </td>

                        <td className="p-3 font-black">
                          <span className={tx.type === 'withdrawal' ? 'text-rose-600' : 'text-emerald-600'}>
                            {tx.type === 'withdrawal' ? '-' : '+'}{(tx.amount || 0).toLocaleString()} ج.م
                          </span>
                        </td>

                        <td className="p-3 text-slate-500">
                          {tx.notes || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة كشف الحساب</span>
              </button>

              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* =================================================================== */}
      {/* MODAL: DIRECT EMPLOYEE ADVANCE (تسجيل سلفة مباشرة وتحديد طريقة الدفع) */}
      {/* =================================================================== */}
      {showDirectAdvanceModal && (
        <Modal
          isOpen={showDirectAdvanceModal}
          onClose={() => setShowDirectAdvanceModal(false)}
          title="تسجيل وصرف سلفة مالية لموظف"
        >
          <form onSubmit={handleDirectAdvanceSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">اختيار الموظف *</label>
              <select
                value={directAdvanceForm.employee_id}
                onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, employee_id: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 outline-none focus:border-teal-500 cursor-pointer"
                required
              >
                <option value="">-- اختر الموظف --</option>
                {employeesList.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.job_title || 'موظف'})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">مبلغ السلفة (ج.م) *</label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={directAdvanceForm.amount}
                  onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, amount: e.target.value })}
                  placeholder="مثال: 500"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 outline-none focus:border-teal-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تاريخ الصرف</label>
                <input
                  type="date"
                  value={directAdvanceForm.advance_date}
                  onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, advance_date: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 outline-none focus:border-teal-500"
                  required
                />
              </div>
            </div>

            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-1.5">
              <label className="block text-xs font-black text-amber-950 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-amber-600" />
                <span>طريقة صرف السلفة (مصدر الخصم المالي) *</span>
              </label>
              <select
                value={directAdvanceForm.payment_method}
                onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, payment_method: e.target.value })}
                className="w-full p-2.5 bg-white border border-amber-300 rounded-xl font-black text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                required
              >
                <option value="cash">كاش من عهدة الدرج اليومية</option>
                <option value="safe">الخزنة الرئيسية (خصم مباشر من رصيد الخزنة)</option>
                <option value="vodafone_cash">فودافون كاش ومحافظ إلكترونية</option>
                <option value="instapay">تحويل إنستاباي (InstaPay)</option>
                <option value="bank">تحويل بنكي رسمي</option>
              </select>
              <div className="text-[10px] text-amber-800 font-medium">
                * ستسجل السلفة في دفتر اليومية كخوارج وتخصم من رصيد الطريقة المختارة فوراً.
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سبب السلفة</label>
              <input
                type="text"
                value={directAdvanceForm.reason}
                onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, reason: e.target.value })}
                placeholder="سبب منح السلفة..."
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ملاحظات إضافية</label>
              <input
                type="text"
                value={directAdvanceForm.notes}
                onChange={(e) => setDirectAdvanceForm({ ...directAdvanceForm, notes: e.target.value })}
                placeholder="ملاحظات وتوجيهات المدير..."
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:border-teal-500"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDirectAdvanceModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>تأكيد تسجيل السلفة</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* =================================================================== */}
      {/* MODAL: DIRECT SALARY SETTLEMENT (تقفيل وصرف مرتب موظف)              */}
      {/* =================================================================== */}
      {showDirectSettlementModal && (
        <Modal
          isOpen={showDirectSettlementModal}
          onClose={() => setShowDirectSettlementModal(false)}
          title="تقفيل وصرف مرتب شهر لموظف"
        >
          <form onSubmit={handleDirectSettlementSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">اختيار الموظف *</label>
              <select
                value={directSettlementForm.employee_id}
                onChange={(e) => {
                  const empId = e.target.value;
                  const selectedEmp = employeesList.find(x => String(x.id) === String(empId));
                  if (selectedEmp) {
                    const basic = Number(selectedEmp.basic_salary) || 0;
                    const comm = Number(selectedEmp.current_month_commissions) || 0;
                    const adv = Number(selectedEmp.current_month_advances) || 0;
                    const ded = Number(selectedEmp.current_month_deductions) || 0;
                    const net = Math.max(0, basic + comm - adv - ded);
                    setDirectSettlementForm({
                      ...directSettlementForm,
                      employee_id: empId,
                      basic_salary: basic,
                      total_commissions: comm,
                      total_advances: adv,
                      total_deductions: ded,
                      net_salary: net,
                      paid_amount: String(net)
                    });
                  } else {
                    setDirectSettlementForm({
                      ...directSettlementForm,
                      employee_id: empId
                    });
                  }
                }}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 outline-none focus:border-indigo-500 cursor-pointer"
                required
              >
                <option value="">-- اختر الموظف --</option>
                {employeesList.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.job_title || 'موظف'})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">عن شهر *</label>
                <input
                  type="month"
                  value={directSettlementForm.month}
                  onChange={(e) => setDirectSettlementForm({ ...directSettlementForm, month: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 outline-none focus:border-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">الراتب الأساسي (ج.م)</label>
                <input
                  type="number"
                  value={directSettlementForm.basic_salary}
                  onChange={(e) => {
                    const b = parseFloat(e.target.value) || 0;
                    const net = Math.max(0, b + directSettlementForm.total_commissions - directSettlementForm.total_advances - directSettlementForm.total_deductions);
                    setDirectSettlementForm({ ...directSettlementForm, basic_salary: b, net_salary: net, paid_amount: String(net) });
                  }}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={autoFillSettlement}
              disabled={actionLoading || !directSettlementForm.employee_id}
              className="w-full py-2.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-black rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Calculator className="w-4 h-4" />
              <span>احتساب تلقائي من السجلات (حضور + عمولات + سلف + خصومات)</span>
            </button>

            {/* Calculations Breakdown */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-3 gap-2 text-center">
              <div>
                <span className="text-[10px] text-slate-500 block">العمولات المستحقة (+)</span>
                <span className="font-bold text-emerald-600">{(directSettlementForm.total_commissions || 0).toLocaleString()} ج.م</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">سلف مستحقة (-)</span>
                <span className="font-bold text-rose-600">{(directSettlementForm.total_advances || 0).toLocaleString()} ج.م</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">خصومات وجزاءات (-)</span>
                <span className="font-bold text-rose-600">{(directSettlementForm.total_deductions || 0).toLocaleString()} ج.م</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-900 mb-1.5">
                صافي المبلغ المنصرف فعلياً (ج.م) *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={directSettlementForm.paid_amount}
                onChange={(e) => setDirectSettlementForm({ ...directSettlementForm, paid_amount: e.target.value })}
                className="w-full p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl font-black text-slate-900 text-sm outline-none focus:border-indigo-500"
                required
              />
            </div>

            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-1.5">
              <label className="block text-xs font-black text-amber-950 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-amber-600" />
                <span>طريقة صرف المرتب (مصدر الخصم المالي) *</span>
              </label>
              <select
                value={directSettlementForm.payment_method}
                onChange={(e) => setDirectSettlementForm({ ...directSettlementForm, payment_method: e.target.value })}
                className="w-full p-2.5 bg-white border border-amber-300 rounded-xl font-black text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                required
              >
                <option value="cash">كاش من عهدة الدرج اليومية</option>
                <option value="safe">الخزنة الرئيسية (خصم مباشر من رصيد الخزنة)</option>
                <option value="vodafone_cash">فودافون كاش ومحافظ إلكترونية</option>
                <option value="instapay">تحويل إنستاباي (InstaPay)</option>
                <option value="bank">تحويل بنكي رسمي</option>
              </select>
              <div className="text-[10px] text-amber-800 font-medium">
                * سيتم تسجيل صرف المرتب كحركة خارجة في دفتر اليومية وخصمه من الرصيد المالي المختار فوراً.
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ملاحظات وبيان الصرف</label>
              <input
                type="text"
                value={directSettlementForm.notes}
                onChange={(e) => setDirectSettlementForm({ ...directSettlementForm, notes: e.target.value })}
                placeholder="أي تفاصيل أو ملاحظات..."
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDirectSettlementModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>تأكيد تقفيل وصرف المرتب</span>
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
