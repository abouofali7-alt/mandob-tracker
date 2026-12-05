import React, { useState, useEffect, useMemo } from 'react';
import { 
  RotateCcw, Plus, Search, Calendar, User, Package, 
  Tag, Printer, AlertCircle, CheckCircle2, DollarSign, 
  ArrowRight, Camera, Trash2, FileText, ChevronDown, Sparkles
} from 'lucide-react';
import { api, socket } from '../../services/api';
import Modal from '../../components/Modal';
import QRScannerModal from '../../components/QRScannerModal';
import { useDebounce } from '../../hooks/useDebounce';
import { escapeHtml } from '../../utils/htmlSanitizer';

export default function ReturnsPage() {
  const [returns, setReturns] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [methodFilter, setMethodFilter] = useState('all');

  // New Return Modal State
  const [isNewReturnOpen, setIsNewReturnOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash'); // 'cash' | 'credit_deduction' | 'wallet'
  const [returnNotes, setReturnNotes] = useState('');
  const [items, setItems] = useState([
    { product_id: '', quantity: 1, unit_price: '', serials_text: '', selected_serials: [] }
  ]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Scanner modal state
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [activeScanItemIndex, setActiveScanItemIndex] = useState(null);

  // Fast Serial Return & Invoice Lookup State
  const [serialSearchInput, setSerialSearchInput] = useState('');
  const [serialSearching, setSerialSearching] = useState(false);
  const [serialSearchError, setSerialSearchError] = useState('');
  const [matchedInvoices, setMatchedInvoices] = useState([]);
  const [isLookupScannerOpen, setIsLookupScannerOpen] = useState(false);

  // View / Print Return Modal
  const [selectedReturn, setSelectedReturn] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [retRes, prodRes, custRes] = await Promise.all([
        api.getReturns(),
        api.getProducts(),
        api.getCustomers()
      ]);
      if (retRes.success) setReturns(retRes.returns || []);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (custRes.success) setCustomers(custRes.customers || []);
    } catch (err) {
      console.error('Error loading returns data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onNewReturn(ret) {
      setReturns(prev => [ret, ...prev]);
    }
    socket.on('new-return', onNewReturn);
    return () => socket.off('new-return', onNewReturn);
  }, []);

  const handleOpenNewReturn = () => {
    setCustomerId('');
    setRefundMethod('cash');
    setReturnNotes('');
    setMatchedInvoices([]);
    setSerialSearchInput('');
    setSerialSearchError('');
    setItems([
      { product_id: products.length > 0 ? String(products[0].id) : '', quantity: 1, unit_price: products.length > 0 ? products[0].unit_price : '', serials_text: '', selected_serials: [] }
    ]);
    setFormError('');
    setIsNewReturnOpen(true);
  };

  const handleLookupAndAddSerial = async (serialToLookup) => {
    const s = (serialToLookup || serialSearchInput || '').trim();
    if (!s) return;
    setSerialSearching(true);
    setSerialSearchError('');

    try {
      const res = await api.lookupSalesReturnSerial(s);
      if (!res.success || !res.serial) {
        setSerialSearchError(res.message || 'السيريال غير مسجل أو غير مباع في النظام');
        return;
      }

      const ser = res.serial;

      // Auto-open new return modal if not already open
      setIsNewReturnOpen(true);

      // Auto-set customer if available and not yet set
      if (ser.customer_id) {
        setCustomerId(String(ser.customer_id));
      }

      // Add to matched invoices info list
      setMatchedInvoices(prev => {
        if (prev.some(m => m.serial_number === ser.serial_number)) return prev;
        return [ser, ...prev];
      });

      // Add or update item row
      setItems(prev => {
        // check if serial already added in any row
        for (const it of prev) {
          const list = (it.serials_text || '').split(/[\n,]+/).map(x => x.trim());
          if (list.includes(ser.serial_number)) {
            setSerialSearchError(`السيريال ${ser.serial_number} مضاف بالفعل في قائمة المرتجع!`);
            return prev;
          }
        }

        // Check if an existing row matches this product
        const existingIdx = prev.findIndex(it => String(it.product_id) === String(ser.product_id));
        if (existingIdx !== -1) {
          const updated = [...prev];
          const curText = updated[existingIdx].serials_text || '';
          const newText = curText ? `${curText}, ${ser.serial_number}` : ser.serial_number;
          const count = newText.split(/[\n,]+/).map(x => x.trim()).filter(Boolean).length;
          updated[existingIdx] = {
            ...updated[existingIdx],
            serials_text: newText,
            quantity: count,
            unit_price: ser.sold_price !== undefined ? ser.sold_price : updated[existingIdx].unit_price
          };
          return updated;
        }

        // If first row is empty/placeholder, replace it
        if (prev.length === 1 && (!prev[0].product_id || prev[0].serials_text === '')) {
          return [{
            product_id: String(ser.product_id),
            quantity: 1,
            unit_price: ser.sold_price !== undefined ? ser.sold_price : 0,
            serials_text: ser.serial_number,
            selected_serials: []
          }];
        }

        // Otherwise append new row
        return [
          ...prev,
          {
            product_id: String(ser.product_id),
            quantity: 1,
            unit_price: ser.sold_price !== undefined ? ser.sold_price : 0,
            serials_text: ser.serial_number,
            selected_serials: []
          }
        ];
      });

      setSerialSearchInput('');
    } catch (err) {
      setSerialSearchError(err.message || 'حدث خطأ أثناء فحص السيريال');
    } finally {
      setSerialSearching(false);
    }
  };

  const handleAddItemRow = () => {
    setItems(prev => [
      { product_id: products.length > 0 ? String(products[0].id) : '', quantity: 1, unit_price: products.length > 0 ? products[0].unit_price : '', serials_text: '', selected_serials: [] },
      ...prev
    ]);
  };

  const handleRemoveItemRow = (idx) => {
    if (items.length === 1) return;
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleItemChange = (idx, field, value) => {
    setItems(prev => {
      const updated = [...prev];
      updated[idx] = { ...updated[idx], [field]: value };

      if (field === 'product_id') {
        const prod = products.find(p => String(p.id) === String(value));
        if (prod) {
          updated[idx].unit_price = prod.unit_price;
        }
      }

      if (field === 'serials_text') {
        const count = value ? value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).length : 0;
        if (count > 0) {
          updated[idx].quantity = count;
        }
      }

      return updated;
    });
  };

  const totalRefundAmount = items.reduce((sum, it) => {
    const q = Number(it.quantity) || 0;
    const p = Number(it.unit_price) || 0;
    return sum + (q * p);
  }, 0);

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    setFormError('');

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.product_id) {
        setFormError(`يرجى تحديد الصنف في البند رقم ${i + 1}`);
        return;
      }
      if (Number(it.quantity) <= 0) {
        setFormError(`الكمية يجب أن تكون أكبر من صفر في البند رقم ${i + 1}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        customer_id: customerId ? Number(customerId) : null,
        refund_method: refundMethod,
        notes: returnNotes,
        items: items.map(it => {
          const serials = it.serials_text ? it.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : [];
          return {
            product_id: Number(it.product_id),
            quantity: Number(it.quantity),
            unit_price: Number(it.unit_price),
            serial_numbers: serials
          };
        })
      };

      const res = await api.createReturn(payload);
      if (res.success) {
        setIsNewReturnOpen(false);
        await loadData();
        if (res.returnInvoice) {
          handleOpenDetails(res.returnInvoice.id);
        }
      } else {
        setFormError(res.message || 'فشل في حفظ فاتورة المرتجع');
      }
    } catch (err) {
      setFormError(err.message || 'حدث خطأ في الاتصال بالسيرفر');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDetails = async (returnId) => {
    setLoadingDetails(true);
    setSelectedReturn(null);
    try {
      const res = await api.getReturnDetails(returnId);
      if (res.success) {
        setSelectedReturn(res.returnInvoice);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const printReturnReceipt = (ret) => {
    if (!ret) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة لطباعة الإشعار');
      return;
    }

    const itemsRows = (ret.items || []).map((it, idx) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${idx + 1}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">
          ${escapeHtml(it.product_name)}
          ${it.serial_numbers && it.serial_numbers.length ? `<br><small style="color: #4338ca; font-family: monospace;">سيريال: ${it.serial_numbers.map(escapeHtml).join(', ')}</small>` : ''}
        </td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${Number(it.quantity || 0)}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${Number(it.unit_price).toFixed(2)} ج.م</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: left; font-weight: bold;">${Number(it.total_refund).toFixed(2)} ج.م</td>
      </tr>
    `).join('');

    const methodLabels = {
      cash: 'رد نقدي (كاش)',
      credit_deduction: 'خصم من حساب ومديونية العميل',
      wallet: 'محفظة إلكترونية / إنستاباي'
    };

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8">
        <title>إشعار مرتجع مبيعات - ${escapeHtml(ret.return_number)}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; padding: 25px; color: #1e293b; background: #fff; }
          .receipt-box { max-width: 650px; margin: auto; border: 1px solid #cbd5e1; padding: 20px; border-radius: 12px; }
          .header { text-align: center; border-bottom: 2px dashed #94a3b8; padding-bottom: 12px; margin-bottom: 16px; }
          .header h1 { margin: 0; font-size: 20px; color: #991b1b; }
          .meta-table { width: 100%; margin-bottom: 16px; font-size: 12px; border-collapse: collapse; }
          .meta-table td { padding: 4px 0; }
          .items-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
          .items-table th { background: #fef2f2; padding: 8px; text-align: right; border-bottom: 2px solid #fecaca; color: #991b1b; }
          .total-box { background: #fff1f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px; font-size: 14px; line-height: 1.8; margin-bottom: 16px; }
          .footer { text-align: center; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="receipt-box">
          <div class="header">
            <h1>🔄 إشعار مرتجع مبيعات (Sales Return)</h1>
            <p style="font-size: 12px; color: #64748b; margin: 4px 0;">تم استلام البضاعة وإرجاعها للمخزن وتحديث الأرصدة</p>
          </div>
          <table class="meta-table">
            <tr>
              <td><b>رقم الإشعار:</b> <span style="font-family: monospace;">${escapeHtml(ret.return_number)}</span></td>
              <td style="text-align: left;"><b>التاريخ:</b> ${escapeHtml(new Date(ret.created_at).toLocaleDateString('ar-EG'))}</td>
            </tr>
            <tr>
              <td><b>العميل:</b> ${escapeHtml(ret.customer_name || 'عميل نقدي')}</td>
              <td style="text-align: left;"><b>طريقة الرد:</b> ${escapeHtml(methodLabels[ret.refund_method] || ret.refund_method)}</td>
            </tr>
          </table>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width: 30px; text-align: center;">#</th>
                <th>الصنف المرتجع</th>
                <th style="text-align: center;">الكمية</th>
                <th style="text-align: center;">السعر</th>
                <th style="text-align: left;">إجمالي الرد</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>

          <div class="total-box">
            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 16px; color: #991b1b;">
              <span>إجمالي المبلغ المسترد:</span>
              <span style="font-family: monospace;">${Number(ret.total_refund_amount).toFixed(2)} ج.م</span>
            </div>
            ${ret.notes ? `<div style="font-size: 11px; color: #64748b; margin-top: 4px;"><b>سبب/ملاحظات المرتجع:</b> ${escapeHtml(ret.notes)}</div>` : ''}
          </div>

          <div class="footer">
            تمت العملية بنجاح وتحديث رصيد المخزن • نظام إدارة المبيعات والمناديب
          </div>
        </div>
        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  // Filtered Returns
  const filteredReturns = useMemo(() => {
    return returns.filter(r => {
      const q = (debouncedSearch || '').trim().toLowerCase();
      const matchesSearch = !q || 
        r.return_number?.toLowerCase().includes(q) ||
        r.customer_name?.toLowerCase().includes(q) ||
        r.business_name?.toLowerCase().includes(q);
      const matchesMethod = methodFilter === 'all' || r.refund_method === methodFilter;
      return matchesSearch && matchesMethod;
    });
  }, [returns, debouncedSearch, methodFilter]);

  // KPI Calculations
  const totalRefundsVolume = returns.reduce((sum, r) => sum + (Number(r.total_refund_amount) || 0), 0);
  const totalUnitsReturned = returns.reduce((sum, r) => sum + (Number(r.total_units) || 0), 0);

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-xs">
            <RotateCcw className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">إدارة مرتجعات المبيعات (Returns)</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              استرجاع المنتجات، تتبع السيريالات، رد المبالغ، وتحديث رصيد المخزن والعملاء تلقائياً
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Quick Serial Scan / Search in Header */}
          <div className="flex items-center gap-1.5 bg-rose-50/80 p-1 rounded-2xl border border-rose-200 shadow-xs">
            <input
              type="text"
              placeholder="فحص سريال لجلب الفاتورة..."
              value={serialSearchInput}
              onChange={(e) => setSerialSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleLookupAndAddSerial();
                }
              }}
              className="px-3 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-mono text-slate-800 placeholder-slate-400 outline-none w-48 sm:w-56 focus:border-rose-500"
            />
            <button
              type="button"
              onClick={() => setIsLookupScannerOpen(true)}
              className="p-1.5 bg-white hover:bg-rose-100 text-rose-600 rounded-xl border border-rose-200 transition-colors cursor-pointer"
              title="مسح السيريال بالكاميرا"
            >
              <Camera className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleLookupAndAddSerial()}
              disabled={serialSearching || !serialSearchInput.trim()}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
            >
              {serialSearching ? 'جاري الفحص...' : 'فحص الفاتورة'}
            </button>
          </div>

          <button
            onClick={handleOpenNewReturn}
            className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل يدوي</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">إجمالي مبالغ المرتجعات المستردة</div>
          <div className="text-2xl font-black text-rose-700 mt-2 font-mono">
            {totalRefundsVolume.toLocaleString('ar-EG')} <span className="text-xs font-sans text-slate-400">ج.م</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">عدد إشعارات المرتجع الصادرة</div>
          <div className="text-2xl font-black text-slate-800 mt-2 font-mono">
            {returns.length} <span className="text-xs font-sans text-slate-400">إشعار</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">إجمالي عدد القطع المرتجعة للمخزن</div>
          <div className="text-2xl font-black text-indigo-700 mt-2 font-mono">
            {totalUnitsReturned} <span className="text-xs font-sans text-slate-400">قطعة مستلمة</span>
          </div>
        </div>
      </div>

      {/* 3. Search & Filter Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="بحث برقم المرتجع، اسم العميل..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pr-10 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500 cursor-pointer"
          >
            <option value="all">كل طرق الرد</option>
            <option value="cash">رد نقدي (كاش)</option>
            <option value="credit_deduction">خصم من حساب العميل</option>
            <option value="wallet">محفظة إلكترونية</option>
          </select>
        </div>
      </div>

      {/* 4. Returns Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs font-bold">جاري تحميل سجل المرتجعات...</div>
        ) : filteredReturns.length === 0 ? (
          <div className="p-12 text-center">
            <RotateCcw className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-700">لا توجد فواتير مرتجعات مسجلة</div>
            <p className="text-xs text-slate-400 mt-1">يمكنك تسجيل مرتجع جديد في أي وقت لتحديث المخزن ورصيد العميل</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200/80">
                <tr>
                  <th className="py-3 px-4">رقم إشعار المرتجع</th>
                  <th className="py-3 px-4">العميل</th>
                  <th className="py-3 px-4 text-center">طريقة الرد</th>
                  <th className="py-3 px-4 text-center">الأصناف والقطع</th>
                  <th className="py-3 px-4 text-center">المبلغ المسترد</th>
                  <th className="py-3 px-4 text-center">التاريخ</th>
                  <th className="py-3 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReturns.map(r => {
                  const methodBadges = {
                    cash: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                    credit_deduction: 'bg-blue-50 text-blue-700 border-blue-200',
                    wallet: 'bg-purple-50 text-purple-700 border-purple-200'
                  };
                  const methodLabels = {
                    cash: '💵 رد نقدي',
                    credit_deduction: '📉 خصم من المديونية',
                    wallet: '📱 محفظة / إنستاباي'
                  };

                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-rose-700">
                        {r.return_number}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{r.customer_name || 'عميل نقدي عام'}</div>
                        {r.business_name && (
                          <div className="text-[11px] text-slate-500">{r.business_name}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${methodBadges[r.refund_method] || 'bg-slate-100 text-slate-700'}`}>
                          {methodLabels[r.refund_method] || r.refund_method}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-slate-700">
                        {r.items_count || 1} صنف ({r.total_units || 1} قطعة)
                      </td>
                      <td className="py-3.5 px-4 text-center font-black font-mono text-rose-700 text-sm">
                        {Number(r.total_refund_amount).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-500 font-mono text-[11px]">
                        {new Date(r.created_at).toLocaleDateString('ar-EG')}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenDetails(r.id)}
                            className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                          >
                            التفاصيل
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

      {/* MODAL 1: NEW RETURN INVOICE */}
      <Modal
        isOpen={isNewReturnOpen}
        onClose={() => setIsNewReturnOpen(false)}
        title="تسجيل مرتجع مبيعات جديد وتحديث المخزن"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSubmitReturn} className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Quick Serial Lookup & Invoice Fetcher Inside Modal */}
          <div className="bg-gradient-to-r from-rose-50 to-indigo-50/60 p-3.5 rounded-2xl border border-rose-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-rose-950 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-rose-600" />
                <span>إرجاع مباشر بالسيريال (جلب تلقائي للفاتورة والعميل وسعر البيع الأصلي):</span>
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="أدخل أو امسح رقم السيريال للبحث عن فاتورة بيعه..."
                value={serialSearchInput}
                onChange={(e) => setSerialSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleLookupAndAddSerial();
                  }
                }}
                className="flex-1 px-3 py-2 bg-white border border-rose-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:border-rose-500 shadow-xs"
              />
              <button
                type="button"
                onClick={() => setIsLookupScannerOpen(true)}
                className="px-3 py-2 bg-white hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <Camera className="w-4 h-4 text-rose-600" />
                <span>كاميرا</span>
              </button>
              <button
                type="button"
                onClick={() => handleLookupAndAddSerial()}
                disabled={serialSearching || !serialSearchInput.trim()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                {serialSearching ? 'جاري الفحص...' : 'فحص وجلب الفاتورة'}
              </button>
            </div>

            {serialSearchError && (
              <div className="text-xs text-rose-700 font-bold bg-rose-100/70 p-2 rounded-xl flex items-center gap-1.5 border border-rose-200">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{serialSearchError}</span>
              </div>
            )}

            {/* Matched Invoices Found Badge */}
            {matchedInvoices.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-700 block">الفواتير المسترجعة المطابقة:</span>
                <div className="grid grid-cols-1 gap-1.5">
                  {matchedInvoices.map((m, mi) => (
                    <div key={mi} className="bg-white p-2.5 rounded-xl border border-emerald-200 shadow-xs flex flex-wrap items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-900">فاتورة رقم: </span>
                          <span className="font-mono font-black text-indigo-700">{m.invoice_number || 'بدون رقم'}</span>
                          <span className="text-slate-400 mx-1.5">•</span>
                          <span className="text-slate-600 font-bold">بتاريخ: </span>
                          <span className="font-mono text-slate-800">{new Date(m.invoice_date).toLocaleDateString('ar-EG')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 font-bold">
                        <span className="text-slate-600">العميل: <b className="text-slate-900">{m.customer_name || 'نقدي عام'}</b></span>
                        <span className="text-slate-600">سعر البيع: <b className="text-emerald-700 font-mono">{Number(m.sold_price).toLocaleString('ar-EG')} ج.م</b></span>
                        <span className="bg-indigo-50 text-indigo-800 px-2 py-0.5 rounded-lg font-mono text-[11px] border border-indigo-200">
                          {m.serial_number}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Customer & Refund Method Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">العميل المسترجع منه:</label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500"
              >
                <option value="">-- عميل نقدي عام (بدون حساب مسجل) --</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.business_name ? `${c.business_name} (${c.name})` : c.name} {c.balance > 0 ? `• عليه: ${c.balance} ج.م` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">طريقة رد المبلغ:</label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500"
              >
                <option value="cash">💵 رد نقدي من الخزينة</option>
                <option value="credit_deduction">📉 خصم وتخفيض مديونية العميل</option>
                <option value="wallet">📱 محفظة إلكترونية / إنستاباي</option>
              </select>
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-rose-600" />
                <span>الأصناف المرتجعة والأسعار والسيريالات:</span>
              </h3>
              <button
                type="button"
                onClick={handleAddItemRow}
                className="px-3 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف آخر</span>
              </button>
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => {
                const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
                const serialsCount = item.serials_text ? item.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).length : 0;

                return (
                  <div key={idx} className="p-3.5 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-2">
                    <div className="grid grid-cols-12 gap-2.5 items-center">
                      <div className="col-span-12 sm:col-span-4">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">الصنف *</label>
                        <select
                          value={item.product_id}
                          onChange={(e) => handleItemChange(idx, 'product_id', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-rose-500"
                          required
                        >
                          <option value="">-- اختر الصنف --</option>
                          {products.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name} {p.code ? `[${p.code}]` : ''} {p.has_serial ? '🏷️ (بسيريال)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">الكمية *</label>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none text-center"
                          required
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-3">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">سعر الرد للوحدة *</label>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            placeholder="0.00"
                            value={item.unit_price}
                            onChange={(e) => handleItemChange(idx, 'unit_price', e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none text-left font-mono"
                            required
                          />
                          <span className="absolute left-2 top-1.5 text-[10px] text-slate-400">ج.م</span>
                        </div>
                      </div>

                      <div className="col-span-3 sm:col-span-2 text-left">
                        <div className="text-[10px] text-slate-400 font-bold">الإجمالي</div>
                        <div className="text-xs font-black text-rose-700 mt-1 font-mono">
                          {lineTotal.toLocaleString('ar-EG')} ج.م
                        </div>
                      </div>

                      <div className="col-span-1 text-center">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemRow(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="حذف البند"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Serial Numbers for Returned Item */}
                    <div className="pt-2 border-t border-slate-200/60">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-rose-600" />
                          <span>السيريالات المرتجعة (تلقائياً يعاد إدخالها للمخزن كـ متاح):</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveScanItemIndex(idx);
                            setIsScannerOpen(true);
                          }}
                          className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Camera className="w-3 h-3 text-rose-600" />
                          <span>مسح بكاميرا الجهاز</span>
                        </button>
                      </div>

                      <input
                        type="text"
                        placeholder="أدخل السريالات مفصولة بفواصل (مثال: SN-101, SN-102)..."
                        value={item.serials_text}
                        onChange={(e) => handleItemChange(idx, 'serials_text', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-rose-500"
                      />
                      {serialsCount > 0 && (
                        <div className="text-[10px] text-rose-600 mt-1 font-bold">
                          ✓ تم تحديد {serialsCount} سريال (الكمية تطابقت تلقائياً)
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">سبب المرتجع وملاحظات:</label>
            <textarea
              rows="2"
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              placeholder="مثال: عيب صناعة، رغبة العميل في استبدال الصنف..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 outline-none focus:border-rose-500"
            />
          </div>

          {/* Total & Submit */}
          <div className="flex items-center justify-between p-4 bg-rose-50 rounded-2xl border border-rose-200">
            <div>
              <div className="text-xs text-slate-600 font-bold">إجمالي المبلغ المسترد:</div>
              <div className="text-xl font-black text-rose-700 font-mono">
                {totalRefundAmount.toLocaleString('ar-EG')} ج.م
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsNewReturnOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'جاري الحفظ...' : 'حفظ المرتجع وتحديث المخزن'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: VIEW / PRINT RETURN RECEIPT */}
      <Modal
        isOpen={Boolean(selectedReturn)}
        onClose={() => setSelectedReturn(null)}
        title={`إشعار مرتجع مبيعات ${selectedReturn?.return_number || ''}`}
        maxWidth="max-w-2xl"
      >
        {selectedReturn && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl text-xs">
              <div>
                <span className="text-slate-400 font-bold">العميل: </span>
                <span className="font-bold text-slate-800">{selectedReturn.customer_name || 'عميل نقدي عام'}</span>
              </div>
              <div className="text-left font-mono">
                <span className="text-slate-400 font-bold">التاريخ: </span>
                <span>{new Date(selectedReturn.created_at).toLocaleString('ar-EG')}</span>
              </div>
              <div>
                <span className="text-slate-400 font-bold">طريقة الرد: </span>
                <span className="font-bold text-rose-700">
                  {selectedReturn.refund_method === 'cash' ? 'رد نقدي' : selectedReturn.refund_method === 'credit_deduction' ? 'خصم من مديونية العميل' : 'محفظة إلكترونية'}
                </span>
              </div>
              <div className="text-left font-mono">
                <span className="text-slate-400 font-bold">المبلغ المسترد: </span>
                <span className="font-black text-rose-700 text-sm">{Number(selectedReturn.total_refund_amount).toLocaleString('ar-EG')} ج.م</span>
              </div>
            </div>

            {/* Items Table */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 text-slate-600 font-bold">
                  <tr>
                    <th className="p-2.5">الصنف المرتجع</th>
                    <th className="p-2.5 text-center">الكمية</th>
                    <th className="p-2.5 text-center">السعر</th>
                    <th className="p-2.5 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(selectedReturn.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-800">{it.product_name}</div>
                        {it.serial_numbers && it.serial_numbers.length > 0 && (
                          <div className="text-[10px] text-rose-600 font-mono mt-0.5">
                            سيريال: {it.serial_numbers.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-center font-bold">{it.quantity}</td>
                      <td className="p-2.5 text-center font-mono">{Number(it.unit_price).toFixed(2)} ج.م</td>
                      <td className="p-2.5 text-left font-bold font-mono text-rose-700">{Number(it.total_refund).toFixed(2)} ج.م</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedReturn.notes && (
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
                <b>ملاحظات: </b> {selectedReturn.notes}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => printReturnReceipt(selectedReturn)}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة إشعار المرتجع</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Camera Scanner for Lookup */}
      <QRScannerModal
        isOpen={isLookupScannerOpen}
        onClose={() => setIsLookupScannerOpen(false)}
        onScan={async (scannedSerial) => {
          setIsLookupScannerOpen(false);
          if (scannedSerial) {
            await handleLookupAndAddSerial(scannedSerial);
          }
        }}
        title="مسح سيريال الصنف لفحص فاتورة البيع وجلبها فوراً"
      />

      {/* Camera Barcode Scanner for item serials */}
      <QRScannerModal
        isOpen={isScannerOpen}
        onClose={() => {
          setIsScannerOpen(false);
          setActiveScanItemIndex(null);
        }}
        onScan={async (scannedSerial) => {
          if (activeScanItemIndex !== null && scannedSerial) {
            const clean = scannedSerial.trim();
            try {
              const res = await api.lookupProductSerial(clean);
              if (res.success && res.serial) {
                if (res.serial.status !== 'sold') {
                  alert(`تنبيه: السيريال (${clean}) غير مباع (حالته: ${res.serial.status === 'in_stock' ? 'بالمخزن' : res.serial.status}). يحظر إرجاعه!`);
                  setIsScannerOpen(false);
                  setActiveScanItemIndex(null);
                  return;
                }
              }
            } catch (e) {}

            setItems(prev => {
              const updated = [...prev];
              const curText = updated[activeScanItemIndex].serials_text || '';
              const newText = curText ? `${curText}, ${clean}` : clean;
              const count = newText.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).length;
              updated[activeScanItemIndex] = {
                ...updated[activeScanItemIndex],
                serials_text: newText,
                quantity: count > 0 ? count : updated[activeScanItemIndex].quantity
              };
              return updated;
            });
          }
          setIsScannerOpen(false);
          setActiveScanItemIndex(null);
        }}
        title="مسح سيريال الصنف المرتجع"
      />

    </div>
  );
}
