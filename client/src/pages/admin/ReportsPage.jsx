import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { 
  BarChart3, Calendar, Printer, DollarSign, ShoppingBag, 
  Package, Users, Tag, TrendingUp, TrendingDown, AlertTriangle, 
  CheckCircle2, Clock, ArrowUpRight, ArrowDownRight, RefreshCw, 
  FileText, Search, Filter, Percent, Layers, Building2, Wrench, 
  ShieldCheck, RotateCcw, Wallet, Coins, Boxes, Sparkles, Scale,
  ArrowRightLeft, UserCheck, UserX, Fingerprint, Camera, Award, Check, X,
  Landmark, CreditCard, Smartphone, Receipt, CheckCircle, XCircle
} from 'lucide-react';

const ACTION_TYPE_CONFIG = {
  discount: { label: 'طلب خصم مبيعات', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  rep_expense: { label: 'مصاريف وانتقالات مندوب', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  leave: { label: 'طلب إجازة / إذن', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  overtime: { label: 'ساعات عمل إضافي', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  cash_transfer: { label: 'تحويل نقدية للخزنة', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  sell_reserved_stock: { label: 'بيع رصيد محجوز', color: 'bg-rose-100 text-rose-800 border-rose-200' },
  add: { label: 'إضافة عنصر جديد', color: 'bg-teal-100 text-teal-800 border-teal-200' },
  edit: { label: 'تعديل بيانات', color: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  delete: { label: 'طلب حذف عنصر', color: 'bg-red-100 text-red-800 border-red-200' }
};

const PAYMENT_METHOD_CONFIG = {
  cash: { label: 'نقدي (كاش)', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  instapay: { label: 'إنستاباي (InstaPay)', color: 'text-purple-700 bg-purple-50 border-purple-200' },
  vodafone_cash: { label: 'فودافون كاش', color: 'text-rose-700 bg-rose-50 border-rose-200' },
  bank: { label: 'تحويل بنكي / فيزا', color: 'text-blue-700 bg-blue-50 border-blue-200' }
};

const CATEGORY_NAMES = {
  pos_sale: 'مبيعات كاشير مباشرة',
  customer_payment: 'تحصيل ديون عملاء',
  partner_deposit: 'إيداع رأس مال شريك',
  manual_inflow: 'إيداع يدوي بالدرج',
  supplier_payment: 'سداد دفعات موردين',
  purchase_expense: 'فاتورة مشتريات بضاعة',
  general_expense: 'مصاريف تشغيلية ونثرية',
  maintenance_cost: 'تكاليف صيانة وقطع غيار',
  partner_withdrawal: 'مسحوبات أرباح شركاء',
  manual_outflow: 'صرف يدوي من الدرج',
  safe_transfer_in: 'توريد من الخزنة إلى الدرج',
  safe_transfer_out: 'تحويل وتوريد من الدرج للخزنة'
};

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'drawer_safe' | 'user_requests' | 'cash_flow' | 'sales' | 'purchases' | 'debts' | 'inventory' | 'reps' | 'attendance' | 'payroll'
  const [dateFilter, setDateFilter] = useState('month'); // 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom'
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [loading, setLoading] = useState(true);

  // Reports Data States
  const [overviewData, setOverviewData] = useState(null);
  const [drawerSafeData, setDrawerSafeData] = useState(null);
  const [userRequestsData, setUserRequestsData] = useState(null);
  const [cashFlowData, setCashFlowData] = useState(null);
  const [salesData, setSalesData] = useState([]);
  const [debtsData, setDebtsData] = useState(null);
  const [inventoryData, setInventoryData] = useState(null);
  const [repsData, setRepsData] = useState([]);
  const [purchasesData, setPurchasesData] = useState([]);
  const [attendanceData, setAttendanceData] = useState(null);
  const [payrollData, setPayrollData] = useState(null);
  const [employeesList, setEmployeesList] = useState([]);

  // Sub-filters for Attendance & Payroll & Drawer/Requests
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState('');
  const [tableSearch, setTableSearch] = useState('');
  const [drawerSafeSearch, setDrawerSafeSearch] = useState('');
  const [drawerMethodFilter, setDrawerMethodFilter] = useState('all');
  const [drawerTypeFilter, setDrawerTypeFilter] = useState('all');
  const [userRequestsSearch, setUserRequestsSearch] = useState('');
  const [userRequestsTypeFilter, setUserRequestsTypeFilter] = useState('all');
  const [userRequestsStatusFilter, setUserRequestsStatusFilter] = useState('all');
  const [showExpensesSubcategories, setShowExpensesSubcategories] = useState(false);

  // Calculate Date Strings for queries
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

  const loadAllReports = async () => {
    setLoading(true);
    const dateQuery = getDateRangeParams();
    const empParam = selectedEmployee ? `&employee_id=${selectedEmployee}` : '';
    const attStatusParam = attendanceStatusFilter ? `&status=${attendanceStatusFilter}` : '';
    const attQuery = dateQuery ? `${dateQuery}${empParam}${attStatusParam}` : (empParam || attStatusParam ? `?${(empParam + attStatusParam).replace(/^&/, '')}` : '');
    const payQuery = dateQuery ? `${dateQuery}${empParam}` : (empParam ? `?${empParam.replace(/^&/, '')}` : '');

    try {
      const results = await Promise.allSettled([
        api.getReportsOverview(dateQuery),
        api.getCashFlowReport(dateQuery),
        api.getSalesReport(dateQuery),
        api.getDebtsReport(),
        api.getInventorySerialsReport(),
        api.getRepsPerformanceReport(),
        api.getPurchases(dateQuery),
        api.getAttendanceReport(attQuery),
        api.getPayrollReport(payQuery),
        api.getEmployees(),
        api.getDrawerSafeReport(dateQuery),
        api.getUserRequestsReport(dateQuery)
      ]);

      const [ovRes, cfRes, salesRes, debtsRes, invRes, repsRes, purRes, attRes, payRes, empRes, dsRes, urRes] = results.map(
        r => (r.status === 'fulfilled' ? r.value : { success: false, error: r.reason })
      );

      if (ovRes?.success) setOverviewData(ovRes);
      if (cfRes?.success) setCashFlowData(cfRes);
      if (salesRes?.success) setSalesData(salesRes.invoices || []);
      if (debtsRes?.success) setDebtsData(debtsRes);
      if (invRes?.success) setInventoryData(invRes);
      if (repsRes?.success) setRepsData(repsRes.reps || []);
      if (purRes?.success) setPurchasesData(purRes.purchases || []);
      if (attRes?.success) setAttendanceData(attRes);
      if (payRes?.success) setPayrollData(payRes);
      if (empRes?.success) setEmployeesList(empRes.employees || []);
      if (dsRes?.success) setDrawerSafeData(dsRes);
      if (urRes?.success) setUserRequestsData(urRes);
    } catch (err) {
      console.error('Error loading reports:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllReports();
  }, [dateFilter, customFrom, customTo, selectedEmployee, attendanceStatusFilter]);

  // Dedicated Print Engine: Prints ONLY the active report table in official certified layout
  const handlePrintReport = (specificTableId = null) => {
    const tableId = specificTableId || `report-table-${activeTab}`;
    let tableEl = document.getElementById(tableId);

    if (!tableEl) {
      tableEl = document.querySelector('#printable-report-area table');
    }

    if (!tableEl) {
      alert('لا يوجد جدول بيانات متاح للطباعة في هذا القسم حالياً.');
      return;
    }

    const clonedTable = tableEl.cloneNode(true);
    clonedTable.querySelectorAll('.no-print, button, input, select, textarea').forEach(el => el.remove());

    const currentTabObj = tabs.find(t => t.id === activeTab);
    const reportTitle = currentTabObj ? currentTabObj.label : 'تقرير النظام المالي والإداري';

    let periodStr = '';
    if (dateFilter === 'today') {
      periodStr = `اليوم (${new Date().toLocaleDateString('ar-EG')})`;
    } else if (dateFilter === 'yesterday') {
      const y = new Date(); y.setDate(y.getDate() - 1);
      periodStr = `أمس (${y.toLocaleDateString('ar-EG')})`;
    } else if (dateFilter === 'week') {
      periodStr = 'آخر 7 أيام';
    } else if (dateFilter === 'month') {
      periodStr = `هذا الشهر (${new Date().toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })})`;
    } else if (dateFilter === 'custom' && customFrom && customTo) {
      periodStr = `من ${customFrom} إلى ${customTo}`;
    } else {
      periodStr = 'كافة الفترات والبيانات المسجلة';
    }

    const printHtml = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8">
        <title>${reportTitle}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 10mm 12mm;
          }
          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
            direction: rtl;
            margin: 0;
            padding: 0;
            color: #0f172a;
            background: #fff;
            font-size: 9.5pt;
            line-height: 1.4;
          }
          .official-header {
            border-bottom: 2px solid #0f172a;
            padding-bottom: 12px;
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
          }
          .brand-title {
            font-size: 15pt;
            font-weight: 900;
            color: #0f172a;
            margin: 0 0 4px 0;
          }
          .brand-subtitle {
            font-size: 9pt;
            color: #64748b;
            margin: 0;
          }
          .report-meta-box {
            text-align: left;
            font-size: 9pt;
          }
          .report-tag {
            display: inline-block;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            padding: 3px 8px;
            border-radius: 6px;
            font-weight: bold;
            color: #1e293b;
            margin-top: 4px;
          }
          .report-heading {
            text-align: center;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 8px 12px;
            margin-bottom: 14px;
            font-size: 12pt;
            font-weight: 800;
            color: #1e293b;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 16px;
          }
          th, td {
            border: 1px solid #cbd5e1;
            padding: 6px 8px;
            text-align: right;
            font-size: 8.5pt;
          }
          th {
            background-color: #f1f5f9 !important;
            color: #0f172a;
            font-weight: bold;
          }
          tr:nth-child(even) td {
            background-color: #fafbfc;
          }
          .font-black, .font-bold {
            font-weight: 800 !important;
          }
          .text-emerald { color: #047857 !important; }
          .text-rose { color: #be123c !important; }
          .text-center { text-align: center !important; }
          .text-left { text-align: left !important; }
          .official-signatures {
            margin-top: 30px;
            padding-top: 15px;
            border-top: 1px dashed #cbd5e1;
            display: flex;
            justify-content: space-between;
            font-size: 9pt;
            color: #334155;
            page-break-inside: avoid;
          }
          .sig-column {
            width: 30%;
            text-align: center;
          }
          .sig-space {
            margin-top: 40px;
            border-bottom: 1px solid #94a3b8;
          }
          .footer-note {
            margin-top: 15px;
            text-align: center;
            font-size: 7.5pt;
            color: #94a3b8;
          }
          .no-print { display: none !important; }
        </style>
      </head>
      <body>
        <div class="official-header">
          <div>
            <div class="brand-title">نظام إدارة ومتابعة العمليات التجارية والمناديب</div>
            <div class="brand-subtitle">تقرير مالي وإداري معتمد ومستخرج آلياً</div>
          </div>
          <div class="report-meta-box">
            <div><b>اسم التقرير:</b> ${reportTitle}</div>
            <div class="report-tag"><b>الفترة:</b> ${periodStr}</div>
            <div style="font-size: 8pt; color: #64748b; margin-top: 3px;">تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')}</div>
          </div>
        </div>

        <div class="report-heading">
          ${reportTitle} • ${periodStr}
        </div>

        <div>
          ${clonedTable.outerHTML}
        </div>

        <div class="official-signatures">
          <div class="sig-column">
            <div><b>إعداد / مدخل البيانات:</b></div>
            <div class="sig-space"></div>
          </div>
          <div class="sig-column">
            <div><b>المحاسب المالي المسؤول:</b></div>
            <div class="sig-space"></div>
          </div>
          <div class="sig-column">
            <div><b>اعتماد الإدارة العامة:</b></div>
            <div class="sig-space"></div>
          </div>
        </div>

        <div class="footer-note">
          هذا التقرير وثيقة داخلية رسمية للمؤسسة • تم استخراجه بواسطة النظام الآلي
        </div>
      </body>
      </html>
    `;

    const printIframe = document.createElement('iframe');
    printIframe.style.position = 'fixed';
    printIframe.style.right = '0';
    printIframe.style.bottom = '0';
    printIframe.style.width = '0';
    printIframe.style.height = '0';
    printIframe.style.border = '0';
    document.body.appendChild(printIframe);

    const frameDoc = printIframe.contentWindow || printIframe.contentDocument;
    const doc = frameDoc.document || frameDoc;
    doc.open();
    doc.write(printHtml);
    doc.close();

    setTimeout(() => {
      printIframe.contentWindow.focus();
      printIframe.contentWindow.print();
      setTimeout(() => {
        if (printIframe.parentNode) {
          document.body.removeChild(printIframe);
        }
      }, 1500);
    }, 400);
  };

  const tabs = [
    { id: 'overview', label: 'قائمة الدخل والأرباح الشاملة', icon: TrendingUp },
    { id: 'drawer_safe', label: 'دفتر يومية الدرج والخزنة الرئيسية', icon: Landmark, badge: 'جديد' },
    { id: 'user_requests', label: 'تقرير طلبات المستخدمين والرقابة', icon: ShieldCheck, badge: 'جديد' },
    { id: 'cash_flow', label: 'التدفقات النقدية والخزينة', icon: Wallet },
    { id: 'sales', label: 'تقرير المبيعات والكاشير والمناديب', icon: ShoppingBag },
    { id: 'purchases', label: 'تقرير المشتريات والتوريد', icon: Layers },
    { id: 'debts', label: 'تقرير الحسابات الآجلة والديون', icon: DollarSign },
    { id: 'inventory', label: 'المخازن المتعددة وتتبع السيريالات', icon: Tag },
    { id: 'reps', label: 'تقرير أداء المناديب والتحصيلات', icon: Users },
    { id: 'attendance', label: 'تقرير الحضور والانصراف والدوام', icon: Clock },
    { id: 'payroll', label: 'كشف مسير الرواتب والمستحقات', icon: Coins },
  ];

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          nav, aside, header, .no-print, button {
            display: none !important;
          }
          body {
            background: #fff !important;
            color: #000 !important;
          }
        }
      `}</style>
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">مركز التقارير والتحليلات الشاملة</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              قائمة الدخل، صافي المبيعات، خصم المرتجعات، التدفقات النقدية، تقييم المخازن، والسيريالات
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadAllReports}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث التقارير"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          <button
            onClick={() => handlePrintReport()}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة التقرير</span>
          </button>
        </div>
      </div>

      {/* 2. Date Range Filter Toolbar */}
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
                  ? 'bg-blue-600 text-white shadow-xs'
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

      {/* 3. Report Section Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200">
        {tabs.map(t => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-white text-blue-700 border border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
              <span>{t.label}</span>
              {t.badge && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  isActive ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
                }`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 4. Active Report Content */}
      <div id="printable-report-area" className="space-y-6">

        {/* ================================================================= */}
        {/* TAB 1: EXECUTIVE OVERVIEW & INCOME STATEMENT                      */}
        {/* ================================================================= */}
        {activeTab === 'overview' && overviewData && (
          <div className="space-y-6">
            
            {/* Main Profit & Sales KPI Ribbon (5 Comprehensive Cards) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              
              {/* Card 1: Net Sales Volume */}
              <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-4.5 rounded-3xl shadow-lg shadow-blue-500/15 space-y-1">
                <span className="text-xs text-blue-100 font-medium">صافي إيرادات المبيعات</span>
                <div className="text-2xl font-black">
                  {Number(overviewData.sales?.net_sales_volume ?? overviewData.sales?.total_sales_volume ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-blue-200 pt-1 flex justify-between">
                  <span>الإجمالي: {Number(overviewData.sales?.gross_sales_volume || overviewData.sales?.total_sales_volume || 0).toLocaleString()} ج.م</span>
                  <span>المرتجع: -{Number(overviewData.returns?.total_refunded_amount || 0).toLocaleString()} ج.م</span>
                </div>
              </div>

              {/* Card 2: Net COGS */}
              <div className="bg-gradient-to-br from-slate-800 to-slate-900 text-white p-4.5 rounded-3xl shadow-lg space-y-1">
                <span className="text-xs text-slate-300 font-medium">صافي تكلفة البضاعة المباعة (COGS)</span>
                <div className="text-2xl font-black">
                  {Number(overviewData.cogs || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-slate-400 pt-1">
                  تكلفة الشراء الفعلية للأصناف المباعة
                </div>
              </div>

              {/* Card 3: Gross Commercial Profit */}
              <div className="bg-gradient-to-br from-teal-600 to-cyan-800 text-white p-4.5 rounded-3xl shadow-lg shadow-teal-500/15 space-y-1">
                <span className="text-xs text-teal-100 font-medium">مجمل الربح التجاري</span>
                <div className="text-2xl font-black">
                  {Number(overviewData.gross_profit || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-teal-200 pt-1">
                  هامش تجاري: {overviewData.sales?.net_sales_volume > 0 ? Math.round((overviewData.gross_profit / overviewData.sales.net_sales_volume) * 100) : 0}%
                </div>
              </div>

              {/* Card 4: Total Expenses & Advances */}
              <div className="bg-gradient-to-br from-amber-600 to-rose-700 text-white p-4.5 rounded-3xl shadow-lg shadow-rose-500/15 space-y-1">
                <span className="text-xs text-amber-100 font-medium flex items-center justify-between">
                  <span>إجمالي المصروفات والسلف</span>
                  <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded-full">{overviewData.expenses?.count || 0} حركة</span>
                </span>
                <div className="text-2xl font-black">
                  -{Number(overviewData.expenses?.total ?? overviewData.expenses?.grand_total ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-amber-100 pt-1 flex justify-between">
                  <span>تشغيلية: {Number(overviewData.expenses?.operational || 0).toLocaleString()} ج.م</span>
                  <span>سلف ورواتب: {Number((overviewData.expenses?.advances_total || 0) + (overviewData.expenses?.salaries_total || 0)).toLocaleString()} ج.م</span>
                </div>
              </div>

              {/* Card 5: Net Operating Profit / Loss */}
              <div className={`p-4.5 rounded-3xl shadow-lg space-y-1 text-white ${(overviewData.net_profit ?? 0) >= 0 ? 'bg-gradient-to-br from-emerald-600 to-teal-800 shadow-emerald-500/20' : 'bg-gradient-to-br from-rose-600 to-red-800 shadow-rose-500/20'}`}>
                <span className="text-xs font-medium flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    {(overviewData.net_profit ?? 0) >= 0 ? 'صافي الربح التشغيلي النهائي' : 'صافي العجز / الخسارة التشغيلية'}
                  </span>
                  <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded-full font-bold">
                    {overviewData.net_profit_margin ?? 0}%
                  </span>
                </span>
                <div className="text-2xl font-black">
                  {Number(overviewData.net_profit ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-white/80 pt-1">
                  بعد خصم البضاعة والمصروفات والسلف
                </div>
              </div>

            </div>

            {/* Official Income Statement Table (قائمة الدخل والأرباح الشاملة) */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 bg-blue-50 text-blue-700 rounded-2xl">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
                      <span>قائمة الدخل والأرباح الشاملة (Income Statement)</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">معتمد محاسبياً</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      البيان المحاسبي الرسمي الشامل للإيرادات، تكلفة المبيعات، كافة المصروفات التشغيلية والسلف، وصافي الربح للفترة
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    onClick={() => handlePrintReport('report-table-overview')}
                    className="no-print px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة جدول قائمة الدخل فقط</span>
                  </button>
                </div>
              </div>

              {/* The Income Statement Table */}
              <div className="overflow-x-auto">
                <table id="report-table-overview" className="w-full text-right text-xs border border-slate-200 rounded-2xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">البند المحاسبي والبيان</th>
                      <th className="py-3 px-3">التصنيف المالي</th>
                      <th className="py-3 px-3">الشرح والتفاصيل للفترة</th>
                      <th className="py-3 px-4 text-left font-mono">القيمة بالجنيه (ج.م)</th>
                      <th className="py-3 px-3 text-center">% من صافي المبيعات</th>
                      <th className="py-3 px-3 text-center">الأثر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    
                    {/* Section 1: Revenues */}
                    <tr className="bg-blue-50/40 font-bold text-blue-900">
                      <td colSpan="6" className="py-2.5 px-4 text-xs font-black">
                        أولاً: إيرادات النشاط التجاري ومبيعات البضاعة (Operating Revenues)
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-bold text-slate-900">إجمالي مبيعات البضاعة (Gross Sales)</td>
                      <td className="py-2.5 px-3 text-slate-600">إيراد مبيعات</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        مبيعات المحل (POS): {Number(overviewData.sales?.pos_direct_sales_volume || 0).toLocaleString()} ج.م • مبيعات المناديب (REP): {Number(overviewData.sales?.rep_sales_volume || 0).toLocaleString()} ج.م
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-slate-900">
                        +{Number(overviewData.sales?.gross_sales_volume || overviewData.sales?.total_sales_volume || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.sales?.gross_sales_volume || overviewData.sales?.total_sales_volume || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '100.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="text-emerald-700 font-bold text-xs">+</span>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-rose-700">
                      <td className="py-2.5 px-4 font-bold">يخصم: مردودات ومسموحات المبيعات (Sales Returns)</td>
                      <td className="py-2.5 px-3 text-slate-600">خصم مبيعات</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        إجمالي المبالغ المستردة للعملاء ({overviewData.returns?.total_returns_count || 0} مرتجع • {overviewData.returns?.total_returned_items || 0} قطعة)
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-rose-700">
                        -{Number(overviewData.returns?.total_refunded_amount || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-rose-700">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.returns?.total_refunded_amount || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-rose-700">-</td>
                    </tr>
                    <tr className="bg-slate-50/80 font-black text-slate-900 border-t border-b border-slate-200">
                      <td className="py-3 px-4 font-black text-blue-900">= صافي إيرادات المبيعات (Net Sales)</td>
                      <td className="py-3 px-3 text-blue-800">أساس الحساب</td>
                      <td className="py-3 px-3 text-slate-500 text-[11px]">صافي حجم المبيعات الفعلي بعد استبعاد كافة المرتجعات</td>
                      <td className="py-3 px-4 text-left font-mono text-sm font-black text-blue-900">
                        {Number(overviewData.sales?.net_sales_volume || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">100.0%</td>
                      <td className="py-3 px-3 text-center font-bold">=</td>
                    </tr>

                    {/* Section 2: COGS & Gross Profit */}
                    <tr className="bg-indigo-50/40 font-bold text-indigo-900">
                      <td colSpan="6" className="py-2.5 px-4 text-xs font-black">
                        ثانياً: تكلفة المبيعات ومجمل الربح التجاري (Cost of Goods Sold & Gross Profit)
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-slate-800">
                      <td className="py-2.5 px-4 font-bold">يخصم: صافي تكلفة البضاعة المباعة (Net COGS)</td>
                      <td className="py-2.5 px-3 text-slate-600">تكلفة مباشرة</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        تكلفة شراء الأصناف المباعة الصافية مخصوماً منها تكلفة المرتجعات
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-slate-800">
                        -{Number(overviewData.cogs || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.cogs || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold">-</td>
                    </tr>
                    <tr className="bg-teal-50/60 font-black text-teal-900 border-t border-b border-teal-100">
                      <td className="py-3 px-4 font-black">= مجمل الربح التجاري (Gross Profit)</td>
                      <td className="py-3 px-3 text-teal-800">هامش تجاري</td>
                      <td className="py-3 px-3 text-slate-500 text-[11px]">الفارق بين صافي المبيعات وتكلفة شراء البضاعة</td>
                      <td className="py-3 px-4 text-left font-mono text-sm font-black text-teal-800">
                        +{Number(overviewData.gross_profit || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-teal-800">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.gross_profit || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-teal-800">=</td>
                    </tr>

                    {/* Section 3: Other Operating Income */}
                    <tr className="bg-purple-50/40 font-bold text-purple-900">
                      <td colSpan="6" className="py-2.5 px-4 text-xs font-black">
                        ثالثاً: الإيرادات التشغيلية والخدمية الإضافية (Other Operating Income)
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-bold text-purple-900">يضاف: إيرادات مصنعيات الصيانة والخدمات</td>
                      <td className="py-2.5 px-3 text-slate-600">إيراد خدمات</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        رسوم وخدمات وقطع الصيانة المنجزة ({overviewData.maintenance?.completed_orders || 0} أمر صيانة منجز)
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-purple-800">
                        +{Number(overviewData.maintenance?.total_service_fees || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.maintenance?.total_service_fees || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-purple-700">+</td>
                    </tr>
                    <tr className="bg-slate-50/80 font-black text-slate-900 border-t border-b border-slate-200">
                      <td className="py-3 px-4 font-black text-slate-900">= إجمالي الدخل التشغيلي قبل المصروفات</td>
                      <td className="py-3 px-3 text-slate-700">دخل تشغيلي</td>
                      <td className="py-3 px-3 text-slate-500 text-[11px]">مجمل الربح التجاري للبضاعة + إيرادات خدمات الصيانة</td>
                      <td className="py-3 px-4 text-left font-mono text-sm font-black text-slate-900">
                        {Number(overviewData.total_operating_revenue ?? overviewData.total_net_income ?? 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.total_operating_revenue ?? overviewData.total_net_income ?? 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-3 px-3 text-center font-bold">=</td>
                    </tr>

                    {/* Section 4: Operating Expenses & Payroll */}
                    <tr className="bg-amber-50/50 font-bold text-amber-900">
                      <td colSpan="6" className="py-2.5 px-4 text-xs font-black">
                        رابعاً: المصروفات والنفقات التشغيلية والسلف (Operating Expenses, Transport & Payroll)
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-amber-950">
                      <td className="py-2.5 px-4 font-bold">يخصم: المصروفات التشغيلية والمكتبية</td>
                      <td className="py-2.5 px-3 text-slate-600">شجرة المصروفات</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        إيجار، فواتير كهرباء ومياه، إنترنت واتصالات، بوفيه، مهمات ومستلزمات، إعلانات
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-amber-800">
                        -{Number(overviewData.expenses?.operational || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.operational || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-amber-800">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-purple-950">
                      <td className="py-2.5 px-4 font-bold">يخصم: مصاريف وانتقالات المناديب ووسائل النقل</td>
                      <td className="py-2.5 px-3 text-slate-600">أذونات مناديب</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        وقود وبنزين، صيانة سيارات، كارتات ورسوم طرق، بدلات سفر وانتقال معتمدة
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-purple-800">
                        -{Number(overviewData.expenses?.rep_transport || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.rep_transport || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-purple-800">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-rose-950">
                      <td className="py-2.5 px-4 font-bold">يخصم: سلف الموظفين المصروفة للفترة</td>
                      <td className="py-2.5 px-3 text-slate-600">سلف معتمدة</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        سلف نقدية منصرفة للعاملين خلال الفترة ({overviewData.expenses?.advances_count || 0} سلفة معتمدة)
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-rose-800">
                        -{Number(overviewData.expenses?.advances_total || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.advances_total || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-rose-800">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50 text-rose-950">
                      <td className="py-2.5 px-4 font-bold">يخصم: مسير الرواتب المقفلة والمدفوعة</td>
                      <td className="py-2.5 px-3 text-slate-600">رواتب واستحقاقات</td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        صافي رواتب تم تقفيلها وصرفها من الخزنة أو الدرج ({overviewData.expenses?.salaries_count || 0} مسير مقفل)
                      </td>
                      <td className="py-2.5 px-4 text-left font-mono font-bold text-rose-800">
                        -{Number(overviewData.expenses?.salaries_total || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.salaries_total || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-rose-800">-</td>
                    </tr>
                    {Number(overviewData.expenses?.mandatory_payroll || 0) > 0 && (
                      <tr className="hover:bg-slate-50 text-slate-800">
                        <td className="py-2.5 px-4 font-bold">يخصم: مصروفات إدارية وتأمينات ومستحقات أخرى</td>
                        <td className="py-2.5 px-3 text-slate-600">شجرة المصروفات</td>
                        <td className="py-2.5 px-3 text-slate-500 text-[11px]">تأمينات، رسوم إدارية، ومستحقات إدارية متنوعة</td>
                        <td className="py-2.5 px-4 text-left font-mono font-bold text-slate-800">
                          -{Number(overviewData.expenses?.mandatory_payroll || 0).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono">
                          {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.mandatory_payroll || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold">-</td>
                      </tr>
                    )}
                    <tr className="bg-rose-50/60 font-black text-rose-900 border-t border-b border-rose-200">
                      <td className="py-3 px-4 font-black text-rose-900">= إجمالي كافة المصروفات والنفقات والسلف المنصرفة</td>
                      <td className="py-3 px-3 text-rose-800">إجمالي الأعباء</td>
                      <td className="py-3 px-3 text-slate-500 text-[11px]">مجموع كافة المصروفات التشغيلية + مصاريف المناديب + السلف والرواتب</td>
                      <td className="py-3 px-4 text-left font-mono text-sm font-black text-rose-800">
                        -{Number(overviewData.expenses?.total ?? overviewData.expenses?.grand_total ?? 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-rose-800">
                        {(overviewData.sales?.net_sales_volume > 0 ? (((overviewData.expenses?.total || 0) / overviewData.sales.net_sales_volume) * 100).toFixed(1) : '0.0')}%
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-rose-800">-</td>
                    </tr>

                    {/* Section 5: Final Net Operating Profit / Loss */}
                    <tr className={`border-t-2 border-b-2 ${(overviewData.net_profit ?? 0) >= 0 ? 'bg-emerald-100/70 border-emerald-500 text-emerald-950' : 'bg-rose-100/70 border-rose-500 text-rose-950'}`}>
                      <td className="py-4 px-4 font-black text-sm sm:text-base">
                        {(overviewData.net_profit ?? 0) >= 0 ? '✓ صافي الربح التشغيلي النهائي (Net Operating Profit)' : '⚠️ صافي العجز / الخسارة التشغيلية (Net Operating Loss)'}
                      </td>
                      <td className="py-4 px-3 font-bold">
                        {(overviewData.net_profit ?? 0) >= 0 ? 'صافي أرباح' : 'صافي خسارة'}
                      </td>
                      <td className="py-4 px-3 text-[11px] font-medium text-slate-700">
                        (إجمالي الدخل التشغيلي للبضاعة والصيانة) مطروحاً منه (كافة المصروفات والسلف والنفقات)
                      </td>
                      <td className={`py-4 px-4 text-left font-mono text-base sm:text-lg font-black ${(overviewData.net_profit ?? 0) >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                        {Number(overviewData.net_profit ?? 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className={`py-4 px-3 text-center font-mono text-sm font-black ${(overviewData.net_profit ?? 0) >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                        {overviewData.net_profit_margin ?? 0}%
                      </td>
                      <td className="py-4 px-3 text-center font-black text-sm">=</td>
                    </tr>

                  </tbody>
                </table>
              </div>

              {/* Collapsible Expense Subcategories Breakdown */}
              {overviewData.expenses?.subcategories && overviewData.expenses.subcategories.length > 0 && (
                <div className="pt-2">
                  <button
                    onClick={() => setShowExpensesSubcategories(!showExpensesSubcategories)}
                    className="no-print text-xs font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1.5 p-2 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <span>{showExpensesSubcategories ? 'إخفاء' : 'عرض'} تفاصيل بنود شجرة المصروفات المنفقة للفترة ({overviewData.expenses.subcategories.length} بند مسجل)</span>
                  </button>

                  {showExpensesSubcategories && (
                    <div className="mt-3 p-4 bg-slate-50 rounded-2xl border border-slate-200/80 overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="text-slate-600 font-bold border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3">البند الفرعي</th>
                            <th className="py-2 px-3">التصنيف الرئيسي</th>
                            <th className="py-2 px-3 text-center">عدد الحركات</th>
                            <th className="py-2 px-3 text-left">إجمالي المنصرف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60 text-slate-700">
                          {overviewData.expenses.subcategories.map((sc, i) => (
                            <tr key={i} className="hover:bg-white/60">
                              <td className="py-2 px-3 font-bold text-slate-900">{sc.label || sc.sub_category}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {sc.main_category === 'operational' ? 'تشغيلي ومكتبي' : (sc.main_category === 'rep_transport' ? 'انتقالات ومركبات مناديب' : 'مستحقات ورواتب')}
                              </td>
                              <td className="py-2 px-3 text-center font-mono">{sc.count}</td>
                              <td className="py-2 px-3 text-left font-mono font-bold text-rose-700">
                                -{Number(sc.amount).toLocaleString('ar-EG')} ج.م
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sales Channel Breakdown: POS Direct vs Field Reps */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500">مبيعات الكاشير المباشرة (المحل)</span>
                  <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs">
                    POS
                  </span>
                </div>
                <div className="text-xl font-black text-slate-900">
                  {Number(overviewData.sales?.pos_direct_sales_volume || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {overviewData.sales?.pos_invoices_count || 0} فاتورة مباشرة من نقطة البيع
                </p>
              </div>

              <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500">مبيعات المناديب في الرحلات</span>
                  <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs">
                    REP
                  </span>
                </div>
                <div className="text-xl font-black text-indigo-700">
                  {Number(overviewData.sales?.rep_sales_volume || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {overviewData.sales?.rep_invoices_count || 0} فاتورة بيع ميدانية
                </p>
              </div>

              <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500">مرتجعات المبيعات المستردة</span>
                  <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold text-xs">
                    RET
                  </span>
                </div>
                <div className="text-xl font-black text-rose-600">
                  -{Number(overviewData.returns?.total_refunded_amount || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {overviewData.returns?.total_returns_count || 0} طلب مرتجع ({overviewData.returns?.total_returned_items || 0} قطعة)
                </p>
              </div>
            </div>

            {/* Multi-Warehouse Valuation & Serials Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Multi-Warehouse Status */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-indigo-600" />
                    <span>تقييم المخزون متعدد المخازن (رئيسي + جانبي):</span>
                  </span>
                  <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-lg">
                    {overviewData.inventory?.total_units_in_stock || 0} قطعة بالمخزنين
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 bg-slate-50 rounded-2xl">
                    <span className="text-slate-400 block font-bold">المقر الرئيسي:</span>
                    <span className="text-sm font-black text-slate-900 mt-0.5 block">
                      {Number(overviewData.inventory?.main_cost_valuation || 0).toLocaleString()} ج.م
                    </span>
                    <span className="text-[10px] text-slate-400">{overviewData.inventory?.main_stock_units || 0} قطعة في المعرض</span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-2xl">
                    <span className="text-slate-400 block font-bold">المخزن الجانبي (الاحتياطي):</span>
                    <span className="text-sm font-black text-slate-900 mt-0.5 block">
                      {Number(overviewData.inventory?.side_cost_valuation || 0).toLocaleString()} ج.م
                    </span>
                    <span className="text-[10px] text-slate-400">{overviewData.inventory?.side_stock_units || 0} قطعة في المستودع</span>
                  </div>
                </div>

                <div className="p-3 bg-indigo-50/60 rounded-xl flex items-center justify-between text-xs">
                  <span className="font-bold text-indigo-900">إجمالي القيمة البيعية المتوقعة:</span>
                  <span className="font-black text-indigo-900">{Number(overviewData.inventory?.retail_valuation || 0).toLocaleString()} ج.م</span>
                </div>
              </div>

              {/* Serials Status */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-blue-600" />
                    <span>حالة الأجهزة والسيريالات المتتبعة:</span>
                  </span>
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-lg">
                    {overviewData.serials?.total_serials_count || 0} سيريال مسجل
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-3 bg-emerald-50/60 rounded-2xl border border-emerald-100 text-center">
                    <span className="text-emerald-700 text-[11px] block font-bold">بالمخازن (متاح)</span>
                    <span className="text-lg font-black text-emerald-800 mt-1 block">
                      {overviewData.serials?.in_stock_serials || 0}
                    </span>
                  </div>
                  <div className="p-3 bg-blue-50/60 rounded-2xl border border-blue-100 text-center">
                    <span className="text-blue-700 text-[11px] block font-bold">تم بيعها</span>
                    <span className="text-lg font-black text-blue-800 mt-1 block">
                      {overviewData.serials?.sold_serials || 0}
                    </span>
                  </div>
                  <div className="p-3 bg-amber-50/60 rounded-2xl border border-amber-100 text-center">
                    <span className="text-amber-700 text-[11px] block font-bold">بالمخزن الجانبي</span>
                    <span className="text-lg font-black text-amber-800 mt-1 block">
                      {overviewData.serials?.side_serials || 0}
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-bold">تنبيهات نواقص الأصناف:</span>
                  <span className="font-bold text-rose-600">{overviewData.inventory?.low_stock_alerts_count || 0} أصناف قاربت على النفاد</span>
                </div>
              </div>

            </div>

            {/* HR & Personnel Snapshot in Overview */}
            {overviewData.hr && (
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-purple-600" />
                    <span>ملخص الموظفين ومسير الرواتب والالتزامات:</span>
                  </span>
                  <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-lg">
                    {overviewData.hr.active_employees_count || 0} موظف نشط
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="p-3 bg-purple-50/60 rounded-2xl border border-purple-100">
                    <span className="text-purple-700 text-[11px] block font-bold">الرواتب الأساسية الشهرية</span>
                    <span className="text-lg font-black text-purple-900 mt-1 block">
                      {Number(overviewData.hr.total_basic_salaries || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal">ج.م</span>
                    </span>
                  </div>
                  <div className="p-3 bg-emerald-50/60 rounded-2xl border border-emerald-100">
                    <span className="text-emerald-700 text-[11px] block font-bold">عمولات المبيعات المحققة</span>
                    <span className="text-lg font-black text-emerald-800 mt-1 block">
                      +{Number(overviewData.hr.total_commissions_earned || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal">ج.م</span>
                    </span>
                  </div>
                  <div className="p-3 bg-blue-50/60 rounded-2xl border border-blue-100">
                    <span className="text-blue-700 text-[11px] block font-bold">مكافآت العمل الإضافي</span>
                    <span className="text-lg font-black text-blue-900 mt-1 block">
                      +{Number(overviewData.hr.total_overtime_bonuses || 0).toLocaleString('ar-EG')} <span className="text-[10px] font-normal">ج.م</span>
                    </span>
                  </div>
                  <div className="p-3 bg-rose-50/60 rounded-2xl border border-rose-100">
                    <span className="text-rose-700 text-[11px] block font-bold">السلف والخصومات</span>
                    <span className="text-lg font-black text-rose-800 mt-1 block">
                      -{Number((Number(overviewData.hr.total_advances || 0) + Number(overviewData.hr.total_deductions || 0) + Number(overviewData.hr.total_late_deductions || 0))).toLocaleString('ar-EG')} <span className="text-[10px] font-normal">ج.م</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* New Additions Snapshot: Drawer & Safe + Manager Requests Audit */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Liquidity Snapshot */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-indigo-50 text-indigo-700 rounded-xl">
                      <Landmark className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 text-sm">موقف السيولة النقدية (الدرج والخزنة الرئيسية)</h4>
                      <p className="text-[11px] text-slate-500">الأرصدة اللحظية المتوفرة عبر كافة قنوات السداد</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setActiveTab('drawer_safe')}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    عرض دفتر اليومية <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {overviewData.drawer_safe ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-2xl text-center">
                        <span className="text-[11px] font-bold text-indigo-700 block">رصيد الخزنة الرئيسية</span>
                        <span className="text-xl font-black text-indigo-900 mt-1 block">
                          {Number(overviewData.drawer_safe.safe_balance ?? overviewData.drawer_safe.safe?.current_balance ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                      <div className="p-3 bg-emerald-50/70 border border-emerald-100 rounded-2xl text-center">
                        <span className="text-[11px] font-bold text-emerald-700 block">إجمالي رصيد الدرج اليومي</span>
                        <span className="text-xl font-black text-emerald-900 mt-1 block">
                          {Number(overviewData.drawer_safe.total_drawer_balance ?? overviewData.drawer_safe.drawer?.current_balance ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/60 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                      <div>
                        <span className="text-slate-500 block text-[10px]">كاش (نقدي)</span>
                        <span className="font-bold text-slate-800">
                          {Number(overviewData.drawer_safe.balances_by_method?.cash ?? overviewData.drawer_safe.drawer?.by_method?.cash ?? overviewData.drawer_safe.drawer?.cash_balance ?? 0).toLocaleString('ar-EG')} ج.م
                        </span>
                      </div>
                      <div>
                        <span className="text-purple-600 block text-[10px]">إنستاباي</span>
                        <span className="font-bold text-purple-900">
                          {Number(overviewData.drawer_safe.balances_by_method?.instapay ?? overviewData.drawer_safe.drawer?.by_method?.instapay ?? overviewData.drawer_safe.drawer?.instapay_balance ?? 0).toLocaleString('ar-EG')} ج.م
                        </span>
                      </div>
                      <div>
                        <span className="text-rose-600 block text-[10px]">فودافون كاش</span>
                        <span className="font-bold text-rose-900">
                          {Number(overviewData.drawer_safe.balances_by_method?.vodafone_cash ?? overviewData.drawer_safe.drawer?.by_method?.vodafone_cash ?? overviewData.drawer_safe.drawer?.vodafone_cash_balance ?? 0).toLocaleString('ar-EG')} ج.م
                        </span>
                      </div>
                      <div>
                        <span className="text-blue-600 block text-[10px]">بنكي / فيزا</span>
                        <span className="font-bold text-blue-900">
                          {Number(overviewData.drawer_safe.balances_by_method?.bank ?? overviewData.drawer_safe.drawer?.by_method?.bank ?? overviewData.drawer_safe.drawer?.bank_balance ?? 0).toLocaleString('ar-EG')} ج.م
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-3 bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl text-xs">
                      <span className="font-bold">إجمالي السيولة الحالية الكلية (الخزنة + الدرج):</span>
                      <span className="font-black text-emerald-400 text-sm">
                        {Number(overviewData.drawer_safe.total_all_liquidity ?? ((overviewData.drawer_safe.drawer?.current_balance || 0) + (overviewData.drawer_safe.safe?.current_balance || 0))).toLocaleString('ar-EG')} ج.م
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 py-4 text-center">جاري تحميل بيانات الدرج والخزنة...</div>
                )}
              </div>

              {/* Manager Approvals & Requests Snapshot */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-amber-50 text-amber-700 rounded-xl">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 text-sm">الرقابة الإدارية واعتمادات المدير</h4>
                      <p className="text-[11px] text-slate-500">إحصائيات طلبات الموظفين والخصومات المعتمدة للفترة</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setActiveTab('user_requests')}
                    className="text-xs font-bold text-amber-600 hover:text-amber-800 flex items-center gap-1 cursor-pointer"
                  >
                    عرض تقرير الرقابة <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <div className="p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-2xl">
                      <span className="text-[10px] text-amber-700 font-bold block">قيد الانتظار</span>
                      <span className="text-lg font-black text-amber-900 mt-0.5 block">
                        {overviewData.requests_summary?.pending_requests || 0}
                      </span>
                    </div>
                    <div className="p-2.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl">
                      <span className="text-[10px] text-emerald-700 font-bold block">معتمدة</span>
                      <span className="text-lg font-black text-emerald-900 mt-0.5 block">
                        {overviewData.requests_summary?.approved_requests || 0}
                      </span>
                    </div>
                    <div className="p-2.5 bg-blue-50/70 border border-blue-200/80 rounded-2xl">
                      <span className="text-[10px] text-blue-700 font-bold block">موافقة بتعديل</span>
                      <span className="text-lg font-black text-blue-900 mt-0.5 block">
                        {overviewData.requests_summary?.modified_requests || 0}
                      </span>
                    </div>
                    <div className="p-2.5 bg-rose-50/70 border border-rose-200/80 rounded-2xl">
                      <span className="text-[10px] text-rose-700 font-bold block">مرفوضة</span>
                      <span className="text-lg font-black text-rose-900 mt-0.5 block">
                        {overviewData.requests_summary?.rejected_requests || 0}
                      </span>
                    </div>
                  </div>

                  {overviewData.discounts_summary && (
                    <div className="p-3 bg-amber-50/50 rounded-2xl border border-amber-100 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-slate-600 font-bold block">إجمالي الخصومات الممنوحة والمعتمدة:</span>
                        <span className="text-[10px] text-slate-400">من إجمالي {overviewData.discounts_summary.total_requests || 0} طلب خصم</span>
                      </div>
                      <span className="font-black text-amber-700 text-sm">
                        {Number(overviewData.discounts_summary.total_approved || 0).toLocaleString('ar-EG')} ج.م
                      </span>
                    </div>
                  )}

                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/60 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-bold">إجمالي الطلبات المسجلة للفترة:</span>
                    <span className="font-bold text-slate-800">{overviewData.requests_summary?.total_requests || 0} حركة وطلب</span>
                  </div>
                </div>
              </div>
            </div>

          </div>
        )}

        {/* ================================================================= */}
        {/* TAB: DAILY CASH DRAWER & MAIN SAFE JOURNAL                        */}
        {/* ================================================================= */}
        {activeTab === 'drawer_safe' && drawerSafeData && (
          <div className="space-y-6">
            {/* 1. Liquidity & Vault Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-5 rounded-3xl shadow-sm space-y-1">
                <span className="text-xs text-indigo-200 font-bold flex items-center gap-1.5">
                  <Landmark className="w-4 h-4 text-indigo-300" />
                  رصيد الخزنة الرئيسية
                </span>
                <div className="text-2xl font-black mt-2 text-white">
                  {Number(drawerSafeData.current_balances?.safe_balance ?? drawerSafeData.current_balances?.safe?.current_balance ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-indigo-300">
                  خزنة المدير المركزية للتحويلات وحفظ السيولة
                </div>
              </div>

              <div className="bg-gradient-to-br from-emerald-800 to-teal-900 text-white p-5 rounded-3xl shadow-sm space-y-1">
                <span className="text-xs text-emerald-200 font-bold flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-emerald-300" />
                  إجمالي رصيد الدرج اليومي
                </span>
                <div className="text-2xl font-black mt-2 text-white">
                  {Number(drawerSafeData.current_balances?.drawer?.total_drawer ?? drawerSafeData.current_balances?.drawer?.current_balance ?? 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-emerald-200">
                  مجموع الأرصدة الحالية في جميع طرق الدفع بالدرج
                </div>
              </div>

              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-1">
                <span className="text-xs text-emerald-700 font-bold flex items-center gap-1.5">
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                  إجمالي مقبوضات الدرج بالفترة
                </span>
                <div className="text-2xl font-black mt-2 text-emerald-700">
                  +{Number(drawerSafeData.period?.total_inflow || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  مبيعات كاشير + تحصيل عملاء + إيداعات
                </div>
              </div>

              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-1">
                <span className="text-xs text-rose-700 font-bold flex items-center gap-1.5">
                  <ArrowDownRight className="w-4 h-4 text-rose-600" />
                  إجمالي مدفوعات الدرج بالفترة
                </span>
                <div className="text-2xl font-black mt-2 text-rose-700">
                  -{Number(drawerSafeData.period?.total_outflow || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  سداد موردين + مشتريات + مصاريف + تحويلات للخزنة
                </div>
              </div>
            </div>

            {/* 2. Channel Liquidity Breakdown */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-blue-50 text-blue-700 rounded-xl">
                    <Scale className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">أرصدة قنوات وطرق الدفع بالدرج وحركة الفترة</h3>
                    <p className="text-xs text-slate-500">الرصيد الفعلي المتوفر الآن وصافي الحركة خلال فترة التقرير المحددة</p>
                  </div>
                </div>
                <div className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-xl">
                  صافي تدفق الفترة: <span className={(drawerSafeData.period?.net_flow || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                    {Number(drawerSafeData.period?.net_flow || 0).toLocaleString('ar-EG')} ج.م
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {Object.entries(PAYMENT_METHOD_CONFIG).map(([key, config]) => {
                  const currentBal = drawerSafeData.current_balances?.drawer?.[key] ?? drawerSafeData.current_balances?.drawer?.by_method?.[key] ?? drawerSafeData.current_balances?.drawer?.[key + '_balance'] ?? 0;
                  const totalDrw = drawerSafeData.current_balances?.drawer?.total_drawer ?? drawerSafeData.current_balances?.drawer?.current_balance ?? 0;
                  const periodNet = drawerSafeData.period?.method_breakdown?.[key] || 0;
                  return (
                    <div key={key} className={`p-4 rounded-2xl border ${config.color} space-y-2`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">{config.label}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 font-bold">
                          {periodNet >= 0 ? `+${Number(periodNet).toLocaleString('ar-EG')}` : Number(periodNet).toLocaleString('ar-EG')} بالفترة
                        </span>
                      </div>
                      <div className="text-xl font-black">
                        {Number(currentBal).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                      </div>
                      <div className="text-[10px] text-slate-600 flex justify-between">
                        <span>الرصيد اللحظي المتاح</span>
                        <span className="font-bold text-slate-700">
                          {totalDrw > 0 
                            ? Math.round((currentBal / totalDrw) * 100) 
                            : 0}% من الدرج
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Safe Transfers History Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-indigo-50 text-indigo-700 rounded-xl">
                    <ArrowRightLeft className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">سجل تحويلات الخزنة الرئيسية والدرج</h3>
                    <p className="text-xs text-slate-500">حركات التوريد والصرف بين الدرج والخزنة واعتمادات المدير</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-indigo-800 bg-indigo-50 px-3 py-1 rounded-xl">
                  {drawerSafeData.transfers?.length || 0} حركة تحويل
                </span>
              </div>

              <div className="overflow-x-auto">
                <table id="report-table-drawer_safe_transfers" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">التاريخ والوقت</th>
                      <th className="py-2.5 px-3">نوع التحويل</th>
                      <th className="py-2.5 px-3">المبلغ</th>
                      <th className="py-2.5 px-3">طريقة الدفع بالدرج</th>
                      <th className="py-2.5 px-3">سبب التحويل</th>
                      <th className="py-2.5 px-3">مقدم الطلب</th>
                      <th className="py-2.5 px-3">المعتمد / المدير</th>
                      <th className="py-2.5 px-3 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {drawerSafeData.transfers?.map((trf) => (
                      <tr key={trf.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-500">#{trf.id}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                          {trf.created_at ? new Date(trf.created_at).toLocaleString('ar-EG') : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold text-[11px] ${
                            trf.transfer_type === 'to_safe' ? 'bg-indigo-50 text-indigo-800' : 'bg-amber-50 text-amber-800'
                          }`}>
                            {trf.transfer_type === 'to_safe' ? 'توريد من الدرج للخزنة' : 'صرف من الخزنة للدرج'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-black text-slate-900">
                          {Number(trf.amount).toLocaleString('ar-EG')} ج.م
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="text-[11px] font-bold text-slate-600">
                            {PAYMENT_METHOD_CONFIG[trf.source_drawer_method || trf.target_drawer_method]?.label || trf.source_drawer_method || 'نقدي'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 max-w-xs truncate text-slate-600" title={trf.reason}>
                          {trf.reason || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800">
                          {trf.requested_by_name || 'غير محدد'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {trf.admin_responder_name || trf.approved_by_name || 'المدير العام'}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            trf.status === 'approved' 
                              ? 'bg-emerald-100 text-emerald-800' 
                              : trf.status === 'rejected' 
                              ? 'bg-rose-100 text-rose-800' 
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {trf.status === 'approved' ? 'معتمد ومكتمل' : trf.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {(!drawerSafeData.transfers || drawerSafeData.transfers.length === 0) && (
                      <tr>
                        <td colSpan="9" className="text-center py-6 text-slate-400">
                          لا توجد حركات تحويل مسجلة بين الدرج والخزنة في هذه الفترة.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 4. Detailed Cash Drawer Journal Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-emerald-50 text-emerald-700 rounded-xl">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">دفتر يومية الدرج التفصيلي (Cash Drawer Journal)</h3>
                    <p className="text-xs text-slate-500">كافة الإيداعات والمدفوعات والمبيعات والتحصيلات المصنفة لحظياً</p>
                  </div>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-48">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="بحث بالملاحظات أو المرجع..."
                      value={drawerSafeSearch}
                      onChange={(e) => setDrawerSafeSearch(e.target.value)}
                      className="w-full pl-3 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden focus:border-blue-500"
                    />
                  </div>

                  <select
                    value={drawerTypeFilter}
                    onChange={(e) => setDrawerTypeFilter(e.target.value)}
                    className="py-1.5 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="all">كل الحركات</option>
                    <option value="inflow">وارد فقط (+)</option>
                    <option value="outflow">صادر فقط (-)</option>
                  </select>

                  <select
                    value={drawerMethodFilter}
                    onChange={(e) => setDrawerMethodFilter(e.target.value)}
                    className="py-1.5 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="all">كل طرق الدفع</option>
                    <option value="cash">نقدي (كاش)</option>
                    <option value="instapay">إنستاباي</option>
                    <option value="vodafone_cash">فودافون كاش</option>
                    <option value="bank">بنكي / فيزا</option>
                  </select>
                </div>
              </div>

              {/* Transactions Table */}
              <div className="overflow-x-auto">
                <table id="report-table-drawer_safe" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">التاريخ والوقت</th>
                      <th className="py-2.5 px-3 text-center">النوع</th>
                      <th className="py-2.5 px-3">البند / التصنيف</th>
                      <th className="py-2.5 px-3">طريقة الدفع</th>
                      <th className="py-2.5 px-3">المبلغ</th>
                      <th className="py-2.5 px-3">الرصيد بعدها</th>
                      <th className="py-2.5 px-3">المرجع</th>
                      <th className="py-2.5 px-3">البيان والملاحظات</th>
                      <th className="py-2.5 px-3">بواسطة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {drawerSafeData.transactions
                      ?.filter(tx => {
                        if (drawerTypeFilter !== 'all' && tx.transaction_type !== drawerTypeFilter) return false;
                        if (drawerMethodFilter !== 'all' && tx.payment_method !== drawerMethodFilter) return false;
                        if (drawerSafeSearch.trim()) {
                          const q = drawerSafeSearch.toLowerCase();
                          const matchNotes = (tx.notes || '').toLowerCase().includes(q);
                          const matchRef = (String(tx.reference_id || '')).toLowerCase().includes(q);
                          const matchUser = (tx.created_by_name || '').toLowerCase().includes(q);
                          const matchCat = (CATEGORY_NAMES[tx.category] || tx.category || '').toLowerCase().includes(q);
                          if (!matchNotes && !matchRef && !matchUser && !matchCat) return false;
                        }
                        return true;
                      })
                      .map((tx) => {
                        const isInflow = tx.transaction_type === 'inflow';
                        const methodCfg = PAYMENT_METHOD_CONFIG[tx.payment_method];
                        return (
                          <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2 px-3 font-mono font-bold text-slate-400">#{tx.id}</td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                              {tx.created_at ? new Date(tx.created_at).toLocaleString('ar-EG') : '—'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isInflow ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {isInflow ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                                {isInflow ? 'وارد (+)' : 'صادر (-)'}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <span className="font-bold text-slate-800">
                                {CATEGORY_NAMES[tx.category] || tx.category}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] border ${methodCfg?.color || 'bg-slate-100 text-slate-700'}`}>
                                {methodCfg?.label || tx.payment_method}
                              </span>
                            </td>
                            <td className={`py-2 px-3 font-mono font-black ${isInflow ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {isInflow ? '+' : '-'}{Number(tx.amount).toLocaleString('ar-EG')} ج.م
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700">
                              {tx.balance_after !== null && tx.balance_after !== undefined 
                                ? `${Number(tx.balance_after).toLocaleString('ar-EG')} ج.م` 
                                : '—'}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                              {tx.reference_type ? `${tx.reference_type} #${tx.reference_id || ''}` : '—'}
                            </td>
                            <td className="py-2 px-3 max-w-xs truncate text-slate-600" title={tx.notes}>
                              {tx.notes || '—'}
                            </td>
                            <td className="py-2 px-3 text-slate-600 font-medium">
                              {tx.created_by_name || 'النظام'}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB: USER REQUESTS & MANAGER DECISIONS AUDIT REPORT               */}
        {/* ================================================================= */}
        {activeTab === 'user_requests' && userRequestsData && (
          <div className="space-y-6">
            {/* 1. Requests KPI Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs text-center">
                <span className="text-[11px] font-bold text-slate-500 block">إجمالي الطلبات والحركات</span>
                <span className="text-2xl font-black text-slate-900 mt-1 block">
                  {userRequestsData.kpis?.total || 0}
                </span>
                <span className="text-[10px] text-slate-400">كافة العمليات المسجلة</span>
              </div>

              <div className="bg-amber-50/70 p-4 rounded-3xl border border-amber-200 shadow-xs text-center">
                <span className="text-[11px] font-bold text-amber-700 block">قيد الانتظار</span>
                <span className="text-2xl font-black text-amber-900 mt-1 block">
                  {userRequestsData.kpis?.pending || 0}
                </span>
                <span className="text-[10px] text-amber-600">بانتظار قرار المدير</span>
              </div>

              <div className="bg-emerald-50/70 p-4 rounded-3xl border border-emerald-200 shadow-xs text-center">
                <span className="text-[11px] font-bold text-emerald-700 block">موافقة كاملة</span>
                <span className="text-2xl font-black text-emerald-900 mt-1 block">
                  {userRequestsData.kpis?.approved || 0}
                </span>
                <span className="text-[10px] text-emerald-600">تم الاعتماد والتنفيذ</span>
              </div>

              <div className="bg-blue-50/70 p-4 rounded-3xl border border-blue-200 shadow-xs text-center">
                <span className="text-[11px] font-bold text-blue-700 block">موافقة بتعديل</span>
                <span className="text-2xl font-black text-blue-900 mt-1 block">
                  {userRequestsData.kpis?.modified || 0}
                </span>
                <span className="text-[10px] text-blue-600">اعتماد بقيمة/شروط معدلة</span>
              </div>

              <div className="bg-rose-50/70 p-4 rounded-3xl border border-rose-200 shadow-xs text-center">
                <span className="text-[11px] font-bold text-rose-700 block">مرفوضة</span>
                <span className="text-2xl font-black text-rose-900 mt-1 block">
                  {userRequestsData.kpis?.rejected || 0}
                </span>
                <span className="text-[10px] text-rose-600">رفض المدير للطلب</span>
              </div>

              <div className="bg-slate-900 text-white p-4 rounded-3xl shadow-xs text-center">
                <span className="text-[11px] font-bold text-slate-300 block">نسبة القبول الكلية</span>
                <span className="text-2xl font-black text-emerald-400 mt-1 block">
                  {userRequestsData.kpis?.approval_rate || 0}%
                </span>
                <span className="text-[10px] text-slate-400">من إجمالي الطلبات المحسومة</span>
              </div>
            </div>

            {/* 2. Breakdown by Action Type */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-blue-600" />
                  <span>توزيع الطلبات حسب الفئة والنوع:</span>
                </h4>
                <span className="text-xs text-slate-500 font-bold">
                  معدل حسم القرارات: {userRequestsData.kpis?.resolution_rate || 0}%
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setUserRequestsTypeFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    userRequestsTypeFilter === 'all'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  الكل ({userRequestsData.kpis?.total || 0})
                </button>
                {Object.entries(ACTION_TYPE_CONFIG).map(([typeKey, cfg]) => {
                  const count = userRequestsData.by_type?.[typeKey] || 0;
                  const isSelected = userRequestsTypeFilter === typeKey;
                  return (
                    <button
                      key={typeKey}
                      onClick={() => setUserRequestsTypeFilter(typeKey)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                        isSelected 
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs' 
                          : `${cfg.color} hover:opacity-90`
                      }`}
                    >
                      {cfg.label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. User Activity Rankings */}
            {userRequestsData.user_rankings && userRequestsData.user_rankings.length > 0 && (
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-purple-600" />
                    <span>نشاط المستخدمين والمناديب ومعدلات الاعتماد:</span>
                  </h4>
                  <span className="text-xs text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-lg font-bold">
                    {userRequestsData.user_rankings.length} مستخدمين قدموا طلبات
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">المستخدم / الموظف</th>
                        <th className="py-2 px-3">الدور / الصلاحية</th>
                        <th className="py-2 px-3 text-center">إجمالي الطلبات</th>
                        <th className="py-2 px-3 text-center text-emerald-700">معتمدة</th>
                        <th className="py-2 px-3 text-center text-blue-700">معدلة</th>
                        <th className="py-2 px-3 text-center text-rose-700">مرفوضة</th>
                        <th className="py-2 px-3 text-center text-amber-700">قيد الانتظار</th>
                        <th className="py-2 px-3 text-center">نسبة الموافقة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {userRequestsData.user_rankings.map((u, idx) => {
                        const decided = u.approved + u.modified + u.rejected;
                        const appRate = decided > 0 ? Math.round(((u.approved + u.modified) / decided) * 100) : 0;
                        return (
                          <tr key={idx} className="hover:bg-slate-50 transition-colors">
                            <td className="py-2.5 px-3 font-bold text-slate-900">{u.name}</td>
                            <td className="py-2.5 px-3 text-slate-500">{u.role || 'موظف'}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-800">{u.total}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-emerald-700">{u.approved}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-blue-700">{u.modified}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-rose-700">{u.rejected}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-amber-700">{u.pending}</td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                                appRate >= 75 ? 'bg-emerald-100 text-emerald-800' : appRate >= 50 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                              }`}>
                                {appRate}%
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. Comprehensive Requests & Decisions Audit Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-blue-50 text-blue-700 rounded-xl">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">سجل وتفاصيل طلبات المستخدمين وقرارات الإدارة</h3>
                    <p className="text-xs text-slate-500">متابعة تفصيلية لكل طلب مع قرارات وملاحظات المدير اللحظية</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-48">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="بحث بالمستخدم أو الملاحظات..."
                      value={userRequestsSearch}
                      onChange={(e) => setUserRequestsSearch(e.target.value)}
                      className="w-full pl-3 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden focus:border-blue-500"
                    />
                  </div>

                  <select
                    value={userRequestsStatusFilter}
                    onChange={(e) => setUserRequestsStatusFilter(e.target.value)}
                    className="py-1.5 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="all">كل الحالات</option>
                    <option value="pending">قيد الانتظار</option>
                    <option value="approved">معتمدة بالكامل</option>
                    <option value="modified">معتمدة بتعديل</option>
                    <option value="rejected">مرفوضة</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table id="report-table-user_requests" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">التاريخ والوقت</th>
                      <th className="py-2.5 px-3">الموظف / صاحب الطلب</th>
                      <th className="py-2.5 px-3">نوع الحركة</th>
                      <th className="py-2.5 px-3">التفاصيل والبيانات المطلوبة</th>
                      <th className="py-2.5 px-3 text-center">الحالة</th>
                      <th className="py-2.5 px-3">قرار وملاحظات المدير</th>
                      <th className="py-2.5 px-3">وقت وتاريخ الرد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {userRequestsData.requests
                      ?.filter(req => {
                        if (userRequestsStatusFilter !== 'all' && req.status !== userRequestsStatusFilter) return false;
                        if (userRequestsTypeFilter !== 'all' && req.action_type !== userRequestsTypeFilter) return false;
                        if (userRequestsSearch.trim()) {
                          const q = userRequestsSearch.toLowerCase();
                          const matchUser = (req.user_name || '').toLowerCase().includes(q);
                          const matchNotes = (req.admin_notes || '').toLowerCase().includes(q);
                          const matchEntity = (req.entity_name || '').toLowerCase().includes(q);
                          const matchData = (req.requested_data || '').toLowerCase().includes(q);
                          if (!matchUser && !matchNotes && !matchEntity && !matchData) return false;
                        }
                        return true;
                      })
                      .map((req) => {
                        const typeCfg = ACTION_TYPE_CONFIG[req.action_type] || { label: req.action_type, color: 'bg-slate-100 text-slate-800' };
                        let parsedData = null;
                        try {
                          if (req.requested_data) parsedData = JSON.parse(req.requested_data);
                        } catch (e) {}

                        return (
                          <tr key={req.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-400">#{req.id}</td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                              {req.created_at ? new Date(req.created_at).toLocaleString('ar-EG') : '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900">{req.user_name || 'مستخدم'}</div>
                              <div className="text-[10px] text-slate-400">{req.user_role || 'موظف'}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${typeCfg.color}`}>
                                {typeCfg.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 max-w-sm">
                              {req.action_type === 'discount' && parsedData && (
                                <span className="font-mono text-amber-800 font-bold">
                                  خصم مطلوب: {Number(parsedData.discount_amount || 0).toLocaleString('ar-EG')} ج.م
                                  {parsedData.invoice_total ? ` على فاتورة ${Number(parsedData.invoice_total).toLocaleString('ar-EG')} ج.م` : ''}
                                </span>
                              )}
                              {req.action_type === 'rep_expense' && parsedData && (
                                <span className="font-bold text-purple-800">
                                  مصروف: {Number(parsedData.amount || 0).toLocaleString('ar-EG')} ج.م — {parsedData.description || parsedData.expense_type || ''}
                                </span>
                              )}
                              {req.action_type === 'leave' && parsedData && (
                                <span className="font-bold text-blue-800">
                                  إجازة ({parsedData.leave_type || 'اعتيادي'}) من {parsedData.start_date} إلى {parsedData.end_date}
                                </span>
                              )}
                              {req.action_type === 'overtime' && parsedData && (
                                <span className="font-bold text-indigo-800">
                                  عمل إضافي: {parsedData.hours || 0} ساعة في يوم {parsedData.date || ''}
                                </span>
                              )}
                              {req.action_type === 'cash_transfer' && parsedData && (
                                <span className="font-bold text-emerald-800">
                                  تحويل للخزنة: {Number(parsedData.amount || 0).toLocaleString('ar-EG')} ج.م ({parsedData.payment_method || 'نقدي'})
                                </span>
                              )}
                              {!['discount', 'rep_expense', 'leave', 'overtime', 'cash_transfer'].includes(req.action_type) && (
                                <span className="text-slate-600 truncate block">
                                  {req.entity_name ? `عنصر: ${req.entity_name} ` : ''}
                                  {req.requested_data ? req.requested_data.slice(0, 70) : '—'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                req.status === 'approved' 
                                  ? 'bg-emerald-100 text-emerald-800' 
                                  : req.status === 'modified'
                                  ? 'bg-blue-100 text-blue-800'
                                  : req.status === 'rejected' 
                                  ? 'bg-rose-100 text-rose-800' 
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                {req.status === 'approved' ? 'معتمد' : req.status === 'modified' ? 'معتمد بتعديل' : req.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 max-w-xs text-slate-700">
                              {req.status === 'modified' && (
                                <div className="text-[11px] font-bold text-blue-800 mb-0.5">
                                  القيمة المعتمدة: {Number(req.approved_discount || req.approved_amount || 0).toLocaleString('ar-EG')} ج.م
                                </div>
                              )}
                              <div className="text-[11px] text-slate-600 italic">
                                {req.admin_notes || (req.status === 'pending' ? 'بانتظار القرار' : 'بدون ملاحظات')}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500">
                              {req.responded_at ? new Date(req.responded_at).toLocaleString('ar-EG') : '—'}
                              {req.responder_name ? ` (${req.responder_name})` : ''}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: CASH FLOW & TREASURY REPORT                                */}
        {/* ================================================================= */}
        {activeTab === 'cash_flow' && cashFlowData && (
          <div className="space-y-6">
            {/* Cash Flow Summary Card */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-emerald-600 text-white p-5 rounded-3xl shadow-md">
                <span className="text-xs text-emerald-100 font-bold flex items-center gap-1.5">
                  <ArrowUpRight className="w-4 h-4" />
                  إجمالي التدفقات النقدية الداخلة (Inflows)
                </span>
                <div className="text-2xl font-black mt-2">
                  +{Number(cashFlowData.inflows?.total || 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-emerald-100 mt-2">
                  مبيعات الكاشير + تحصيلات الديون + إيداعات الشركاء
                </div>
              </div>

              <div className="bg-rose-600 text-white p-5 rounded-3xl shadow-md">
                <span className="text-xs text-rose-100 font-bold flex items-center gap-1.5">
                  <ArrowDownRight className="w-4 h-4" />
                  إجمالي التدفقات النقدية الخارجة (Outflows)
                </span>
                <div className="text-2xl font-black mt-2">
                  -{Number(cashFlowData.outflows?.total || 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-rose-100 mt-2">
                  المشتريات + سداد الموردين + المرتجعات + مسحوبات الشركاء
                </div>
              </div>

              <div className={`p-5 rounded-3xl shadow-md text-white ${(cashFlowData.net_cash_flow || 0) >= 0 ? 'bg-slate-900' : 'bg-amber-900'}`}>
                <span className="text-xs text-slate-300 font-bold flex items-center gap-1.5">
                  <Scale className="w-4 h-4" />
                  صافي التدفق النقدي للفترة (Net Cash Flow)
                </span>
                <div className="text-2xl font-black mt-2">
                  {Number(cashFlowData.net_cash_flow || 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-slate-300 mt-2">
                  {(cashFlowData.net_cash_flow || 0) >= 0 ? 'فائض نقدي متاح ✓' : 'عجز تدفق نقدي قيد التغطية ⚠️'}
                </div>
              </div>
            </div>

            {/* Inflows vs Outflows Detailed Tables */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Inflows */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
                <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span>تفاصيل التدفقات النقدية الداخلة:</span>
                </h3>
                
                <div className="space-y-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">مبيعات الكاشير المباشرة</div>
                      <div className="text-[10px] text-slate-400">نقدية وفورية من العملاء</div>
                    </div>
                    <span className="font-black text-emerald-600 text-sm">
                      +{Number(cashFlowData.inflows?.sales_cash?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">تحصيلات ديون وحسابات العملاء</div>
                      <div className="text-[10px] text-slate-400">سدادات لاحقة للآجل</div>
                    </div>
                    <span className="font-black text-emerald-600 text-sm">
                      +{Number(cashFlowData.inflows?.customer_collections?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">إيداعات تمويل ورؤوس أموال الشركاء</div>
                      <div className="text-[10px] text-slate-400">ضخ سيولة نقدية</div>
                    </div>
                    <span className="font-black text-emerald-600 text-sm">
                      +{Number(cashFlowData.inflows?.partner_deposits?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>
                </div>
              </div>

              {/* Outflows */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
                <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <span>تفاصيل التدفقات النقدية الخارجة:</span>
                </h3>

                <div className="space-y-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">مدفوعات فواتير المشتريات</div>
                      <div className="text-[10px] text-slate-400">نقدية مدفوعة للبضاعة</div>
                    </div>
                    <span className="font-black text-rose-600 text-sm">
                      -{Number(cashFlowData.outflows?.purchases_paid?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">سدادات ديون ومستحقات الموردين</div>
                      <div className="text-[10px] text-slate-400">شيكات ودفعات آجلة</div>
                    </div>
                    <span className="font-black text-rose-600 text-sm">
                      -{Number(cashFlowData.outflows?.supplier_payments?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">مبالغ مستردة لمرتجع المبيعات</div>
                      <div className="text-[10px] text-slate-400">رد أموال للعملاء</div>
                    </div>
                    <span className="font-black text-rose-600 text-sm">
                      -{Number(cashFlowData.outflows?.returns_refunded?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-800">مسحوبات الشركاء النقدية الشخصية</div>
                      <div className="text-[10px] text-slate-400">سحب من رصيد الشريك</div>
                    </div>
                    <span className="font-black text-rose-600 text-sm">
                      -{Number(cashFlowData.outflows?.partner_withdrawals?.total || 0).toLocaleString()} ج.م
                    </span>
                  </div>
                </div>
              </div>

            </div>

            {/* Statement of Cash Flows Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-black text-slate-900 text-sm">جدول بيان التدفقات النقدية (Cash Flow Statement)</h3>
                <span className="text-xs font-bold text-slate-500">حركة السيولة النقدية للفترة</span>
              </div>
              <div className="overflow-x-auto">
                <table id="report-table-cash_flow" className="w-full text-right text-xs border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">بند التدفق النقدي</th>
                      <th className="py-2.5 px-3">نوع الحركة</th>
                      <th className="py-2.5 px-3">البيان والتفاصيل</th>
                      <th className="py-2.5 px-3 text-left">المبلغ بالجنيه (ج.م)</th>
                      <th className="py-2.5 px-3 text-center">الأثر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    <tr className="bg-emerald-50/50 font-bold text-emerald-900">
                      <td colSpan="5" className="py-2 px-3 text-xs font-black">أولاً: التدفقات النقدية الداخلة (Inflows)</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">مبيعات الكاشير المباشرة</td>
                      <td className="py-2 px-3 text-emerald-700">وارد نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">نقدية وفورية محصلة بالدرج</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-emerald-700">+{Number(cashFlowData.inflows?.sales_cash?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-emerald-700 font-bold">+</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">تحصيلات ديون وحسابات العملاء</td>
                      <td className="py-2 px-3 text-emerald-700">وارد نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">سدادات لاحقة للآجل والمستحقات</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-emerald-700">+{Number(cashFlowData.inflows?.customer_collections?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-emerald-700 font-bold">+</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">إيداعات تمويل ورؤوس أموال الشركاء</td>
                      <td className="py-2 px-3 text-emerald-700">وارد نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">ضخ سيولة نقدية جديدة</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-emerald-700">+{Number(cashFlowData.inflows?.partner_deposits?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-emerald-700 font-bold">+</td>
                    </tr>
                    <tr className="bg-emerald-100/60 font-black text-emerald-950 border-t border-b border-emerald-200">
                      <td colSpan="3" className="py-2.5 px-3">= إجمالي التدفقات النقدية الداخلة (Total Inflows)</td>
                      <td className="py-2.5 px-3 text-left font-mono text-sm font-black text-emerald-900">+{Number(cashFlowData.inflows?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2.5 px-3 text-center font-bold text-emerald-800">+</td>
                    </tr>

                    <tr className="bg-rose-50/50 font-bold text-rose-900">
                      <td colSpan="5" className="py-2 px-3 text-xs font-black">ثانياً: التدفقات النقدية الخارجة (Outflows)</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">مدفوعات فواتير المشتريات</td>
                      <td className="py-2 px-3 text-rose-700">صادر نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">شراء بضاعة ومخزون</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-rose-700">-{Number(cashFlowData.outflows?.purchases_paid?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-rose-700 font-bold">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">سدادات ديون ومستحقات الموردين</td>
                      <td className="py-2 px-3 text-rose-700">صادر نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">دفعات حسابات آجلة للموردين</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-rose-700">-{Number(cashFlowData.outflows?.supplier_payments?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-rose-700 font-bold">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">مبالغ مستردة لمرتجع المبيعات</td>
                      <td className="py-2 px-3 text-rose-700">صادر نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">رد أموال البضاعة المرتجعة للعملاء</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-rose-700">-{Number(cashFlowData.outflows?.returns_refunded?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-rose-700 font-bold">-</td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">مسحوبات الشركاء النقدية</td>
                      <td className="py-2 px-3 text-rose-700">صادر نقدي</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">مسحوبات من رصيد أرباح الشركاء</td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-rose-700">-{Number(cashFlowData.outflows?.partner_withdrawals?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2 px-3 text-center text-rose-700 font-bold">-</td>
                    </tr>
                    <tr className="bg-rose-100/60 font-black text-rose-950 border-t border-b border-rose-200">
                      <td colSpan="3" className="py-2.5 px-3">= إجمالي التدفقات النقدية الخارجة (Total Outflows)</td>
                      <td className="py-2.5 px-3 text-left font-mono text-sm font-black text-rose-900">-{Number(cashFlowData.outflows?.total || 0).toLocaleString()} ج.م</td>
                      <td className="py-2.5 px-3 text-center font-bold text-rose-800">-</td>
                    </tr>

                    <tr className={`border-t-2 border-b-2 font-black ${(cashFlowData.net_cash_flow || 0) >= 0 ? 'bg-emerald-100/70 border-emerald-500 text-emerald-950' : 'bg-rose-100/70 border-rose-500 text-rose-950'}`}>
                      <td colSpan="3" className="py-3 px-3 text-sm">
                        {(cashFlowData.net_cash_flow || 0) >= 0 ? '✓ صافي التدفق النقدي للفترة (Net Cash Surplus)' : '⚠️ صافي العجز النقدي للفترة (Net Cash Deficit)'}
                      </td>
                      <td className={`py-3 px-3 text-left font-mono text-base font-black ${(cashFlowData.net_cash_flow || 0) >= 0 ? 'text-emerald-900' : 'text-rose-900'}`}>
                        {Number(cashFlowData.net_cash_flow || 0).toLocaleString()} ج.م
                      </td>
                      <td className="py-3 px-3 text-center font-black text-sm">=</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: DETAILED SALES REPORT                                      */}
        {/* ================================================================= */}
        {activeTab === 'sales' && (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs space-y-4 p-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">سجل فواتير المبيعات المفصل</h3>
                <p className="text-xs text-slate-500">تفاصيل كل فاتورة بيع (كاشير مباشر أو مندوب)، العميل، والمدفوع والمتبقي</p>
              </div>
              <span className="text-xs font-bold px-3 py-1 bg-blue-50 text-blue-700 rounded-xl">
                {salesData.length} فاتورة
              </span>
            </div>

            <div className="overflow-x-auto">
              <table id="report-table-sales" className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <tr>
                    <th className="py-2.5 px-3">رقم الفاتورة</th>
                    <th className="py-2.5 px-3">التاريخ</th>
                    <th className="py-2.5 px-3">النوع</th>
                    <th className="py-2.5 px-3">العميل</th>
                    <th className="py-2.5 px-3">المندوب / الكاشير</th>
                    <th className="py-2.5 px-3">طريقة الدفع</th>
                    <th className="py-2.5 px-3">إجمالي الفاتورة</th>
                    <th className="py-2.5 px-3">المدفوع</th>
                    <th className="py-2.5 px-3 text-left">المتبقي (آجل)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {salesData.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono font-bold text-blue-700">{inv.invoice_number}</td>
                      <td className="py-2.5 px-3 text-slate-500">{new Date(inv.created_at).toLocaleDateString('ar-EG')}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${inv.trip_id > 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}>
                          {inv.trip_id > 0 ? 'مندوب ميداني' : 'كاشير مباشر'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{inv.customer_business || inv.customer_name}</td>
                      <td className="py-2.5 px-3">{inv.rep_name || 'الإدارة'}</td>
                      <td className="py-2.5 px-3 font-bold">
                        {inv.payment_method === 'cash' ? '💵 نقداً' : (inv.payment_method === 'credit' ? '⏳ آجل' : (inv.payment_method === 'instapay' ? '⚡ إنستاباي' : '📱 محفظة'))}
                      </td>
                      <td className="py-2.5 px-3 font-black text-slate-900">{Number(inv.total_amount).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2.5 px-3 text-emerald-600 font-bold">{Number(inv.paid_amount || inv.total_amount).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2.5 px-3 text-left font-black text-rose-600">{Number(inv.remaining_amount || 0).toLocaleString('ar-EG')} ج.م</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: PURCHASES & SUPPLIERS REPORT                               */}
        {/* ================================================================= */}
        {activeTab === 'purchases' && (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs space-y-4 p-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">سجل فواتير الشراء والتوريد</h3>
                <p className="text-xs text-slate-500">حركة التوريدات من الشركات والموردين وتوزيع الكميات على المخازن</p>
              </div>
              <span className="text-xs font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-xl">
                {purchasesData.length} فاتورة توريد
              </span>
            </div>

            <div className="overflow-x-auto">
              <table id="report-table-purchases" className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <tr>
                    <th className="py-2.5 px-3">رقم الفاتورة</th>
                    <th className="py-2.5 px-3">التاريخ</th>
                    <th className="py-2.5 px-3">المورد / الشركة</th>
                    <th className="py-2.5 px-3">الأصناف</th>
                    <th className="py-2.5 px-3">طريقة الدفع</th>
                    <th className="py-2.5 px-3">إجمالي الفاتورة</th>
                    <th className="py-2.5 px-3">المدفوع</th>
                    <th className="py-2.5 px-3 text-left">المتبقي للمورد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {purchasesData.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{p.purchase_number}</td>
                      <td className="py-2.5 px-3 text-slate-500">{new Date(p.created_at).toLocaleDateString('ar-EG')}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{p.supplier_company || p.supplier_name}</td>
                      <td className="py-2.5 px-3">{p.items_count} أصناف</td>
                      <td className="py-2.5 px-3 font-bold">
                        {p.payment_method === 'cash' ? '💵 نقداً' : (p.payment_method === 'credit' ? '⏳ آجل' : '💳 أخرى')}
                      </td>
                      <td className="py-2.5 px-3 font-black text-slate-900">{Number(p.total_amount).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2.5 px-3 text-emerald-600 font-bold">{Number(p.paid_amount).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2.5 px-3 text-left font-black text-rose-600">{Number(p.remaining_amount).toLocaleString('ar-EG')} ج.م</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5: DEBTS & RECEIVABLES REPORT                                 */}
        {/* ================================================================= */}
        {activeTab === 'debts' && debtsData && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* Customers Receivables */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-rose-600" />
                  <span>مديونيات العملاء ونقاط البيع (أموال لنا):</span>
                </span>
                <span className="text-xs font-black text-rose-600">
                  {debtsData.customers_debts.reduce((sum, c) => sum + c.balance, 0).toLocaleString('ar-EG')} ج.م
                </span>
              </div>

              {debtsData.customers_debts.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">لا توجد مديونيات آجلة على العملاء ✓</div>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {debtsData.customers_debts.map(c => (
                    <div key={c.id} className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{c.business_name} ({c.name})</div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">{c.phone || c.address}</div>
                      </div>
                      <span className="text-sm font-black text-rose-600">
                        {Number(c.balance).toLocaleString('ar-EG')} ج.م
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Suppliers Payables */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-amber-600" />
                  <span>مستحقات الموردين والشركات (ديون علينا):</span>
                </span>
                <span className="text-xs font-black text-amber-600">
                  {debtsData.suppliers_debts.reduce((sum, s) => sum + s.balance, 0).toLocaleString('ar-EG')} ج.م
                </span>
              </div>

              {debtsData.suppliers_debts.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">لا توجد ديون آجلة مستحقة للموردين ✓</div>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {debtsData.suppliers_debts.map(s => (
                    <div key={s.id} className="p-3 bg-slate-50 rounded-2xl flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{s.company_name || s.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">{s.phone}</div>
                      </div>
                      <span className="text-sm font-black text-amber-600">
                        {Number(s.balance).toLocaleString('ar-EG')} ج.م
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Consolidated Debts Table for Printing and Full Statement */}
            <div className="md:col-span-2 bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-black text-slate-900">جدول كشف الحسابات الآجلة والديون الشامل</h3>
                <span className="text-xs font-bold text-slate-500">موقف المديونيات والمستحقات</span>
              </div>
              <div className="overflow-x-auto">
                <table id="report-table-debts" className="w-full text-right text-xs border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">الطرف / الاسم</th>
                      <th className="py-2.5 px-3">النوع</th>
                      <th className="py-2.5 px-3">الهاتف / العنوان</th>
                      <th className="py-2.5 px-3 text-left">الرصيد الآجل (ج.م)</th>
                      <th className="py-2.5 px-3 text-center">الموقف المالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {debtsData.customers_debts.map(c => (
                      <tr key={`cust-${c.id}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{c.business_name} ({c.name})</td>
                        <td className="py-2.5 px-3 text-blue-700 font-bold">عميل</td>
                        <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">{c.phone || c.address || '-'}</td>
                        <td className="py-2.5 px-3 text-left font-mono font-bold text-rose-600">+{Number(c.balance).toLocaleString('ar-EG')} ج.م</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700">لنا طرف العميل</span>
                        </td>
                      </tr>
                    ))}
                    {debtsData.suppliers_debts.map(s => (
                      <tr key={`supp-${s.id}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{s.company_name || s.name}</td>
                        <td className="py-2.5 px-3 text-purple-700 font-bold">مورد</td>
                        <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">{s.phone || '-'}</td>
                        <td className="py-2.5 px-3 text-left font-mono font-bold text-amber-700">-{Number(s.balance).toLocaleString('ar-EG')} ج.م</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700">علينا للمورد</span>
                        </td>
                      </tr>
                    ))}
                    {debtsData.customers_debts.length === 0 && debtsData.suppliers_debts.length === 0 && (
                      <tr>
                        <td colSpan="5" className="text-center py-6 text-slate-400">لا توجد أي مديونيات أو حسابات آجلة مسجلة حالياً ✓</td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold text-slate-800 border-t border-slate-200">
                    <tr>
                      <td colSpan="3" className="py-2.5 px-3">صافي الموقف المالي للديون (أموال لنا - ديون علينا):</td>
                      <td className="py-2.5 px-3 text-left font-mono text-sm font-black">
                        {(debtsData.customers_debts.reduce((sum, c) => sum + c.balance, 0) - debtsData.suppliers_debts.reduce((sum, s) => sum + s.balance, 0)).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold">
                        {(debtsData.customers_debts.reduce((sum, c) => sum + c.balance, 0) >= debtsData.suppliers_debts.reduce((sum, s) => sum + s.balance, 0)) ? 'فائض لصالح المؤسسة' : 'عجز مستحق السداد'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 6: MULTI-WAREHOUSE & TRACKED SERIALS REPORT                   */}
        {/* ================================================================= */}
        {activeTab === 'inventory' && inventoryData && (
          <div className="space-y-4">
            
            {/* Low stock alerts */}
            {inventoryData.products.some(p => p.stock_quantity <= (p.min_stock || 5)) && (
              <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl flex items-center gap-3 text-amber-900 text-xs font-bold">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>
                  تنبيه نواقص المقر: يوجد {inventoryData.products.filter(p => p.stock_quantity <= (p.min_stock || 5)).length} أصناف وصلت كميتها لحد الطلب. يمكنك تعزيزها من المخزن الجانبي.
                </span>
              </div>
            )}

            {/* Warehouse Comparison Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">أرصدة الأصناف بين المقر الرئيسي والمخزن الجانبي</h3>
                  <p className="text-xs text-slate-500">مقارنة الكميات المتوفرة وتكلفة المخزون لكل منتج</p>
                </div>
                <span className="text-xs font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-xl">
                  {inventoryData.products.length} صنف مسجل
                </span>
              </div>

              <div className="overflow-x-auto max-h-96">
                <table id="report-table-inventory" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">كود الصنف</th>
                      <th className="py-2.5 px-3">اسم المنتج</th>
                      <th className="py-2.5 px-3">رصيد المقر</th>
                      <th className="py-2.5 px-3">المخزن الجانبي</th>
                      <th className="py-2.5 px-3">إجمالي الرصيد</th>
                      <th className="py-2.5 px-3">سعر الشراء</th>
                      <th className="py-2.5 px-3">سعر البيع</th>
                      <th className="py-2.5 px-3 text-center">سيريالات متاحة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {inventoryData.products.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-500">{p.code}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{p.name}</td>
                        <td className="py-2.5 px-3 font-black text-blue-700">{p.stock_quantity} {p.unit}</td>
                        <td className="py-2.5 px-3 font-black text-amber-700">{p.side_stock_quantity || 0} {p.unit}</td>
                        <td className="py-2.5 px-3 font-black text-slate-900">{p.total_stock || (p.stock_quantity + (p.side_stock_quantity || 0))} {p.unit}</td>
                        <td className="py-2.5 px-3 text-slate-600">{Number(p.purchase_price || 0).toLocaleString()} ج.م</td>
                        <td className="py-2.5 px-3 font-bold text-emerald-600">{Number(p.unit_price).toLocaleString()} ج.م</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 bg-slate-100 rounded-full font-bold">
                            {p.in_stock_serials_count || 0}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Master Tracked Serials Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">سجل سريالات الأجهزة المتتبعة (Serial Numbers Log)</h3>
                  <p className="text-xs text-slate-500">موقع وحالة كل سيريال: في المقر، المخزن الجانبي، أو تم بيعه</p>
                </div>
                <span className="text-xs font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-xl">
                  {inventoryData.serials.length} جهاز مسجل
                </span>
              </div>

              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="py-2 px-3">رقم السيريال (S/N)</th>
                      <th className="py-2 px-3">الصنف / الجهاز</th>
                      <th className="py-2 px-3">الموقع / المخزن</th>
                      <th className="py-2 px-3">فاتورة الشراء</th>
                      <th className="py-2 px-3">الحالة الحالية</th>
                      <th className="py-2 px-3 text-left">تاريخ التسجيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {inventoryData.serials.map(s => {
                      const isInStock = s.status === 'in_stock';
                      const isSold = s.status === 'sold';
                      return (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-mono font-black text-indigo-700">{s.serial_number}</td>
                          <td className="py-2 px-3 font-bold text-slate-900">{s.product_name}</td>
                          <td className="py-2 px-3 font-bold">
                            {s.warehouse === 'side' ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px]">المخزن الجانبي</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px]">المقر الرئيسي</span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-500">{s.purchase_number || 'رصيد افتتاحي'}</td>
                          <td className="py-2 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isInStock ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                              (isSold ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-purple-50 text-purple-700')
                            }`}>
                              {isInStock ? 'في المخزن ✓' : (isSold ? 'تم البيع' : 'مستخدم في صيانة')}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-left text-slate-400 font-medium">
                            {new Date(s.created_at).toLocaleDateString('ar-EG')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 7: REPS PERFORMANCE REPORT                                    */}
        {/* ================================================================= */}
        {activeTab === 'reps' && (
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div>
              <h3 className="text-sm font-black text-slate-900">تقرير إنتاجية ومبيعات المناديب</h3>
              <p className="text-xs text-slate-500">متابعة إجمالي مبيعات كل مندوب، النقدية المحصلة، والرحلات المقفلة</p>
            </div>

            <div className="overflow-x-auto">
              <table id="report-table-reps" className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <tr>
                    <th className="py-2.5 px-3">اسم المندوب</th>
                    <th className="py-2.5 px-3">رقم الهاتف</th>
                    <th className="py-2.5 px-3">الرحلات المنفذة</th>
                    <th className="py-2.5 px-3">إجمالي المبيعات</th>
                    <th className="py-2.5 px-3">النقدية المحصلة</th>
                    <th className="py-2.5 px-3">مصنعيات الصيانة</th>
                    <th className="py-2.5 px-3 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {repsData.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3 font-bold text-slate-900">{r.name}</td>
                      <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{r.phone || '-'}</td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-blue-700">{r.total_trips_count} رحلة</span>
                        <span className="text-[10px] text-slate-400 mr-1">({r.settled_trips_count} مقفلة)</span>
                      </td>
                      <td className="py-3 px-3 font-black text-slate-900">{Number(r.total_sales).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-3 px-3 text-emerald-600 font-bold">{Number(r.total_collected_cash).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-3 px-3 font-bold text-indigo-700">{Number(r.total_maintenance_service_fees).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-3 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.status === 'active' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {r.status === 'active' ? 'نشط' : 'متوقف'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 8: ATTENDANCE & BIOMETRIC TIME-TRACKING REPORT                */}
        {/* ================================================================= */}
        {activeTab === 'attendance' && (
          <div className="space-y-6">
            
            {/* Filter Toolbar for Attendance */}
            <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">الموظف:</span>
                  <select
                    value={selectedEmployee}
                    onChange={(e) => setSelectedEmployee(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="">جميع الموظفين</option>
                    {employeesList.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.code})</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">الحالة:</span>
                  <select
                    value={attendanceStatusFilter}
                    onChange={(e) => setAttendanceStatusFilter(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="">جميع الحالات</option>
                    <option value="present">حاضر (في الموعد)</option>
                    <option value="late">متأخر</option>
                  </select>
                </div>
              </div>

              <div className="relative min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="بحث باسم أو كود الموظف..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  className="w-full pr-8 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden"
                />
              </div>
            </div>

            {/* Attendance KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Card 1: Total Attendance Days */}
              <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-5 rounded-3xl shadow-lg shadow-blue-500/15 space-y-1">
                <span className="text-xs text-blue-100 font-medium flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4" />
                  إجمالي أيام الدوام المسجلة
                </span>
                <div className="text-2xl font-black">
                  {attendanceData?.summary?.total_records || 0} <span className="text-xs font-normal">يوم عمل</span>
                </div>
                <div className="text-[11px] text-blue-200 pt-1 flex justify-between">
                  <span>في الموعد: {attendanceData?.summary?.present_count || 0}</span>
                  <span>متأخر: {attendanceData?.summary?.late_count || 0}</span>
                </div>
              </div>

              {/* Card 2: Late Arrival & Deductions */}
              <div className="bg-gradient-to-br from-amber-600 to-orange-700 text-white p-5 rounded-3xl shadow-lg shadow-amber-500/15 space-y-1">
                <span className="text-xs text-amber-100 font-medium flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  دقائق التأخير والخصومات
                </span>
                <div className="text-2xl font-black">
                  {attendanceData?.summary?.total_late_minutes || 0} <span className="text-xs font-normal">دقيقة</span>
                </div>
                <div className="text-[11px] text-amber-200 pt-1 flex justify-between">
                  <span>حالات التأخير: {attendanceData?.summary?.late_count || 0}</span>
                  <span className="font-bold text-white">خصم: {Number(attendanceData?.summary?.total_late_deductions || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
              </div>

              {/* Card 3: Overtime Hours & Bonuses */}
              <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-5 rounded-3xl shadow-lg shadow-emerald-500/15 space-y-1">
                <span className="text-xs text-emerald-100 font-medium flex items-center gap-1.5">
                  <Award className="w-4 h-4" />
                  ساعات العمل الإضافي المعتمدة
                </span>
                <div className="text-2xl font-black">
                  {attendanceData?.summary?.total_overtime_hours || 0} <span className="text-xs font-normal">ساعة ({attendanceData?.summary?.total_overtime_minutes || 0} دقيقة)</span>
                </div>
                <div className="text-[11px] text-emerald-200 pt-1 flex justify-between">
                  <span>الطلبات: {attendanceData?.summary?.overtime_count || 0}</span>
                  <span className="font-bold text-white">مكافأة: +{Number(attendanceData?.summary?.total_overtime_bonuses || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
              </div>

              {/* Card 4: Leaves & Absences */}
              <div className="bg-gradient-to-br from-purple-700 to-indigo-900 text-white p-5 rounded-3xl shadow-lg space-y-1">
                <span className="text-xs text-purple-200 font-medium flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  الإجازات الرسمية المعتمدة
                </span>
                <div className="text-2xl font-black">
                  {attendanceData?.summary?.total_leave_days || 0} <span className="text-xs font-normal">يوم إجازة</span>
                </div>
                <div className="text-[11px] text-purple-200 pt-1 flex justify-between">
                  <span>طلبات الإجازة: {attendanceData?.summary?.leaves_count || 0}</span>
                  <span>رصيد معتمد</span>
                </div>
              </div>

            </div>

            {/* Verification Methods Breakdown Ribbon */}
            <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                <Fingerprint className="w-4 h-4 text-blue-600" />
                <span>طرق تسجيل الحضور المعتمدة في الفترة:</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1 bg-blue-50 text-blue-700 rounded-xl font-bold flex items-center gap-1">
                  <Camera className="w-3.5 h-3.5" />
                  بصمة وجه (Face ID): {attendanceData?.summary?.methods_breakdown?.face || 0}
                </span>
                <span className="px-3 py-1 bg-emerald-50 text-emerald-700 rounded-xl font-bold flex items-center gap-1">
                  <Fingerprint className="w-3.5 h-3.5" />
                  بصمة إصبع (WebAuthn): {attendanceData?.summary?.methods_breakdown?.fingerprint || 0}
                </span>
                <span className="px-3 py-1 bg-amber-50 text-amber-700 rounded-xl font-bold flex items-center gap-1">
                  الرمز السري (PIN): {attendanceData?.summary?.methods_breakdown?.pin || 0}
                </span>
                <span className="px-3 py-1 bg-slate-100 text-slate-700 rounded-xl font-bold flex items-center gap-1">
                  تسجيل إداري / يدوي: {attendanceData?.summary?.methods_breakdown?.manual || 0}
                </span>
              </div>
            </div>

            {/* Attendance Details Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">سجل الحضور والانصراف التفصيلي</h3>
                  <p className="text-xs text-slate-500">مواعيد الدخول والخروج، وسيلة الإثبات، دقائق التأخير، وساعات العمل الإضافي</p>
                </div>
                <span className="text-xs font-bold text-slate-500">
                  {attendanceData?.records?.length || 0} سجل
                </span>
              </div>

              <div className="overflow-x-auto">
                <table id="report-table-attendance" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">اليوم والتاريخ</th>
                      <th className="py-2.5 px-3">الموظف</th>
                      <th className="py-2.5 px-3">وقت الحضور</th>
                      <th className="py-2.5 px-3">وسيلة الإثبات</th>
                      <th className="py-2.5 px-3">وقت الانصراف</th>
                      <th className="py-2.5 px-3">التأخير والخصم</th>
                      <th className="py-2.5 px-3">الوقت الإضافي والمكافأة</th>
                      <th className="py-2.5 px-3 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {(attendanceData?.records || [])
                      .filter(r => {
                        if (!tableSearch) return true;
                        const s = tableSearch.toLowerCase();
                        return (r.employee_name && r.employee_name.toLowerCase().includes(s)) ||
                               (r.employee_code && r.employee_code.toLowerCase().includes(s)) ||
                               (r.employee_job_title && r.employee_job_title.toLowerCase().includes(s));
                      })
                      .map(r => {
                        const isLate = r.status === 'late' || Number(r.late_minutes) > 0;
                        const hasOvertime = Number(r.overtime_minutes) > 0 || Number(r.overtime_bonus_amount) > 0;
                        return (
                          <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {r.attendance_date}
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-slate-900">{r.employee_name}</div>
                              <div className="text-[10px] text-slate-400 font-mono">{r.employee_code} • {r.employee_job_title || 'موظف'}</div>
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                              {r.clock_in ? (r.clock_in.includes(' ') ? r.clock_in.split(' ')[1] : r.clock_in) : '-'}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {r.clock_in_method === 'face' && (
                                <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px] flex items-center gap-1 w-max">
                                  <Camera className="w-3 h-3" /> وجه
                                </span>
                              )}
                              {r.clock_in_method === 'fingerprint' && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px] flex items-center gap-1 w-max">
                                  <Fingerprint className="w-3 h-3" /> بصمة
                                </span>
                              )}
                              {r.clock_in_method === 'pin' && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold text-[10px] w-max">
                                  PIN
                                </span>
                              )}
                              {(!r.clock_in_method || r.clock_in_method === 'manual') && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px] w-max">
                                  يدوي
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                              {r.clock_out ? (
                                <span className="font-bold text-slate-900">{r.clock_out.includes(' ') ? r.clock_out.split(' ')[1] : r.clock_out}</span>
                              ) : (
                                <span className="text-amber-600 font-medium text-[11px]">مستمر بالعمل</span>
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {isLate ? (
                                <span className="text-rose-600 font-bold flex items-center gap-1">
                                  <span>{r.late_minutes} دقيقة</span>
                                  {Number(r.late_deduction_amount) > 0 && (
                                    <span className="text-[10px] bg-rose-50 px-1.5 py-0.5 rounded-md border border-rose-200">
                                      -{Number(r.late_deduction_amount).toLocaleString('ar-EG')} ج.م
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-emerald-600 font-medium">في الموعد ✓</span>
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {hasOvertime ? (
                                <span className="text-indigo-700 font-bold flex items-center gap-1">
                                  <span>{r.overtime_minutes} دقيقة</span>
                                  <span className="text-[10px] bg-indigo-50 px-1.5 py-0.5 rounded-md border border-indigo-200 text-indigo-700">
                                    +{Number(r.overtime_bonus_amount).toLocaleString('ar-EG')} ج.م
                                  </span>
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                isLate 
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200' 
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}>
                                {isLate ? 'متأخر' : 'حاضر'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {(!attendanceData?.records || attendanceData.records.length === 0) && (
                <div className="text-center py-8 text-slate-400 text-xs">
                  لا توجد سجلات حضور مسجلة في هذه الفترة المحددة.
                </div>
              )}
            </div>

            {/* Approved Leaves in Period */}
            {attendanceData?.leaves && attendanceData.leaves.length > 0 && (
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-purple-600" />
                    <span>سجل الإجازات المعتمدة خلال الفترة</span>
                  </h3>
                  <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-lg">
                    {attendanceData.leaves.length} طلب إجازة
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <tr>
                        <th className="py-2.5 px-3">الموظف</th>
                        <th className="py-2.5 px-3">نوع الإجازة</th>
                        <th className="py-2.5 px-3">تاريخ البداية</th>
                        <th className="py-2.5 px-3">تاريخ النهاية</th>
                        <th className="py-2.5 px-3">عدد الأيام</th>
                        <th className="py-2.5 px-3">السبب / الملاحظات</th>
                        <th className="py-2.5 px-3 text-center">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {attendanceData.leaves.map(l => (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3 font-bold text-slate-900">{l.employee_name} ({l.employee_code})</td>
                          <td className="py-3 px-3 font-medium text-slate-700">{l.leave_type || 'اعتيادية'}</td>
                          <td className="py-3 px-3 font-mono text-slate-600">{l.start_date}</td>
                          <td className="py-3 px-3 font-mono text-slate-600">{l.end_date}</td>
                          <td className="py-3 px-3 font-black text-purple-700">{l.days_count} يوم</td>
                          <td className="py-3 px-3 text-slate-500">{l.reason || l.admin_notes || '-'}</td>
                          <td className="py-3 px-3 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              معتمدة ✓
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 9: PAYROLL STATEMENT REPORT                                   */}
        {/* ================================================================= */}
        {activeTab === 'payroll' && (
          <div className="space-y-6">
            
            {/* Filter Toolbar for Payroll */}
            <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">الموظف:</span>
                  <select
                    value={selectedEmployee}
                    onChange={(e) => setSelectedEmployee(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-hidden"
                  >
                    <option value="">جميع الموظفين</option>
                    {employeesList.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.code})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="بحث بالاسم أو الكود..."
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    className="w-full pr-8 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden"
                  />
                </div>

                <button
                  onClick={() => handlePrintReport('report-table-payroll')}
                  className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة مسير الرواتب</span>
                </button>
              </div>
            </div>

            {/* Payroll KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Card 1: Net Payable Salary */}
              <div className="bg-gradient-to-br from-emerald-600 to-teal-800 text-white p-5 rounded-3xl shadow-lg shadow-emerald-500/15 space-y-1">
                <span className="text-xs text-emerald-100 font-medium flex items-center gap-1.5">
                  <Coins className="w-4 h-4" />
                  صافي مسير الرواتب المستحق للصرف
                </span>
                <div className="text-2xl font-black">
                  {Number(payrollData?.summary?.total_net_payable || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-emerald-200 pt-1">
                  إجمالي المبالغ المستحقة لـ {payrollData?.summary?.total_employees || 0} موظف
                </div>
              </div>

              {/* Card 2: Basic Salaries */}
              <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-5 rounded-3xl shadow-lg shadow-blue-500/15 space-y-1">
                <span className="text-xs text-blue-100 font-medium flex items-center gap-1.5">
                  <Wallet className="w-4 h-4" />
                  إجمالي الرواتب الأساسية
                </span>
                <div className="text-2xl font-black">
                  {Number(payrollData?.summary?.total_basic_salaries || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-blue-200 pt-1">
                  الأجور التعاقدية الثابتة الشهرية
                </div>
              </div>

              {/* Card 3: Commissions & Overtime */}
              <div className="bg-gradient-to-br from-purple-700 to-indigo-900 text-white p-5 rounded-3xl shadow-lg space-y-1">
                <span className="text-xs text-purple-200 font-medium flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4" />
                  العمولات ومكافآت الإضافي
                </span>
                <div className="text-2xl font-black">
                  +{Number((Number(payrollData?.summary?.total_commissions || 0) + Number(payrollData?.summary?.total_overtime_bonuses || 0))).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-purple-200 pt-1 flex justify-between">
                  <span>عمولات: {Number(payrollData?.summary?.total_commissions || 0).toLocaleString()} ج.م</span>
                  <span>إضافي: {Number(payrollData?.summary?.total_overtime_bonuses || 0).toLocaleString()} ج.م</span>
                </div>
              </div>

              {/* Card 4: Deductions & Advances */}
              <div className="bg-gradient-to-br from-rose-600 to-red-800 text-white p-5 rounded-3xl shadow-lg shadow-rose-500/15 space-y-1">
                <span className="text-xs text-rose-100 font-medium flex items-center gap-1.5">
                  <TrendingDown className="w-4 h-4" />
                  إجمالي الاستقطاعات والسلف
                </span>
                <div className="text-2xl font-black">
                  -{Number(payrollData?.summary?.total_all_deductions || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
                </div>
                <div className="text-[11px] text-rose-200 pt-1 flex justify-between">
                  <span>سلف: {Number(payrollData?.summary?.total_advances || 0).toLocaleString()}</span>
                  <span>جزاءات وتأخير: {Number((Number(payrollData?.summary?.total_deductions || 0) + Number(payrollData?.summary?.total_late_deductions || 0))).toLocaleString()}</span>
                </div>
              </div>

            </div>

            {/* Payroll Sheet Table */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">جدول كشف حساب ومسير الرواتب المفصل</h3>
                  <p className="text-xs text-slate-500">حسابات الراتب الأساسي، العمولات، الإضافي، السلف، الجزاءات، وخصم التأخير التلقائي</p>
                </div>
                <span className="text-xs font-bold text-slate-500">
                  {payrollData?.payroll?.length || 0} موظف
                </span>
              </div>

              <div className="overflow-x-auto">
                <table id="report-table-payroll" className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">كود</th>
                      <th className="py-2.5 px-3">اسم الموظف والوظيفة</th>
                      <th className="py-2.5 px-3">نوع الراتب</th>
                      <th className="py-2.5 px-3">الأساسي</th>
                      <th className="py-2.5 px-3 text-emerald-700">العمولات (+)</th>
                      <th className="py-2.5 px-3 text-indigo-700">مكافأة الإضافي (+)</th>
                      <th className="py-2.5 px-3 font-black text-slate-900">إجمالي المستحق</th>
                      <th className="py-2.5 px-3 text-rose-600">السلف (-)</th>
                      <th className="py-2.5 px-3 text-rose-600">الجزاءات (-)</th>
                      <th className="py-2.5 px-3 text-rose-600">خصم التأخير (-)</th>
                      <th className="py-2.5 px-3 text-rose-700 font-bold">إجمالي الاستقطاع</th>
                      <th className="py-2.5 px-3 text-emerald-700 font-black text-sm bg-emerald-50/50">صافي المستحق (=)</th>
                      <th className="py-2.5 px-3 text-center">أيام الدوام / التأخير</th>
                      <th className="py-2.5 px-3 text-center">رصيد الإجازات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {(payrollData?.payroll || [])
                      .filter(p => {
                        if (!tableSearch) return true;
                        const s = tableSearch.toLowerCase();
                        return (p.name && p.name.toLowerCase().includes(s)) ||
                               (p.code && p.code.toLowerCase().includes(s)) ||
                               (p.job_title && p.job_title.toLowerCase().includes(s));
                      })
                      .map(p => (
                        <tr key={p.employee_id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-3 font-mono font-bold text-slate-500 whitespace-nowrap">{p.code}</td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{p.name}</div>
                            <div className="text-[10px] text-slate-400">{p.job_title || 'موظف'} • {p.phone || '-'}</div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                              {p.salary_type === 'fixed' ? 'راتب ثابت' : 
                               p.salary_type === 'commission' ? 'عمولة فقط' : 'ثابت + عمولة'}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono font-bold whitespace-nowrap">
                            {Number(p.basic_salary).toLocaleString('ar-EG')} ج.م
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-emerald-600 whitespace-nowrap">
                            +{Number(p.commissions_amount).toLocaleString('ar-EG')}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-indigo-700 whitespace-nowrap">
                            +{Number(p.overtime_bonus_amount).toLocaleString('ar-EG')}
                            {p.overtime_hours > 0 && (
                              <span className="text-[10px] text-indigo-500 block font-normal">({p.overtime_hours} س)</span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                            {Number(p.gross_earnings).toLocaleString('ar-EG')} ج.م
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-rose-600 whitespace-nowrap">
                            {Number(p.advances_amount) > 0 ? `-${Number(p.advances_amount).toLocaleString('ar-EG')}` : '0'}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-rose-600 whitespace-nowrap">
                            {Number(p.deductions_amount) > 0 ? `-${Number(p.deductions_amount).toLocaleString('ar-EG')}` : '0'}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-rose-600 whitespace-nowrap">
                            {Number(p.late_deduction_amount) > 0 ? `-${Number(p.late_deduction_amount).toLocaleString('ar-EG')}` : '0'}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-rose-700 whitespace-nowrap">
                            -{Number(p.total_deductions).toLocaleString('ar-EG')} ج.م
                          </td>
                          <td className="py-3 px-3 font-mono font-black text-emerald-700 text-sm bg-emerald-50/50 whitespace-nowrap">
                            {Number(p.net_payable).toLocaleString('ar-EG')} ج.م
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span className="font-bold text-blue-700">{p.attendance_stats?.present_days || 0} د</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="font-bold text-amber-600">{p.attendance_stats?.late_days || 0} ت</span>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span className="text-[11px] font-bold text-slate-700">
                              {p.leaves_summary?.remaining || 0} متبقي
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              (مستهلك {p.leaves_summary?.taken_in_year || 0} من {p.leaves_summary?.allowed || 21})
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  {/* Summary Totals Footer */}
                  <tfoot className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                    <tr>
                      <td colSpan="3" className="py-3 px-3 text-right">الإجمالي الكلي:</td>
                      <td className="py-3 px-3 font-mono">
                        {Number(payrollData?.summary?.total_basic_salaries || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 font-mono text-emerald-700">
                        +{Number(payrollData?.summary?.total_commissions || 0).toLocaleString('ar-EG')}
                      </td>
                      <td className="py-3 px-3 font-mono text-indigo-700">
                        +{Number(payrollData?.summary?.total_overtime_bonuses || 0).toLocaleString('ar-EG')}
                      </td>
                      <td className="py-3 px-3 font-mono">
                        {Number(payrollData?.summary?.total_gross_earnings || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 font-mono text-rose-600">
                        -{Number(payrollData?.summary?.total_advances || 0).toLocaleString('ar-EG')}
                      </td>
                      <td className="py-3 px-3 font-mono text-rose-600">
                        -{Number(payrollData?.summary?.total_deductions || 0).toLocaleString('ar-EG')}
                      </td>
                      <td className="py-3 px-3 font-mono text-rose-600">
                        -{Number(payrollData?.summary?.total_late_deductions || 0).toLocaleString('ar-EG')}
                      </td>
                      <td className="py-3 px-3 font-mono text-rose-700">
                        -{Number(payrollData?.summary?.total_all_deductions || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3 px-3 font-mono text-emerald-800 text-sm bg-emerald-100/70">
                        {Number(payrollData?.summary?.total_net_payable || 0).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td colSpan="2" className="py-3 px-3 text-center text-slate-500 font-bold">
                        {payrollData?.summary?.total_employees || 0} موظف
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {(!payrollData?.payroll || payrollData.payroll.length === 0) && (
                <div className="text-center py-8 text-slate-400 text-xs">
                  لا توجد بيانات موظفين أو رواتب مسجلة.
                </div>
              )}
            </div>

          </div>
        )}

      </div>
    </div>
  );
}
