import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, History, Search, RefreshCw, Calendar, Tag, User, 
  ArrowUpRight, ArrowDownRight, Filter, AlertCircle, FileText 
} from 'lucide-react';
import { api } from '../services/api';
import { useDebounce } from '../hooks/useDebounce';

export default function PriceHistoryModal({
  isOpen,
  onClose,
  products = []
}) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [selectedProductId, setSelectedProductId] = useState('all');

  const loadHistory = async () => {
    setLoading(true);
    setError('');
    try {
      let params = '?limit=200';
      if (selectedProductId !== 'all') {
        params += `&product_id=${selectedProductId}`;
      }
      const res = await api.getPriceHistory(params);
      if (res.success) {
        setHistory(res.history || []);
      } else {
        setError(res.message || 'فشل في تحميل السجل');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadHistory();
    }
  }, [isOpen, selectedProductId]);

  const filteredHistory = useMemo(() => {
    if (!debouncedSearch.trim()) return history;
    const q = debouncedSearch.trim().toLowerCase();
    return history.filter(item => {
      const matchName = item.product_name?.toLowerCase().includes(q);
      const matchCode = item.product_code?.toLowerCase().includes(q);
      const matchReason = item.reason?.toLowerCase().includes(q);
      const matchUser = item.user_name?.toLowerCase().includes(q);
      return matchName || matchCode || matchReason || matchUser;
    });
  }, [history, debouncedSearch]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
              <History className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <h2 className="text-base font-black flex items-center gap-2">
                <span>سجل وتاريخ تعديلات أسعار المنتجات</span>
                <span className="text-[10px] bg-indigo-500/30 text-indigo-200 px-2.5 py-0.5 rounded-full font-bold">
                  {history.length} حركة مسجلة
                </span>
              </h2>
              <p className="text-[11px] text-slate-300 mt-0.5">
                أرشيف تدقيق شامل لكافة حركات تعديل أسعار القطاعي والجملة (التاريخ، الأسعار قبل وبعد، والمسؤول)
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button
              onClick={loadHistory}
              disabled={loading}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="تحديث السجل"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button 
              onClick={onClose}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar & Filters */}
        <div className="p-4 bg-slate-50 border-b border-slate-200/80 flex flex-col sm:flex-row items-center gap-3 shrink-0">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم المنتج، كود الصنف، السبب، أو المسؤول..."
              className="w-full pr-10 pl-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-auto shrink-0 flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 cursor-pointer w-full sm:w-64"
            >
              <option value="all">-- كل المنتجات والأصناف --</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </div>
        </div>

        {/* Table Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl flex items-center gap-2 mb-3">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-20 text-center text-slate-400 text-xs font-bold flex flex-col items-center justify-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
              <span>جاري استرجاع سجل تعديلات الأسعار...</span>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="py-20 text-center text-slate-400 text-xs flex flex-col items-center justify-center space-y-2">
              <FileText className="w-10 h-10 text-slate-300" />
              <span className="font-bold text-slate-600">لا توجد حركات تعديل أسعار مسجلة</span>
              <span className="text-[11px] text-slate-400">أي تعديل يتم إجراؤه على أسعار المنتجات سيُسجل هنا تلقائياً</span>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-3.5">التاريخ والوقت</th>
                    <th className="py-3 px-3.5">المنتج والصنف</th>
                    <th className="py-3 px-3.5 text-center">سعر القطاعي (قبل ➔ بعد)</th>
                    <th className="py-3 px-3.5 text-center">سعر الجملة (قبل ➔ بعد)</th>
                    <th className="py-3 px-3.5 text-center">نوع التعديل</th>
                    <th className="py-3 px-3.5">المسؤول</th>
                    <th className="py-3 px-3.5">السبب والملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {filteredHistory.map((item) => {
                    const retailDiff = item.new_retail_price - item.old_retail_price;
                    const wholesaleDiff = item.new_wholesale_price - item.old_wholesale_price;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* Date */}
                        <td className="py-3 px-3.5 text-slate-500 font-mono whitespace-nowrap">
                          {new Date(item.created_at).toLocaleString('ar-EG', {
                            year: 'numeric',
                            month: 'numeric',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>

                        {/* Product */}
                        <td className="py-3 px-3.5">
                          <div className="font-bold text-slate-900">{item.product_name}</div>
                          <div className="font-mono text-[10px] text-slate-400">{item.product_code}</div>
                        </td>

                        {/* Retail Price Old -> New */}
                        <td className="py-3 px-3.5 text-center font-mono whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="text-slate-400 line-through">{Number(item.old_retail_price).toFixed(2)}</span>
                            <span>➔</span>
                            <span className="font-black text-slate-800">{Number(item.new_retail_price).toFixed(2)} ج.م</span>
                          </div>
                          {Math.abs(retailDiff) > 0.001 && (
                            <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded mt-0.5 ${
                              retailDiff > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                            }`}>
                              {retailDiff > 0 ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                              <span>{retailDiff > 0 ? `+${retailDiff.toFixed(2)}` : retailDiff.toFixed(2)}</span>
                            </span>
                          )}
                        </td>

                        {/* Wholesale Price Old -> New */}
                        <td className="py-3 px-3.5 text-center font-mono whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="text-slate-400 line-through">{Number(item.old_wholesale_price || item.old_retail_price).toFixed(2)}</span>
                            <span>➔</span>
                            <span className="font-black text-indigo-700">{Number(item.new_wholesale_price).toFixed(2)} ج.م</span>
                          </div>
                          {Math.abs(wholesaleDiff) > 0.001 && (
                            <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded mt-0.5 ${
                              wholesaleDiff > 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'
                            }`}>
                              {wholesaleDiff > 0 ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                              <span>{wholesaleDiff > 0 ? `+${wholesaleDiff.toFixed(2)}` : wholesaleDiff.toFixed(2)}</span>
                            </span>
                          )}
                        </td>

                        {/* Change Type */}
                        <td className="py-3 px-3.5 text-center whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.change_type === 'all' 
                              ? 'bg-purple-100 text-purple-800' 
                              : item.change_type === 'single'
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-blue-100 text-blue-800'
                          }`}>
                            {item.change_type === 'all' ? 'شامل المنظومة' : (item.change_type === 'single' ? 'تعديل فردي' : 'تعديل جماعي')}
                          </span>
                        </td>

                        {/* User */}
                        <td className="py-3 px-3.5 font-bold text-slate-700 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <User className="w-3 h-3 text-slate-400" />
                            <span>{item.user_name || 'المدير'}</span>
                          </div>
                        </td>

                        {/* Reason */}
                        <td className="py-3 px-3.5 text-slate-600 max-w-xs truncate" title={item.reason}>
                          {item.reason || '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-bold text-slate-500 shrink-0">
          <span>إجمالي المعروض: {filteredHistory.length} سجل</span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
