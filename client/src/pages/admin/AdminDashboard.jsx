import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import StatCard from '../../components/StatCard';
import { 
  DollarSign, Truck, Package, Users, MapPin, AlertTriangle, 
  ArrowUpRight, Clock, CheckCircle2, ChevronLeft 
} from 'lucide-react';

export default function AdminDashboard({ setActiveTab }) {
  const [stats, setStats] = useState(null);
  const [activeTrips, setActiveTrips] = useState([]);
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [statsRes, tripsRes, invRes] = await Promise.all([
        api.getStats(),
        api.getActiveTrips(),
        api.getInvoices('?limit=8')
      ]);

      if (statsRes.success) setStats(statsRes.stats);
      if (tripsRes.success) setActiveTrips(tripsRes.trips);
      if (invRes.success) setRecentInvoices(invRes.invoices);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    // Socket real-time updates
    function onNewInvoice(invoice) {
      setRecentInvoices(prev => [invoice, ...prev.slice(0, 7)]);
      loadData();
    }
    function onTripUpdate() {
      loadData();
    }

    socket.on('new-invoice', onNewInvoice);
    socket.on('trip-dispatched', onTripUpdate);
    socket.on('trip-settled', onTripUpdate);
    socket.on('rep-returned-to-base', onTripUpdate);

    return () => {
      socket.off('new-invoice', onNewInvoice);
      socket.off('trip-dispatched', onTripUpdate);
      socket.off('trip-settled', onTripUpdate);
      socket.off('rep-returned-to-base', onTripUpdate);
    };
  }, []);

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
        <span>جاري تحميل بيانات لوحة التحكم...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-linear-to-r from-blue-700 via-blue-600 to-indigo-700 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-blue-500/10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">لوحة متابعة العمليات والمناديب</h2>
          <p className="text-blue-100 text-xs sm:text-sm mt-1">مراقبة حية للمخزون، تحركات المناديب، ومبيعات اليوم اللحظية</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('active-trips')}
            className="px-4 py-2.5 bg-white text-blue-700 hover:bg-blue-50 font-semibold rounded-xl text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>الرحلات الجارية والمتابعة</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setActiveTab('dispatch')}
            className="px-4 py-2.5 bg-blue-500/40 hover:bg-blue-500/60 text-white font-semibold rounded-xl text-xs sm:text-sm transition-all flex items-center gap-1.5 cursor-pointer border border-white/20"
          >
            <span>تسليم عهدة جديدة</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="مبيعات اليوم المحققة"
          value={`${stats?.todaySalesTotal?.toLocaleString('ar-EG') || 0} ج.م`}
          subtitle={`${stats?.todayInvoicesCount || 0} فواتير منفذة`}
          icon={DollarSign}
          color="emerald"
        />
        <StatCard
          title="الرحلات الجارية الآن"
          value={stats?.activeTripsCount || 0}
          subtitle="مناديب في الميدان"
          icon={Truck}
          color="blue"
        />
        <StatCard
          title="أصناف المخزن العامة"
          value={stats?.productsCount || 0}
          subtitle={stats?.lowStockCount > 0 ? `⚠️ ${stats.lowStockCount} أصناف قاربت على النفاد` : 'الأرصدة جيدة'}
          icon={Package}
          color={stats?.lowStockCount > 0 ? 'amber' : 'purple'}
        />
        <StatCard
          title="العملاء المسجلين"
          value={stats?.customersCount || 0}
          subtitle="مع الإحداثيات الجغرافية"
          icon={MapPin}
          color="blue"
        />
      </div>

      {/* Grid: Active Trips & Recent Invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Trips Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-base">المناديب في الميدان حالياً</h3>
              </div>
              <button 
                onClick={() => setActiveTab('tracking')}
                className="text-xs text-blue-600 hover:underline flex items-center gap-1 cursor-pointer font-medium"
              >
                <span>الخريطة الكاملة</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            {activeTrips.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-sm">
                لا توجد رحلات جارية حالياً، يمكنك تسليم عهدة جديدة للبدء.
              </div>
            ) : (
              <div className="space-y-3">
                {activeTrips.map((trip) => (
                  <div 
                    key={trip.id}
                    className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-blue-50/40 transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                        <span>🚗 {trip.rep_name}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                          trip.status === 'returned' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800 animate-pulse'
                        }`}>
                          {trip.status === 'returned' ? 'وصل المقر (بانتظار التسوية)' : 'في الطريق'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex items-center gap-3">
                        <span>انطلاق: {new Date(trip.start_time).toLocaleTimeString('ar-EG')}</span>
                        <span>•</span>
                        <span>فواتير: {trip.invoices?.length || 0}</span>
                        <span>•</span>
                        <span className="font-semibold text-emerald-600">{trip.total_sales_amount || 0} ج.م</span>
                      </div>
                    </div>

                    <button
                      onClick={() => setActiveTab('settlement')}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-all cursor-pointer shadow-xs"
                    >
                      تسوية العهدة
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Invoices Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-base">أحدث فواتير المبيعات الواردة</h3>
              </div>
              <span className="text-xs text-slate-400">تحديث لحظي</span>
            </div>

            {recentInvoices.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-sm">
                لم يتم تسجيل أي فواتير بيع بعد.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentInvoices.map((inv) => (
                  <div key={inv.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {inv.business_name || inv.customer_name}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                        <span>بواسطة: {inv.rep_name}</span>
                        <span>•</span>
                        <span>{new Date(inv.created_at).toLocaleTimeString('ar-EG')}</span>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-sm font-bold text-emerald-600">
                        +{Number(inv.total_amount).toLocaleString('ar-EG')} ج.م
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {inv.invoice_number}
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
