import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { socket } from '../services/api';
import { 
  Truck, Package, Users, MapPin, Navigation, FileCheck, 
  LogOut, ShieldAlert, CheckCircle, Bell, RefreshCw, BarChart3, ReceiptText, Radio, Settings, ClipboardList
} from 'lucide-react';

export default function Navbar({ activeTab, setActiveTab }) {
  const { user, logout } = useAuth();
  const [socketConnected, setSocketConnected] = useState(socket.connected);
  const [latestAlert, setLatestAlert] = useState(null);

  useEffect(() => {
    function onConnect() { setSocketConnected(true); }
    function onDisconnect() { setSocketConnected(false); }

    function onNewInvoice(invoice) {
      if (user?.role === 'admin') {
        setLatestAlert(`🔔 فاتورة جديدة بمبلغ ${invoice.total_amount} ج.م من المندوب (${invoice.rep_name}) للعميل (${invoice.business_name || invoice.customer_name})`);
        setTimeout(() => setLatestAlert(null), 8000);
      }
    }

    function onRepReturned(data) {
      if (user?.role === 'admin') {
        setLatestAlert(`🚗 المندوب عاد إلى المقر، يرجى إجراء تسوية العهدة`);
        setTimeout(() => setLatestAlert(null), 8000);
      }
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('new-invoice', onNewInvoice);
    socket.on('rep-returned-to-base', onRepReturned);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('new-invoice', onNewInvoice);
      socket.off('rep-returned-to-base', onRepReturned);
    };
  }, [user]);

  const adminTabs = [
    { id: 'dashboard', label: 'الرئيسية', icon: BarChart3 },
    { id: 'work-plan', label: 'خطة العمل والأوردرات', icon: ClipboardList, highlight: true },
    { id: 'mapbox-tracking', label: 'تتبع Mapbox & Make', icon: Radio },
    { id: 'active-trips', label: 'الرحلات الجارية', icon: Navigation },
    { id: 'dispatch', label: 'تسليم عهدة', icon: Truck },
    { id: 'settlement', label: 'تسوية العهدة', icon: FileCheck },
    { id: 'products', label: 'المنتجات والخدمات', icon: Package },
    { id: 'customers', label: 'العملاء والمواقع', icon: MapPin },
    { id: 'reps', label: 'المناديب', icon: Users },
    { id: 'settings', label: 'إعدادات المقر', icon: Settings },
  ];

  const repTabs = [
    { id: 'rep-home', label: 'العهدة والرحلة', icon: Truck },
    { id: 'rep-invoice', label: 'إصدار فاتورة', icon: ReceiptText, highlight: true },
    { id: 'rep-history', label: 'فواتير اليوم', icon: FileCheck },
  ];

  const currentTabs = user?.role === 'admin' ? adminTabs : repTabs;

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-50 shadow-xs">
      {latestAlert && (
        <div className="bg-linear-to-r from-blue-600 to-indigo-600 text-white px-4 py-2 text-center text-sm font-medium flex items-center justify-center gap-2 animate-bounce">
          <Bell className="w-4 h-4" />
          <span>{latestAlert}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-3 sm:px-6">
        <div className="flex items-center justify-between h-16">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <div className="font-bold text-lg text-slate-900 leading-tight">نظام متابعة المناديب</div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                  {socketConnected ? 'متصل لحظياً' : 'غير متصل'}
                </span>
                <span>•</span>
                <span className="font-medium text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                  {user?.role === 'admin' ? 'لوحة الإدارة' : 'واجهة المندوب'}
                </span>
              </div>
            </div>
          </div>

          {/* User & Logout */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-left text-xs">
              <div className="font-semibold text-slate-800">{user?.name}</div>
              <div className="text-slate-400">@{user?.username}</div>
            </div>
            <button
              onClick={logout}
              title="تسجيل الخروج"
              className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto pb-2 scrollbar-none pt-1">
          {currentTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
                    : tab.highlight
                    ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
