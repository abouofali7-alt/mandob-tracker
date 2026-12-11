import React, { useState, useEffect, useMemo } from 'react';
import { api, socket } from '../../services/api';
import StatCard from '../../components/StatCard';
import { 
  DollarSign, Truck, Package, Users, MapPin, AlertTriangle, 
  ArrowUpRight, Clock, CheckCircle2, ChevronLeft, RefreshCw, ClipboardList, Radio,
  TrendingUp, TrendingDown, BarChart3, PieChart, ShoppingBag, Boxes, Scale,
  Receipt, Landmark, Wallet, CreditCard, Layers, Sparkles, HelpCircle
} from 'lucide-react';

export default function AdminDashboard({ setActiveTab }) {
  const [stats, setStats] = useState(null);
  const [chartsData, setChartsData] = useState(null);
  const [timelineDays, setTimelineDays] = useState(14); // 7 | 14 | 30
  const [activeTrips, setActiveTrips] = useState([]);
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [activeChartMetric, setActiveChartMetric] = useState('both'); // 'sales' | 'cash' | 'both'

  const loadData = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const [statsRes, chartsRes, tripsRes, invRes] = await Promise.all([
        api.getStats(),
        api.getDashboardCharts(`?days=${timelineDays}`),
        api.getActiveTrips(),
        api.getInvoices('?limit=8')
      ]);

      if (statsRes.success) setStats(statsRes.stats);
      if (chartsRes.success) setChartsData(chartsRes);
      if (tripsRes.success) setActiveTrips(tripsRes.trips || []);
      if (invRes.success) setRecentInvoices(invRes.invoices || []);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();

    function onNewInvoice(invoice) {
      setRecentInvoices(prev => [invoice, ...(prev || []).slice(0, 7)]);
      loadData(true);
    }
    function onTripUpdate() {
      loadData(true);
    }

    socket.on('new-invoice', onNewInvoice);
    socket.on('trip-dispatched', onTripUpdate);
    socket.on('trip-settled', onTripUpdate);
    socket.on('rep-returned-to-base', onTripUpdate);
    function onStockRequestChanged() {
      loadData(true);
    }

    socket.on('stock-request-updated', onStockRequestChanged);
    socket.on('new-stock-request', onStockRequestChanged);

    return () => {
      socket.off('new-invoice', onNewInvoice);
      socket.off('trip-dispatched', onTripUpdate);
      socket.off('trip-settled', onTripUpdate);
      socket.off('rep-returned-to-base', onTripUpdate);
      socket.off('stock-request-updated', onStockRequestChanged);
      socket.off('new-stock-request', onStockRequestChanged);
    };
  }, [timelineDays]);

  // Derived financial & chart values
  const financial = chartsData?.financial_breakdown || {};
  const warehouse = chartsData?.warehouse_comparison || {};
  const operations = chartsData?.operations_mix || {};
  const debts = chartsData?.debts_ratio || {};
  const topProducts = chartsData?.top_products || [];
  const paymentMethods = chartsData?.payment_methods || [];
  const timeline = chartsData?.timeline || [];

  // Calculate coordinates for SVG Timeline Chart
  const svgWidth = 800;
  const svgHeight = 240;
  const paddingX = 45;
  const paddingY = 30;

  const chartCalculations = useMemo(() => {
    if (!timeline || timeline.length === 0) return null;
    const maxVal = Math.max(
      ...timeline.map(t => Math.max(t.total_sales || 0, t.cash_collected || 0)),
      1000
    );

    const stepX = (svgWidth - paddingX * 2) / Math.max(timeline.length - 1, 1);
    const usableHeight = svgHeight - paddingY * 2;

    const pointsSales = timeline.map((item, idx) => {
      const x = paddingX + idx * stepX;
      const y = svgHeight - paddingY - ((item.total_sales || 0) / maxVal) * usableHeight;
      return { x, y, data: item, index: idx };
    });

    const pointsCash = timeline.map((item, idx) => {
      const x = paddingX + idx * stepX;
      const y = svgHeight - paddingY - ((item.cash_collected || 0) / maxVal) * usableHeight;
      return { x, y, data: item, index: idx };
    });

    // Build SVG Path strings
    const pathSales = pointsSales.reduce((acc, p, idx) => {
      return idx === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
    }, '');

    const areaSales = pointsSales.length > 0 
      ? `${pathSales} L ${pointsSales[pointsSales.length - 1].x} ${svgHeight - paddingY} L ${pointsSales[0].x} ${svgHeight - paddingY} Z`
      : '';

    const pathCash = pointsCash.reduce((acc, p, idx) => {
      return idx === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
    }, '');

    const totalSalesPeriod = timeline.reduce((sum, item) => sum + (item.total_sales || 0), 0);
    const totalCashPeriod = timeline.reduce((sum, item) => sum + (item.cash_collected || 0), 0);
    const totalInvoicesPeriod = timeline.reduce((sum, item) => sum + (item.count || 0), 0);

    return {
      maxVal,
      pointsSales,
      pointsCash,
      pathSales,
      areaSales,
      pathCash,
      totalSalesPeriod,
      totalCashPeriod,
      totalInvoicesPeriod
    };
  }, [timeline]);

  // Payment methods total for percentage
  const totalPaymentAmount = useMemo(() => {
    return paymentMethods.reduce((sum, m) => sum + (m.total || 0), 0);
  }, [paymentMethods]);

  // Method color map
  const methodColorMap = {
    cash: { bg: 'bg-emerald-500', text: 'text-emerald-700', hex: '#10B981', light: 'bg-emerald-50' },
    instapay: { bg: 'bg-indigo-500', text: 'text-indigo-700', hex: '#6366F1', light: 'bg-indigo-50' },
    vodafone_cash: { bg: 'bg-rose-500', text: 'text-rose-700', hex: '#F43F5E', light: 'bg-rose-50' },
    bank: { bg: 'bg-blue-500', text: 'text-blue-700', hex: '#3B82F6', light: 'bg-blue-50' },
    card: { bg: 'bg-cyan-500', text: 'text-cyan-700', hex: '#06B6D4', light: 'bg-cyan-50' },
    credit: { bg: 'bg-amber-500', text: 'text-amber-700', hex: '#F59E0B', light: 'bg-amber-50' }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 text-slate-400 space-y-3">
        <div className="animate-spin w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full"></div>
        <span className="text-sm font-bold text-slate-600">جاري تحميل لوحة التحكم والتحليلات البيانية الشاملة...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 select-none">
      {/* ========================================================================= */}
      {/* 1. TOP EXECUTIVE BANNER & LIVE CONTROLS                                  */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 rounded-3xl p-5 sm:p-7 text-white shadow-xl shadow-blue-500/10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
              <BarChart3 className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight">لوحة القيادة والمؤشرات التحليلية</h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-300/30">
                  لوحة المدير العام
                </span>
                <button
                  onClick={() => loadData(true)}
                  className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                  title="تحديث لحظي لكافة الرسوم والبيانات"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-amber-300' : ''}`} />
                </button>
              </div>
              <p className="text-blue-100/80 text-xs sm:text-sm mt-0.5">
                رسومات بيانية تفاعلية تلخص المبيعات، التدفقات النقدية، حركة المخازن، والربحية اللحظية
              </p>
            </div>
          </div>
        </div>

        {/* Quick Nav Actions */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            onClick={() => setActiveTab('reports')}
            className="flex-1 sm:flex-none px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-bold rounded-2xl text-xs shadow-xs border border-white/15 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span>التقارير التفصيلية والأرباح</span>
          </button>

          <button
            onClick={() => setActiveTab('work-plan')}
            className="flex-1 sm:flex-none px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-900 font-bold rounded-2xl text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ClipboardList className="w-4 h-4 text-slate-900" />
            <span>خطة العمل والأوردرات</span>
          </button>

          <button
            onClick={() => setActiveTab('mapbox-tracking')}
            className="flex-1 sm:flex-none px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Radio className="w-4 h-4 text-white" />
            <span>الخريطة والتتبع المباشر</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. EXECUTIVE KPI CARDS ROW                                                */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="مبيعات اليوم المحققة"
          value={`${Number(stats?.todaySalesTotal || 0).toLocaleString('ar-EG')} ج.م`}
          subtitle={`${stats?.todayInvoicesCount || 0} فواتير منفذة اليوم`}
          icon={DollarSign}
          color="emerald"
        />

        <StatCard
          title="صافي الأرباح التجارية"
          value={`${Number(financial?.gross_profit || 0).toLocaleString('ar-EG')} ج.م`}
          subtitle={`هامش ربح ${financial?.profit_margin || 0}%`}
          icon={TrendingUp}
          color="blue"
        />

        <StatCard
          title="قيمة المخزون العام (تكلفة)"
          value={`${Number(warehouse?.total_cost_valuation || 0).toLocaleString('ar-EG')} ج.م`}
          subtitle={`${warehouse?.total_units || 0} قطعة (${warehouse?.main_stock_units || 0} رئيسي + ${warehouse?.side_stock_units || 0} احتياطي)`}
          icon={Boxes}
          color="purple"
        />

        <StatCard
          title="الرحلات وحركة الميدان"
          value={`${stats?.activeTripsCount || 0} رحلة جارية`}
          subtitle={warehouse?.low_stock_alerts_count > 0 ? `⚠️ ${warehouse.low_stock_alerts_count} أصناف قاربت على النفاد` : 'الأرصدة مستقرة'}
          icon={Truck}
          color={warehouse?.low_stock_alerts_count > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* ========================================================================= */}
      {/* 3. INTERACTIVE SALES & COLLECTIONS TIMELINE CHART                          */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
        {/* Chart Header & Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
              <h2 className="font-black text-slate-800 text-sm sm:text-base">
                مسار المبيعات والتحصيلات النقدية الزمني
              </h2>
            </div>
            <p className="text-slate-400 text-xs mt-0.5">
              مقارنة حجم المبيعات الإجمالي مقابل النقدية المحصلة فعلياً
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Metric Switcher */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600">
              <button
                onClick={() => setActiveChartMetric('both')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  activeChartMetric === 'both' ? 'bg-white text-slate-900 shadow-xs' : 'hover:text-slate-900'
                }`}
              >
                الكل
              </button>
              <button
                onClick={() => setActiveChartMetric('sales')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  activeChartMetric === 'sales' ? 'bg-blue-600 text-white shadow-xs' : 'hover:text-slate-900'
                }`}
              >
                المبيعات
              </button>
              <button
                onClick={() => setActiveChartMetric('cash')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  activeChartMetric === 'cash' ? 'bg-emerald-600 text-white shadow-xs' : 'hover:text-slate-900'
                }`}
              >
                التحصيل
              </button>
            </div>

            {/* Range Selector */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600">
              {[
                { days: 7, label: '7 أيام' },
                { days: 14, label: '14 يوماً' },
                { days: 30, label: '30 يوماً' }
              ].map(opt => (
                <button
                  key={opt.days}
                  onClick={() => setTimelineDays(opt.days)}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                    timelineDays === opt.days ? 'bg-blue-600 text-white shadow-xs' : 'hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quick summary chips of the current selected period */}
        {chartCalculations && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 py-1">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-400 font-bold">إجمالي مبيعات الفترة</div>
              <div className="text-sm sm:text-base font-black text-blue-600 font-mono mt-0.5">
                {chartCalculations.totalSalesPeriod.toLocaleString('ar-EG')} ج.م
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-400 font-bold">التحصيل النقدي الفعلي</div>
              <div className="text-sm sm:text-base font-black text-emerald-600 font-mono mt-0.5">
                {chartCalculations.totalCashPeriod.toLocaleString('ar-EG')} ج.م
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-400 font-bold">نسبة التحصيل الفوري</div>
              <div className="text-sm sm:text-base font-black text-indigo-600 font-mono mt-0.5">
                {chartCalculations.totalSalesPeriod > 0
                  ? ((chartCalculations.totalCashPeriod / chartCalculations.totalSalesPeriod) * 100).toFixed(1)
                  : 0}%
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-400 font-bold">عدد فواتير الفترة</div>
              <div className="text-sm sm:text-base font-black text-slate-800 font-mono mt-0.5">
                {chartCalculations.totalInvoicesPeriod} فاتورة
              </div>
            </div>
          </div>
        )}

        {/* The Responsive SVG Area & Line Chart */}
        <div className="relative w-full overflow-hidden bg-gradient-to-b from-slate-50/60 to-white rounded-2xl border border-slate-100 p-2 sm:p-4">
          {/* Active Hover Tooltip Card */}
          {hoveredPoint && (
            <div 
              className="absolute z-20 pointer-events-none bg-slate-900/95 backdrop-blur-md text-white px-3.5 py-2.5 rounded-2xl shadow-xl text-xs transition-all duration-75 border border-slate-700 font-mono"
              style={{
                left: Math.min(Math.max(hoveredPoint.x - 70, 10), svgWidth - 160),
                top: Math.max(hoveredPoint.y - 85, 10)
              }}
            >
              <div className="font-bold text-slate-300 text-[11px] border-b border-slate-800 pb-1 mb-1.5 flex items-center justify-between gap-3">
                <span>📅 {hoveredPoint.data?.date || ''}</span>
                <span className="text-[10px] bg-slate-800 text-blue-300 px-1.5 py-0.2 rounded font-sans">{hoveredPoint.data?.count || 0} فواتير</span>
              </div>
              <div className="space-y-0.5 text-[11px]">
                <div className="flex items-center justify-between gap-3 text-blue-300">
                  <span>المبيعات:</span>
                  <span className="font-bold">{Number(hoveredPoint.data?.total_sales || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-emerald-300">
                  <span>المحصل:</span>
                  <span className="font-bold">{Number(hoveredPoint.data?.cash_collected || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
                {Number(hoveredPoint.data?.credit_sales || 0) > 0 && (
                  <div className="flex items-center justify-between gap-3 text-amber-300">
                    <span>آجل:</span>
                    <span className="font-bold">{Number(hoveredPoint.data?.credit_sales || 0).toLocaleString('ar-EG')} ج.م</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {chartCalculations ? (
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-48 sm:h-64 overflow-visible"
              onMouseLeave={() => setHoveredPoint(null)}
            >
              <defs>
                {/* Sales Gradient */}
                <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.0" />
                </linearGradient>

                {/* Cash Gradient */}
                <linearGradient id="cashGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.30" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Horizontal grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
                const y = paddingY + (svgHeight - paddingY * 2) * (1 - ratio);
                const val = Math.round(chartCalculations.maxVal * ratio);
                return (
                  <g key={i}>
                    <line
                      x1={paddingX}
                      y1={y}
                      x2={svgWidth - paddingX}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                    />
                    <text
                      x={paddingX - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill="#94A3B8"
                      fontFamily="monospace"
                    >
                      {val >= 1000 ? `${Math.round(val / 1000)}k` : val}
                    </text>
                  </g>
                );
              })}

              {/* Sales Area & Line */}
              {(activeChartMetric === 'both' || activeChartMetric === 'sales') && (
                <>
                  <path d={chartCalculations.areaSales} fill="url(#salesGrad)" />
                  <path
                    d={chartCalculations.pathSales}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {/* Cash Line */}
              {(activeChartMetric === 'both' || activeChartMetric === 'cash') && (
                <path
                  d={chartCalculations.pathCash}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeDasharray={activeChartMetric === 'both' ? '6 4' : 'none'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Interactive Points on Sales Line */}
              {chartCalculations.pointsSales.map((pt, idx) => (
                <g key={idx} className="cursor-pointer">
                  {/* Invisible hit area for mouse interaction */}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="12"
                    fill="transparent"
                    onMouseEnter={() => setHoveredPoint(pt)}
                  />
                  {/* Visual Point */}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredPoint?.index === idx ? '6' : '3.5'}
                    fill={hoveredPoint?.index === idx ? '#1D4ED8' : '#3B82F6'}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                    className="transition-all duration-150"
                  />
                  {/* Date label at bottom */}
                  {(timelineDays <= 14 || idx % 2 === 0) && (
                    <text
                      x={pt.x}
                      y={svgHeight - 8}
                      textAnchor="middle"
                      fontSize="9"
                      fill={hoveredPoint?.index === idx ? '#1E293B' : '#94A3B8'}
                      fontWeight={hoveredPoint?.index === idx ? 'bold' : 'normal'}
                    >
                      {pt.data?.date ? pt.data.date.slice(5) : ''}
                    </text>
                  )}
                </g>
              ))}

              {/* Vertical inspection line when hovered */}
              {hoveredPoint && (
                <line
                  x1={hoveredPoint.x}
                  y1={paddingY}
                  x2={hoveredPoint.x}
                  y2={svgHeight - paddingY}
                  stroke="#64748B"
                  strokeDasharray="3 3"
                  strokeWidth="1.5"
                />
              )}
            </svg>
          ) : (
            <div className="py-12 text-center text-slate-400 text-xs">لا توجد بيانات كافية لعرض الرسم البياني</div>
          )}
        </div>

        {/* Legend */}
        <div className="flex items-center justify-center gap-6 pt-1 text-xs font-bold text-slate-600 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded-full bg-blue-600 inline-block shadow-xs"></span>
            <span>إجمالي المبيعات (Sales Volume)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span>
            <span>التحصيل النقدي (Cash Inflows)</span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. FINANCIAL FLOWS & PAYMENT METHODS (2-Cols)                              */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Card A: Financial Structure & Profitability Flow */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-sm sm:text-base">
                    هيكل التدفقات وصافي الأرباح
                  </h3>
                  <div className="text-[11px] text-slate-400">تحليل الأرباح التجارية وتكلفة البضاعة المباعة (COGS)</div>
                </div>
              </div>
              <span className="text-xs font-black text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-xl">
                هامش: {financial.profit_margin || 0}%
              </span>
            </div>

            {/* Financial Bars Breakdown */}
            <div className="space-y-3.5 mt-4">
              {/* Gross Sales */}
              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-slate-700">إجمالي المبيعات المحققة</span>
                  <span className="font-mono text-slate-900">{Number(financial.gross_sales || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div className="bg-blue-600 h-2.5 rounded-full" style={{ width: '100%' }}></div>
                </div>
              </div>

              {/* COGS (تكلفة البضاعة) */}
              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-slate-700">تكلفة البضاعة المباعة (COGS)</span>
                  <span className="font-mono text-rose-600">{Number(financial.net_cogs || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div 
                    className="bg-rose-500 h-2.5 rounded-full transition-all duration-500" 
                    style={{ 
                      width: `${financial.gross_sales > 0 ? Math.min((financial.net_cogs / financial.gross_sales) * 100, 100) : 0}%` 
                    }}
                  ></div>
                </div>
              </div>

              {/* Gross Profit */}
              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-slate-700">صافي الربح التجاري للمبيعات</span>
                  <span className="font-mono text-emerald-600 font-black">+{Number(financial.gross_profit || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div 
                    className="bg-emerald-500 h-2.5 rounded-full transition-all duration-500" 
                    style={{ 
                      width: `${financial.gross_sales > 0 ? Math.min((financial.gross_profit / financial.gross_sales) * 100, 100) : 0}%` 
                    }}
                  ></div>
                </div>
              </div>

              {/* Returns & Refunded */}
              {financial.returns_refunded > 0 && (
                <div>
                  <div className="flex justify-between items-center text-xs font-bold mb-1">
                    <span className="text-slate-700">مرتجعات مبيعات مستردة</span>
                    <span className="font-mono text-amber-600">-{Number(financial.returns_refunded || 0).toLocaleString('ar-EG')} ج.م</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div 
                      className="bg-amber-400 h-2.5 rounded-full" 
                      style={{ 
                        width: `${financial.gross_sales > 0 ? Math.min((financial.returns_refunded / financial.gross_sales) * 100, 100) : 0}%` 
                      }}
                    ></div>
                  </div>
                </div>
              )}

              {/* Service Fees */}
              {financial.service_fees > 0 && (
                <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-purple-900">إيرادات صيانة وأوامر تشغيل:</span>
                  <span className="font-mono font-bold text-purple-700">+{Number(financial.service_fees).toLocaleString('ar-EG')} ج.م</span>
                </div>
              )}
            </div>
          </div>

          {/* Net Commercial Income Total Box */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200/80 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold text-emerald-800">إجمالي الدخل الصافي الكلي (أرباح + خدمات)</div>
              <div className="text-xs text-emerald-600 mt-0.5">شامل أرباح مبيعات المنتجات وأتعاب الصيانة</div>
            </div>
            <div className="text-right">
              <div className="text-base sm:text-lg font-black text-emerald-700 font-mono">
                {Number(financial.net_commercial_income || financial.gross_profit || 0).toLocaleString('ar-EG')} ج.م
              </div>
            </div>
          </div>
        </div>

        {/* Card B: Payment Channels Distribution */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-sm sm:text-base">
                    توزيع قنوات التحصيل والدفع
                  </h3>
                  <div className="text-[11px] text-slate-400">حصة كل وسيلة دفع من إجمالي المتحصلات</div>
                </div>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {totalPaymentAmount.toLocaleString('ar-EG')} ج.م
              </span>
            </div>

            {/* Visual Segments / Donut Presentation */}
            {paymentMethods.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">لم يتم تسجيل عمليات دفع بعد</div>
            ) : (
              <div className="mt-4 space-y-3">
                {/* Horizontal Multi-color Stacked Progress Bar */}
                <div className="w-full h-4 rounded-xl overflow-hidden flex bg-slate-100 shadow-inner">
                  {paymentMethods.map((m, idx) => {
                    const pct = totalPaymentAmount > 0 ? (m.total / totalPaymentAmount) * 100 : 0;
                    if (pct <= 0) return null;
                    const styling = methodColorMap[m.method] || { bg: 'bg-slate-400' };
                    return (
                      <div
                        key={idx}
                        className={`${styling.bg} h-full transition-all duration-300 relative group`}
                        style={{ width: `${pct}%` }}
                        title={`${m.label}: ${m.total.toLocaleString('ar-EG')} ج.م (${pct.toFixed(1)}%)`}
                      />
                    );
                  })}
                </div>

                {/* Methods Detailed Legend List */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  {paymentMethods.map((m, idx) => {
                    const pct = totalPaymentAmount > 0 ? ((m.total / totalPaymentAmount) * 100).toFixed(1) : 0;
                    const styling = methodColorMap[m.method] || { bg: 'bg-slate-400', text: 'text-slate-700', light: 'bg-slate-50' };
                    return (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-2xl border border-slate-100 ${styling.light} flex items-center justify-between`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-3 h-3 rounded-full ${styling.bg} shrink-0`}></span>
                          <span className="text-xs font-bold text-slate-800 truncate">{m.label}</span>
                        </div>
                        <div className="text-left font-mono shrink-0">
                          <div className={`text-xs font-black ${styling.text}`}>
                            {Number(m.total).toLocaleString('ar-EG')} ج.م
                          </div>
                          <div className="text-[10px] text-slate-400">{pct}%</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl text-[11px] text-slate-500 flex items-center justify-between border border-slate-100">
            <span>🛡️ جميع المعاملات مراقبة لحظياً ومسجلة في تقرير الخزينة والتدفقات النقدية</span>
            <button
              onClick={() => setActiveTab('reports')}
              className="text-blue-600 font-bold hover:underline shrink-0 cursor-pointer"
            >
              عرض التقرير الكامل
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. MULTI-WAREHOUSE ASSETS & OPERATIONS MIX                                 */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Card 1: Multi-Warehouse Stock & Valuation Comparison */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Boxes className="w-5 h-5 text-purple-600" />
                <h3 className="font-bold text-slate-800 text-sm">مقارنة أصول المخازن</h3>
              </div>
              <button
                onClick={() => setActiveTab('side-warehouse')}
                className="text-xs text-purple-600 font-bold hover:underline cursor-pointer"
              >
                إدارة المخزن الجانبي
              </button>
            </div>

            <div className="space-y-3 mt-3">
              {/* Main HQ Store */}
              <div className="p-3 rounded-2xl bg-purple-50/70 border border-purple-100">
                <div className="flex items-center justify-between text-xs font-bold text-purple-900 mb-1">
                  <span>🏢 المقر الرئيسي (المخزن الأساسي)</span>
                  <span className="font-mono">{warehouse.main_stock_units || 0} قطعة</span>
                </div>
                <div className="text-[11px] text-purple-700 flex justify-between font-mono">
                  <span>القيمة بالتكلفة:</span>
                  <span className="font-bold">{Number(warehouse.main_cost_valuation || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
              </div>

              {/* Side Reserve Warehouse */}
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-100">
                <div className="flex items-center justify-between text-xs font-bold text-amber-900 mb-1">
                  <span>📦 المخزن الجانبي (الاحتياطي)</span>
                  <span className="font-mono">{warehouse.side_stock_units || 0} قطعة</span>
                </div>
                <div className="text-[11px] text-amber-700 flex justify-between font-mono">
                  <span>القيمة بالتكلفة:</span>
                  <span className="font-bold">{Number(warehouse.side_cost_valuation || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
              </div>

              {/* Serials in Stock */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs flex justify-between items-center">
                <span className="text-slate-600 font-bold">السيريالات بالأجهزة المتبقية:</span>
                <span className="font-mono font-bold text-slate-800">
                  {warehouse?.serials?.total_serials || 0} مسجل ({warehouse?.serials?.main_serials || 0} رئيسي / {warehouse?.serials?.side_serials || 0} جانبي)
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={() => setActiveTab('inventory-audit')}
            className="w-full py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer text-center"
          >
            جرد ومطابقة أرصدة المخازن
          </button>
        </div>

        {/* Card 2: Operations Breakdown */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-sm">مزيج العمليات التشغيلية</h3>
              </div>
              <span className="text-[11px] text-slate-400">حجم وحركات</span>
            </div>

            <div className="space-y-2 mt-3 text-xs">
              {/* POS Direct */}
              <div className="p-2.5 rounded-2xl bg-blue-50/60 border border-blue-100 flex items-center justify-between">
                <div>
                  <div className="font-bold text-blue-900">مبيعات الكاشير المباشرة</div>
                  <div className="text-[10px] text-blue-600">{operations.pos?.count || 0} فاتورة بيع</div>
                </div>
                <div className="font-mono font-bold text-blue-700">
                  {Number(operations.pos?.volume || 0).toLocaleString('ar-EG')} ج.م
                </div>
              </div>

              {/* Reps Trips */}
              <div className="p-2.5 rounded-2xl bg-indigo-50/60 border border-indigo-100 flex items-center justify-between">
                <div>
                  <div className="font-bold text-indigo-900">مبيعات المناديب في الميدان</div>
                  <div className="text-[10px] text-indigo-600">{operations.reps?.count || 0} فاتورة ميدانية</div>
                </div>
                <div className="font-mono font-bold text-indigo-700">
                  {Number(operations.reps?.volume || 0).toLocaleString('ar-EG')} ج.م
                </div>
              </div>

              {/* Returns */}
              <div className="p-2.5 rounded-2xl bg-rose-50/60 border border-rose-100 flex items-center justify-between">
                <div>
                  <div className="font-bold text-rose-900">مرتجعات المبيعات</div>
                  <div className="text-[10px] text-rose-600">{operations.returns?.count || 0} إيصالات مستردة</div>
                </div>
                <div className="font-mono font-bold text-rose-700">
                  {Number(operations.returns?.volume || 0).toLocaleString('ar-EG')} ج.م
                </div>
              </div>

              {/* Work Orders */}
              <div className="p-2.5 rounded-2xl bg-amber-50/60 border border-amber-100 flex items-center justify-between">
                <div>
                  <div className="font-bold text-amber-900">أوامر الصيانة والتشغيل</div>
                  <div className="text-[10px] text-amber-600">{operations.work_orders?.count || 0} أمر تشغيل</div>
                </div>
                <div className="font-mono font-bold text-amber-700">
                  {Number(operations.work_orders?.volume || 0).toLocaleString('ar-EG')} ج.م
                </div>
              </div>
            </div>
          </div>

          <button
            onClick={() => setActiveTab('all-invoices')}
            className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer text-center"
          >
            سجل الفواتير والحركات الكامل
          </button>
        </div>

        {/* Card 3: Receivables vs Payables (Debts Ledger) */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Scale className="w-5 h-5 text-amber-600" />
                <h3 className="font-bold text-slate-800 text-sm">ميزان الديون والالتزامات</h3>
              </div>
              <button
                onClick={() => setActiveTab('customers')}
                className="text-xs text-amber-600 font-bold hover:underline cursor-pointer"
              >
                العملاء
              </button>
            </div>

            <div className="space-y-3 mt-3">
              {/* Customer Debts (Receivables) */}
              <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-900 mb-1">
                  <span>مستحقاتنا لدى العملاء (آجل)</span>
                  <span className="font-mono text-emerald-700 font-black">
                    +{Number(debts.customers?.total || 0).toLocaleString('ar-EG')} ج.م
                  </span>
                </div>
                <div className="text-[10px] text-emerald-600">
                  على عدد {debts.customers?.count || 0} عملاء مسجلين
                </div>
              </div>

              {/* Supplier Debts (Payables) */}
              <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-100">
                <div className="flex items-center justify-between text-xs font-bold text-rose-900 mb-1">
                  <span>التزاماتنا للموردين (مستحق)</span>
                  <span className="font-mono text-rose-700 font-black">
                    -{Number(debts.suppliers?.total || 0).toLocaleString('ar-EG')} ج.م
                  </span>
                </div>
                <div className="text-[10px] text-rose-600">
                  لصالح عدد {debts.suppliers?.count || 0} موردين
                </div>
              </div>

              {/* Net Balance Liquidity Indicator */}
              {(() => {
                const diff = (debts.customers?.total || 0) - (debts.suppliers?.total || 0);
                const isPositive = diff >= 0;
                return (
                  <div className={`p-3 rounded-2xl border text-xs ${
                    isPositive ? 'bg-blue-50/80 border-blue-200 text-blue-900' : 'bg-rose-50/80 border-rose-200 text-rose-900'
                  }`}>
                    <div className="flex items-center justify-between font-bold">
                      <span>صافي فارق الديون:</span>
                      <span className="font-mono font-black">
                        {isPositive ? '+' : ''}{Number(diff).toLocaleString('ar-EG')} ج.م
                      </span>
                    </div>
                    <div className="text-[10px] opacity-80 mt-0.5">
                      {isPositive ? 'فائض مستحقات لصالح الشركة' : 'عجز مؤقت في الالتزامات للموردين'}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          <button
            onClick={() => setActiveTab('suppliers')}
            className="w-full py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all cursor-pointer text-center"
          >
            حسابات الموردين والدفعات
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 6. TOP SELLING PRODUCTS LEADERBOARD                                        */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-black text-slate-800 text-sm sm:text-base">
                المنتجات الأكثر مبيعاً وتوليداً للأرباح
              </h3>
              <div className="text-[11px] text-slate-400">ترتيب الأصناف بحجم المبيعات ومساهمتها في الدخل</div>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('products')}
            className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
          >
            قائمة الأصناف بالكامل
          </button>
        </div>

        {topProducts.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-xs">لم تسجل مبيعات على الأصناف بعد</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {topProducts.map((p, idx) => (
              <div 
                key={p.product_id}
                className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60 hover:bg-blue-50/40 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-black text-slate-800 line-clamp-1">
                      #{idx + 1} {p.product_name}
                    </span>
                    <span className="text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-bold shrink-0">
                      {p.category || 'عام'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 flex items-center gap-2 font-mono">
                    <span>مباع: <b className="text-slate-800">{p.quantity_sold}</b> قطعة</span>
                    <span>•</span>
                    <span>إيراد: <b className="text-blue-600">{Number(p.total_revenue).toLocaleString('ar-EG')}</b> ج.م</span>
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs">
                  <span className="text-[11px] text-slate-400">الربح المقدر:</span>
                  <span className="font-mono font-black text-emerald-600">
                    +{Number(p.estimated_profit || 0).toLocaleString('ar-EG')} ج.م
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 7. LIVE ACTIVE TRIPS & RECENT INVOICES (Real-time Operations)              */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Active Trips Card */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3 sm:mb-4">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-sm sm:text-base">المناديب في الميدان حالياً</h3>
              </div>
              <button 
                onClick={() => setActiveTab('mapbox-tracking')}
                className="text-xs text-blue-600 hover:underline flex items-center gap-1 cursor-pointer font-bold"
              >
                <span>الخريطة الكاملة</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            {activeTrips.length === 0 ? (
              <div className="text-center py-8 sm:py-10 text-slate-400 text-xs sm:text-sm">
                لا توجد رحلات جارية حالياً، يمكنك تسليم عهدة وخطة عمل للبدء.
              </div>
            ) : (
              <div className="space-y-2.5 sm:space-y-3">
                {activeTrips.map((trip) => (
                  <div 
                    key={trip.id}
                    className="p-3 sm:p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 hover:bg-blue-50/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-xs sm:text-sm text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span className="truncate">🚗 {trip.rep_name}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${
                          trip.status === 'returned' ? 'bg-amber-100 text-amber-800 border border-amber-200' : 'bg-emerald-100 text-emerald-800 animate-pulse'
                        }`}>
                          {trip.status === 'returned' ? 'وصل المقر (جاهز للتسوية)' : 'في الطريق'}
                        </span>
                      </div>

                      <div className="text-[11px] sm:text-xs text-slate-500 mt-1 flex items-center gap-2 sm:gap-3 flex-wrap font-mono">
                        <span>خروج: {new Date(trip.start_time).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                        <span>•</span>
                        <span>فواتير: {trip.invoices?.length || 0}</span>
                        <span>•</span>
                        <span className="font-bold text-emerald-600">{Number(trip.total_sales_amount || 0).toLocaleString('ar-EG')} ج.م</span>
                      </div>
                    </div>

                    <button
                      onClick={() => setActiveTab('settlement')}
                      className="w-full sm:w-auto px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs text-center shrink-0"
                    >
                      تسوية وجرد العهدة
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Invoices Card */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3 sm:mb-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm sm:text-base">أحدث فواتير المبيعات الواردة</h3>
              </div>
              <span className="text-[11px] text-slate-400 font-medium">تحديث لحظي</span>
            </div>

            {recentInvoices.length === 0 ? (
              <div className="text-center py-8 sm:py-10 text-slate-400 text-xs sm:text-sm">
                لم يتم تسجيل أي فواتير بيع بعد.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentInvoices.map((inv) => (
                  <div key={inv.id} className="py-2.5 sm:py-3 flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {inv.business_name || inv.customer_name}
                      </div>
                      <div className="text-[10px] sm:text-xs text-slate-400 mt-0.5 flex items-center gap-1.5 truncate">
                        <span className="truncate">المندوب: {inv.rep_name}</span>
                        <span>•</span>
                        <span>{new Date(inv.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>

                    <div className="text-left shrink-0 font-mono">
                      <div className="text-xs sm:text-sm font-black text-emerald-600">
                        +{Number(inv.total_amount).toLocaleString('ar-EG')} ج.م
                      </div>
                      <div className="text-[10px] text-slate-400">
                        #{inv.invoice_number}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
