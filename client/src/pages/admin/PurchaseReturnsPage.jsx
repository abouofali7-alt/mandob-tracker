import React, { useState, useEffect, useMemo } from 'react';
import { 
  Undo2, Plus, Search, Calendar, Truck, Package, 
  Tag, Printer, AlertCircle, CheckCircle2, DollarSign, 
  Camera, Trash2, FileText, ChevronDown, Building2, Store
} from 'lucide-react';
import { api, socket } from '../../services/api';
import Modal from '../../components/Modal';
import QRScannerModal from '../../components/QRScannerModal';
import { useDebounce } from '../../hooks/useDebounce';
import { escapeHtml } from '../../utils/htmlSanitizer';

export default function PurchaseReturnsPage() {
  const [purchaseReturns, setPurchaseReturns] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [methodFilter, setMethodFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');

  // New Purchase Return Modal State
  const [isNewReturnOpen, setIsNewReturnOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [refundMethod, setRefundMethod] = useState('balance_deduction'); // 'balance_deduction' | 'cash'
  const [returnNotes, setReturnNotes] = useState('');
  const [items, setItems] = useState([]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Serial lookup state
  const [serialInput, setSerialInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [matchedSerials, setMatchedSerials] = useState([]);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // View / Print Return Modal
  const [selectedReturn, setSelectedReturn] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [retRes, suppRes] = await Promise.all([
        api.getPurchaseReturns(),
        api.getSuppliers()
      ]);
      if (retRes.success) setPurchaseReturns(retRes.purchaseReturns || []);
      if (suppRes.success) setSuppliers(suppRes.suppliers || []);
    } catch (err) {
      console.error('Error loading purchase returns data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onNewPurchaseReturn(ret) {
      setPurchaseReturns(prev => [ret, ...prev]);
    }
    socket.on('new-purchase-return', onNewPurchaseReturn);
    return () => socket.off('new-purchase-return', onNewPurchaseReturn);
  }, []);

  const handleOpenNewReturn = () => {
    setSupplierId('');
    setRefundMethod('balance_deduction');
    setReturnNotes('');
    setItems([]);
    setMatchedSerials([]);
    setSerialInput('');
    setLookupError('');
    setFormError('');
    setIsNewReturnOpen(true);
  };

  // Lookup serial and auto-bind original supplier and unit cost
  const handleLookupSerial = async (serialToScan) => {
    const s = (serialToScan || serialInput || '').trim();
    if (!s) return;

    setLookupLoading(true);
    setLookupError('');

    try {
      const res = await api.lookupPurchaseReturnSerial(s);
      if (!res.success || !res.serial) {
        setLookupError(res.message || 'السيريال غير مسجل أو ليس بحالة المخزن');
        return;
      }

      const ser = res.serial;

      // Auto open modal if not already open
      setIsNewReturnOpen(true);

      // Validate supplier consistency
      if (supplierId && String(supplierId) !== String(ser.supplier_id)) {
        const prevSupp = suppliers.find(x => String(x.id) === String(supplierId))?.name || 'المورد الحالي';
        setLookupError(`تنبيه: هذا السيريال (${ser.serial_number}) تم شراؤه من المورد "${ser.supplier_name}"، ولا يمكن إرجاعه في نفس الفاتورة لمورد آخر (${prevSupp}). يرجى تسجيل فاتورة منفصلة لكل مورد.`);
        return;
      }

      // Check if serial is already added in matched list
      if (matchedSerials.some(m => m.serial_number === ser.serial_number)) {
        setLookupError(`السيريال ${ser.serial_number} مضاف بالفعل في قائمة المرتجع!`);
        return;
      }

      // Set supplier
      setSupplierId(String(ser.supplier_id));

      // Append to matched serials
      setMatchedSerials(prev => [ser, ...prev]);

      // Add to items list (group by product_id and warehouse)
      setItems(prev => {
        const existingIdx = prev.findIndex(it => 
          String(it.product_id) === String(ser.product_id) && 
          it.warehouse === (ser.warehouse || 'main')
        );

        if (existingIdx !== -1) {
          const updated = [...prev];
          const curSerials = updated[existingIdx].serial_numbers || [];
          updated[existingIdx] = {
            ...updated[existingIdx],
            quantity: curSerials.length + 1,
            serial_numbers: [...curSerials, ser.serial_number],
            serials_text: [...curSerials, ser.serial_number].join(', ')
          };
          return updated;
        }

        return [
          ...prev,
          {
            product_id: ser.product_id,
            product_name: ser.product_name,
            product_code: ser.product_code,
            warehouse: ser.warehouse || 'main',
            quantity: 1,
            unit_cost: ser.unit_cost || 0,
            serial_numbers: [ser.serial_number],
            serials_text: ser.serial_number
          }
        ];
      });

      setSerialInput('');
    } catch (err) {
      setLookupError(err.message || 'حدث خطأ أثناء فحص السيريال');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleRemoveItem = (index) => {
    const itemToRemove = items[index];
    setItems(prev => prev.filter((_, i) => i !== index));
    if (itemToRemove && itemToRemove.serial_numbers) {
      setMatchedSerials(prev => prev.filter(m => !itemToRemove.serial_numbers.includes(m.serial_number)));
    }
  };

  const totalRefundAmount = items.reduce((sum, it) => {
    const q = Number(it.quantity) || 0;
    const c = Number(it.unit_cost) || 0;
    return sum + (q * c);
  }, 0);

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!supplierId) {
      setFormError('يرجى تحديد المورد المسترجع إليه البضاعة');
      return;
    }

    if (items.length === 0) {
      setFormError('يرجى مسح أو إضافة صنف واحد على الأقل للمرتجع');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        supplier_id: Number(supplierId),
        refund_method: refundMethod,
        notes: returnNotes,
        items: items.map(it => ({
          product_id: Number(it.product_id),
          quantity: Number(it.quantity),
          unit_cost: Number(it.unit_cost),
          warehouse: it.warehouse || 'main',
          serial_numbers: it.serial_numbers || (it.serials_text ? it.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : [])
        }))
      };

      const res = await api.createPurchaseReturn(payload);
      if (res.success) {
        setIsNewReturnOpen(false);
        await loadData();
        if (res.purchaseReturn) {
          handleOpenDetails(res.purchaseReturn.id);
        }
      } else {
        setFormError(res.message || 'فشل في حفظ إشعار مرتجع المشتريات');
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
      const res = await api.getPurchaseReturnDetails(returnId);
      if (res.success) {
        setSelectedReturn(res.purchaseReturn);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const printPurchaseReturnReceipt = (ret) => {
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
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">
          ${it.warehouse === 'side' ? 'المخزن الجانبي' : 'المقر الرئيسي'}
        </td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${Number(it.quantity || 0)}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-family: monospace;">${Number(it.unit_cost).toFixed(2)} ج.م</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: left; font-weight: bold; font-family: monospace;">${(Number(it.quantity) * Number(it.unit_cost)).toFixed(2)} ج.م</td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8">
        <title>إشعار مرتجع مشتريات للمورد - ${escapeHtml(ret.return_number)}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 20px; color: #1e293b; }
          .receipt { max-width: 650px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px; }
          .header { text-align: center; border-bottom: 2px dashed #94a3b8; padding-bottom: 16px; margin-bottom: 16px; }
          .header h2 { margin: 0 0 6px 0; color: #4338ca; }
          .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 13px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 16px; }
          th { background: #f8fafc; padding: 8px; border-bottom: 2px solid #cbd5e1; text-align: right; }
          .total-box { background: #f1f5f9; border-radius: 8px; padding: 12px; margin-top: 12px; }
          .footer { text-align: center; font-size: 11px; color: #64748b; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 12px; }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <h2>إشعار مرتجع مشتريات (إرجاع لمورد)</h2>
            <div style="font-size: 12px; color: #64748b;">رقم الإشعار: <b>${escapeHtml(ret.return_number)}</b></div>
            <div style="font-size: 11px; color: #94a3b8;">تاريخ العملية: ${escapeHtml(new Date(ret.created_at).toLocaleString('ar-EG'))}</div>
          </div>

          <div class="info-grid">
            <div><b>المورد المسترجع إليه:</b> ${escapeHtml(ret.supplier_name || 'غير محدد')}</div>
            <div><b>هاتف المورد:</b> ${escapeHtml(ret.supplier_phone || '-')}</div>
            <div><b>طريقة التسوية:</b> ${ret.refund_method === 'balance_deduction' ? 'خصم وتخفيض من رصيد المورد' : 'استرداد نقدي للخزينة'}</div>
            <div><b>مسجل العملية:</b> ${escapeHtml(ret.created_by_name || 'الإدارة')}</div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 30px; text-align: center;">#</th>
                <th>الصنف والسيريال</th>
                <th style="text-align: center;">المخزن</th>
                <th style="text-align: center;">الكمية</th>
                <th style="text-align: center;">التكلفة</th>
                <th style="text-align: left;">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>

          <div class="total-box">
            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 16px; color: #4338ca;">
              <span>إجمالي قيمة المرتجع المسترد:</span>
              <span style="font-family: monospace;">${Number(ret.total_amount).toFixed(2)} ج.م</span>
            </div>
            ${ret.notes ? `<div style="font-size: 11px; color: #64748b; margin-top: 4px;"><b>سبب/ملاحظات المرتجع:</b> ${escapeHtml(ret.notes)}</div>` : ''}
          </div>

          <div class="footer">
            تم خصم الكميات من المخزن وتحديث رصيد المورد بنجاح • نظام إدارة المشتريات والمخازن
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

  // Filtered list
  const filteredReturns = useMemo(() => {
    return purchaseReturns.filter(r => {
      const q = (debouncedSearch || '').trim().toLowerCase();
      const matchesSearch = !q || 
        r.return_number?.toLowerCase().includes(q) ||
        r.supplier_name?.toLowerCase().includes(q) ||
        r.notes?.toLowerCase().includes(q);
      const matchesMethod = methodFilter === 'all' || r.refund_method === methodFilter;
      const matchesSupplier = supplierFilter === 'all' || String(r.supplier_id) === String(supplierFilter);
      return matchesSearch && matchesMethod && matchesSupplier;
    });
  }, [purchaseReturns, debouncedSearch, methodFilter, supplierFilter]);

  // KPI Calculations
  const totalRefundsVolume = purchaseReturns.reduce((sum, r) => sum + (Number(r.total_amount) || 0), 0);
  const totalUnitsReturned = purchaseReturns.reduce((sum, r) => sum + (Number(r.total_units) || 0), 0);

  const selectedSupplierObj = suppliers.find(s => String(s.id) === String(supplierId));

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shadow-xs">
            <Undo2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">مرتجعات المشتريات (للموردين)</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              إرجاع الأجهزة بالسيريال للمورد الأصلي الذي وردها، خصم الكميات من المخزن، وتسوية الحساب المالي
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {/* Quick Serial Lookup & Return in Header */}
          <div className="flex items-center gap-1.5 bg-indigo-50/80 p-1 rounded-2xl border border-indigo-200 shadow-xs">
            <input
              type="text"
              placeholder="فحص سيريال للإرجاع للمورد..."
              value={serialInput}
              onChange={(e) => setSerialInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleLookupSerial();
                }
              }}
              className="px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-mono text-slate-800 placeholder-slate-400 outline-none w-48 sm:w-56 focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="p-1.5 bg-white hover:bg-indigo-100 text-indigo-600 rounded-xl border border-indigo-200 transition-colors cursor-pointer"
              title="مسح السيريال بالكاميرا"
            >
              <Camera className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleLookupSerial()}
              disabled={lookupLoading || !serialInput.trim()}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
            >
              {lookupLoading ? 'جاري الفحص...' : 'فحص السيريال'}
            </button>
          </div>

          <button
            onClick={handleOpenNewReturn}
            className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل مرتجع جديد</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">إجمالي مبالغ المرتجعات للموردين</div>
          <div className="text-2xl font-black text-indigo-700 mt-2 font-mono">
            {totalRefundsVolume.toLocaleString('ar-EG')} <span className="text-xs font-sans text-slate-400">ج.م</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">عدد إشعارات مرتجع المشتريات</div>
          <div className="text-2xl font-black text-slate-800 mt-2 font-mono">
            {purchaseReturns.length} <span className="text-xs font-sans text-slate-400">إشعار</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="text-xs font-bold text-slate-500">إجمالي عدد القطع المرتجعة للموردين</div>
          <div className="text-2xl font-black text-emerald-700 mt-2 font-mono">
            {totalUnitsReturned} <span className="text-xs font-sans text-slate-400">قطعة تم إرجاعها</span>
          </div>
        </div>
      </div>

      {/* 3. Filters and Search */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute right-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="بحث برقم الإشعار، اسم المورد، الملاحظات..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="all">كل الموردين</option>
            {suppliers.map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="all">كل طرق التسوية</option>
            <option value="balance_deduction">📉 خصم من رصيد المورد</option>
            <option value="cash">💵 استرداد نقدي</option>
          </select>
        </div>
      </div>

      {/* 4. Purchase Returns Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400 font-bold text-sm">
            جاري تحميل سجلات مرتجع المشتريات...
          </div>
        ) : filteredReturns.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Undo2 className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-slate-600 font-bold text-sm">لا توجد إشعارات مرتجع مشتريات مطابقة</div>
            <div className="text-slate-400 text-xs">يمكنك مسح سيريال أو النقر على "تسجيل مرتجع جديد" لإرجاع بضاعة لمورد</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4">رقم الإشعار</th>
                  <th className="py-3 px-4">المورد</th>
                  <th className="py-3 px-4 text-center">طريقة التسوية</th>
                  <th className="py-3 px-4 text-center">الكمية والأصناف</th>
                  <th className="py-3 px-4 text-center">المبلغ المسترد</th>
                  <th className="py-3 px-4 text-center">التاريخ</th>
                  <th className="py-3 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReturns.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-indigo-700">
                      {r.return_number}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-slate-400" />
                        <span>{r.supplier_name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                        r.refund_method === 'balance_deduction' 
                          ? 'bg-blue-50 text-blue-700 border-blue-200' 
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {r.refund_method === 'balance_deduction' ? '📉 خصم من رصيد المورد' : '💵 استرداد نقدي'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center font-bold text-slate-700">
                      {r.items_count || 1} صنف ({r.total_units || 1} قطعة)
                    </td>
                    <td className="py-3.5 px-4 text-center font-black font-mono text-indigo-700 text-sm">
                      {Number(r.total_amount).toLocaleString('ar-EG')} ج.م
                    </td>
                    <td className="py-3.5 px-4 text-center text-slate-500 font-mono text-[11px]">
                      {new Date(r.created_at).toLocaleDateString('ar-EG')}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <button
                        onClick={() => handleOpenDetails(r.id)}
                        className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                      >
                        التفاصيل
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: NEW PURCHASE RETURN */}
      <Modal
        isOpen={isNewReturnOpen}
        onClose={() => setIsNewReturnOpen(false)}
        title="تسجيل مرتجع مشتريات للمورد وخصم من المخزن"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSubmitReturn} className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Serial Lookup & Verification Banner */}
          <div className="bg-gradient-to-r from-indigo-50 to-blue-50/60 p-3.5 rounded-2xl border border-indigo-200/80 space-y-2">
            <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-indigo-600" />
              <span>فحص السيريال لتحديد المورد الأصلي وسعر التكلفة تلقائياً:</span>
            </span>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="أدخل أو امسح رقم سيريال الجهاز المتواجد بالمخزن..."
                value={serialInput}
                onChange={(e) => setSerialInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleLookupSerial();
                  }
                }}
                className="flex-1 px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:border-indigo-500 shadow-xs"
              />
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                className="px-3 py-2 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>كاميرا</span>
              </button>
              <button
                type="button"
                onClick={() => handleLookupSerial()}
                disabled={lookupLoading || !serialInput.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                {lookupLoading ? 'جاري الفحص...' : 'فحص السيريال'}
              </button>
            </div>

            {lookupError && (
              <div className="text-xs text-rose-700 font-bold bg-rose-100/70 p-2 rounded-xl flex items-center gap-1.5 border border-rose-200">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupError}</span>
              </div>
            )}

            {/* Matched Serials / Supplier Summary */}
            {matchedSerials.length > 0 && (
              <div className="pt-1 space-y-1.5">
                <span className="text-[11px] font-bold text-slate-700 block">السيريالات المفحوصة والمطابقة:</span>
                <div className="grid grid-cols-1 gap-1.5">
                  {matchedSerials.map((m, mi) => (
                    <div key={mi} className="bg-white p-2.5 rounded-xl border border-emerald-200 shadow-xs flex flex-wrap items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-900">{m.product_name}</span>
                          <span className="text-slate-400 mx-1.5">•</span>
                          <span className="text-slate-600">المورد: <b className="text-indigo-900">{m.supplier_name}</b></span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 font-bold">
                        <span className="text-slate-500 font-normal">شراء: <b className="font-mono text-slate-800">{m.purchase_number || 'مشتريات'}</b></span>
                        <span className="text-slate-500 font-normal">المخزن: <b className="text-blue-700">{m.warehouse === 'side' ? 'المخزن الجانبي' : 'المقر الرئيسي'}</b></span>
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

          {/* Supplier & Settlement Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">المورد المسترجع إليه البضاعة:</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                required
              >
                <option value="">-- اختر المورد --</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.balance > 0 ? `• مستحق له: ${s.balance} ج.م` : ''}
                  </option>
                ))}
              </select>
              {selectedSupplierObj && (
                <div className="mt-1 text-[11px] text-slate-500 flex items-center justify-between px-1">
                  <span>الرصيد الحالي للمورد:</span>
                  <span className="font-mono font-bold text-slate-800">{Number(selectedSupplierObj.balance || 0).toLocaleString('ar-EG')} ج.م</span>
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">طريقة تسوية المرتجع:</label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              >
                <option value="balance_deduction">📉 خصم وتخفيض مديونية المورد (خصم من حسابه)</option>
                <option value="cash">💵 استرداد نقدي من المورد إلى الخزينة</option>
              </select>
              <div className="mt-1 text-[10px] text-slate-400 px-1">
                {refundMethod === 'balance_deduction' 
                  ? 'سيتم تقليل المبلغ المستحق للمورد بقيمة هذا المرتجع تلقائياً' 
                  : 'سيتم إضافة المبلغ إلى الخزينة النقدية'}
              </div>
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-indigo-600" />
              <span>الأصناف والسرايل المراد إرجاعها للمورد:</span>
            </h3>

            {items.length === 0 ? (
              <div className="p-6 bg-slate-50 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                لم يتم إضافة أصناف بعد. يرجى مسح أو إدخال سريال الجهاز بالأعلى لإضافته تلقائياً.
              </div>
            ) : (
              <div className="space-y-3">
                {items.map((item, idx) => {
                  const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0);

                  return (
                    <div key={idx} className="p-3.5 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-2">
                      <div className="grid grid-cols-12 gap-2.5 items-center">
                        <div className="col-span-12 sm:col-span-4">
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">الصنف</label>
                          <div className="font-bold text-slate-900 text-xs">
                            {item.product_name} <span className="text-[10px] text-slate-400 font-mono">({item.product_code})</span>
                          </div>
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">المخزن</label>
                          <span className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                            item.warehouse === 'side' 
                              ? 'bg-purple-50 text-purple-700 border-purple-200' 
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            {item.warehouse === 'side' ? 'المخزن الجانبي' : 'المقر الرئيسي'}
                          </span>
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">الكمية</label>
                          <div className="font-mono font-bold text-slate-800 text-xs">
                            {item.quantity} قطعة
                          </div>
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">سعر التكلفة</label>
                          <div className="font-mono font-bold text-indigo-700 text-xs">
                            {Number(item.unit_cost).toLocaleString('ar-EG')} ج.م
                          </div>
                        </div>

                        <div className="col-span-11 sm:col-span-1 text-left">
                          <div className="text-[10px] text-slate-400 font-bold">الإجمالي</div>
                          <div className="text-xs font-black text-indigo-900 mt-1 font-mono">
                            {lineTotal.toLocaleString('ar-EG')} ج.م
                          </div>
                        </div>

                        <div className="col-span-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="حذف البند"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Serials Chips */}
                      {item.serial_numbers && item.serial_numbers.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/60 flex flex-wrap gap-1">
                          {item.serial_numbers.map((sn, sni) => (
                            <span key={sni} className="px-2 py-0.5 bg-white border border-indigo-200 text-indigo-800 rounded-md font-mono text-[10px] font-bold">
                              {sn}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">سبب المرتجع وملاحظات:</label>
            <textarea
              rows="2"
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              placeholder="مثال: عيب مصنعي، استبدال بضاعة، اتفاق مع المورد..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>

          {/* Total & Submit */}
          <div className="bg-slate-900 text-white p-4 rounded-2xl flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 block">إجمالي قيمة المرتجع المستردة</span>
              <span className="text-lg font-black text-emerald-400 font-mono">
                {totalRefundAmount.toLocaleString('ar-EG')} ج.م
              </span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsNewReturnOpen(false)}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting || items.length === 0}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer"
              >
                {submitting ? 'جاري الحفظ...' : 'تأكيد وإصدار إشعار المرتجع'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: DETAILS & PRINT */}
      <Modal
        isOpen={Boolean(selectedReturn)}
        onClose={() => setSelectedReturn(null)}
        title={selectedReturn ? `إشعار مرتجع مشتريات: ${selectedReturn.return_number}` : 'تفاصيل المرتجع'}
        maxWidth="max-w-2xl"
      >
        {selectedReturn && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
              <div>
                <span className="text-slate-400 block">المورد المسترجع إليه:</span>
                <span className="font-bold text-slate-800">{selectedReturn.supplier_name}</span>
                {selectedReturn.supplier_phone && (
                  <span className="text-slate-400 font-mono block">{selectedReturn.supplier_phone}</span>
                )}
              </div>
              <div>
                <span className="text-slate-400 block">طريقة التسوية:</span>
                <span className="font-bold text-indigo-700">
                  {selectedReturn.refund_method === 'balance_deduction' ? 'خصم من رصيد المورد' : 'استرداد نقدي'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">تاريخ العملية:</span>
                <span className="font-mono text-slate-800">
                  {new Date(selectedReturn.created_at).toLocaleString('ar-EG')}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">المسؤول عن العملية:</span>
                <span className="font-bold text-slate-800">{selectedReturn.created_by_name || 'الإدارة'}</span>
              </div>
            </div>

            {/* Table of items */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 font-bold text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-3">الصنف والسيريال</th>
                    <th className="py-2.5 px-3 text-center">المخزن</th>
                    <th className="py-2.5 px-3 text-center">الكمية</th>
                    <th className="py-2.5 px-3 text-center">التكلفة</th>
                    <th className="py-2.5 px-3 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(selectedReturn.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{it.product_name}</div>
                        {it.serial_numbers && it.serial_numbers.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {it.serial_numbers.map((sn, sni) => (
                              <span key={sni} className="px-1.5 py-0.2 bg-indigo-50 text-indigo-700 rounded font-mono text-[10px] border border-indigo-100">
                                {sn}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="text-[10px] font-bold text-slate-600">
                          {it.warehouse === 'side' ? 'المخزن الجانبي' : 'المقر الرئيسي'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold">{it.quantity}</td>
                      <td className="py-2.5 px-3 text-center font-mono">{Number(it.unit_cost).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2.5 px-3 text-left font-black font-mono text-indigo-900">
                        {(Number(it.quantity) * Number(it.unit_cost)).toLocaleString('ar-EG')} ج.م
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-indigo-50 p-3 rounded-xl border border-indigo-100 flex items-center justify-between text-xs font-bold">
              <span className="text-indigo-900">إجمالي المبلغ المسترد:</span>
              <span className="font-mono text-indigo-950 font-black text-sm">
                {Number(selectedReturn.total_amount).toLocaleString('ar-EG')} ج.م
              </span>
            </div>

            {selectedReturn.notes && (
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
                <b>ملاحظات: </b> {selectedReturn.notes}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => printPurchaseReturnReceipt(selectedReturn)}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة إشعار المرتجع</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Camera Barcode Scanner */}
      <QRScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={async (scannedSerial) => {
          setIsScannerOpen(false);
          if (scannedSerial) {
            await handleLookupSerial(scannedSerial);
          }
        }}
        title="مسح سيريال الجهاز لإرجاعه للمورد الأصلي"
      />

    </div>
  );
}
