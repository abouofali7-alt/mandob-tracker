import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, socket } from '../services/api';
import SidebarReorderModal from './SidebarReorderModal';
import AdminNotificationsModal from './AdminNotificationsModal';
import EmployeeNotificationsModal from './EmployeeNotificationsModal';
import { 
  UserCheck, QrCode, Truck, Package, Users, MapPin, Navigation, FileCheck, 
  LogOut, Bell, BarChart3, ReceiptText, Radio, Settings, 
  ClipboardList, Menu, X, ChevronLeft, ShieldCheck, ShieldAlert, Sparkles,
  ShoppingBag, Building2, BarChart2, ShoppingCart, RotateCcw, Receipt,
  Boxes, Scale, Landmark, Undo2, ArrowUpDown, Check, GripVertical,
  Fingerprint, CalendarDays, TrendingDown, Fuel, Barcode, Tag,
  Sun, Moon, ShoppingBasket, FolderPlus, Folder, Plus, Trash2, ChevronDown, ChevronRight, Edit3,
  HandCoins, Coins, Wallet
} from 'lucide-react';
import { toggleSystemTheme } from '../utils/themeAndFont';

const BASKET_THEMES = {
  blue: { bg: 'bg-blue-50/80', border: 'border-blue-200', text: 'text-blue-800', hover: 'hover:bg-blue-100', icon: 'text-blue-600', active: 'bg-blue-600 text-white' },
  purple: { bg: 'bg-purple-50/80', border: 'border-purple-200', text: 'text-purple-800', hover: 'hover:bg-purple-100', icon: 'text-purple-600', active: 'bg-purple-600 text-white' },
  emerald: { bg: 'bg-emerald-50/80', border: 'border-emerald-200', text: 'text-emerald-800', hover: 'hover:bg-emerald-100', icon: 'text-emerald-600', active: 'bg-emerald-600 text-white' },
  amber: { bg: 'bg-amber-50/80', border: 'border-amber-200', text: 'text-amber-800', hover: 'hover:bg-amber-100', icon: 'text-amber-600', active: 'bg-amber-600 text-white' },
  rose: { bg: 'bg-rose-50/80', border: 'border-rose-200', text: 'text-rose-800', hover: 'hover:bg-rose-100', icon: 'text-rose-600', active: 'bg-rose-600 text-white' }
};

const ADMIN_TABS = [
  { id: 'dashboard', label: 'الرئيسية', icon: BarChart3 },
  { id: 'attendance', label: 'الحضور والانصراف والبصمة', icon: Fingerprint, badge: 'دوام', highlight: true },
  { id: 'leave-requests', label: 'طلبات الإجازة', icon: CalendarDays, badge: 'إجازات' },
  { id: 'advance-requests', label: 'طلب سلفة مالية', icon: HandCoins, badge: 'سلف', highlight: true },
  { id: 'my-payroll', label: 'حسابي وراتبي والخصومات', icon: Wallet, badge: 'راتبي', highlight: true },
  { id: 'sales', label: 'نقطة البيع (كاشير)', icon: ShoppingCart, badge: 'جديد', highlight: true },
  { id: 'returns', label: 'مرتجع المبيعات', icon: RotateCcw, badge: 'جديد' },
  { id: 'all-invoices', label: 'سجل الفواتير والحركات', icon: Receipt, badge: 'شامل' },
  { id: 'work-plan', label: 'خطة العمل والأوردرات', icon: ClipboardList, badge: 'رئيسي' },
  { id: 'purchases', label: 'المشتريات وتتبع السريال', icon: ShoppingBag, badge: 'جديد' },
  { id: 'purchase-returns', label: 'مرتجع المشتريات (للمورد)', icon: Undo2, badge: 'جديد' },
  { id: 'side-warehouse', label: 'المخزن الجانبي (الاحتياطي)', icon: Boxes, badge: 'مستودع' },
  { id: 'inventory-audit', label: 'جرد وتسوية المخازن', icon: Scale, badge: 'تسوية' },
  { id: 'partners-accounts', label: 'حسابات المكان والشركاء', icon: Landmark, badge: 'مالي', highlight: true },
  { id: 'expenses', label: 'المصروفات وشجرة النفقات', icon: TrendingDown, badge: 'جديد', highlight: true },
  { id: 'employees', label: 'الموظفين والرواتب والعمولات', icon: UserCheck, badge: 'جديد', highlight: true },
  { id: 'suppliers', label: 'الموردين والحسابات', icon: Building2 },
  { id: 'customers', label: 'العملاء والحسابات الآجلة', icon: MapPin },
  { id: 'customer-offers', label: 'عروض الأسعار والعملاء', icon: Tag, badge: 'عروض', highlight: true },
  { id: 'promotions', label: 'عروض وخصومات العملاء', icon: Sparkles, badge: 'خصومات', highlight: true },
  { id: 'products', label: 'المنتجات والخدمات', icon: Package },
  { id: 'barcode-print', label: 'طباعة الباركود', icon: Barcode, badge: 'طباعة' },
  { id: 'reports', label: 'التقارير الشاملة والأرباح', icon: BarChart2, badge: 'تقارير' },
  { id: 'mapbox-tracking', label: 'تتبع الخريطة المباشر', icon: Radio },
  { id: 'active-trips', label: 'الرحلات الجارية', icon: Navigation },
  { id: 'dispatch', label: 'تسليم عهدة للمندوب', icon: Truck },
  { id: 'settlement', label: 'تسوية وجرد العهدة', icon: FileCheck },
  { id: 'reps', label: 'إدارة المناديب', icon: Users },
  { id: 'users-permissions', label: 'الحسابات والصلاحيات والمهام', icon: ShieldCheck, badge: 'أمان', highlight: true },
  { id: 'action-audit', label: 'مركز طلبات المستخدمين والرقابة', icon: ShieldAlert, badge: 'طلبات', highlight: true },
  { id: 'settings', label: 'إعدادات المقر والمتجر', icon: Settings },
];

const REP_TABS = [
  { id: 'rep-home', label: 'العهدة والرحلة', icon: Truck },
  { id: 'attendance', label: 'تسجيل الحضور والانصراف', icon: Fingerprint, badge: 'دوام', highlight: true },
  { id: 'leave-requests', label: 'طلبات الإجازة', icon: CalendarDays },
  { id: 'advance-requests', label: 'طلب سلفة مالية', icon: HandCoins, badge: 'سلف', highlight: true },
  { id: 'my-payroll', label: 'حسابي وراتبي والخصومات', icon: Wallet, badge: 'راتبي', highlight: true },
  { id: 'rep-scanner', label: 'مسح باركود جهاز', icon: QrCode, badge: 'جديد', highlight: true },
  { id: 'rep-invoice', label: 'إصدار فاتورة بيع', icon: ReceiptText, badge: 'سريع' },
  { id: 'rep-expenses', label: 'طلب مصروف انتقال / وقود', icon: Fuel, badge: 'مصروفات', highlight: true },
  { id: 'rep-history', label: 'فواتير اليوم', icon: FileCheck },
];

export default function Sidebar({ activeTab, setActiveTab }) {
  const { user, logout } = useAuth();
  const [socketConnected, setSocketConnected] = useState(socket.connected);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [latestAlert, setLatestAlert] = useState(null);

  // Custom Order & Modal State
  const [isReorderModalOpen, setIsReorderModalOpen] = useState(false);
  const [orderSavedToast, setOrderSavedToast] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState(null);
  const [draggedSourceBasketId, setDraggedSourceBasketId] = useState(null);
  const [isDraggingTab, setIsDraggingTab] = useState(false);
  const [isOverMainNav, setIsOverMainNav] = useState(false);

  // Helper functions for initial load with fallback resilience across reloads
  const getInitialOrder = () => {
    try {
      if (user?.id) {
        const userSaved = localStorage.getItem(`sidebar_order_${user.id}`);
        if (userSaved) {
          const parsed = JSON.parse(userSaved);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
      const lastSaved = localStorage.getItem('sidebar_order_last');
      if (lastSaved) {
        const parsed = JSON.parse(lastSaved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const guestSaved = localStorage.getItem('sidebar_order_guest');
      if (guestSaved) {
        const parsed = JSON.parse(guestSaved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    if (user?.sidebar_order && Array.isArray(user.sidebar_order) && user.sidebar_order.length > 0) {
      return user.sidebar_order;
    }
    return null;
  };

  const getInitialBaskets = () => {
    try {
      if (user?.id) {
        const userSaved = localStorage.getItem(`sidebar_baskets_${user.id}`);
        if (userSaved) {
          const parsed = JSON.parse(userSaved);
          if (Array.isArray(parsed)) return parsed;
        }
      }
      const lastSaved = localStorage.getItem('sidebar_baskets_last');
      if (lastSaved) {
        const parsed = JSON.parse(lastSaved);
        if (Array.isArray(parsed)) return parsed;
      }
      const guestSaved = localStorage.getItem('sidebar_baskets_guest');
      if (guestSaved) {
        const parsed = JSON.parse(guestSaved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    if (user?.sidebar_baskets && Array.isArray(user.sidebar_baskets)) {
      return user.sidebar_baskets;
    }
    return [];
  };

  // Custom Baskets & Order States
  const [baskets, setBaskets] = useState(getInitialBaskets);
  const [customOrder, setCustomOrder] = useState(getInitialOrder);

  const orderRef = useRef(customOrder || []);
  const basketsRef = useRef(baskets);
  const lastDragOverTabRef = useRef(null);
  const orderToastTimerRef = useRef(null);

  const [hoveredBasketId, setHoveredBasketId] = useState(null);
  const [isNewBasketModalOpen, setIsNewBasketModalOpen] = useState(false);
  const [newBasketName, setNewBasketName] = useState('');
  const [newBasketColor, setNewBasketColor] = useState('blue');
  const [editingBasketId, setEditingBasketId] = useState(null);
  const [editBasketName, setEditBasketName] = useState('');

  // Central Notifications Modal & Count
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notificationsCount, setNotificationsCount] = useState(0);
  const [isEmpNotificationsOpen, setIsEmpNotificationsOpen] = useState(false);
  const [empNotificationsCount, setEmpNotificationsCount] = useState(0);

  // Dark Mode State & Toggle
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    const handleThemeChange = () => {
      setIsDarkMode(document.documentElement.classList.contains('dark'));
    };
    window.addEventListener('system_theme_changed', handleThemeChange);
    return () => window.removeEventListener('system_theme_changed', handleThemeChange);
  }, []);

  const handleToggleTheme = () => {
    const next = toggleSystemTheme();
    setIsDarkMode(next === 'dark');
    try {
      const saved = JSON.parse(localStorage.getItem('store_settings') || '{}');
      localStorage.setItem('store_settings', JSON.stringify({ ...saved, system_theme: next }));
    } catch (e) {}
    api.saveStoreSettings({ system_theme: next }).catch(() => {});
  };

  const fetchNotificationCount = async () => {
    if (user?.role !== 'admin') return;
    try {
      const res = await api.getNotificationsSummary();
      if (res.success) {
        setNotificationsCount(res.total_count || 0);
      }
    } catch (e) {}
  };

  const fetchEmpNotificationCount = async () => {
    if (!user || user?.role === 'admin') return;
    try {
      const res = await api.getMyDeductionNotifications();
      if (res?.success) {
        setEmpNotificationsCount(res.unseen_count || 0);
      }
    } catch (e) {}
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchNotificationCount();
      const interval = setInterval(fetchNotificationCount, 25000);

      const handleNotifEvent = (e) => {
        if (e?.detail && typeof e.detail.total === 'number') {
          setNotificationsCount(e.detail.total);
        } else {
          fetchNotificationCount();
        }
      };

      const socketEvents = [
        'manager-action-request',
        'new-discount-request',
        'new_rep_expense_request',
        'offer-reserved',
        'customer-invoice-milestone',
        'leave_request_submitted',
        'employee_leaves_updated',
        'overtime_request_submitted',
        'new-stock-request'
      ];

      window.addEventListener('notifications-updated', handleNotifEvent);
      if (socket) {
        socketEvents.forEach(ev => socket.on(ev, fetchNotificationCount));
      }

      return () => {
        clearInterval(interval);
        window.removeEventListener('notifications-updated', handleNotifEvent);
        if (socket) {
          socketEvents.forEach(ev => socket.off(ev, fetchNotificationCount));
        }
      };
    } else if (user) {
      fetchEmpNotificationCount();
      const interval = setInterval(fetchEmpNotificationCount, 30000);

      const handleEmpNotifEvent = (e) => {
        if (e?.detail && typeof e.detail.total === 'number') {
          setEmpNotificationsCount(e.detail.total);
        } else {
          fetchEmpNotificationCount();
        }
      };

      const handleDeductionAdded = (payload) => {
        if (!payload) return;
        const matchesUser =
          (Array.isArray(payload.user_ids) && payload.user_ids.includes(user.id)) ||
          (user.employee_id && Number(payload.employee_id) === Number(user.employee_id));
        if (matchesUser) {
          const amt = Number(payload.deduction?.amount || 0).toLocaleString('ar-EG');
          const reason = payload.deduction?.reason || 'خصم إداري';
          setLatestAlert(`⚠️ تنبيه خصم جديد بقيمة ${amt} ج.م — السبب: ${reason}`);
          setTimeout(() => setLatestAlert(null), 12000);
          fetchEmpNotificationCount();
        }
      };

      window.addEventListener('emp-notifications-updated', handleEmpNotifEvent);
      if (socket) {
        socket.on('employee-deduction-added', handleDeductionAdded);
        socket.on('employee-deduction-seen', fetchEmpNotificationCount);
      }

      return () => {
        clearInterval(interval);
        window.removeEventListener('emp-notifications-updated', handleEmpNotifEvent);
        if (socket) {
          socket.off('employee-deduction-added', handleDeductionAdded);
          socket.off('employee-deduction-seen', fetchEmpNotificationCount);
        }
      };
    }
  }, [user]);

  // Synchronize state immediately whenever user profile arrives or changes
  useEffect(() => {
    if (!user?.id) return;

    let userOrder = null;
    try {
      const local = localStorage.getItem(`sidebar_order_${user.id}`);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) userOrder = parsed;
      }
    } catch (e) {}
    if (!userOrder) {
      try {
        const last = localStorage.getItem('sidebar_order_last');
        if (last) {
          const parsed = JSON.parse(last);
          if (Array.isArray(parsed) && parsed.length > 0) userOrder = parsed;
        }
      } catch (e) {}
    }
    if (!userOrder && user.sidebar_order && Array.isArray(user.sidebar_order) && user.sidebar_order.length > 0) {
      userOrder = user.sidebar_order;
    }
    if (userOrder) {
      setCustomOrder(userOrder);
      orderRef.current = userOrder;
      try {
        localStorage.setItem(`sidebar_order_${user.id}`, JSON.stringify(userOrder));
        localStorage.setItem('sidebar_order_last', JSON.stringify(userOrder));
      } catch (e) {}
    }

    let userBaskets = null;
    try {
      const bLocal = localStorage.getItem(`sidebar_baskets_${user.id}`);
      if (bLocal) {
        const parsed = JSON.parse(bLocal);
        if (Array.isArray(parsed)) userBaskets = parsed;
      }
    } catch (e) {}
    if (!userBaskets) {
      try {
        const bLast = localStorage.getItem('sidebar_baskets_last');
        if (bLast) {
          const parsed = JSON.parse(bLast);
          if (Array.isArray(parsed)) userBaskets = parsed;
        }
      } catch (e) {}
    }
    if (!userBaskets && user.sidebar_baskets && Array.isArray(user.sidebar_baskets)) {
      userBaskets = user.sidebar_baskets;
    }
    if (userBaskets) {
      setBaskets(userBaskets);
      basketsRef.current = userBaskets;
      try {
        localStorage.setItem(`sidebar_baskets_${user.id}`, JSON.stringify(userBaskets));
        localStorage.setItem('sidebar_baskets_last', JSON.stringify(userBaskets));
      } catch (e) {}
    }
  }, [user?.id, user?.sidebar_order, user?.sidebar_baskets]);

  useEffect(() => {
    function onConnect() { setSocketConnected(true); }
    function onDisconnect() { setSocketConnected(false); }

    function onNewInvoice(invoice) {
      if (user?.role === 'admin') {
        setLatestAlert(`🔔 فاتورة جديدة بمبلغ ${invoice.total_amount} ج.م من المندوب (${invoice.rep_name})`);
        setTimeout(() => setLatestAlert(null), 8000);
      }
    }

    function onRepReturned() {
      if (user?.role === 'admin') {
        setLatestAlert('🚗 المندوب عاد إلى المقر، يرجى إجراء تسوية العهدة');
        setTimeout(() => setLatestAlert(null), 8000);
      }
    }

    function onNewDiscount(req) {
      if (user?.role === 'admin') {
        setLatestAlert(`⚡ طلب خصم عاجل بقيمة ${req.requested_discount} ج.م من المندوب (${req.rep_name}) للعميل (${req.business_name || req.customer_name})`);
        setTimeout(() => setLatestAlert(null), 10000);
        fetchNotificationCount();
      }
    }

    function onNewExpenseRequest(req) {
      if (user?.role === 'admin') {
        setLatestAlert(`⛽ طلب مصروف جديد بقيمة ${req.amount} ج.م من المندوب (${req.rep_name}) [${req.expense_type || 'وسائل نقل'}]`);
        setTimeout(() => setLatestAlert(null), 10000);
        fetchNotificationCount();
      }
    }

    function onNotificationEvent() {
      if (user?.role === 'admin') {
        fetchNotificationCount();
      }
    }

    function onMilestoneEvent(data) {
      if (user?.role === 'admin') {
        const detail = data.reason === 'amount'
          ? `مشتريات بقيمة ${Number(data.total_invoices_amount).toLocaleString('ar-EG')} ج.م`
          : `${data.invoices_count} فاتورة`;
        setLatestAlert(`🎯 إنجاز عميل: حقق (${data.customer_name}) مستهدف العروض (${detail})!`);
        setTimeout(() => setLatestAlert(null), 12000);
        fetchNotificationCount();
      }
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('new-invoice', onNewInvoice);
    socket.on('rep-returned-to-base', onRepReturned);
    socket.on('new-discount-request', onNewDiscount);
    socket.on('new_rep_expense_request', onNewExpenseRequest);
    socket.on('manager-action-request', onNotificationEvent);
    socket.on('offer-reserved', onNotificationEvent);
    socket.on('customer-invoice-milestone', onMilestoneEvent);
    socket.on('leave_request_submitted', onNotificationEvent);
    socket.on('overtime_request_submitted', onNotificationEvent);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('new-invoice', onNewInvoice);
      socket.off('rep-returned-to-base', onRepReturned);
      socket.off('new-discount-request', onNewDiscount);
      socket.off('new_rep_expense_request', onNewExpenseRequest);
      socket.off('manager-action-request', onNotificationEvent);
      socket.off('offer-reserved', onNotificationEvent);
      socket.off('customer-invoice-milestone', onMilestoneEvent);
      socket.off('leave_request_submitted', onNotificationEvent);
      socket.off('overtime_request_submitted', onNotificationEvent);
    };
  }, [user]);

  const userPerms = Array.isArray(user?.permissions) ? user.permissions : [];
  const isAdmin = user?.role === 'admin';
  const isRep = user?.role === 'rep' && userPerms.length === 0;

  // Filter defaultVisibleTabs based on role or granted permissions (Dashboard is exclusively for Admin!)
  const defaultVisibleTabs = useMemo(() => {
    if (isRep) return REP_TABS;
    return isAdmin 
      ? ADMIN_TABS 
      : ADMIN_TABS.filter(tab => 
          tab.id !== 'dashboard' && 
          tab.id !== 'action-audit' && (
            tab.id === 'attendance' ||
            tab.id === 'leave-requests' ||
            tab.id === 'advance-requests' ||
            tab.id === 'my-payroll' ||
            userPerms.includes(tab.id) || 
            (tab.id === 'users-permissions' && userPerms.includes('users'))
          )
        );
  }, [isAdmin, isRep, userPerms]);

  // Current tabs with custom ordering applied
  const currentTabs = useMemo(() => {
    if (!customOrder || !Array.isArray(customOrder) || customOrder.length === 0) {
      return defaultVisibleTabs;
    }
    const map = new Map(defaultVisibleTabs.map(t => [t.id, t]));
    const ordered = [];

    // First add tabs present in customOrder
    customOrder.forEach(id => {
      if (map.has(id)) {
        ordered.push(map.get(id));
        map.delete(id);
      }
    });

    // Then append any newly added or remaining tabs in default order
    defaultVisibleTabs.forEach(t => {
      if (map.has(t.id)) {
        ordered.push(t);
      }
    });

    return ordered;
  }, [defaultVisibleTabs, customOrder]);

  // Set of tab IDs currently inside any custom basket
  const basketTabIds = useMemo(() => {
    const set = new Set();
    baskets.forEach(b => {
      if (Array.isArray(b.tabIds)) {
        b.tabIds.forEach(id => set.add(id));
      }
    });
    return set;
  }, [baskets]);

  // Visible tabs on main sidebar (tabs moved into baskets are hidden from the main list)
  const mainVisibleTabs = useMemo(() => {
    return currentTabs.filter(tab => !basketTabIds.has(tab.id));
  }, [currentTabs, basketTabIds]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    setMobileOpen(false); // Close drawer on mobile
  };

  // Keep orderRef and basketsRef in sync with latest state
  useEffect(() => {
    orderRef.current = currentTabs.map(t => t.id);
  }, [currentTabs]);

  useEffect(() => {
    basketsRef.current = baskets;
  }, [baskets]);

  const commitAndSaveOrder = (newOrderIds) => {
    if (!Array.isArray(newOrderIds) || newOrderIds.length === 0) return;
    setCustomOrder(newOrderIds);
    orderRef.current = newOrderIds;

    // 1. Immediate synchronous save to local storage (zero delay!)
    try {
      const key = `sidebar_order_${user?.id || 'guest'}`;
      localStorage.setItem(key, JSON.stringify(newOrderIds));
      localStorage.setItem('sidebar_order_last', JSON.stringify(newOrderIds));
    } catch (e) {}

    // 2. Instant optimistic toast feedback
    setOrderSavedToast(true);
    if (orderToastTimerRef.current) clearTimeout(orderToastTimerRef.current);
    orderToastTimerRef.current = setTimeout(() => setOrderSavedToast(false), 2500);

    // 3. Background non-blocking sync to backend
    api.updateSidebarOrder(newOrderIds, basketsRef.current).catch((err) => {
      console.warn('Background updateSidebarOrder failed:', err?.message || err);
    });
  };

  const handleSaveCustomOrder = (newOrderedTabs) => {
    const newOrderIds = newOrderedTabs.map(t => t.id);
    commitAndSaveOrder(newOrderIds);
  };

  const handleResetCustomOrder = async () => {
    setCustomOrder(null);
    const defaultIds = defaultVisibleTabs.map(t => t.id);
    orderRef.current = defaultIds;
    try {
      localStorage.removeItem(`sidebar_order_${user?.id || 'guest'}`);
      localStorage.removeItem('sidebar_order_last');
      localStorage.removeItem('sidebar_order_guest');
      await api.updateSidebarOrder(null, basketsRef.current);
    } catch (err) {}
    setOrderSavedToast(true);
    if (orderToastTimerRef.current) clearTimeout(orderToastTimerRef.current);
    orderToastTimerRef.current = setTimeout(() => setOrderSavedToast(false), 2500);
  };

  // Direct Mouse Drag & Shift handlers on Sidebar tabs (اسحب بالماوس وهو يرحل فورا بسلاسة)
  const handleTabDragStart = (e, tabId) => {
    setDraggedTabId(tabId);
    setDraggedSourceBasketId(null);
    setIsDraggingTab(true);
    lastDragOverTabRef.current = null;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', tabId);
    e.dataTransfer.setData('sourceBasketId', '');
  };

  const handleBasketItemDragStart = (e, tabId, basketId) => {
    setDraggedTabId(tabId);
    setDraggedSourceBasketId(basketId);
    setIsDraggingTab(true);
    lastDragOverTabRef.current = null;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', tabId);
    e.dataTransfer.setData('sourceBasketId', basketId);
  };

  const handleTabDragOver = (e, targetTabId) => {
    e.preventDefault();
    if (draggedSourceBasketId) {
      e.dataTransfer.dropEffect = 'move';
      return;
    }
    e.dataTransfer.dropEffect = 'move';
    if (!draggedTabId || draggedTabId === targetTabId) return;

    // Throttle guard: only reorder when cursor moves to a distinct tab! (prevents 60Hz thrashing & lag)
    if (lastDragOverTabRef.current === targetTabId) return;
    lastDragOverTabRef.current = targetTabId;

    const currentList = [...orderRef.current];
    const fromIndex = currentList.indexOf(draggedTabId);
    const toIndex = currentList.indexOf(targetTabId);
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;

    const [moved] = currentList.splice(fromIndex, 1);
    currentList.splice(toIndex, 0, moved);
    orderRef.current = currentList;
    setCustomOrder(currentList);
  };

  const handleTabDrop = (e, targetTabId) => {
    e.preventDefault();
    e.stopPropagation();
    if (draggedSourceBasketId) {
      handleMainNavDrop(e, targetTabId);
      return;
    }

    const sourceId = e.dataTransfer.getData('text/plain') || draggedTabId;
    if (sourceId && targetTabId && sourceId !== targetTabId) {
      const currentList = [...orderRef.current];
      const fromIndex = currentList.indexOf(sourceId);
      const toIndex = currentList.indexOf(targetTabId);
      if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
        const [moved] = currentList.splice(fromIndex, 1);
        currentList.splice(toIndex, 0, moved);
        orderRef.current = currentList;
        setCustomOrder(currentList);
      }
    }
    commitAndSaveOrder(orderRef.current);
    lastDragOverTabRef.current = null;
    setDraggedTabId(null);
    setDraggedSourceBasketId(null);
    setTimeout(() => setIsDraggingTab(false), 150);
  };

  const handleTabDragEnd = () => {
    setIsOverMainNav(false);
    lastDragOverTabRef.current = null;
    if (draggedTabId && !draggedSourceBasketId) {
      commitAndSaveOrder(orderRef.current);
    }
    setDraggedTabId(null);
    setDraggedSourceBasketId(null);
    setTimeout(() => setIsDraggingTab(false), 150);
  };

  // --- Basket Management Actions ---
  const saveBaskets = (updatedBaskets) => {
    setBaskets(updatedBaskets);
    basketsRef.current = updatedBaskets;
    try {
      const key = `sidebar_baskets_${user?.id || 'guest'}`;
      localStorage.setItem(key, JSON.stringify(updatedBaskets));
      localStorage.setItem('sidebar_baskets_last', JSON.stringify(updatedBaskets));
    } catch (e) {}
    api.updateSidebarOrder(orderRef.current, updatedBaskets).catch(() => {});
  };

  const handleCreateBasket = (e) => {
    if (e) e.preventDefault();
    if (!newBasketName.trim()) return;

    const newBasket = {
      id: 'basket_' + Date.now(),
      name: newBasketName.trim(),
      color: newBasketColor,
      tabIds: [],
      isExpanded: true
    };

    const updated = [...baskets, newBasket];
    saveBaskets(updated);
    setNewBasketName('');
    setIsNewBasketModalOpen(false);
    setLatestAlert(`🧺 تم إنشاء سلة "${newBasket.name}" بنجاح! اسحب أي صفحة إليها بالماوس لإضافتها.`);
    setTimeout(() => setLatestAlert(null), 5000);
  };

  const handleToggleBasketExpand = (basketId) => {
    saveBaskets(baskets.map(b => (b.id === basketId ? { ...b, isExpanded: !b.isExpanded } : b)));
  };

  const handleDeleteBasket = (basketId) => {
    saveBaskets(baskets.filter(b => b.id !== basketId));
  };

  const handleRenameBasket = (basketId) => {
    if (!editBasketName.trim()) {
      setEditingBasketId(null);
      return;
    }
    saveBaskets(baskets.map(b => (b.id === basketId ? { ...b, name: editBasketName.trim() } : b)));
    setEditingBasketId(null);
    setEditBasketName('');
  };

  const handleAddTabToBasket = (basketId, tabId) => {
    if (!tabId) return;
    const basket = baskets.find(b => b.id === basketId);
    if (!basket) return;

    if (basket.tabIds && basket.tabIds.includes(tabId)) {
      setLatestAlert(`⚠️ هذه الصفحة موجودة بالفعل داخل سلة "${basket.name}"`);
      setTimeout(() => setLatestAlert(null), 3000);
      return;
    }

    const updated = baskets.map(b => {
      if (b.id === basketId) {
        return {
          ...b,
          tabIds: [...(b.tabIds || []), tabId],
          isExpanded: true
        };
      }
      return b;
    });

    saveBaskets(updated);
    const tabObj = defaultVisibleTabs.find(t => t.id === tabId);
    setLatestAlert(`🧺 تمت إضافة [${tabObj?.label || tabId}] إلى سلة "${basket.name}" بنجاح ✓`);
    setTimeout(() => setLatestAlert(null), 4000);
  };

  const handleRemoveTabFromBasket = (basketId, tabId, e) => {
    if (e) e.stopPropagation();
    saveBaskets(
      baskets.map(b => {
        if (b.id === basketId) {
          return { ...b, tabIds: (b.tabIds || []).filter(id => id !== tabId) };
        }
        return b;
      })
    );
  };

  const handleRestoreTabToMain = (basketId, tabId, e) => {
    if (e) e.stopPropagation();
    const updated = baskets.map(b => {
      if (b.id === basketId) {
        return { ...b, tabIds: (b.tabIds || []).filter(id => id !== tabId) };
      }
      return b;
    });
    saveBaskets(updated);
    const tabObj = defaultVisibleTabs.find(t => t.id === tabId);
    setLatestAlert(`↩️ تم إرجاع [${tabObj?.label || tabId}] إلى القائمة الرئيسية بنجاح ✓`);
    setTimeout(() => setLatestAlert(null), 3500);
  };

  const handleBasketDragOver = (e, basketId) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (hoveredBasketId !== basketId) {
      setHoveredBasketId(basketId);
    }
  };

  const handleBasketDrop = (e, targetBasketId) => {
    e.preventDefault();
    e.stopPropagation();
    const tabId = e.dataTransfer.getData('text/plain') || draggedTabId;
    const sourceBasketId = e.dataTransfer.getData('sourceBasketId') || draggedSourceBasketId;

    if (!tabId) {
      setHoveredBasketId(null);
      setDraggedTabId(null);
      setDraggedSourceBasketId(null);
      setIsDraggingTab(false);
      return;
    }

    if (sourceBasketId) {
      // Transfer between baskets
      if (sourceBasketId === targetBasketId) {
        setHoveredBasketId(null);
        setDraggedTabId(null);
        setDraggedSourceBasketId(null);
        setIsDraggingTab(false);
        return;
      }

      const updated = baskets.map(b => {
        if (b.id === sourceBasketId) {
          return { ...b, tabIds: (b.tabIds || []).filter(id => id !== tabId) };
        }
        if (b.id === targetBasketId) {
          const existing = b.tabIds || [];
          return { ...b, tabIds: existing.includes(tabId) ? existing : [...existing, tabId], isExpanded: true };
        }
        return b;
      });

      saveBaskets(updated);
      const tabObj = defaultVisibleTabs.find(t => t.id === tabId);
      const targetBasket = baskets.find(b => b.id === targetBasketId);
      const sourceBasket = baskets.find(b => b.id === sourceBasketId);
      setLatestAlert(`🔄 تم نقل [${tabObj?.label || tabId}] من "${sourceBasket?.name || 'سلة'}" إلى "${targetBasket?.name || 'سلة'}" ✓`);
      setTimeout(() => setLatestAlert(null), 4000);
    } else {
      handleAddTabToBasket(targetBasketId, tabId);
    }

    setHoveredBasketId(null);
    setDraggedTabId(null);
    setDraggedSourceBasketId(null);
    setIsDraggingTab(false);
  };

  const handleMainNavDragOver = (e) => {
    if (draggedSourceBasketId) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setIsOverMainNav(true);
    }
  };

  const handleMainNavDragLeave = () => {
    setIsOverMainNav(false);
  };

  const handleMainNavDrop = (e, targetTabId = null) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOverMainNav(false);

    const tabId = e.dataTransfer.getData('text/plain') || draggedTabId;
    const sourceBasketId = e.dataTransfer.getData('sourceBasketId') || draggedSourceBasketId;

    if (tabId && sourceBasketId) {
      // 1. Remove from source basket
      const updated = baskets.map(b => {
        if (b.id === sourceBasketId) {
          return { ...b, tabIds: (b.tabIds || []).filter(id => id !== tabId) };
        }
        return b;
      });
      saveBaskets(updated);

      // 2. Insert into main order at targetTabId or top
      const orderList = orderRef.current.filter(id => id !== tabId);
      if (targetTabId && targetTabId !== tabId) {
        const idx = orderList.indexOf(targetTabId);
        if (idx !== -1) {
          orderList.splice(idx, 0, tabId);
        } else {
          orderList.unshift(tabId);
        }
      } else {
        orderList.unshift(tabId);
      }
      commitAndSaveOrder(orderList);

      const tabObj = defaultVisibleTabs.find(t => t.id === tabId);
      setLatestAlert(`↩️ تم إخراج [${tabObj?.label || tabId}] من السلة وإعادتها للقائمة الرئيسية ✓`);
      setTimeout(() => setLatestAlert(null), 4000);
    } else if (tabId && !sourceBasketId) {
      commitAndSaveOrder(orderRef.current);
    }

    lastDragOverTabRef.current = null;
    setDraggedTabId(null);
    setDraggedSourceBasketId(null);
    setTimeout(() => setIsDraggingTab(false), 150);
  };

  const renderBasketsSection = () => {
    return (
      <div className="mb-3 space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
            <ShoppingBasket className="w-3.5 h-3.5 text-indigo-600" />
            <span>السلات المخصصة</span>
            {baskets.length > 0 && (
              <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.2 rounded-full font-mono">
                {baskets.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsNewBasketModalOpen(true)}
            className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/60 px-2 py-0.5 rounded-xl transition-all cursor-pointer shadow-2xs"
            title="إنشاء سلة مخصصة جديدة"
          >
            <Plus className="w-3 h-3 text-indigo-600" />
            <span>سلة جديدة</span>
          </button>
        </div>

        {baskets.length === 0 && (
          <div
            onClick={() => setIsNewBasketModalOpen(true)}
            className="p-2.5 rounded-2xl border border-dashed border-slate-200 hover:border-indigo-300 bg-slate-50/50 hover:bg-indigo-50/30 text-center text-[11px] text-slate-400 hover:text-indigo-700 cursor-pointer transition-all flex items-center justify-center gap-1.5"
          >
            <ShoppingBasket className="w-3.5 h-3.5 text-slate-400" />
            <span>اضغط هنا لإنشاء سلة واسحب الصفحات إليها</span>
          </div>
        )}

        {baskets.map((basket) => {
          const isHovered = hoveredBasketId === basket.id;
          const isEditing = editingBasketId === basket.id;
          const theme = BASKET_THEMES[basket.color] || BASKET_THEMES.blue;

          return (
            <div
              key={basket.id}
              onDragOver={(e) => handleBasketDragOver(e, basket.id)}
              onDragLeave={() => setHoveredBasketId(null)}
              onDrop={(e) => handleBasketDrop(e, basket.id)}
              className={`rounded-2xl transition-all border ${
                isHovered
                  ? 'border-2 border-dashed border-indigo-500 bg-indigo-100/90 shadow-md scale-[1.02]'
                  : isDraggingTab
                  ? 'border-2 border-dashed border-indigo-300 bg-indigo-50/50'
                  : `${theme.border} ${theme.bg}`
              }`}
            >
              {/* Basket Header */}
              <div className="flex items-center justify-between p-2">
                {isEditing ? (
                  <div className="flex items-center gap-1.5 flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      autoFocus
                      value={editBasketName}
                      onChange={(e) => setEditBasketName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRenameBasket(basket.id);
                        if (e.key === 'Escape') setEditingBasketId(null);
                      }}
                      className="w-full px-2 py-0.5 text-xs bg-white border border-indigo-300 rounded-lg outline-hidden"
                    />
                    <button
                      onClick={() => handleRenameBasket(basket.id)}
                      className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-md cursor-pointer"
                      title="حفظ"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setEditingBasketId(null)}
                      className="p-1 text-slate-400 hover:bg-slate-100 rounded-md cursor-pointer"
                      title="إلغاء"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleBasketExpand(basket.id)}
                    className="flex items-center gap-2 flex-1 min-w-0 text-right cursor-pointer"
                  >
                    <div className="p-1 rounded-lg bg-white shadow-2xs shrink-0">
                      <ShoppingBasket className={`w-3.5 h-3.5 ${theme.icon}`} />
                    </div>
                    <span className="text-xs font-black truncate text-slate-800">
                      {basket.name}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-white/80 font-bold text-slate-600 shrink-0">
                      {basket.tabIds?.length || 0}
                    </span>
                  </button>
                )}

                {/* Actions */}
                {!isEditing && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingBasketId(basket.id);
                        setEditBasketName(basket.name);
                      }}
                      className="p-1 text-slate-400 hover:text-blue-600 hover:bg-white/80 rounded-lg transition-colors cursor-pointer"
                      title="تعديل اسم السلة"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteBasket(basket.id);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-white/80 rounded-lg transition-colors cursor-pointer"
                      title="حذف هذه السلة"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleBasketExpand(basket.id)}
                      className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                      title={basket.isExpanded ? 'طي السلة' : 'فتح السلة'}
                    >
                      {basket.isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronLeft className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Hover message while dragging */}
              {isHovered && (
                <div className="px-3 py-1 text-[11px] font-black text-indigo-700 bg-indigo-200/60 rounded-xl mx-2 mb-2 text-center animate-pulse">
                  أفلت الصفحة هنا للإضافة إلى سلة "{basket.name}" 📥
                </div>
              )}

              {/* Dropdown list of pages */}
              {basket.isExpanded && !isHovered && (
                <div className="px-2 pb-2 pt-1 border-t border-slate-200/50 space-y-1">
                  {basket.tabIds && basket.tabIds.length > 0 ? (
                    basket.tabIds.map((tabId) => {
                      const tabObj = defaultVisibleTabs.find((t) => t.id === tabId);
                      if (!tabObj) return null;
                      const Icon = tabObj.icon;
                      const isActive = activeTab === tabId;
                      const isDraggingThis = draggedTabId === tabId;

                      return (
                        <div
                          key={tabId}
                          draggable
                          onDragStart={(e) => handleBasketItemDragStart(e, tabId, basket.id)}
                          onDragEnd={handleTabDragEnd}
                          onClick={() => {
                            if (isDraggingTab) return;
                            handleSelectTab(tabId);
                          }}
                          className={`group/item flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-grab active:cursor-grabbing select-none ${
                            isDraggingThis
                              ? 'opacity-40 border-2 border-dashed border-indigo-500 scale-[0.98]'
                              : isActive
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'bg-white hover:bg-white/95 text-slate-700 shadow-2xs border border-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
                            <GripVertical className="w-3 h-3 text-slate-300 opacity-0 group-hover/item:opacity-100 transition-opacity shrink-0" />
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                            <span className="truncate text-[11px]">{tabObj.label}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {tabObj.badge && (
                              <span
                                className={`text-[8px] px-1 rounded-full font-mono font-bold pointer-events-none ${
                                  isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {tabObj.badge}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => handleRestoreTabToMain(basket.id, tabId, e)}
                              className={`p-1 rounded-md transition-opacity cursor-pointer ${
                                isActive ? 'hover:bg-white/30 text-white' : 'hover:bg-blue-50 text-slate-400 hover:text-blue-600'
                              }`}
                              title="إعادة إلى القائمة الرئيسية"
                            >
                              <Undo2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleRemoveTabFromBasket(basket.id, tabId, e)}
                              className={`p-1 rounded-md transition-opacity cursor-pointer ${
                                isActive ? 'hover:bg-white/30 text-white' : 'hover:bg-rose-50 text-slate-400 hover:text-rose-600'
                              }`}
                              title="حذف من السلة"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-2.5 text-center text-[10px] text-slate-500 bg-white/70 rounded-xl border border-dashed border-slate-200">
                      السلة فارغة حالياً.
                      <div className="text-indigo-600 font-bold mt-0.5">اسحب أي صفحة بالماوس وأفلتها هنا 📥</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {/* =================================================================== */}
      {/* A. MOBILE HEADER (Top Bar only on phones < md)                     */}
      {/* =================================================================== */}
      <div className="md:hidden bg-white border-b border-slate-200 sticky top-0 z-40 px-4 h-15 flex items-center justify-between shadow-xs">
        {/* Right side: Hamburger button + Title (in RTL, first child is Right) */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
            title="القائمة الجانبية"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <div className="font-black text-sm text-slate-900 leading-tight">متابعة المناديب</div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <span className={`w-1.5 h-1.5 rounded-full ${socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                <span>{socketConnected ? 'متصل' : 'غير متصل'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Left side: Theme toggle, Notifications bell & Logout button */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleTheme}
            className="p-2 text-slate-600 dark:text-slate-300 hover:text-amber-500 rounded-xl transition-all cursor-pointer"
            title={isDarkMode ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
          >
            {isDarkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-slate-700" />}
          </button>

          {user?.role === 'admin' ? (
            <button
              type="button"
              onClick={() => setIsNotificationsOpen(true)}
              className="relative p-2 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all cursor-pointer"
              title="مركز الإشعارات والتنبيهات الموحد"
            >
              <Bell className="w-5 h-5 text-slate-700" />
              {notificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white rounded-full text-[10px] font-black flex items-center justify-center animate-pulse shadow-xs">
                  {notificationsCount}
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsEmpNotificationsOpen(true)}
              className="relative p-2 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
              title="إشعارات الخصومات والجزاءات"
            >
              <Bell className="w-5 h-5 text-slate-700" />
              {empNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white rounded-full text-[10px] font-black flex items-center justify-center animate-pulse shadow-xs">
                  {empNotificationsCount}
                </span>
              )}
            </button>
          )}
          <button
            onClick={logout}
            className="p-2 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
            title="تسجيل الخروج"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Floating Alert on Mobile */}
      {latestAlert && (
        <div className="md:hidden bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-3 py-2 text-xs font-bold text-center flex items-center justify-center gap-2 shadow-md animate-bounce sticky top-15 z-30">
          <Bell className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{latestAlert}</span>
        </div>
      )}

      {/* =================================================================== */}
      {/* B. MOBILE DRAWER OVERLAY & SIDEBAR (< md)                          */}
      {/* =================================================================== */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex justify-end">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileOpen(false)}
          ></div>

          {/* Drawer content sliding from the RIGHT (RTL) */}
          <aside className="relative w-72 bg-white h-full shadow-2xl flex flex-col justify-between p-4 z-50 overflow-y-auto animate-slide-in-right">
            {/* Header inside drawer */}
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 text-sm">نظام متابعة المناديب</h3>
                    <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full font-bold">
                      {user?.role === 'admin' ? 'لوحة الإدارة' : 'واجهة المندوب'}
                    </span>
                  </div>
                </div>

                <button 
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Navigation Header with Reorder & Basket buttons */}
              <div className="flex items-center justify-between px-1 mt-3 mb-1.5 text-[11px] text-slate-500 font-bold">
                <div className="flex items-center gap-1 text-slate-400">
                  <span>القوائم</span>
                  <span className="text-[10px] text-slate-400 font-normal">(اسحب بالماوس)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsNewBasketModalOpen(true)}
                    className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/60 px-2 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                    title="إنشاء سلة مخصصة لجمع الصفحات"
                  >
                    <ShoppingBasket className="w-3 h-3 text-indigo-600" />
                    <span>سلة جديدة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsReorderModalOpen(true)}
                    className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                    title="تخصيص وترتيب صفحات القائمة الجانبية"
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    <span>الترتيب</span>
                  </button>
                </div>
              </div>

              {orderSavedToast && (
                <div className="mb-2 p-2 bg-emerald-600 text-white rounded-xl text-[11px] font-bold shadow-xs flex items-center gap-1.5 animate-fade-in">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>تم حفظ ترتيب الصفحات بنجاح ✓</span>
                </div>
              )}

              {/* Baskets Dropdown Section in Mobile */}
              {renderBasketsSection()}

              {/* Navigation Links */}
              <nav 
                onDragOver={handleMainNavDragOver}
                onDragLeave={handleMainNavDragLeave}
                onDrop={(e) => handleMainNavDrop(e)}
                className="space-y-1.5 mt-2"
              >
                {/* Visual drop indicator when dragging out of a basket */}
                {draggedSourceBasketId && (
                  <div className={`p-2.5 mb-1.5 rounded-2xl border-2 border-dashed transition-all text-center text-xs font-bold ${
                    isOverMainNav
                      ? 'border-blue-500 bg-blue-100 text-blue-800 scale-[1.02] shadow-sm'
                      : 'border-blue-300 bg-blue-50/70 text-blue-700 animate-pulse'
                  }`}>
                    📥 أفلت الصفحة هنا لإعادتها إلى القائمة الرئيسية
                  </div>
                )}

                {mainVisibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const isDraggingThis = draggedTabId === tab.id;

                  return (
                    <button
                      key={tab.id}
                      draggable
                      onDragStart={(e) => handleTabDragStart(e, tab.id)}
                      onDragOver={(e) => {
                        if (draggedSourceBasketId) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                        } else {
                          handleTabDragOver(e, tab.id);
                        }
                      }}
                      onDrop={(e) => handleTabDrop(e, tab.id)}
                      onDragEnd={handleTabDragEnd}
                      onClick={(e) => {
                        if (isDraggingTab) {
                          e.preventDefault();
                          return;
                        }
                        handleSelectTab(tab.id);
                      }}
                      className={`w-full group flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all duration-150 cursor-grab active:cursor-grabbing select-none ${
                        isDraggingThis
                          ? 'opacity-40 border-2 border-dashed border-blue-400 bg-blue-50 scale-[0.98]'
                          : isActive
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
                          : tab.highlight
                          ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pointer-events-none">
                        <GripVertical className="w-3.5 h-3.5 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                        <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                        <span className="truncate">{tab.label}</span>
                      </div>
                      {tab.badge && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-mono shrink-0 pointer-events-none ${
                          isActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}

                {mainVisibleTabs.length === 0 && (
                  <div className="p-4 text-center text-xs text-slate-400 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                    تم نقل كافة الصفحات إلى السلات. يمكنك سحب أي صفحة أو الضغط على (↩) لإعادتها إلى هنا.
                  </div>
                )}
              </nav>
            </div>

            {/* User Profile & Logout at Bottom of Drawer */}
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-xs shrink-0">
                  {user?.name?.[0] || 'U'}
                </div>
                <div className="min-w-0 text-right">
                  <div className="font-bold text-xs text-slate-900 truncate">{user?.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">@{user?.username}</div>
                </div>
              </div>

              <button
                onClick={logout}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                title="تسجيل الخروج"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* C. DESKTOP RIGHT SIDEBAR (Permanent on >= md screens)               */}
      {/* =================================================================== */}
      <aside className="hidden md:flex w-64 lg:w-72 bg-white border-l border-slate-200 h-screen sticky top-0 flex-col justify-between p-4 shadow-xs z-40 shrink-0 select-none">
        <div>
          {/* Brand Header */}
          <div className="p-2 mb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/25 shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-black text-sm text-slate-900 leading-tight truncate">نظام متابعة المناديب</div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <span className={`w-2 h-2 rounded-full ${socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                      <span className="text-[10px]">{socketConnected ? 'متصل' : 'غير متصل'}</span>
                    </span>
                    <span>•</span>
                    <span className="font-bold text-[9px] text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded-full">
                      {user?.role === 'admin' ? 'الإدارة' : 'المندوب'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Theme Toggle Button */}
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  className="p-2 text-slate-600 dark:text-slate-300 hover:text-amber-500 dark:hover:text-amber-400 bg-slate-50 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200/80 dark:border-slate-700 rounded-xl transition-all cursor-pointer shadow-2xs"
                  title={isDarkMode ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
                >
                  {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
                </button>

                {/* Central Notifications Bell (Admin or Employee Deductions) */}
                {user?.role === 'admin' ? (
                  <button
                    type="button"
                    onClick={() => setIsNotificationsOpen(true)}
                    className="relative p-2 text-slate-600 hover:text-indigo-600 bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 rounded-xl transition-all cursor-pointer shadow-2xs"
                    title="مركز الإشعارات والتنبيهات الموحد"
                  >
                    <Bell className="w-4 h-4 text-slate-700" />
                    {notificationsCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white rounded-full text-[9px] font-black flex items-center justify-center animate-pulse shadow-md">
                        {notificationsCount}
                      </span>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEmpNotificationsOpen(true)}
                    className="relative p-2 text-slate-600 hover:text-rose-600 bg-slate-50 hover:bg-rose-50 border border-slate-200/80 rounded-xl transition-all cursor-pointer shadow-2xs"
                    title="إشعارات الخصومات والجزاءات"
                  >
                    <Bell className="w-4 h-4 text-slate-700" />
                    {empNotificationsCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white rounded-full text-[9px] font-black flex items-center justify-center animate-pulse shadow-md">
                        {empNotificationsCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Floating Alert inside desktop sidebar */}
          {latestAlert && (
            <div className="mb-3 p-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-2xl text-xs font-bold shadow-md flex items-center gap-2 animate-bounce">
              <Bell className="w-4 h-4 shrink-0" />
              <span className="text-[11px] leading-tight">{latestAlert}</span>
            </div>
          )}

          {/* Header of Nav with Reorder & Basket Action & Hint */}
          <div className="flex items-center justify-between px-2 mb-2 text-[11px] text-slate-500 font-bold">
            <div className="flex items-center gap-1 text-slate-400">
              <span>القوائم</span>
              <span className="text-[10px] text-slate-400 font-normal">(اسحب بالماوس)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsNewBasketModalOpen(true)}
                className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/60 px-2.5 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                title="إنشاء سلة مخصصة لجمع الصفحات وسحبها"
              >
                <ShoppingBasket className="w-3 h-3 text-indigo-600" />
                <span>سلة مخصصة</span>
              </button>
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(true)}
                className="flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50/80 hover:bg-blue-100 border border-blue-200/60 px-2 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                title="تخصيص وترتيب صفحات القائمة الجانبية في نافذة مستقلة"
              >
                <ArrowUpDown className="w-3 h-3 text-blue-600" />
                <span>الترتيب</span>
              </button>
            </div>
          </div>

          {orderSavedToast && (
            <div className="mb-2 p-2.5 bg-emerald-600 text-white rounded-2xl text-[11px] font-bold shadow-xs flex items-center gap-2 animate-fade-in">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>تم حفظ ترتيب صفحات القائمة بنجاح ✓</span>
            </div>
          )}

          {/* Baskets Dropdown Section in Desktop */}
          {renderBasketsSection()}

          {/* Navigation Menu with Live Mouse Drag & Shift (يرحل لايف أثناء السحب) */}
          <nav 
            onDragOver={handleMainNavDragOver}
            onDragLeave={handleMainNavDragLeave}
            onDrop={(e) => handleMainNavDrop(e)}
            className="space-y-1.5 overflow-y-auto max-h-[calc(100vh-270px)] scrollbar-none pr-0.5"
          >
            {/* Visual drop indicator when dragging out of a basket */}
            {draggedSourceBasketId && (
              <div className={`p-2.5 mb-1.5 rounded-2xl border-2 border-dashed transition-all text-center text-xs font-bold ${
                isOverMainNav
                  ? 'border-blue-500 bg-blue-100 text-blue-800 scale-[1.02] shadow-sm'
                  : 'border-blue-300 bg-blue-50/70 text-blue-700 animate-pulse'
              }`}>
                📥 أفلت الصفحة هنا لإعادتها إلى القائمة الرئيسية
              </div>
            )}

            {mainVisibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const isDraggingThis = draggedTabId === tab.id;

              return (
                <button
                  key={tab.id}
                  draggable
                  onDragStart={(e) => handleTabDragStart(e, tab.id)}
                  onDragOver={(e) => {
                    if (draggedSourceBasketId) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    } else {
                      handleTabDragOver(e, tab.id);
                    }
                  }}
                  onDrop={(e) => handleTabDrop(e, tab.id)}
                  onDragEnd={handleTabDragEnd}
                  onClick={(e) => {
                    if (isDraggingTab) {
                      e.preventDefault();
                      return;
                    }
                    handleSelectTab(tab.id);
                  }}
                  className={`w-full group flex items-center justify-between px-3 py-2.5 rounded-2xl text-xs font-bold transition-all duration-150 cursor-grab active:cursor-grabbing select-none ${
                    isDraggingThis
                      ? 'opacity-40 border-2 border-dashed border-blue-500 bg-blue-50 scale-[0.98] shadow-inner'
                      : isActive
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
                      : tab.highlight
                      ? 'bg-blue-50/80 text-blue-700 hover:bg-blue-100'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                    <span className="truncate">{tab.label}</span>
                  </div>
                  {tab.badge && (
                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-mono shrink-0 font-bold pointer-events-none ${
                      isActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {mainVisibleTabs.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-400 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                تم نقل كافة الصفحات إلى السلات. يمكنك سحب أي صفحة أو الضغط على (↩) لإعادتها إلى هنا.
              </div>
            )}
          </nav>
        </div>

        {/* User Card & Logout Button at the bottom */}
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between bg-slate-50/80 p-2.5 rounded-2xl border border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 font-black flex items-center justify-center text-xs shrink-0 shadow-xs">
              {user?.name?.[0] || 'م'}
            </div>
            <div className="min-w-0 text-right">
              <div className="font-black text-xs text-slate-900 truncate">{user?.name}</div>
              <div className="text-[10px] text-slate-400 font-mono truncate">@{user?.username}</div>
            </div>
          </div>

          <button
            onClick={logout}
            title="تسجيل الخروج"
            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* =================================================================== */}
      {/* D. SIDEBAR REORDER MODAL                                            */}
      {/* =================================================================== */}
      <SidebarReorderModal
        isOpen={isReorderModalOpen}
        onClose={() => setIsReorderModalOpen(false)}
        tabs={currentTabs}
        defaultTabs={defaultVisibleTabs}
        onSave={handleSaveCustomOrder}
        onReset={handleResetCustomOrder}
      />

      {/* Central Admin Notifications Modal */}
      {user?.role === 'admin' && (
        <AdminNotificationsModal
          isOpen={isNotificationsOpen}
          onClose={() => {
            setIsNotificationsOpen(false);
            fetchNotificationCount();
          }}
          setActiveTab={(tabId) => {
            handleSelectTab(tabId);
            setIsNotificationsOpen(false);
          }}
        />
      )}

      {/* Employee Deduction Notifications Modal */}
      {user && user?.role !== 'admin' && (
        <EmployeeNotificationsModal
          isOpen={isEmpNotificationsOpen}
          onClose={() => {
            setIsEmpNotificationsOpen(false);
            fetchEmpNotificationCount();
          }}
          onGoToAccount={() => {
            handleSelectTab('my-payroll');
            setIsEmpNotificationsOpen(false);
          }}
        />
      )}

      {/* New Custom Basket Modal */}
      {isNewBasketModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4 animate-scale-up text-right" dir="rtl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <ShoppingBasket className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-sm">إنشاء سلة مخصصة جديدة</h3>
                  <p className="text-[11px] text-slate-400">اجمع صفحاتك المفضلة واسحبها بالماوس</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewBasketModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateBasket} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم السلة:
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="مثلاً: سلة الكاشير، الإدارة اليومية، المفضلة..."
                  value={newBasketName}
                  onChange={(e) => setNewBasketName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-hidden focus:border-indigo-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  لون السلة والتمييز:
                </label>
                <div className="flex items-center gap-2 justify-center">
                  {[
                    { id: 'blue', color: 'bg-blue-500', name: 'أزرق' },
                    { id: 'purple', color: 'bg-purple-500', name: 'بنفسجي' },
                    { id: 'emerald', color: 'bg-emerald-500', name: 'زمردي' },
                    { id: 'amber', color: 'bg-amber-500', name: 'كهرماني' },
                    { id: 'rose', color: 'bg-rose-500', name: 'وردي' }
                  ].map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNewBasketColor(c.id)}
                      className={`w-7 h-7 rounded-full ${c.color} cursor-pointer transition-transform ${
                        newBasketColor === c.id ? 'ring-3 ring-offset-2 ring-slate-900 scale-110' : 'opacity-70 hover:opacity-100'
                      }`}
                      title={c.name}
                    />
                  ))}
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/60 text-[11px] text-amber-800 flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>بعد إنشاء السلة، يمكنك سحب أي زر صفحة من القائمة بالماوس وإفلاته داخل السلة لإضافته فوراً!</span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewBasketModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={!newBasketName.trim()}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 shadow-md shadow-indigo-500/25"
                >
                  إنشاء السلة ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
