import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Coins, Wallet, Landmark, ArrowUpRight, ArrowDownLeft, ArrowRightLeft, 
  ArrowDownRight, RefreshCw, Plus, Minus, Search, Calendar, Filter, 
  CheckCircle2, AlertCircle, AlertTriangle, Clock, Printer, X, Check, 
  Eye, DollarSign, Send, ShieldCheck, Sparkles, Building2, User, FileText
} from 'lucide-react';
import { api, socket } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Modal from './Modal';

export default function CashDrawerAndSafeSection() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  // 1. Core State
  const [hubData, setHubData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successToast, setSuccessToast] = useState(null);

  // 2. Journal Transactions & Filters State
  const [journalRecords, setJournalRecords] = useState([]);
  const [journalTotals, setJournalTotals] = useState({ total_inflow: 0, total_outflow: 0, net_balance: 0, count: 0 });
  const [journalLoading, setJournalLoading] = useState(false);

  const [datePreset, setDatePreset] = useState('today'); // 'today' | 'yesterday' | '7days' | 'this_month' | 'all' | 'custom'
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [filterType, setFilterType] = useState('all'); // 'all' | 'inflow' | 'outflow'
  const [filterMethod, setFilterMethod] = useState('all'); // 'all' | 'cash' | 'instapay' | 'vodafone_cash' | 'bank'
  const [filterCategory, setFilterCategory] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  // 3. Transfers History State
  const [transfers, setTransfers] = useState([]);
  const [transfersLoading, setTransfersLoading] = useState(false);

  // 4. Modals State
  // Transfer Modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState({
    direction: 'drawer_to_safe', // 'drawer_to_safe' | 'safe_to_drawer'
    amount: '',
    payment_method: 'cash',
    notes: ''
  });
  const [transferSubmitting, setTransferSubmitting] = useState(false);

  // Manager Decision Modal on Pending Transfers
  const [showDecisionModal, setShowDecisionModal] = useState(false);
  const [selectedTransferForDecision, setSelectedTransferForDecision] = useState(null);
  const [decisionAction, setDecisionAction] = useState('approve'); // 'approve' | 'modify' | 'reject'
  const [decisionNotes, setDecisionNotes] = useState('');
  const [decisionModifiedAmount, setDecisionModifiedAmount] = useState('');
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);

  // Manual Drawer Entry Modal (Admin)
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    transaction_type: 'inflow', // 'inflow' | 'outflow'
    amount: '',
    payment_method: 'cash',
    notes: ''
  });
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Adjust Safe Balance Modal (Admin)
  const [showAdjustSafeModal, setShowAdjustSafeModal] = useState(false);
  const [adjustSafeForm, setAdjustSafeForm] = useState({
    new_balance: '',
    notes: ''
  });
  const [adjustSafeSubmitting, setAdjustSafeSubmitting] = useState(false);

  const printAreaRef = useRef(null);

  const triggerToast = (msg) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 4000);
  };

  // -------------------------------------------------------------
  // Data Loaders
  // -------------------------------------------------------------
  const loadDrawerHub = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getDrawerHubOverview();
      if (res.success) {
        setHubData(res);
      } else {
        setError(res.message || 'فشل في استرجاع بيانات الدرج والخزنة');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالسيرفر');
    } finally {
      setLoading(false);
    }
  };

  const loadJournalTransactions = async () => {
    try {
      setJournalLoading(true);
      const params = new URLSearchParams();
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);
      if (filterType !== 'all') params.append('type', filterType);
      if (filterMethod !== 'all') params.append('method', filterMethod);
      if (filterCategory !== 'all') params.append('category', filterCategory);
      if (searchTerm.trim()) params.append('search', searchTerm.trim());

      const res = await api.getDrawerTransactions(`?${params.toString()}`);
      if (res.success) {
        setJournalRecords(res.transactions || []);
        setJournalTotals(res.totals || { total_inflow: 0, total_outflow: 0, net_balance: 0, count: 0 });
      }
    } catch (err) {
      console.error('Error loading journal:', err);
    } finally {
      setJournalLoading(false);
    }
  };

  const loadTransfers = async () => {
    try {
      setTransfersLoading(true);
      const res = await api.getSafeTransfers();
      if (res.success) {
        setTransfers(res.transfers || []);
      }
    } catch (err) {
      console.error('Error loading transfers:', err);
    } finally {
      setTransfersLoading(false);
    }
  };

  useEffect(() => {
    loadDrawerHub();
    loadJournalTransactions();
    loadTransfers();
  }, [startDate, endDate, filterType, filterMethod, filterCategory]);

  // Real-time socket updates
  useEffect(() => {
    if (!socket) return;
    const handleDrawerUpdate = () => {
      loadDrawerHub();
      loadJournalTransactions();
      loadTransfers();
    };
    socket.on('cash-drawer-updated', handleDrawerUpdate);
    socket.on('safe-transfers-updated', handleDrawerUpdate);
    socket.on('new-invoice', handleDrawerUpdate);
    socket.on('manager-action-request', handleDrawerUpdate);
    socket.on('manager-action-request-resolved', handleDrawerUpdate);

    return () => {
      socket.off('cash-drawer-updated', handleDrawerUpdate);
      socket.off('safe-transfers-updated', handleDrawerUpdate);
      socket.off('new-invoice', handleDrawerUpdate);
      socket.off('manager-action-request', handleDrawerUpdate);
      socket.off('manager-action-request-resolved', handleDrawerUpdate);
    };
  }, []);

  // Preset Date Handlers
  const handleDatePreset = (preset) => {
    setDatePreset(preset);
    const today = new Date();
    const format = (d) => d.toISOString().split('T')[0];

    if (preset === 'today') {
      const t = format(today);
      setStartDate(t);
      setEndDate(t);
    } else if (preset === 'yesterday') {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const yStr = format(y);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === '7days') {
      const p = new Date(today);
      p.setDate(p.getDate() - 6);
      setStartDate(format(p));
      setEndDate(format(today));
    } else if (preset === 'this_month') {
      const f = new Date(today.getFullYear(), today.getMonth(), 1);
      setStartDate(format(f));
      setEndDate(format(today));
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  // -------------------------------------------------------------
  // Actions: Submit Transfer
  // -------------------------------------------------------------
  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    const val = parseFloat(transferForm.amount);
    if (isNaN(val) || val <= 0) {
      alert('يرجى إدخال مبلغ تحويل صحيح');
      return;
    }

    try {
      setTransferSubmitting(true);
      const res = await api.createSafeTransfer({
        transfer_direction: transferForm.direction,
        amount: val,
        payment_method: transferForm.payment_method,
        notes: transferForm.notes
      });

      if (res.success) {
        triggerToast(res.message || 'تم إتمام عملية التحويل بنجاح');
        setShowTransferModal(false);
        setTransferForm({ direction: 'drawer_to_safe', amount: '', payment_method: 'cash', notes: '' });
        loadDrawerHub();
        loadJournalTransactions();
        loadTransfers();
      } else {
        alert(res.message || 'فشلت عملية التحويل');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء إجراء التحويل');
    } finally {
      setTransferSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // Actions: Manager Responds to Pending Transfer
  // -------------------------------------------------------------
  const handleDecisionSubmit = async (e) => {
    e.preventDefault();
    if (!selectedTransferForDecision) return;

    try {
      setDecisionSubmitting(true);
      const res = await api.respondSafeTransfer(selectedTransferForDecision.id, {
        action: decisionAction,
        admin_notes: decisionNotes,
        modified_amount: decisionAction === 'modify' ? parseFloat(decisionModifiedAmount) : null
      });

      if (res.success) {
        triggerToast(res.message || 'تم تسجيل قرار التحويل بنجاح');
        setShowDecisionModal(false);
        setSelectedTransferForDecision(null);
        setDecisionNotes('');
        setDecisionModifiedAmount('');
        loadDrawerHub();
        loadJournalTransactions();
        loadTransfers();
      } else {
        alert(res.message || 'فشل تسجيل القرار');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء اتخاذ القرار');
    } finally {
      setDecisionSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // Actions: Manual Drawer Entry (Admin)
  // -------------------------------------------------------------
  const handleManualSubmit = async (e) => {
    e.preventDefault();
    const val = parseFloat(manualForm.amount);
    if (isNaN(val) || val <= 0) {
      alert('يرجى إدخال مبلغ صحيح');
      return;
    }

    try {
      setManualSubmitting(true);
      const res = await api.addDrawerManualEntry({
        transaction_type: manualForm.transaction_type,
        amount: val,
        payment_method: manualForm.payment_method,
        notes: manualForm.notes
      });

      if (res.success) {
        triggerToast(res.message || 'تم تسجيل الحركة بنجاح');
        setShowManualModal(false);
        setManualForm({ transaction_type: 'inflow', amount: '', payment_method: 'cash', notes: '' });
        loadDrawerHub();
        loadJournalTransactions();
      } else {
        alert(res.message || 'فشلت العملية');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء تسجيل الحركة بالدرج');
    } finally {
      setManualSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // Actions: Adjust Main Safe (Admin)
  // -------------------------------------------------------------
  const handleAdjustSafeSubmit = async (e) => {
    e.preventDefault();
    const val = parseFloat(adjustSafeForm.new_balance);
    if (isNaN(val) || val < 0) {
      alert('يرجى إدخال رصيد صحيح');
      return;
    }

    try {
      setAdjustSafeSubmitting(true);
      const res = await api.adjustSafeBalance({
        new_balance: val,
        notes: adjustSafeForm.notes
      });

      if (res.success) {
        triggerToast(res.message || 'تم ضبط رصيد الخزنة بنجاح');
        setShowAdjustSafeModal(false);
        setAdjustSafeForm({ new_balance: '', notes: '' });
        loadDrawerHub();
      } else {
        alert(res.message || 'فشل ضبط الرصيد');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء ضبط رصيد الخزنة');
    } finally {
      setAdjustSafeSubmitting(false);
    }
  };

  // Print Daily Journal
  const handlePrintJournal = () => {
    window.print();
  };

  const drawer = hubData?.drawer || {};
  const safe = hubData?.safe || {};
  const pendingTransfers = hubData?.pending_transfers || [];

  const getMethodBadge = (m) => {
    switch (m) {
      case 'instapay':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">إنستاباي</span>;
      case 'vodafone_cash':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800">فودافون كاش</span>;
      case 'bank':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800">بنك / فيزا</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">نقدي كاش</span>;
    }
  };

  const getCategoryLabel = (cat) => {
    switch (cat) {
      case 'sale': return 'مبيعات كاشير';
      case 'trip_settlement': return 'تسوية عهدة مندوب';
      case 'customer_payment': return 'سداد حساب عميل';
      case 'safe_to_drawer': return 'تغذية من الخزنة';
      case 'direct_deposit': return 'إيداع نقدي مباشر';
      case 'expense': return 'مصروف تشغيلي';
      case 'return': return 'مرتجع مبيعات';
      case 'supplier_payment': return 'سداد دفعة مورد';
      case 'drawer_to_safe': return 'توريد إلى الخزنة';
      case 'direct_withdrawal': return 'سحب نقدي مباشر';
      default: return cat || 'حركة نقدية';
    }
  };

  return (
    <div className="space-y-6 animate-fade-in" dir="rtl">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-fade-in font-bold text-sm">
          <CheckCircle2 className="w-5 h-5 text-white" />
          <span>{successToast}</span>
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. TOP CARDS: CASH DRAWER & MAIN SAFE HERO CARDS                    */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Card 1: Cash Drawer (الدرج) - 7 cols */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 left-0 w-64 h-64 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none"></div>

          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black shadow-xs">
                  <Coins className="w-6 h-6" />
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold mb-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>صندوق النقدية اليومي المباشر</span>
                  </div>
                  <h2 className="text-xl font-black text-slate-900 dark:text-white">الدرج (Cash Drawer)</h2>
                </div>
              </div>

              <div className="text-left">
                <div className="text-xs text-slate-400 font-bold mb-0.5">إجمالي رصيد الدرج الفعلي</div>
                <div className="text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono dir-ltr">
                  {(drawer.current_balance || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ج.م</span>
                </div>
              </div>
            </div>

            {/* Methods Breakdown Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-4">
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[11px] text-slate-400 font-bold block mb-1">كاش نقدي</span>
                <span className="text-sm font-black text-slate-800 dark:text-slate-100 font-mono">
                  {(drawer.cash_balance || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">ج.م</span>
                </span>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[11px] text-indigo-500 font-bold block mb-1">إنستاباي</span>
                <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 font-mono">
                  {(drawer.instapay_balance || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">ج.م</span>
                </span>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[11px] text-rose-500 font-bold block mb-1">فودافون كاش</span>
                <span className="text-sm font-black text-rose-600 dark:text-rose-400 font-mono">
                  {(drawer.vodafone_cash_balance || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">ج.م</span>
                </span>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[11px] text-blue-500 font-bold block mb-1">بنكي / فيزا</span>
                <span className="text-sm font-black text-blue-600 dark:text-blue-400 font-mono">
                  {(drawer.bank_balance || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">ج.م</span>
                </span>
              </div>
            </div>

            {/* Today's Movement Strip */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between text-xs gap-3">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>داخل اليوم: {(drawer.today_inflow || 0).toLocaleString()} ج.م</span>
                </div>
                <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-bold">
                  <ArrowUpRight className="w-4 h-4" />
                  <span>خارج اليوم: {(drawer.today_outflow || 0).toLocaleString()} ج.م</span>
                </div>
              </div>

              <div className="font-bold text-slate-700 dark:text-slate-300">
                صافي اليوم: <span className={`${(drawer.today_net || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'} font-black font-mono`}>
                  {(drawer.today_net || 0).toLocaleString()} ج.م
                </span>
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 mt-4 flex justify-end">
              <button
                onClick={() => setShowManualModal(true)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إجراء تسوية أو إيداع/سحب يدوي بالدرج</span>
              </button>
            </div>
          )}
        </div>

        {/* Card 2: Main Safe (الخزنة الرئيسية) - 5 cols */}
        <div className="lg:col-span-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950 text-white rounded-3xl p-6 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div>
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-md text-amber-400 flex items-center justify-center font-black">
                  <Landmark className="w-6 h-6" />
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold mb-0.5 border border-amber-500/30">
                    <ShieldCheck className="w-3 h-3" />
                    <span>الخزينة المركزية للمقر</span>
                  </div>
                  <h2 className="text-xl font-black text-white">الخزنة الرئيسية</h2>
                </div>
              </div>

              {isAdmin && (
                <button
                  onClick={() => {
                    setAdjustSafeForm({ new_balance: (safe.balance || 0).toString(), notes: '' });
                    setShowAdjustSafeModal(true);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-300 transition cursor-pointer"
                  title="ضبط رصيد الخزنة للمدير"
                >
                  تسوية الرصيد
                </button>
              )}
            </div>

            <div className="py-5 text-center">
              <span className="text-xs text-indigo-200 font-bold block mb-1">الرصيد الفعلي المتوفر بالخزنة الرئيسية</span>
              <div className="text-4xl font-black text-amber-400 font-mono dir-ltr">
                {(safe.current_balance || 0).toLocaleString()} <span className="text-sm font-normal text-slate-300">ج.م</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/10 text-xs">
              <div className="bg-white/5 p-3 rounded-2xl text-center">
                <span className="text-slate-400 block text-[10px] mb-1">توريدات من الدرج للخزنة</span>
                <span className="font-bold text-emerald-400 font-mono">
                  {(safe.total_transfers_in || 0).toLocaleString()} ج.م
                </span>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl text-center">
                <span className="text-slate-400 block text-[10px] mb-1">منصرفات عهدة من الخزنة</span>
                <span className="font-bold text-amber-300 font-mono">
                  {(safe.total_transfers_out || 0).toLocaleString()} ج.م
                </span>
              </div>
            </div>
          </div>

          {/* Transfer Button */}
          <div className="pt-4 mt-4">
            <button
              onClick={() => {
                setTransferForm({
                  direction: 'drawer_to_safe',
                  amount: '',
                  payment_method: 'cash',
                  notes: ''
                });
                setShowTransferModal(true);
              }}
              className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-2xl text-xs shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>تحويل أموال بين الدرج والخزنة الرئيسية</span>
            </button>
          </div>
        </div>

      </div>

      {/* =================================================================== */}
      {/* 2. PENDING TRANSFERS ALERT & MANAGER DECISION CARDS                 */}
      {/* =================================================================== */}
      {pendingTransfers.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
              <div className="w-8 h-8 rounded-xl bg-amber-200 dark:bg-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-300">
                <Clock className="w-4 h-4 animate-spin" />
              </div>
              <div>
                <h3 className="text-sm font-black">
                  طلبات تحويل أموال معلقة تنتظر موافقة المدير العام ({pendingTransfers.length})
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  لا يتم تنفيذ التحويل وخصم أو إضافة المبالغ للأرصدة إلا بعد قرار المدير
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pendingTransfers.map(trf => (
              <div key={trf.id} className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-amber-200 dark:border-amber-800 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 font-mono">{trf.transfer_number}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                    قيد الانتظار
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {trf.transfer_direction === 'drawer_to_safe' ? 'توريد من الدرج إلى الخزنة' : 'صرف عهدة من الخزنة إلى الدرج'}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      بواسطة: {trf.requested_by_name} • {getMethodBadge(trf.payment_method)}
                    </div>
                  </div>
                  <div className="text-lg font-black text-indigo-600 dark:text-indigo-400 font-mono">
                    {trf.amount.toLocaleString()} ج.م
                  </div>
                </div>

                {trf.notes && (
                  <p className="text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-xl border border-slate-100 dark:border-slate-800">
                    {trf.notes}
                  </p>
                )}

                {/* Manager Decision Buttons */}
                {isAdmin ? (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                    <button
                      onClick={() => {
                        setSelectedTransferForDecision(trf);
                        setDecisionAction('approve');
                        setDecisionNotes('');
                        setShowDecisionModal(true);
                      }}
                      className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>موافقة فورية</span>
                    </button>

                    <button
                      onClick={() => {
                        setSelectedTransferForDecision(trf);
                        setDecisionAction('modify');
                        setDecisionModifiedAmount(trf.amount.toString());
                        setDecisionNotes('');
                        setShowDecisionModal(true);
                      }}
                      className="py-1.5 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      تعديل
                    </button>

                    <button
                      onClick={() => {
                        setSelectedTransferForDecision(trf);
                        setDecisionAction('reject');
                        setDecisionNotes('');
                        setShowDecisionModal(true);
                      }}
                      className="py-1.5 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      رفض
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-amber-700 font-bold text-center">
                    تم إرسال الطلب، بانتظار اعتماد المدير العام...
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. DAILY CASH JOURNAL (دفتر يومية الدرج)                            */}
      {/* =================================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        
        {/* Header & Print */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-indigo-600" />
              <h2 className="font-black text-base text-slate-900 dark:text-white">
                دفتر يومية الدرج (Daily Cash Ledger)
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              كشف تفصيلي لحركات النقدية الداخلة والخارجة وطرق دفعها مع الأرصدة اللحظية
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintJournal}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة دفتر اليومية</span>
            </button>
            <button
              onClick={() => {
                loadDrawerHub();
                loadJournalTransactions();
              }}
              className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl transition cursor-pointer"
              title="تحديث الحركات"
            >
              <RefreshCw className={`w-4 h-4 ${journalLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filters Toolbar */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-850/50 border-b border-slate-100 dark:border-slate-800 space-y-3">
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-500" />
              <span>الفترة:</span>
            </span>
            {[
              { id: 'today', label: 'اليوم' },
              { id: 'yesterday', label: 'أمس' },
              { id: '7days', label: 'آخر 7 أيام' },
              { id: 'this_month', label: 'هذا الشهر' },
              { id: 'all', label: 'الكل' }
            ].map(p => (
              <button
                key={p.id}
                onClick={() => handleDatePreset(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  datePreset === p.id 
                    ? 'bg-indigo-600 text-white shadow-xs' 
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}

            <div className="flex items-center gap-2 mr-auto">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setDatePreset('custom');
                  setStartDate(e.target.value);
                }}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
              />
              <span className="text-xs text-slate-400">إلى</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setDatePreset('custom');
                  setEndDate(e.target.value);
                }}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
              />
            </div>
          </div>

          {/* Type & Method Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
            {/* Filter: Inflow / Outflow */}
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <option value="all">كل الحركات (داخل وخارج)</option>
              <option value="inflow">الأموال الداخلة (مقبوضات ومبيعات)</option>
              <option value="outflow">الأموال الخارجة (مدفوعات ومصروفات)</option>
            </select>

            {/* Filter: Payment Method */}
            <select
              value={filterMethod}
              onChange={(e) => setFilterMethod(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <option value="all">جميع طرق الدفع</option>
              <option value="cash">نقدي (Cash)</option>
              <option value="instapay">إنستاباي (Instapay)</option>
              <option value="vodafone_cash">فودافون كاش</option>
              <option value="bank">شبكة / بطاقة بنكية</option>
            </select>

            {/* Filter: Category */}
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <option value="all">جميع التصنيفات</option>
              <option value="sale">مبيعات كاشير</option>
              <option value="expense">مصروفات</option>
              <option value="return">مرتجع مبيعات</option>
              <option value="customer_payment">تحصيل عملاء</option>
              <option value="drawer_to_safe">تحويل للخزنة</option>
              <option value="safe_to_drawer">تغذية من الخزنة</option>
              <option value="direct_deposit">إيداع مباشر</option>
              <option value="direct_withdrawal">سحب مباشر</option>
            </select>

            {/* Search */}
            <div className="relative">
              <input
                type="text"
                placeholder="بحث برقم الحركة أو البيان..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-3 pr-8 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
            </div>
          </div>
        </div>

        {/* Transactions Table */}
        <div className="overflow-x-auto" ref={printAreaRef}>
          {journalRecords.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Coins className="w-12 h-12 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-bold">لا توجد حركات نقدية مطابقة للبحث أو الفترة المحددة</p>
            </div>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 font-bold">
                  <th className="py-3 px-4">رقم الحركة</th>
                  <th className="py-3 px-4">التاريخ والوقت</th>
                  <th className="py-3 px-4">نوع الحركة</th>
                  <th className="py-3 px-4">التصنيف والبيان</th>
                  <th className="py-3 px-4">طريقة الدفع</th>
                  <th className="py-3 px-4">المبلغ</th>
                  <th className="py-3 px-4">الموظف المسئول</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {journalRecords.map((tx) => {
                  const isInflow = tx.transaction_type === 'inflow';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-slate-500">
                        {tx.transaction_number || `#${tx.id}`}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap dir-ltr text-right">
                        {tx.created_at ? tx.created_at.replace('T', ' ').substring(0, 16) : ''}
                      </td>
                      <td className="py-3 px-4">
                        {isInflow ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                            <ArrowDownLeft className="w-3 h-3 text-emerald-600" />
                            <span>داخل (مقبوضات)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                            <ArrowUpRight className="w-3 h-3 text-rose-600" />
                            <span>خارج (مدفوعات)</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {getCategoryLabel(tx.category)}
                        </div>
                        {tx.notes && (
                          <div className="text-[11px] text-slate-400 truncate max-w-xs mt-0.5">
                            {tx.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {getMethodBadge(tx.payment_method)}
                      </td>
                      <td className="py-3 px-4 font-mono font-black text-sm whitespace-nowrap">
                        <span className={isInflow ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {isInflow ? '+' : '-'}{Number(tx.amount || 0).toLocaleString()} ج.م
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {tx.user_name || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Totals Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between text-xs gap-4 font-bold">
          <div className="flex items-center gap-6">
            <div className="text-slate-500">
              عدد العمليات: <span className="font-mono text-slate-800 dark:text-white font-black">{journalTotals.count}</span>
            </div>
            <div className="text-emerald-600 dark:text-emerald-400">
              إجمالي الداخل: <span className="font-mono font-black">+{(journalTotals.total_inflow || 0).toLocaleString()} ج.م</span>
            </div>
            <div className="text-rose-600 dark:text-rose-400">
              إجمالي الخارج: <span className="font-mono font-black">-{(journalTotals.total_outflow || 0).toLocaleString()} ج.م</span>
            </div>
          </div>

          <div className="text-sm">
            الصافي للفترة المحددة: <span className={`font-mono font-black ${(journalTotals.net_balance || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {(journalTotals.net_balance || 0).toLocaleString()} ج.م
            </span>
          </div>
        </div>

      </div>

      {/* =================================================================== */}
      {/* 4. TRANSFERS HISTORY TABLE                                          */}
      {/* =================================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-amber-500" />
              <span>سجل التحويلات اليومية بين الدرج والخزنة الرئيسية</span>
            </h3>
            <p className="text-[11px] text-slate-400">كافة طلبات وتوريدات النقدية وتغذية العهد المعتمدة والمرفوضة</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          {transfers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              لم يتم تسجيل أي تحويلات بين الدرج والخزنة بعد
            </div>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 font-bold">
                  <th className="py-3 px-4">رقم التحويل</th>
                  <th className="py-3 px-4">التاريخ</th>
                  <th className="py-3 px-4">الاتجاه</th>
                  <th className="py-3 px-4">المبلغ</th>
                  <th className="py-3 px-4">طالب التحويل</th>
                  <th className="py-3 px-4">الحالة والقرار</th>
                  <th className="py-3 px-4">المعتمد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {transfers.map(trf => (
                  <tr key={trf.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono font-bold text-slate-500">{trf.transfer_number}</td>
                    <td className="py-3 px-4 text-slate-400 dir-ltr text-right">
                      {trf.created_at ? trf.created_at.replace('T', ' ').substring(0, 16) : ''}
                    </td>
                    <td className="py-3 px-4 font-bold">
                      {trf.transfer_direction === 'drawer_to_safe' ? (
                        <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>توريد: من الدرج إلى الخزنة</span>
                        </span>
                      ) : (
                        <span className="text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          <span>صرف: من الخزنة إلى الدرج</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono font-black text-sm">
                      {(trf.approved_amount || trf.amount).toLocaleString()} ج.م
                      {trf.approved_amount && trf.approved_amount !== trf.amount && (
                        <span className="text-[10px] text-slate-400 block line-through">
                          (الأصلي: {trf.amount.toLocaleString()} ج.م)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">{trf.requested_by_name}</td>
                    <td className="py-3 px-4">
                      {trf.status === 'approved' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          معتمد ومنفذ ✓
                        </span>
                      ) : trf.status === 'modified' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
                          عُدّل ووُوفق عليه
                        </span>
                      ) : trf.status === 'rejected' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                          مرفوض ✗
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          قيد الانتظار
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {trf.approved_by_name || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* MODAL 1: TRANSFER MONEY MODAL                                       */}
      {/* =================================================================== */}
      <Modal
        isOpen={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        title="تحويل نقدية بين الدرج والخزنة الرئيسية"
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          
          {/* Direction Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              حدد اتجاه التحويل:
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTransferForm({ ...transferForm, direction: 'drawer_to_safe' })}
                className={`p-3.5 rounded-2xl border text-right transition cursor-pointer flex flex-col justify-between ${
                  transferForm.direction === 'drawer_to_safe'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200 shadow-sm'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black">من الدرج إلى الخزنة</span>
                  <ArrowUpRight className="w-4 h-4 text-amber-600" />
                </div>
                <span className="text-[10px] text-slate-400">توريد إيراد نهاية اليوم للمقر</span>
              </button>

              <button
                type="button"
                onClick={() => setTransferForm({ ...transferForm, direction: 'safe_to_drawer' })}
                className={`p-3.5 rounded-2xl border text-right transition cursor-pointer flex flex-col justify-between ${
                  transferForm.direction === 'safe_to_drawer'
                    ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-500 text-indigo-900 dark:text-indigo-200 shadow-sm'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black">من الخزنة إلى الدرج</span>
                  <ArrowDownLeft className="w-4 h-4 text-indigo-600" />
                </div>
                <span className="text-[10px] text-slate-400">صرف عهدة أو فكة صباحية للدرج</span>
              </button>
            </div>
          </div>

          {/* Balance Context Alert */}
          <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between">
            <span className="text-slate-500">
              {transferForm.direction === 'drawer_to_safe' ? 'رصيد الدرج المتاح حالياً:' : 'رصيد الخزنة المتاح حالياً:'}
            </span>
            <span className="font-mono font-black text-slate-900 dark:text-white">
              {transferForm.direction === 'drawer_to_safe' 
                ? `${(drawer.current_balance || 0).toLocaleString()} ج.م` 
                : `${(safe.current_balance || 0).toLocaleString()} ج.م`}
            </span>
          </div>

          {/* Amount */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              المبلغ المراد تحويله (ج.م) *
            </label>
            <input
              type="number"
              step="any"
              min="1"
              required
              placeholder="أدخل المبلغ..."
              value={transferForm.amount}
              onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-black font-mono text-slate-900 dark:text-white outline-none focus:border-amber-500"
            />
          </div>

          {/* Payment Method */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              طريقة النقل / التحويل
            </label>
            <select
              value={transferForm.payment_method}
              onChange={(e) => setTransferForm({ ...transferForm, payment_method: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value="cash">نقدي كاش</option>
              <option value="instapay">تحويل إنستاباي</option>
              <option value="vodafone_cash">محفظة فودافون كاش</option>
              <option value="bank">تحويل بنكي</option>
            </select>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              بيان وملاحظات التحويل
            </label>
            <textarea
              rows={2}
              placeholder="مثال: توريد إيراد وردية الصباح / عهدة بداية اليوم..."
              value={transferForm.notes}
              onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
              className="w-full px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
            />
          </div>

          {/* Permission notice */}
          {!isAdmin && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>
                تنبيه: سيتم إرسال هذا الطلب للمدير العام للاعتماد، ولن يتأثر رصيد الدرج أو الخزنة إلا بعد موافقة الإدارة.
              </span>
            </div>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowTransferModal(false)}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={transferSubmitting}
              className={`px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer shadow-md ${
                isAdmin 
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950' 
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
              }`}
            >
              {transferSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : isAdmin ? <CheckCircle2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              <span>{isAdmin ? 'تنفيذ التحويل المباشر وتحديث الأرصدة' : 'إرسال طلب التحويل للمدير العام'}</span>
            </button>
          </div>

        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: MANAGER DECISION ON PENDING TRANSFER                       */}
      {/* =================================================================== */}
      <Modal
        isOpen={showDecisionModal}
        onClose={() => setShowDecisionModal(false)}
        title="اتخاذ قرار في طلب تحويل الأموال"
      >
        {selectedTransferForDecision && (
          <form onSubmit={handleDecisionSubmit} className="space-y-4">
            
            {/* Request Summary */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">طالب التحويل:</span>
                <span className="font-bold text-slate-900 dark:text-white">{selectedTransferForDecision.requested_by_name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">الاتجاه:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {selectedTransferForDecision.transfer_direction === 'drawer_to_safe' ? 'توريد من الدرج إلى الخزنة' : 'صرف من الخزنة إلى الدرج'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">المبلغ المطلوب:</span>
                <span className="font-mono font-black text-sm text-indigo-600 dark:text-indigo-400">
                  {selectedTransferForDecision.amount.toLocaleString()} ج.م
                </span>
              </div>
              {selectedTransferForDecision.notes && (
                <div className="pt-1 text-[11px] text-slate-400">
                  البيان: {selectedTransferForDecision.notes}
                </div>
              )}
            </div>

            {/* Decision Path */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                حدد القرار:
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setDecisionAction('approve')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                    decisionAction === 'approve'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>موافقة</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDecisionAction('modify')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                    decisionAction === 'modify'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تعديل وقبول</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDecisionAction('reject')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                    decisionAction === 'reject'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>رفض</span>
                </button>
              </div>
            </div>

            {/* Modified Amount Input (if modify) */}
            {decisionAction === 'modify' && (
              <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 rounded-xl border border-indigo-200 dark:border-indigo-800 space-y-1.5">
                <label className="block text-xs font-bold text-indigo-900 dark:text-indigo-200">
                  المبلغ المعتمد الجديد (ج.م):
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={decisionModifiedAmount}
                  onChange={(e) => setDecisionModifiedAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 rounded-xl text-xs font-black font-mono text-indigo-900 dark:text-white"
                />
              </div>
            )}

            {/* Decision Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {decisionAction === 'reject' ? 'سبب الرفض (مطلوب للمستخدم):' : 'ملاحظات المدير العام:'}
              </label>
              <textarea
                rows={2}
                required={decisionAction === 'reject'}
                placeholder={decisionAction === 'reject' ? 'اكتب سبب رفض طلب التحويل...' : 'أي ملاحظات إضافية على الاعتماد...'}
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none"
              />
            </div>

            <div className="flex gap-2 justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowDecisionModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={decisionSubmitting}
                className="px-6 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md shadow-indigo-600/30 flex items-center gap-1.5 cursor-pointer"
              >
                {decisionSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>تنفيذ القرار</span>
              </button>
            </div>

          </form>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: MANUAL DRAWER ADJUSTMENT MODAL (ADMIN)                     */}
      {/* =================================================================== */}
      <Modal
        isOpen={showManualModal}
        onClose={() => setShowManualModal(false)}
        title="تسجيل حركة نقدية يدوية بالدرج"
      >
        <form onSubmit={handleManualSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">نوع الحركة:</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setManualForm({ ...manualForm, transaction_type: 'inflow' })}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                  manualForm.transaction_type === 'inflow'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-800 text-slate-700 border-slate-200'
                }`}
              >
                إيداع مباشر بالدرج (+)
              </button>
              <button
                type="button"
                onClick={() => setManualForm({ ...manualForm, transaction_type: 'outflow' })}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                  manualForm.transaction_type === 'outflow'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white dark:bg-slate-800 text-slate-700 border-slate-200'
                }`}
              >
                سحب مباشر من الدرج (-)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">المبلغ (ج.م) *</label>
            <input
              type="number"
              step="any"
              min="1"
              required
              value={manualForm.amount}
              onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold font-mono text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">طريقة الدفع</label>
            <select
              value={manualForm.payment_method}
              onChange={(e) => setManualForm({ ...manualForm, payment_method: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value="cash">نقدي كاش</option>
              <option value="instapay">إنستاباي</option>
              <option value="vodafone_cash">فودافون كاش</option>
              <option value="bank">بنك / فيزا</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">السبب / البيان</label>
            <input
              type="text"
              required
              placeholder="مثال: تسوية عجز أو زيادة / عهدة خاصة..."
              value={manualForm.notes}
              onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowManualModal(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={manualSubmitting}
              className="px-6 py-2 rounded-xl bg-indigo-600 text-white font-black text-xs"
            >
              حفظ وتحديث الدرج
            </button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 4: ADJUST MAIN SAFE BALANCE (ADMIN)                           */}
      {/* =================================================================== */}
      <Modal
        isOpen={showAdjustSafeModal}
        onClose={() => setShowAdjustSafeModal(false)}
        title="تسوية رصيد الخزنة الرئيسية"
      >
        <form onSubmit={handleAdjustSafeSubmit} className="space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            يمكن للمدير العام تعيين أو إعادة ضبط الرصيد الفعلي المتواجد داخل الخزنة المركزية للمقر (مثلاً عند بدء النظام أو بعد جرد الخزينة).
          </p>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              الرصيد الفعلي الجديد بالخزنة (ج.م) *
            </label>
            <input
              type="number"
              step="any"
              min="0"
              required
              value={adjustSafeForm.new_balance}
              onChange={(e) => setAdjustSafeForm({ ...adjustSafeForm, new_balance: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-black font-mono text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">سبب التسوية / ملاحظات</label>
            <input
              type="text"
              placeholder="مثال: جرد دوري للخزنة / رصيد افتتاحي..."
              value={adjustSafeForm.notes}
              onChange={(e) => setAdjustSafeForm({ ...adjustSafeForm, notes: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowAdjustSafeModal(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={adjustSafeSubmitting}
              className="px-6 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs"
            >
              حفظ وضبط الخزنة
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
}
