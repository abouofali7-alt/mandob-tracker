import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { 
  DollarSign, TrendingDown, Layers, Truck, Users, 
  Calendar, Search, Filter, Plus, Printer, CheckCircle2, 
  AlertCircle, Clock, Check, X, FileText, Image as ImageIcon,
  Fuel, Wrench, ShieldCheck, RefreshCw, Eye, Sparkles, Building2,
  ChevronRight, ArrowRight, Wallet, Percent, AlertTriangle
} from 'lucide-react';
import Modal from '../../components/Modal';

const SUBCATEGORY_LABELS = {
  // Operational
  rent: 'إيجار المقر والمخازن',
  utilities: 'فواتير الكهرباء والمياه والغاز',
  internet_telecom: 'الإنترنت والاتصالات والهاتف',
  supplies_packaging: 'أدوات ومهمات ومستلزمات تغليف',
  cleaning_hospitality: 'بوفيه وضيافة ونظافة',
  facility_maintenance: 'صيانة المقر والأجهزة',
  marketing_ads: 'دعاية وتسويق وإعلانات',
  other_operational: 'مصروفات تشغيلية متنوعة',

  // Mandatory / Payroll
  basic_salaries: 'رواتب وأجور الموظفين الأساسية',
  employee_advances: 'سلف الموظفين المصروفة',
  sales_commissions: 'عمولات المبيعات والتحصيل',
  overtime_bonuses: 'مكافآت العمل الإضافي المعتمدة',
  insurance_taxes: 'التأمينات والرسوم الإلزامية',
  bonuses_incentives: 'مكافآت وحوافز إدارية',
  other_mandatory: 'مستحقات إلزامية أخرى',

  // Rep Transport
  fuel: 'وقود وبنزين',
  vehicle_maintenance: 'صيانة وإصلاح سيارات/دراجات',
  oil_change: 'تغيير زيوت وشحوم وفلاتر',
  tolls_road_fees: 'كارتات ورسوم طرق وموازين',
  parking: 'مواقف وجراجات وانتظار',
  spare_parts: 'قطع غيار وإطارات',
  license_fees: 'تراخيص وفحص دوري',
  travel_allowance: 'بدلات سفر وانتقال نقدي',
  other_transport: 'مصروفات انتقالات أخرى'
};

const MAIN_CATEGORY_MAP = {
  operational: { 
    label: 'مصروفات تشغيلية', 
    badge: 'تشغيلي', 
    color: 'blue',
    icon: Building2,
    subcategories: ['rent', 'utilities', 'internet_telecom', 'supplies_packaging', 'cleaning_hospitality', 'facility_maintenance', 'marketing_ads', 'other_operational']
  },
  mandatory_payroll: { 
    label: 'مصروفات إلزامية (رواتب وسلف)', 
    badge: 'إلزامي ورواتب', 
    color: 'purple',
    icon: Users,
    subcategories: ['basic_salaries', 'employee_advances', 'sales_commissions', 'overtime_bonuses', 'insurance_taxes', 'bonuses_incentives', 'other_mandatory']
  },
  rep_transport: { 
    label: 'مصروفات وسائل نقل المناديب', 
    badge: 'انتقالات ووقود', 
    color: 'emerald',
    icon: Truck,
    subcategories: ['fuel', 'vehicle_maintenance', 'oil_change', 'tolls_road_fees', 'parking', 'spare_parts', 'license_fees', 'travel_allowance', 'other_transport']
  }
};

export default function ExpensesPage() {
  const [activeTab, setActiveTab] = useState('tree'); // 'tree' | 'ledger' | 'rep_requests'
  const [dateFilter, setDateFilter] = useState('month'); // 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom'
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Data states
  const [expenses, setExpenses] = useState([]);
  const [treeData, setTreeData] = useState(null);
  const [repRequests, setRepRequests] = useState([]);
  const [summary, setSummary] = useState({
    total_expenses: 0,
    operational_total: 0,
    mandatory_payroll_total: 0,
    rep_transport_total: 0,
    pending_requests_count: 0
  });

  // Modal States
  const [isNewExpenseOpen, setIsNewExpenseOpen] = useState(false);
  const [newExpenseForm, setNewExpenseForm] = useState({
    main_category: 'operational',
    sub_category: 'rent',
    title: '',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    beneficiary_name: '',
    payment_method: 'cash',
    notes: '',
    attachment_url: ''
  });
  const [savingExpense, setSavingExpense] = useState(false);

  // Rep Request Review Modal State
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [reviewAction, setReviewAction] = useState('approve'); // 'approve' | 'adjust' | 'reject'
  const [adjustedAmount, setAdjustedAmount] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Receipt image popup
  const [previewImage, setPreviewImage] = useState(null);

  // Date Range string builder
  const getDateRangeParams = () => {
    const today = new Date();
    const toDateStr = today.toISOString().slice(0, 10);
    let fromDateStr = '';

    if (dateFilter === 'today') {
      fromDateStr = toDateStr;
    } else if (dateFilter === 'yesterday') {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      fromDateStr = y.toISOString().slice(0, 10);
      return `?from_date=${fromDateStr}&to_date=${fromDateStr}`;
    } else if (dateFilter === 'week') {
      const w = new Date(today);
      w.setDate(w.getDate() - 7);
      fromDateStr = w.toISOString().slice(0, 10);
    } else if (dateFilter === 'month') {
      const m = new Date(today.getFullYear(), today.getMonth(), 1);
      fromDateStr = m.toISOString().slice(0, 10);
    } else if (dateFilter === 'custom') {
      if (customFrom && customTo) {
        return `?from_date=${customFrom}&to_date=${customTo}`;
      }
      return '';
    } else {
      return ''; // all time
    }

    return `?from_date=${fromDateStr}&to_date=${toDateStr}`;
  };

  const loadData = async () => {
    setLoading(true);
    const dateQuery = getDateRangeParams();
    const catQuery = categoryFilter !== 'all' ? `&main_category=${categoryFilter}` : '';
    const fullQuery = dateQuery ? `${dateQuery}${catQuery}` : (catQuery ? `?${catQuery.slice(1)}` : '');

    try {
      const [expRes, treeRes, reqsRes] = await Promise.all([
        api.getExpenses(fullQuery),
        api.getExpenseTree(dateQuery),
        api.getRepExpenseRequests()
      ]);

      if (expRes.success) {
        setExpenses(expRes.expenses || []);
        if (expRes.summary) setSummary(expRes.summary);
      }

      if (treeRes.success) {
        setTreeData(treeRes);
      }

      if (reqsRes.success) {
        setRepRequests(reqsRes.requests || []);
      }
    } catch (err) {
      console.error('Error loading expenses data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [dateFilter, customFrom, customTo, categoryFilter]);

  // Real-time socket listener for new rep requests
  useEffect(() => {
    if (!socket) return;
    const handleNewRequest = () => {
      loadData();
    };
    const handleExpenseCreated = () => {
      loadData();
    };
    socket.on('new_rep_expense_request', handleNewRequest);
    socket.on('expense_created', handleExpenseCreated);
    socket.on('rep_expense_request_responded', handleNewRequest);

    return () => {
      socket.off('new_rep_expense_request', handleNewRequest);
      socket.off('expense_created', handleExpenseCreated);
      socket.off('rep_expense_request_responded', handleNewRequest);
    };
  }, []);

  // Update default subcategory when main category changes in New Expense Form
  const handleMainCategoryChange = (newCat) => {
    const subList = MAIN_CATEGORY_MAP[newCat]?.subcategories || [];
    setNewExpenseForm({
      ...newExpenseForm,
      main_category: newCat,
      sub_category: subList[0] || ''
    });
  };

  // Submit New Expense
  const handleCreateExpense = async (e) => {
    e.preventDefault();
    if (!newExpenseForm.title || !newExpenseForm.amount || Number(newExpenseForm.amount) <= 0) {
      alert('يرجى إدخال بيان المصروف وقيمة صحيحة أكبر من الصفر');
      return;
    }

    setSavingExpense(true);
    try {
      const res = await api.createExpense({
        ...newExpenseForm,
        amount: Number(newExpenseForm.amount)
      });
      if (res.success) {
        setIsNewExpenseOpen(false);
        setNewExpenseForm({
          main_category: 'operational',
          sub_category: 'rent',
          title: '',
          amount: '',
          expense_date: new Date().toISOString().slice(0, 10),
          beneficiary_name: '',
          payment_method: 'cash',
          notes: '',
          attachment_url: ''
        });
        loadData();
      }
    } catch (err) {
      alert(err.message || 'فشل في تسجيل المصروف');
    } finally {
      setSavingExpense(false);
    }
  };

  // Open Review Rep Request Modal
  const openReviewModal = (req) => {
    setSelectedRequest(req);
    setReviewAction('approve');
    setAdjustedAmount(String(req.requested_amount));
    setAdminNotes('');
    setIsReviewModalOpen(true);
  };

  // Submit Review Decision
  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!selectedRequest) return;

    if (reviewAction === 'reject' && !adminNotes.trim()) {
      alert('يرجى كتابة سبب الرفض لتوضيحه للمندوب');
      return;
    }

    if (reviewAction === 'adjust' && (!adjustedAmount || Number(adjustedAmount) <= 0)) {
      alert('يرجى إدخال قيمة صحيحة للمبلغ المعتمد المعدل');
      return;
    }

    setSubmittingReview(true);
    try {
      const res = await api.respondRepExpenseRequest(selectedRequest.id, {
        action: reviewAction,
        approved_amount: Number(adjustedAmount),
        admin_notes: adminNotes.trim()
      });

      if (res.success) {
        setIsReviewModalOpen(false);
        setSelectedRequest(null);
        loadData();
      }
    } catch (err) {
      alert(err.message || 'فشل في حفظ قرار المدير');
    } finally {
      setSubmittingReview(false);
    }
  };

  // Delete Expense
  const handleDeleteExpense = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف سند المصروف هذا؟ سيتم تعديل الحسابات والأرباح.')) return;
    try {
      const res = await api.deleteExpense(id);
      if (res.success) {
        loadData();
      }
    } catch (err) {
      alert(err.message || 'فشل في حذف المصروف');
    }
  };

  // Filtered Expenses for Ledger
  const filteredExpenses = expenses.filter(exp => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (exp.expense_number && exp.expense_number.toLowerCase().includes(q)) ||
      (exp.title && exp.title.toLowerCase().includes(q)) ||
      (exp.beneficiary_name && exp.beneficiary_name.toLowerCase().includes(q)) ||
      (exp.notes && exp.notes.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      
      {/* 1. Top Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-xs">
            <TrendingDown className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <span>إدارة المصروفات وشجرة النفقات العامة</span>
              {summary.pending_requests_count > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white font-bold text-xs animate-pulse">
                  {summary.pending_requests_count} طلب بانتظار الموافقة
                </span>
              )}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              شجرة النفقات (تشغيلية، إلزامية ورواتب، وسائل نقل المناديب) ومتابعة طلبات الوقود والصيانة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setIsNewExpenseOpen(true)}
            className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md shadow-rose-600/20 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة سند مصروف جديد</span>
          </button>

          <button
            onClick={loadData}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-rose-600' : ''}`} />
          </button>

          <button
            onClick={() => window.print()}
            className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Cards Ribbon */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Total Expenses */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white p-5 rounded-3xl shadow-lg space-y-1">
          <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
            <DollarSign className="w-4 h-4 text-rose-400" />
            إجمالي المصروفات الكلية للفترة
          </span>
          <div className="text-2xl font-black">
            {Number(summary.total_expenses || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-slate-400 pt-1 flex justify-between">
            <span>{summary.total_count || 0} سند صرف مسجل</span>
            <span>كافة الأقسام</span>
          </div>
        </div>

        {/* 1. Operational Expenses */}
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-5 rounded-3xl shadow-lg shadow-blue-500/15 space-y-1">
          <span className="text-xs text-blue-100 font-medium flex items-center gap-1.5">
            <Building2 className="w-4 h-4" />
            1. مصروفات تشغيلية
          </span>
          <div className="text-2xl font-black">
            {Number(summary.operational_total || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-blue-200 pt-1">
            إيجارات، مرافق، إنترنت، ضيافة، مستلزمات
          </div>
        </div>

        {/* 2. Mandatory / Payroll Expenses */}
        <div className="bg-gradient-to-br from-purple-700 to-indigo-900 text-white p-5 rounded-3xl shadow-lg shadow-purple-500/15 space-y-1">
          <span className="text-xs text-purple-200 font-medium flex items-center gap-1.5">
            <Users className="w-4 h-4" />
            2. مصروفات إلزامية ورواتب
          </span>
          <div className="text-2xl font-black">
            {Number(summary.mandatory_payroll_total || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-purple-200 pt-1">
            رواتب أساسية، سلف، عمولات، مكافآت
          </div>
        </div>

        {/* 3. Rep Transport Expenses */}
        <div className="bg-gradient-to-br from-emerald-600 to-teal-800 text-white p-5 rounded-3xl shadow-lg shadow-emerald-500/15 space-y-1">
          <span className="text-xs text-emerald-100 font-medium flex items-center gap-1.5">
            <Truck className="w-4 h-4" />
            3. وسائل نقل المناديب
          </span>
          <div className="text-2xl font-black">
            {Number(summary.rep_transport_total || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-emerald-200 pt-1 flex justify-between">
            <span>وقود، صيانة، زيوت، كارتات</span>
            {summary.pending_requests_count > 0 && (
              <span className="font-bold underline cursor-pointer" onClick={() => setActiveTab('rep_requests')}>
                {summary.pending_requests_count} طلب معلق ⚡
              </span>
            )}
          </div>
        </div>

      </div>

      {/* 3. Date Filter Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <span className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" />
            <span>الفترة:</span>
          </span>
          {[
            { id: 'today', label: 'اليوم' },
            { id: 'yesterday', label: 'أمس' },
            { id: 'week', label: 'آخر 7 أيام' },
            { id: 'month', label: 'هذا الشهر' },
            { id: 'all', label: 'كل الفترات' },
            { id: 'custom', label: 'تاريخ مخصص' },
          ].map(d => (
            <button
              key={d.id}
              onClick={() => setDateFilter(d.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                dateFilter === d.id
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        {dateFilter === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">من:</span>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs outline-hidden"
            />
            <span className="text-slate-400">إلى:</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs outline-hidden"
            />
          </div>
        )}
      </div>

      {/* 4. Tab Navigation Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200">
        {[
          { id: 'tree', label: 'شجرة المصروفات التفاعلية (٣ أقسام)', icon: Layers },
          { id: 'ledger', label: 'سجل المصروفات وسندات الصرف', icon: FileText },
          { 
            id: 'rep_requests', 
            label: 'طلبات مصروفات المناديب والموافقة', 
            icon: Truck, 
            badge: summary.pending_requests_count > 0 ? summary.pending_requests_count : null 
          },
        ].map(t => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-white text-rose-700 border border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-rose-600' : 'text-slate-400'}`} />
              <span>{t.label}</span>
              {t.badge && (
                <span className="px-2 py-0.2 rounded-full bg-amber-500 text-white font-mono text-[10px] font-black">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: THE 3-CATEGORY INTERACTIVE EXPENSES TREE                     */}
      {/* ===================================================================== */}
      {activeTab === 'tree' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {(treeData?.branches || []).map((branch, idx) => {
              const borderStyles = branch.id === 'operational' 
                ? 'border-blue-200 hover:border-blue-300' 
                : branch.id === 'mandatory_payroll' 
                  ? 'border-purple-200 hover:border-purple-300' 
                  : 'border-emerald-200 hover:border-emerald-300';

              const headerGradients = branch.id === 'operational'
                ? 'from-blue-600 to-indigo-700'
                : branch.id === 'mandatory_payroll'
                  ? 'from-purple-700 to-indigo-900'
                  : 'from-emerald-600 to-teal-800';

              return (
                <div key={branch.id} className={`bg-white rounded-3xl border ${borderStyles} shadow-sm overflow-hidden flex flex-col justify-between transition-all`}>
                  
                  {/* Branch Header */}
                  <div>
                    <div className={`p-5 bg-gradient-to-br ${headerGradients} text-white space-y-2`}>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                          القسم {idx + 1}
                        </span>
                        <span className="text-xs font-mono font-bold bg-black/20 px-2 py-0.5 rounded-lg">
                          {branch.percentage}% من النفقات
                        </span>
                      </div>

                      <h3 className="text-base font-black tracking-tight">{branch.name}</h3>
                      <p className="text-[11px] text-white/80 leading-relaxed">{branch.description}</p>

                      <div className="pt-2 border-t border-white/20 flex items-baseline justify-between">
                        <span className="text-xs text-white/80">إجمالي نفقات القسم:</span>
                        <span className="text-xl font-black font-mono">
                          {Number(branch.total).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    </div>

                    {/* Subcategories Breakdown */}
                    <div className="p-4 space-y-2.5 divide-y divide-slate-100">
                      {branch.subcategories.map(sub => (
                        <div key={sub.id} className="pt-2.5 first:pt-0 flex items-center justify-between text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{sub.label}</span>
                            <span className="text-[10px] text-slate-400">{sub.count} عملية صرف ({sub.percentage}%)</span>
                          </div>
                          <div className="text-left font-mono">
                            <span className="font-black text-slate-900 block">{Number(sub.total).toLocaleString('ar-EG')} ج.م</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Branch Quick Filter Action */}
                  <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs text-slate-500 font-medium">عرض كل فواتير هذا القسم</span>
                    <button
                      onClick={() => {
                        setCategoryFilter(branch.id);
                        setActiveTab('ledger');
                      }}
                      className="px-3 py-1.5 bg-white hover:bg-slate-200 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <span>فتح السجل</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: EXPENSES LEDGER TABLE                                         */}
      {/* ===================================================================== */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          
          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500">تصنيف القسم:</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
              >
                <option value="all">كافة الأقسام (شامل)</option>
                <option value="operational">1. مصروفات تشغيلية</option>
                <option value="mandatory_payroll">2. مصروفات إلزامية ورواتب</option>
                <option value="rep_transport">3. وسائل نقل المناديب</option>
              </select>
            </div>

            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="بحث برقم السند، البيان، المستلم..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pr-8 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden"
              />
            </div>
          </div>

          {/* Ledger Table */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">سجل سندات الصرف والمصروفات</h3>
                <p className="text-xs text-slate-500">توثيق مالي متكامل لجميع المبالغ المنصرفة مع طرق الدفع والمرفقات</p>
              </div>
              <span className="text-xs font-bold text-slate-500">
                {filteredExpenses.length} سند صرف
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">رقم السند</th>
                    <th className="py-2.5 px-3">تاريخ الصرف</th>
                    <th className="py-2.5 px-3">القسم الرئيسي</th>
                    <th className="py-2.5 px-3">بند المصروف</th>
                    <th className="py-2.5 px-3">بيان وتفاصيل المصروف</th>
                    <th className="py-2.5 px-3">الجهة المستفيدة / المستلم</th>
                    <th className="py-2.5 px-3 font-black text-slate-900">المبلغ</th>
                    <th className="py-2.5 px-3">طريقة الدفع</th>
                    <th className="py-2.5 px-3 text-center">المرفق</th>
                    <th className="py-2.5 px-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredExpenses.map(exp => {
                    const catInfo = MAIN_CATEGORY_MAP[exp.main_category] || { label: exp.main_category, color: 'slate' };
                    return (
                      <tr key={exp.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-mono font-bold text-rose-700 whitespace-nowrap">
                          {exp.expense_number}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {exp.expense_date}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            exp.main_category === 'operational' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                            exp.main_category === 'mandatory_payroll' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                            'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}>
                            {catInfo.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-800 whitespace-nowrap">
                          {SUBCATEGORY_LABELS[exp.sub_category] || exp.sub_category}
                        </td>
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="font-medium text-slate-900 truncate" title={exp.title}>{exp.title}</div>
                          {exp.notes && (
                            <div className="text-[10px] text-slate-400 truncate" title={exp.notes}>{exp.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="font-bold text-slate-800">{exp.beneficiary_name || exp.rep_name || exp.employee_name || '-'}</span>
                          {exp.rep_name && <span className="text-[10px] text-slate-400 block font-normal">(مندوب)</span>}
                        </td>
                        <td className="py-3 px-3 font-mono font-black text-rose-700 text-sm whitespace-nowrap">
                          {Number(exp.amount).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px]">
                            {exp.payment_method === 'cash' ? 'نقدي (كاش)' :
                             exp.payment_method === 'instapay' ? 'إنستاباي' :
                             exp.payment_method === 'vodafone_cash' ? 'فودافون كاش' : 'تحويل بنكي'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {exp.attachment_url ? (
                            <button
                              onClick={() => setPreviewImage(exp.attachment_url)}
                              className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors cursor-pointer"
                              title="عرض الإيصال"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <button
                            onClick={() => handleDeleteExpense(exp.id)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="حذف سند المصروف"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredExpenses.length === 0 && (
              <div className="text-center py-8 text-slate-400 text-xs">
                لا توجد مصروفات مسجلة تطابق معايير الفلترة المحددة.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: REP TRANSPORT EXPENSE REQUESTS QUEUE                         */}
      {/* ===================================================================== */}
      {activeTab === 'rep_requests' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-600" />
                  <span>طلبات مصروفات الانتقال والوقود من المناديب</span>
                </h3>
                <p className="text-xs text-slate-500">مراجعة طلبات الوقود والصيانة، وفحص الفواتير، واعتمادها أو تعديل القيمة أو الرفض</p>
              </div>
              <span className="text-xs font-bold text-slate-500">
                {repRequests.length} طلب
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">رقم الطلب</th>
                    <th className="py-2.5 px-3">التاريخ والوقت</th>
                    <th className="py-2.5 px-3">المندوب</th>
                    <th className="py-2.5 px-3">نوع المصروف</th>
                    <th className="py-2.5 px-3">المبلغ المطلوب</th>
                    <th className="py-2.5 px-3">المبلغ المعتمد</th>
                    <th className="py-2.5 px-3">البيان والتفاصيل</th>
                    <th className="py-2.5 px-3 text-center">الإيصال</th>
                    <th className="py-2.5 px-3 text-center">الحالة</th>
                    <th className="py-2.5 px-3 text-center">القرار والإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {repRequests.map(req => {
                    const isPending = req.status === 'pending';
                    const isApproved = req.status === 'approved';
                    const isAdjusted = req.status === 'adjusted';
                    const isRejected = req.status === 'rejected';

                    return (
                      <tr key={req.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-mono font-bold text-slate-500 whitespace-nowrap">
                          #{req.id}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-500 whitespace-nowrap">
                          {new Date(req.created_at).toLocaleDateString('ar-EG')} {new Date(req.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="font-bold text-slate-900 block">{req.rep_name}</span>
                          <span className="text-[10px] text-slate-400 font-mono" dir="ltr">{req.rep_phone || '-'}</span>
                        </td>
                        <td className="py-3 px-3 font-bold text-emerald-700 whitespace-nowrap">
                          {SUBCATEGORY_LABELS[req.expense_type] || req.expense_type}
                        </td>
                        <td className="py-3 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                          {Number(req.requested_amount).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-3 px-3 font-mono font-black whitespace-nowrap">
                          {req.approved_amount !== null && req.approved_amount !== undefined ? (
                            <span className="text-emerald-700">{Number(req.approved_amount).toLocaleString('ar-EG')} ج.م</span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="font-medium text-slate-800 truncate" title={req.notes}>{req.notes}</div>
                          {req.odometer_reading && (
                            <div className="text-[10px] text-slate-400 font-mono">عداد: {req.odometer_reading} كم</div>
                          )}
                          {req.admin_notes && (
                            <div className="text-[10px] text-rose-600 font-medium mt-0.5 truncate" title={req.admin_notes}>
                              ملاحظة المدير: {req.admin_notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {req.attachment_url ? (
                            <button
                              onClick={() => setPreviewImage(req.attachment_url)}
                              className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors cursor-pointer"
                              title="عرض فاتورة المندوب"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {isPending && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 animate-pulse">
                              قيد المراجعة ⏳
                            </span>
                          )}
                          {isApproved && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              معتمد بالكامل ✓
                            </span>
                          )}
                          {isAdjusted && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              معتمد بقيمة معدلة ⚡
                            </span>
                          )}
                          {isRejected && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              مرفوض ✕
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {isPending ? (
                            <button
                              onClick={() => openReviewModal(req)}
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                            >
                              اتخاذ القرار ⚡
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-medium">تم البت</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {repRequests.length === 0 && (
              <div className="text-center py-8 text-slate-400 text-xs">
                لا توجد طلبات مصروفات مقدمة من المناديب حالياً.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: ADD NEW EXPENSE MODAL (ADMIN)                                */}
      {/* ===================================================================== */}
      {isNewExpenseOpen && (
        <Modal
          isOpen={isNewExpenseOpen}
          onClose={() => setIsNewExpenseOpen(false)}
          title="تسجيل سند مصروف جديد"
        >
          <form onSubmit={handleCreateExpense} className="space-y-4">
            
            {/* Main Category Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                القسم الرئيسي للمصروف <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'operational', label: '1. مصروفات تشغيلية', desc: 'إيجارات، فواتير، إنترنت، ضيافة' },
                  { id: 'mandatory_payroll', label: '2. مصروفات إلزامية', desc: 'رواتب، سلف، عمولات' },
                  { id: 'rep_transport', label: '3. وسائل نقل المناديب', desc: 'وقود، صيانة، زيوت، كارتات' },
                ].map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleMainCategoryChange(cat.id)}
                    className={`p-3 rounded-2xl border text-right transition-all cursor-pointer ${
                      newExpenseForm.main_category === cat.id
                        ? 'border-rose-600 bg-rose-50/50 shadow-xs ring-1 ring-rose-600'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <span className="font-bold text-xs text-slate-900 block">{cat.label}</span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block">{cat.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Sub-category Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                نوع / بند المصروف <span className="text-rose-500">*</span>
              </label>
              <select
                value={newExpenseForm.sub_category}
                onChange={(e) => setNewExpenseForm({ ...newExpenseForm, sub_category: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden"
                required
              >
                {(MAIN_CATEGORY_MAP[newExpenseForm.main_category]?.subcategories || []).map(subKey => (
                  <option key={subKey} value={subKey}>
                    {SUBCATEGORY_LABELS[subKey] || subKey}
                  </option>
                ))}
              </select>
            </div>

            {/* Title & Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  بيان وعنوان المصروف <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="مثال: فاتورة كهرباء المقر الرئيسي عن شهر 11"
                  value={newExpenseForm.title}
                  onChange={(e) => setNewExpenseForm({ ...newExpenseForm, title: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden font-medium"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  المبلغ المنصرف (ج.م) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="0.00"
                  value={newExpenseForm.amount}
                  onChange={(e) => setNewExpenseForm({ ...newExpenseForm, amount: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden font-black font-mono text-rose-700"
                  required
                />
              </div>
            </div>

            {/* Date, Beneficiary & Payment Method */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تاريخ الصرف
                </label>
                <input
                  type="date"
                  value={newExpenseForm.expense_date}
                  onChange={(e) => setNewExpenseForm({ ...newExpenseForm, expense_date: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الجهة المستفيدة / المستلم
                </label>
                <input
                  type="text"
                  placeholder="اسم الشخص أو الشركة المستلمة"
                  value={newExpenseForm.beneficiary_name}
                  onChange={(e) => setNewExpenseForm({ ...newExpenseForm, beneficiary_name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  طريقة الدفع والخزينة
                </label>
                <select
                  value={newExpenseForm.payment_method}
                  onChange={(e) => setNewExpenseForm({ ...newExpenseForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden"
                >
                  <option value="cash">نقدي (كاش المقر)</option>
                  <option value="instapay">إنستاباي (Instapay)</option>
                  <option value="vodafone_cash">فودافون كاش</option>
                  <option value="bank">تحويل بنكي / فيزا</option>
                </select>
              </div>
            </div>

            {/* Notes & Attachment */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ملاحظات وتفاصيل إضافية
              </label>
              <textarea
                rows="2"
                placeholder="أية ملاحظات أو تفاصيل توضيحية للسند..."
                value={newExpenseForm.notes}
                onChange={(e) => setNewExpenseForm({ ...newExpenseForm, notes: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                صورة الفاتورة أو الإيصال (اختياري)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => {
                      setNewExpenseForm({ ...newExpenseForm, attachment_url: reader.result });
                    };
                    reader.readAsDataURL(file);
                  }
                }}
                className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-rose-50 file:text-rose-700 hover:file:bg-rose-100"
              />
              {newExpenseForm.attachment_url && (
                <div className="mt-2 flex items-center gap-2">
                  <img src={newExpenseForm.attachment_url} alt="مرفق" className="w-12 h-12 rounded-lg object-cover border" />
                  <span className="text-[11px] text-emerald-600 font-bold">تم إرفاق الصورة بنجاح ✓</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsNewExpenseOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingExpense}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer disabled:opacity-50"
              >
                {savingExpense ? 'جاري التسجيل...' : 'تسجيل وحفظ السند'}
              </button>
            </div>

          </form>
        </Modal>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: REVIEW REP REQUEST MODAL (ADMIN)                             */}
      {/* ===================================================================== */}
      {isReviewModalOpen && selectedRequest && (
        <Modal
          isOpen={isReviewModalOpen}
          onClose={() => setIsReviewModalOpen(false)}
          title={`مراجعة طلب مصروف المندوب (#${selectedRequest.id})`}
        >
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            
            {/* Request Summary Card */}
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-500">اسم المندوب:</span>
                <span className="font-black text-slate-900">{selectedRequest.rep_name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-500">نوع المصروف المطلوب:</span>
                <span className="font-black text-emerald-700">
                  {SUBCATEGORY_LABELS[selectedRequest.expense_type] || selectedRequest.expense_type}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-500">المبلغ المطلوب من المندوب:</span>
                <span className="font-mono font-black text-slate-900 text-sm">
                  {Number(selectedRequest.requested_amount).toLocaleString('ar-EG')} ج.م
                </span>
              </div>
              <div className="flex justify-between items-start pt-1 border-t border-slate-200">
                <span className="font-bold text-slate-500">بيان وتفاصيل المصروف:</span>
                <span className="text-slate-800 text-left max-w-[65%] font-medium">{selectedRequest.notes}</span>
              </div>
              {selectedRequest.odometer_reading && (
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-500">قراءة عداد الكيلومتر:</span>
                  <span className="font-mono font-bold text-slate-700">{selectedRequest.odometer_reading} كم</span>
                </div>
              )}
              {selectedRequest.attachment_url && (
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-500">صورة الإيصال / الفاتورة:</span>
                  <button
                    type="button"
                    onClick={() => setPreviewImage(selectedRequest.attachment_url)}
                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>تكبير وفحص الإيصال</span>
                  </button>
                </div>
              )}
            </div>

            {/* Decision Radio Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                قرار المدير بشأن هذا الطلب <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                
                {/* 1. Approve Full */}
                <button
                  type="button"
                  onClick={() => {
                    setReviewAction('approve');
                    setAdjustedAmount(String(selectedRequest.requested_amount));
                  }}
                  className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                    reviewAction === 'approve'
                      ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 ring-1 ring-emerald-600 font-bold'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 mx-auto mb-1 text-emerald-600" />
                  <span className="text-xs block">موافقة على المبلغ المطلوب</span>
                  <span className="text-[10px] text-emerald-700 font-mono mt-0.5 block">
                    ({selectedRequest.requested_amount} ج.م)
                  </span>
                </button>

                {/* 2. Adjust Amount & Approve */}
                <button
                  type="button"
                  onClick={() => {
                    setReviewAction('adjust');
                    if (!adjustedAmount || adjustedAmount === String(selectedRequest.requested_amount)) {
                      setAdjustedAmount(String(Math.round(selectedRequest.requested_amount * 0.8)));
                    }
                  }}
                  className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                    reviewAction === 'adjust'
                      ? 'border-indigo-600 bg-indigo-50/70 text-indigo-800 ring-1 ring-indigo-600 font-bold'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <Percent className="w-4 h-4 mx-auto mb-1 text-indigo-600" />
                  <span className="text-xs block">تحديد قيمة أخرى والموافقة</span>
                  <span className="text-[10px] text-indigo-600 mt-0.5 block">اعتماد مبلغ مختلف</span>
                </button>

                {/* 3. Reject */}
                <button
                  type="button"
                  onClick={() => setReviewAction('reject')}
                  className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                    reviewAction === 'reject'
                      ? 'border-rose-600 bg-rose-50/70 text-rose-800 ring-1 ring-rose-600 font-bold'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <X className="w-4 h-4 mx-auto mb-1 text-rose-600" />
                  <span className="text-xs block">رفض الطلب</span>
                  <span className="text-[10px] text-rose-600 mt-0.5 block">مع ذكر السبب</span>
                </button>

              </div>
            </div>

            {/* Adjusted Amount Input if 'adjust' */}
            {reviewAction === 'adjust' && (
              <div className="p-3 bg-indigo-50/50 rounded-2xl border border-indigo-200 space-y-1">
                <label className="block text-xs font-bold text-indigo-900">
                  المبلغ المعتمد النهائي للصرف (ج.م) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    max={selectedRequest.requested_amount * 2}
                    value={adjustedAmount}
                    onChange={(e) => setAdjustedAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs outline-hidden font-black font-mono text-indigo-700"
                    required
                  />
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-indigo-500">ج.م</span>
                </div>
                <p className="text-[10px] text-indigo-600">
                  طلب المندوب {selectedRequest.requested_amount} ج.م، وسيتم اعتماد وصرف مبلغ {adjustedAmount || 0} ج.م فقط.
                </p>
              </div>
            )}

            {/* Admin Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {reviewAction === 'reject' ? 'سبب رفض الطلب (إلزامي للمندوب)' : 'ملاحظات وتوجيهات المدير للمندوب (اختياري)'}
                {reviewAction === 'reject' && <span className="text-rose-500">*</span>}
              </label>
              <textarea
                rows="2"
                placeholder={reviewAction === 'reject' ? 'اكتب سبب الرفض هنا ليظهر للمندوب في حسابه...' : 'أي ملاحظة أو توجيه إداري...'}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-xs outline-hidden resize-none ${
                  reviewAction === 'reject' ? 'border-rose-300 focus:border-rose-500' : 'border-slate-200'
                }`}
                required={reviewAction === 'reject'}
              />
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingReview}
                className={`px-5 py-2 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer disabled:opacity-50 ${
                  reviewAction === 'reject' ? 'bg-rose-600 hover:bg-rose-700' :
                  reviewAction === 'adjust' ? 'bg-indigo-600 hover:bg-indigo-700' :
                  'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {submittingReview ? 'جاري الحفظ...' : 'تأكيد وحفظ القرار'}
              </button>
            </div>

          </form>
        </Modal>
      )}

      {/* Image Zoom Modal */}
      {previewImage && (
        <Modal
          isOpen={!!previewImage}
          onClose={() => setPreviewImage(null)}
          title="معاينة إيصال / فاتورة المصروف"
        >
          <div className="space-y-4">
            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-900 rounded-2xl p-2">
              <img src={previewImage} alt="إيصال المصروف" className="max-w-full max-h-[65vh] object-contain rounded-lg" />
            </div>
            <div className="text-center">
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="px-5 py-2 bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </Modal>
      )}

    </div>
  );
}
