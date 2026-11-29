import React, { useState, useMemo } from 'react';
import { 
  X, ArrowUpDown, Percent, DollarSign, AlertCircle, CheckCircle2, 
  Sparkles, Layers, Building2, HelpCircle, Eye, RefreshCw 
} from 'lucide-react';
import { api } from '../services/api';
import SearchableSelect from './SearchableSelect';

export default function BulkPriceUpdateModal({
  isOpen,
  onClose,
  products = [],
  selectedProductIds = [],
  departments = [],
  onSuccess
}) {
  const [targetScope, setTargetScope] = useState(selectedProductIds.length > 0 ? 'selected' : 'all');
  const [targetDept, setTargetDept] = useState(departments.length > 0 ? departments[0].name : '');
  const [applyTo, setApplyTo] = useState('both'); // 'retail' | 'wholesale' | 'both'
  const [direction, setDirection] = useState('increase'); // 'increase' | 'decrease'
  const [adjustmentMethod, setAdjustmentMethod] = useState('percentage'); // 'percentage' | 'fixed'
  const [adjustmentValue, setAdjustmentValue] = useState('');
  const [rounding, setRounding] = useState('none'); // 'none' | 'integer' | 'round_5' | 'round_10'
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Target products based on scope
  const targetProducts = useMemo(() => {
    if (targetScope === 'selected') {
      const set = new Set(selectedProductIds);
      return products.filter(p => set.has(p.id));
    }
    if (targetScope === 'department') {
      return products.filter(p => (p.department || '').trim() === targetDept.trim());
    }
    return products;
  }, [targetScope, targetDept, products, selectedProductIds]);

  // Rounding helper
  const roundPrice = (price, roundMode) => {
    if (roundMode === 'integer') return Math.round(price);
    if (roundMode === 'round_5') return Math.round(price / 5) * 5;
    if (roundMode === 'round_10') return Math.round(price / 10) * 10;
    return Math.round(price * 100) / 100;
  };

  // Preview calculations for sample products
  const previewProducts = useMemo(() => {
    const val = Number(adjustmentValue) || 0;
    const factor = direction === 'decrease' ? -val : val;

    const calc = (oldPrice) => {
      const pOld = Number(oldPrice) || 0;
      if (val === 0) return pOld;
      let pNew = pOld;
      if (adjustmentMethod === 'percentage') {
        pNew = pOld + (pOld * (factor / 100));
      } else {
        pNew = pOld + factor;
      }
      return Math.max(0, roundPrice(pNew, rounding));
    };

    return targetProducts.slice(0, 5).map(p => {
      const oldRetail = Number(p.unit_price) || 0;
      const oldWholesale = Number(p.wholesale_price && p.wholesale_price > 0 ? p.wholesale_price : p.unit_price);
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        oldRetail,
        newRetail: applyTo === 'retail' || applyTo === 'both' ? calc(oldRetail) : oldRetail,
        oldWholesale,
        newWholesale: applyTo === 'wholesale' || applyTo === 'both' ? calc(oldWholesale) : oldWholesale
      };
    });
  }, [targetProducts, adjustmentValue, direction, adjustmentMethod, rounding, applyTo]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const val = Number(adjustmentValue);
    if (isNaN(val) || val <= 0) {
      setError('يرجى إدخال قيمة صحيحة وموجبة لمقدار التعديل');
      return;
    }

    if (targetProducts.length === 0) {
      setError('لا توجد أصناف مطابقة للنطاق المحدد لتطبيق التعديل عليها');
      return;
    }

    const signedVal = direction === 'decrease' ? -Math.abs(val) : Math.abs(val);

    setSubmitting(true);
    try {
      const res = await api.bulkUpdatePrices({
        target_type: targetScope === 'selected' ? 'selected' : (targetScope === 'department' ? 'department' : 'all'),
        product_ids: targetScope === 'selected' ? selectedProductIds : [],
        department: targetScope === 'department' ? targetDept : null,
        apply_to: applyTo,
        adjustment_method: adjustmentMethod,
        adjustment_value: signedVal,
        rounding,
        reason: reason.trim() || `تعديل أسعار ${targetProducts.length} منتج (${direction === 'increase' ? 'زيادة' : 'تخفيض'} ${val}${adjustmentMethod === 'percentage' ? '%' : ' ج.م'})`
      });

      if (res.success) {
        if (onSuccess) onSuccess(res);
        onClose();
      } else {
        setError(res.message || 'فشل في تحديث الأسعار');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالخادم أثناء تحديث الأسعار');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center">
              <ArrowUpDown className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base font-black flex items-center gap-2">
                <span>تعديل وتحديث أسعار المنتجات</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">
                  فردي • جماعي • شامل
                </span>
              </h2>
              <p className="text-[11px] text-white/80 mt-0.5">
                تعديل أسعار القطاعي والجملة بنسبة مئوية أو بمبلغ ثابت مع التوثيق بالسجل التاريخي
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content & Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-right flex-1">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Scope Selection */}
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <span>١. نطاق تطبيق التعديل:</span>
              <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded-full">
                سيتم التأثير على ({targetProducts.length}) صنف
              </span>
            </label>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                disabled={selectedProductIds.length === 0}
                onClick={() => setTargetScope('selected')}
                className={`p-3 rounded-2xl font-bold border transition-all text-center cursor-pointer ${
                  targetScope === 'selected'
                    ? 'bg-blue-50 border-blue-500 text-blue-800 shadow-xs ring-2 ring-blue-500/20'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed'
                }`}
              >
                <div className="font-black text-sm">{selectedProductIds.length}</div>
                <div className="text-[11px] mt-0.5">المحدد يدوياً بالجدول</div>
              </button>

              <button
                type="button"
                onClick={() => setTargetScope('department')}
                className={`p-3 rounded-2xl font-bold border transition-all text-center cursor-pointer ${
                  targetScope === 'department'
                    ? 'bg-blue-50 border-blue-500 text-blue-800 shadow-xs ring-2 ring-blue-500/20'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <div className="font-black text-sm">🏢 قسم محدد</div>
                <div className="text-[11px] mt-0.5">جميع منتجات قسم معين</div>
              </button>

              <button
                type="button"
                onClick={() => setTargetScope('all')}
                className={`p-3 rounded-2xl font-bold border transition-all text-center cursor-pointer ${
                  targetScope === 'all'
                    ? 'bg-blue-50 border-blue-500 text-blue-800 shadow-xs ring-2 ring-blue-500/20'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <div className="font-black text-sm">{products.length}</div>
                <div className="text-[11px] mt-0.5">جميع منتجات المنظومة</div>
              </button>
            </div>

            {targetScope === 'department' && (
              <div className="pt-1">
                <SearchableSelect
                  options={departments.map(d => ({ value: d.name, label: `قسم: ${d.name}` }))}
                  value={targetDept}
                  onChange={(val) => setTargetDept(val || '')}
                  placeholder="-- اختر القسم المستهدف --"
                  searchPlaceholder="ابحث في الأقسام..."
                  clearable={false}
                />
              </div>
            )}
          </div>

          {/* 2. Target Price Types (Retail, Wholesale, or Both) */}
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800">٢. تطبيق التعديل على:</label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {[
                { id: 'both', label: 'كلاهما (قطاعي وجملة)' },
                { id: 'retail', label: 'سعر القطاعي فقط' },
                { id: 'wholesale', label: 'سعر الجملة فقط' }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setApplyTo(opt.id)}
                  className={`py-2 px-3 rounded-xl font-bold border transition-all cursor-pointer text-center text-xs ${
                    applyTo === opt.id
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-800 shadow-xs font-black'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Adjustment Settings (Direction, Method, Value, Rounding) */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
            <div className="text-xs font-black text-slate-800">٣. طريقة وقيمة التعديل:</div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* Direction (Increase / Decrease) */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">اتجاه التعديل:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDirection('increase')}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                      direction === 'increase'
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    📈 زيادة في السعر (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('decrease')}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                      direction === 'decrease'
                        ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    📉 تخفيض في السعر (-)
                  </button>
                </div>
              </div>

              {/* Method (Percentage / Fixed EGP) */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">طريقة الحساب:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAdjustmentMethod('percentage')}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      adjustmentMethod === 'percentage'
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Percent className="w-3.5 h-3.5" />
                    <span>نسبة مئوية (%)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustmentMethod('fixed')}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      adjustmentMethod === 'fixed'
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>مبلغ مالي (ج.م)</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Value Input */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  {adjustmentMethod === 'percentage' ? 'نسبة التعديل المئوية (%):' : 'المبلغ المالي المضاف أو المخصوم (ج.م):'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder={adjustmentMethod === 'percentage' ? 'مثال: 10 (تعني 10%)' : 'مثال: 50 (تعني 50 جنيه)'}
                  value={adjustmentValue}
                  onChange={(e) => setAdjustmentValue(e.target.value)}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-500 text-center"
                />
              </div>

              {/* Rounding Dropdown */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">قواعد التقريب الذكي:</label>
                <SearchableSelect
                  options={[
                    { value: 'none', label: 'بدون تقريب (كسور عادية)' },
                    { value: 'integer', label: 'لأقرب جنيه صحيح (بدون قروش)' },
                    { value: 'round_5', label: 'لأقرب ٥ جنيهات (مضاعفات الـ 5)' },
                    { value: 'round_10', label: 'لأقرب ١٠ جنيهات (مضاعفات الـ 10)' }
                  ]}
                  value={rounding}
                  onChange={(val) => setRounding(val || 'none')}
                  placeholder="-- اختر قاعدة التقريب --"
                  searchPlaceholder="ابحث في القواعد..."
                  clearable={false}
                />
              </div>
            </div>
          </div>

          {/* 4. Live Preview Table */}
          {previewProducts.length > 0 && Number(adjustmentValue) > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-indigo-600" />
                <span>معاينة حية لتغير الأسعار (نماذج من الأصناف المختارة):</span>
              </div>
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                    <tr>
                      <th className="py-2 px-3">الصنف</th>
                      {(applyTo === 'retail' || applyTo === 'both') && (
                        <th className="py-2 px-3 text-center">سعر القطاعي</th>
                      )}
                      {(applyTo === 'wholesale' || applyTo === 'both') && (
                        <th className="py-2 px-3 text-center">سعر الجملة</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {previewProducts.map(p => (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-sans font-bold text-slate-800 truncate max-w-[160px]">{p.name}</td>
                        {(applyTo === 'retail' || applyTo === 'both') && (
                          <td className="py-2 px-3 text-center">
                            <span className="text-slate-400 line-through mr-1">{p.oldRetail}</span>
                            <span className={`font-black ${direction === 'increase' ? 'text-emerald-700' : 'text-rose-700'}`}>
                              ➔ {p.newRetail} ج.م
                            </span>
                          </td>
                        )}
                        {(applyTo === 'wholesale' || applyTo === 'both') && (
                          <td className="py-2 px-3 text-center">
                            <span className="text-slate-400 line-through mr-1">{p.oldWholesale}</span>
                            <span className={`font-black ${direction === 'increase' ? 'text-indigo-700' : 'text-amber-700'}`}>
                              ➔ {p.newWholesale} ج.م
                            </span>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5. Reason for History Audit */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 block">
              سبب وملاحظات التعديل (تُسجل تلقائياً في سجل وتاريخ الأسعار):
            </label>
            <input
              type="text"
              placeholder="مثال: زيادة أسعار الموردين، تخفيضات موسمية، عروض شهرية..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:border-blue-500"
            />
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || targetProducts.length === 0}
              className="px-6 py-2.5 rounded-xl text-xs font-black text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-500/20 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>جاري تحديث الأسعار وتسجيل السجل...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تأكيد وتطبيق التعديل ({targetProducts.length} صنف)</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
