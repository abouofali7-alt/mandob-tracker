import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  ClipboardCheck, Search, Building2, Boxes, CheckCircle2, 
  AlertCircle, RefreshCw, Save, History, Scale, FileText, 
  ArrowRight, Check, X, Filter, Printer
} from 'lucide-react';

export default function InventoryAuditPage() {
  const [products, setProducts] = useState([]);
  const [pastAudits, setPastAudits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('audit'); // 'audit' | 'history'
  const [auditWarehouse, setAuditWarehouse] = useState('all'); // 'all' | 'main' | 'side'
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [deptFilter, setDeptFilter] = useState('all');

  // Audit Inputs State: Map of product_id -> { main_actual: number, side_actual: number, notes: string }
  const [auditInputs, setAuditInputs] = useState({});
  const [auditNotes, setAuditNotes] = useState('');
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitSuccess, setCommitSuccess] = useState(null);

  // Audit Details Modal State
  const [selectedAudit, setSelectedAudit] = useState(null);
  const [auditDetails, setAuditDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [prodRes, auditRes] = await Promise.all([
        api.getProducts(),
        api.getInventoryAudits()
      ]);

      if (prodRes.success) {
        const physicalProds = (prodRes.products || []).filter(p => p.item_type === 'product');
        setProducts(physicalProds);

        // Pre-fill audit inputs with current system stock as default
        const initial = {};
        physicalProds.forEach(p => {
          initial[p.id] = {
            main_actual: String(p.stock_quantity ?? 0),
            side_actual: String(p.side_stock_quantity ?? 0),
            notes: ''
          };
        });
        setAuditInputs(initial);
      }

      if (auditRes.success) {
        setPastAudits(auditRes.audits || []);
      }
    } catch (err) {
      console.error('Error loading inventory audit data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Departments for filter
  const departments = useMemo(() => {
    const set = new Set();
    products.forEach(p => {
      if (p.department) set.add(p.department);
      else if (p.category) set.add(p.category.split('>')[0].trim());
    });
    return Array.from(set);
  }, [products]);

  // Filtered Products for Audit
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      if (deptFilter !== 'all') {
        const pDept = p.department || (p.category ? p.category.split('>')[0].trim() : '');
        if (pDept !== deptFilter) return false;
      }

      if (!debouncedSearch.trim()) return true;
      const term = debouncedSearch.toLowerCase();
      return (
        p.name?.toLowerCase().includes(term) ||
        p.code?.toLowerCase().includes(term) ||
        p.barcode?.toLowerCase().includes(term)
      );
    });
  }, [products, deptFilter, debouncedSearch]);

  const handleInputChange = (productId, field, value) => {
    setAuditInputs(prev => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        [field]: value
      }
    }));
  };

  // Compute live discrepancy summary
  const summary = useMemo(() => {
    let matchedCount = 0;
    let deficitCount = 0;
    let surplusCount = 0;
    let totalDeficitPieces = 0;
    let totalSurplusPieces = 0;
    const modifiedItems = [];

    products.forEach(p => {
      const inputs = auditInputs[p.id];
      if (!inputs) return;

      // Check main branch
      if (auditWarehouse === 'all' || auditWarehouse === 'main') {
        const actualMain = Number(inputs.main_actual);
        const diffMain = actualMain - (p.stock_quantity || 0);

        if (diffMain === 0) matchedCount++;
        else if (diffMain < 0) {
          deficitCount++;
          totalDeficitPieces += Math.abs(diffMain);
          modifiedItems.push({ product_id: p.id, warehouse: 'main', actual_stock: actualMain, diff: diffMain, notes: inputs.notes });
        } else {
          surplusCount++;
          totalSurplusPieces += diffMain;
          modifiedItems.push({ product_id: p.id, warehouse: 'main', actual_stock: actualMain, diff: diffMain, notes: inputs.notes });
        }
      }

      // Check side warehouse
      if (auditWarehouse === 'all' || auditWarehouse === 'side') {
        const actualSide = Number(inputs.side_actual);
        const diffSide = actualSide - (p.side_stock_quantity || 0);

        if (diffSide === 0) matchedCount++;
        else if (diffSide < 0) {
          deficitCount++;
          totalDeficitPieces += Math.abs(diffSide);
          modifiedItems.push({ product_id: p.id, warehouse: 'side', actual_stock: actualSide, diff: diffSide, notes: inputs.notes });
        } else {
          surplusCount++;
          totalSurplusPieces += diffSide;
          modifiedItems.push({ product_id: p.id, warehouse: 'side', actual_stock: actualSide, diff: diffSide, notes: inputs.notes });
        }
      }
    });

    return {
      matchedCount,
      deficitCount,
      surplusCount,
      totalDeficitPieces,
      totalSurplusPieces,
      modifiedItems
    };
  }, [products, auditInputs, auditWarehouse]);

  // Commit Inventory Audit & Settlement
  const handleCommitAudit = async () => {
    setCommitting(true);
    setCommitSuccess(null);

    // Prepare items array for backend
    const itemsPayload = [];
    products.forEach(p => {
      const inp = auditInputs[p.id];
      if (!inp) return;

      if (auditWarehouse === 'all' || auditWarehouse === 'main') {
        itemsPayload.push({
          product_id: p.id,
          warehouse: 'main',
          actual_stock: Number(inp.main_actual) || 0,
          notes: inp.notes || ''
        });
      }

      if (auditWarehouse === 'all' || auditWarehouse === 'side') {
        itemsPayload.push({
          product_id: p.id,
          warehouse: 'side',
          actual_stock: Number(inp.side_actual) || 0,
          notes: inp.notes || ''
        });
      }
    });

    try {
      const res = await api.commitInventoryAudit({
        warehouse: auditWarehouse,
        items: itemsPayload,
        notes: auditNotes || `محضر جرد وتسوية مخازن (${auditWarehouse === 'all' ? 'المقر الرئيسي والمخزن الجانبي' : auditWarehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'})`
      });

      if (res.success) {
        setCommitSuccess(res);
        setIsConfirmModalOpen(false);
        await loadData();
      } else {
        alert(res.message || 'فشل في اعتماد محضر الجرد');
      }
    } catch (err) {
      alert(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setCommitting(false);
    }
  };

  const handleViewAuditDetails = async (audit) => {
    setSelectedAudit(audit);
    setLoadingDetails(true);
    try {
      const res = await api.getInventoryAuditDetails(audit.id);
      if (res.success) {
        setAuditDetails(res);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetails(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-br from-emerald-500 to-teal-700 text-white rounded-2xl shadow-md shadow-emerald-200">
            <Scale className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-800">جرد وتسوية المخازن</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              مطابقة الأرصدة الدفترية مع الرصيد الفعلي للمقر الرئيسي والمخزن الجانبي، واعتماد التسويات ومعالجة العجز والزيادة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>جلسة الجرد الحالية</span>
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <History className="w-4 h-4" />
            <span>سجل محاضر الجرد ({pastAudits.length})</span>
          </button>
        </div>
      </div>

      {commitSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span className="font-bold text-xs">{commitSuccess.message}</span>
          </div>
          <button
            onClick={() => setCommitSuccess(null)}
            className="text-xs text-emerald-700 hover:underline cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 1: LIVE AUDIT SESSION                                */}
      {/* ======================================================== */}
      {activeTab === 'audit' && (
        <>
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            {/* Warehouse Filter */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                onClick={() => setAuditWarehouse('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  auditWarehouse === 'all'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🌐 كلاهما (المقر والمخزن)
              </button>
              <button
                onClick={() => setAuditWarehouse('main')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  auditWarehouse === 'main'
                    ? 'bg-white text-blue-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🏢 المقر الرئيسي فقط
              </button>
              <button
                onClick={() => setAuditWarehouse('side')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  auditWarehouse === 'side'
                    ? 'bg-white text-indigo-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🏬 المخزن الجانبي فقط
              </button>
            </div>

            {/* Department & Search */}
            <div className="flex items-center gap-2 flex-1 sm:flex-initial">
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-emerald-500"
              >
                <option value="all">جميع الأقسام</option>
                {departments.map((d, i) => (
                  <option key={i} value={d}>{d}</option>
                ))}
              </select>

              <div className="relative flex-1 sm:w-60">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  placeholder="بحث باسم الصنف أو الكود..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* Live Discrepancy Summary Bar */}
          <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-md">
            <div className="flex items-center gap-6">
              <div>
                <span className="text-[11px] text-slate-400 block font-bold">الأصناف المجرودة</span>
                <span className="text-xl font-black font-mono">{products.length}</span>
              </div>
              <div className="h-8 w-px bg-slate-700" />
              <div>
                <span className="text-[11px] text-emerald-400 block font-bold">مطابق بالنظام ✓</span>
                <span className="text-xl font-black font-mono text-emerald-400">{summary.matchedCount}</span>
              </div>
              <div className="h-8 w-px bg-slate-700" />
              <div>
                <span className="text-[11px] text-rose-400 block font-bold">عجز (نقص) ⚠️</span>
                <span className="text-xl font-black font-mono text-rose-400">
                  {summary.deficitCount} <span className="text-xs">صنف ({summary.totalDeficitPieces} قطعة)</span>
                </span>
              </div>
              <div className="h-8 w-px bg-slate-700" />
              <div>
                <span className="text-[11px] text-blue-400 block font-bold">زيادة فائضة 📈</span>
                <span className="text-xl font-black font-mono text-blue-400">
                  {summary.surplusCount} <span className="text-xs">صنف (+{summary.totalSurplusPieces} قطعة)</span>
                </span>
              </div>
            </div>

            <button
              onClick={() => setIsConfirmModalOpen(true)}
              className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-900/40 transition-all cursor-pointer mr-auto"
            >
              <Save className="w-4 h-4" />
              <span>اعتماد وتسوية الجرد الدفتري ⚖️</span>
            </button>
          </div>

          {/* Audit Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-3 px-4">الصنف والكود</th>
                    <th className="py-3 px-4">القسم</th>
                    
                    {/* Main Branch Headers */}
                    {(auditWarehouse === 'all' || auditWarehouse === 'main') && (
                      <>
                        <th className="py-3 px-4 text-center bg-blue-50/50 text-blue-900">المقر (الدفتري)</th>
                        <th className="py-3 px-4 text-center bg-blue-50/70 text-blue-900">المقر (الفعلي) *</th>
                        <th className="py-3 px-4 text-center bg-blue-50/50 text-blue-900">فارق المقر</th>
                      </>
                    )}

                    {/* Side Warehouse Headers */}
                    {(auditWarehouse === 'all' || auditWarehouse === 'side') && (
                      <>
                        <th className="py-3 px-4 text-center bg-indigo-50/50 text-indigo-900">الجانبي (الدفتري)</th>
                        <th className="py-3 px-4 text-center bg-indigo-50/70 text-indigo-900">الجانبي (الفعلي) *</th>
                        <th className="py-3 px-4 text-center bg-indigo-50/50 text-indigo-900">فارق الجانبي</th>
                      </>
                    )}

                    <th className="py-3 px-4">ملاحظة الجرد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const inp = auditInputs[p.id] || { main_actual: p.stock_quantity, side_actual: p.side_stock_quantity, notes: '' };
                    
                    // Main Branch Diff
                    const diffMain = Number(inp.main_actual) - (p.stock_quantity || 0);
                    // Side Branch Diff
                    const diffSide = Number(inp.side_actual) - (p.side_stock_quantity || 0);

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        {/* Name */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">كود: {p.code}</div>
                        </td>

                        {/* Dept */}
                        <td className="py-3 px-4 text-slate-600">
                          <span className="px-2 py-0.5 bg-slate-100 rounded text-[11px] font-bold">
                            {p.department || p.category || 'عام'}
                          </span>
                        </td>

                        {/* Main Branch System */}
                        {(auditWarehouse === 'all' || auditWarehouse === 'main') && (
                          <>
                            <td className="py-3 px-4 text-center font-mono font-bold text-blue-900 bg-blue-50/10">
                              {p.stock_quantity} {p.unit}
                            </td>

                            {/* Main Branch Actual Input */}
                            <td className="py-3 px-3 text-center bg-blue-50/20">
                              <input
                                type="number"
                                min="0"
                                value={inp.main_actual}
                                onChange={(e) => handleInputChange(p.id, 'main_actual', e.target.value)}
                                className="w-20 px-2 py-1.5 bg-white border border-blue-300 rounded-xl font-mono text-center font-black text-xs outline-none focus:ring-2 focus:ring-blue-400"
                              />
                            </td>

                            {/* Main Branch Difference Badge */}
                            <td className="py-3 px-4 text-center bg-blue-50/10">
                              <span className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${
                                diffMain === 0 
                                  ? 'bg-emerald-50 text-emerald-700' 
                                  : diffMain < 0 
                                  ? 'bg-rose-100 text-rose-700 font-black' 
                                  : 'bg-blue-100 text-blue-700 font-black'
                              }`}>
                                {diffMain === 0 ? '✓ مطابق' : diffMain > 0 ? `+${diffMain} زيادة` : `${diffMain} عجز`}
                              </span>
                            </td>
                          </>
                        )}

                        {/* Side Warehouse System */}
                        {(auditWarehouse === 'all' || auditWarehouse === 'side') && (
                          <>
                            <td className="py-3 px-4 text-center font-mono font-bold text-indigo-900 bg-indigo-50/10">
                              {p.side_stock_quantity || 0} {p.unit}
                            </td>

                            {/* Side Warehouse Actual Input */}
                            <td className="py-3 px-3 text-center bg-indigo-50/20">
                              <input
                                type="number"
                                min="0"
                                value={inp.side_actual}
                                onChange={(e) => handleInputChange(p.id, 'side_actual', e.target.value)}
                                className="w-20 px-2 py-1.5 bg-white border border-indigo-300 rounded-xl font-mono text-center font-black text-xs outline-none focus:ring-2 focus:ring-indigo-400 text-indigo-900"
                              />
                            </td>

                            {/* Side Warehouse Difference Badge */}
                            <td className="py-3 px-4 text-center bg-indigo-50/10">
                              <span className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${
                                diffSide === 0 
                                  ? 'bg-emerald-50 text-emerald-700' 
                                  : diffSide < 0 
                                  ? 'bg-rose-100 text-rose-700 font-black' 
                                  : 'bg-indigo-100 text-indigo-700 font-black'
                              }`}>
                                {diffSide === 0 ? '✓ مطابق' : diffSide > 0 ? `+${diffSide} زيادة` : `${diffSide} عجز`}
                              </span>
                            </td>
                          </>
                        )}

                        {/* Notes */}
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            placeholder="ملاحظات العجز/التلف..."
                            value={inp.notes}
                            onChange={(e) => handleInputChange(p.id, 'notes', e.target.value)}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:border-emerald-500"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ======================================================== */}
      {/* TAB 2: AUDIT HISTORY                                     */}
      {/* ======================================================== */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 bg-slate-50 border-b border-slate-200">
            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-600" />
              <span>محاضر الجرد والتسوية السابقة</span>
            </h3>
          </div>

          {pastAudits.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <ClipboardCheck className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-xs font-bold">لم يتم تسجيل محاضر جرد سابقة بعد</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-3 px-4">رقم المحضر</th>
                    <th className="py-3 px-4">نطاق الجرد</th>
                    <th className="py-3 px-4 text-center">الأصناف المجرودة</th>
                    <th className="py-3 px-4 text-center">إجمالي الفروقات</th>
                    <th className="py-3 px-4">ملاحظات المحضر</th>
                    <th className="py-3 px-4 text-center">المسؤول والتاريخ</th>
                    <th className="py-3 px-4 text-center">تفاصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pastAudits.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-emerald-700">
                        {a.audit_number}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-700">
                        {a.warehouse === 'all' ? '🌐 المقر الرئيسي والمخزن الجانبي' : a.warehouse === 'main' ? '🏢 المقر الرئيسي' : '🏬 المخزن الجانبي'}
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-bold text-slate-800">
                        {a.total_items} صنف
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`font-mono font-black px-2 py-0.5 rounded-full text-[11px] ${
                          a.total_discrepancy === 0 
                            ? 'bg-emerald-50 text-emerald-700' 
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {a.total_discrepancy === 0 ? '✓ مطابق 100%' : `${a.total_discrepancy} قطعة فارق`}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {a.notes || '-'}
                      </td>
                      <td className="py-3 px-4 text-center text-slate-400 font-mono text-[10px]">
                        <div>{a.auditor_name || 'المدير'}</div>
                        <div>{a.created_at ? new Date(a.created_at).toLocaleString('ar-EG') : '-'}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleViewAuditDetails(a)}
                          className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          عرض البنود
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CONFIRMATION MODAL */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        title="تأكيد اعتماد وتسوية محضر الجرد"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl font-bold flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              تنبيه: سيؤدي اعتماد الجرد إلى تحديث وتعديل أرصدة المنتجات في قاعدة البيانات لتطابق فورياً الأرقام الفعلية المدخلة!
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold">نطاق الجرد:</span>
              <span className="font-bold text-slate-800">
                {auditWarehouse === 'all' ? 'المقر الرئيسي والمخزن الجانبي' : auditWarehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold">أصناف بها عجز:</span>
              <span className="font-bold font-mono text-rose-600">{summary.deficitCount} صنف (-{summary.totalDeficitPieces} قطعة)</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold">أصناف بها زيادة:</span>
              <span className="font-bold font-mono text-blue-600">{summary.surplusCount} صنف (+{summary.totalSurplusPieces} قطعة)</span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">بيان وملاحظات محضر الجرد *</label>
            <input
              type="text"
              placeholder="مثال: جرد دوري لشهر نوفمبر، تسوية عجز مستودع..."
              value={auditNotes}
              onChange={(e) => setAuditNotes(e.target.value)}
              className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsConfirmModalOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold cursor-pointer"
            >
              تراجع
            </button>
            <button
              type="button"
              disabled={committing}
              onClick={handleCommitAudit}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-md cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {committing ? 'جاري الاعتماد والتسوية...' : 'اعتماد وتسوية الأرصدة الآن'}
            </button>
          </div>
        </div>
      </Modal>

      {/* AUDIT DETAILS MODAL */}
      <Modal
        isOpen={Boolean(selectedAudit)}
        onClose={() => { setSelectedAudit(null); setAuditDetails(null); }}
        title={`تفاصيل محضر الجرد: ${selectedAudit?.audit_number || ''}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          {loadingDetails ? (
            <div className="p-8 text-center text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-500" />
              <span>جاري استرجاع تفاصيل المحضر...</span>
            </div>
          ) : auditDetails ? (
            <div className="space-y-3">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-3 gap-2 text-center">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block">إجمالي البنود</span>
                  <span className="font-bold font-mono text-sm">{auditDetails.audit?.total_items} صنف</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block">إجمالي الفروقات</span>
                  <span className="font-bold font-mono text-sm text-rose-600">{auditDetails.audit?.total_discrepancy} قطعة</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block">تاريخ الاعتماد</span>
                  <span className="font-bold font-mono text-xs text-slate-600">{new Date(auditDetails.audit?.created_at).toLocaleDateString('ar-EG')}</span>
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                    <tr className="font-bold text-slate-600">
                      <th className="p-2.5">الصنف</th>
                      <th className="p-2.5 text-center">المخزن</th>
                      <th className="p-2.5 text-center">الدفتري</th>
                      <th className="p-2.5 text-center">الفعلي</th>
                      <th className="p-2.5 text-center">الفارق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditDetails.items?.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="p-2.5">
                          <div className="font-bold text-slate-800">{it.product_name}</div>
                          <div className="text-[10px] font-mono text-slate-400">كود: {it.product_code}</div>
                        </td>
                        <td className="p-2.5 text-center font-bold text-slate-700">
                          {it.warehouse === 'main' ? '🏢 المقر الرئيسي' : '🏬 المخزن الجانبي'}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-slate-600">
                          {it.system_stock}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-slate-900">
                          {it.actual_stock}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                            it.difference === 0 ? 'bg-emerald-50 text-emerald-700' :
                            it.difference < 0 ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'
                          }`}>
                            {it.difference === 0 ? 'مطابق' : it.difference > 0 ? `+${it.difference}` : it.difference}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
