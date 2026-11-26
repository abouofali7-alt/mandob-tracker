import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { 
  Tag, Plus, Search, Filter, CheckCircle2, XCircle, 
  Trash2, Edit3, Users, UserCheck, Calendar, Percent, 
  DollarSign, AlertCircle, Sparkles, RefreshCw, Copy, Check
} from 'lucide-react';

export default function PromotionsPage() {
  const [promotions, setPromotions] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [stats, setStats] = useState({
    total_promotions: 0,
    active_promotions: 0,
    general_promotions: 0,
    specific_promotions: 0,
    total_used_count: 0
  });

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [copiedCode, setCopiedCode] = useState(null);

  const initialForm = {
    name: '',
    code: '',
    target_type: 'all',
    customer_id: '',
    discount_type: 'percentage',
    discount_value: '',
    min_subtotal: '',
    max_discount_amount: '',
    start_date: '',
    end_date: '',
    max_usage_limit: '',
    notes: '',
    is_active: 1
  };
  const [formData, setFormData] = useState(initialForm);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [promosRes, custRes] = await Promise.all([
        api.getPromotions(),
        api.getCustomers()
      ]);
      if (promosRes.success) {
        setPromotions(promosRes.promotions || []);
        if (promosRes.stats) setStats(promosRes.stats);
      }
      if (custRes.success) {
        setCustomers(custRes.customers || []);
      }
    } catch (err) {
      console.error('Error loading promotions:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenModal = (promo = null) => {
    setModalError('');
    if (promo) {
      setEditingPromo(promo);
      setFormData({
        name: promo.name || '',
        code: promo.code || '',
        target_type: promo.target_type || 'all',
        customer_id: promo.customer_id || '',
        discount_type: promo.discount_type || 'percentage',
        discount_value: promo.discount_value != null ? promo.discount_value : '',
        min_subtotal: promo.min_subtotal != null ? promo.min_subtotal : '',
        max_discount_amount: promo.max_discount_amount != null ? promo.max_discount_amount : '',
        start_date: promo.start_date ? promo.start_date.split('T')[0] : '',
        end_date: promo.end_date ? promo.end_date.split('T')[0] : '',
        max_usage_limit: promo.max_usage_limit != null ? promo.max_usage_limit : '',
        notes: promo.notes || '',
        is_active: promo.is_active != null ? promo.is_active : 1
      });
    } else {
      setEditingPromo(null);
      setFormData(initialForm);
    }
    setIsModalOpen(true);
  };

  const handleSavePromo = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!formData.name.trim()) {
      setModalError('يرجى إدخال اسم العرض أو الخصم');
      return;
    }
    if (Number(formData.discount_value) <= 0) {
      setModalError('يرجى تحديد قيمة خصم صحيحة أكبر من صفر');
      return;
    }
    if (formData.target_type === 'specific' && !formData.customer_id) {
      setModalError('يرجى اختيار العميل المستهدف لهذا الخصم المخصص');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        code: formData.code ? formData.code.trim().toUpperCase() : null,
        target_type: formData.target_type,
        customer_id: formData.target_type === 'specific' ? Number(formData.customer_id) : null,
        discount_type: formData.discount_type,
        discount_value: Number(formData.discount_value),
        min_subtotal: formData.min_subtotal ? Number(formData.min_subtotal) : 0,
        max_discount_amount: formData.max_discount_amount ? Number(formData.max_discount_amount) : null,
        start_date: formData.start_date || null,
        end_date: formData.end_date || null,
        max_usage_limit: formData.max_usage_limit ? Number(formData.max_usage_limit) : null,
        notes: formData.notes ? formData.notes.trim() : '',
        is_active: formData.is_active
      };

      if (editingPromo) {
        await api.updatePromotion(editingPromo.id, payload);
      } else {
        await api.createPromotion(payload);
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err) {
      console.error(err);
      setModalError(err.message || 'حدث خطأ أثناء حفظ العرض');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePromo = async (promo) => {
    try {
      await api.togglePromotion(promo.id);
      await loadData();
    } catch (err) {
      alert(err.message || 'فشل تغيير حالة العرض');
    }
  };

  const handleDeletePromo = async (promo) => {
    if (!window.confirm(`هل أنت متأكد من حذف العرض "${promo.name}"؟`)) return;
    try {
      await api.deletePromotion(promo.id);
      await loadData();
    } catch (err) {
      alert(err.message || 'فشل حذف العرض');
    }
  };

  const handleCopyCode = (code) => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const filteredPromotions = promotions.filter(p => {
    const matchSearch = 
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.code && p.code.toLowerCase().includes(search.toLowerCase())) ||
      (p.customer_name && p.customer_name.toLowerCase().includes(search.toLowerCase()));
    if (!matchSearch) return false;
    if (filterType === 'general') return p.target_type === 'all';
    if (filterType === 'specific') return p.target_type === 'specific';
    if (filterType === 'active') return p.is_active === 1;
    return true;
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-800 flex items-center gap-2.5">
            <Tag className="w-6 h-6 text-rose-600" />
            عروض وخصومات العملاء (عامة ومخصصة)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            إنشاء حملات الخصومات الترويجية لجميع العملاء أو منح عروض خاصة لعميل معين مع التطبيق التلقائي في الكاشير.
          </p>
        </div>

        <button
          onClick={() => handleOpenModal()}
          className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-2xl text-xs shadow-lg shadow-rose-500/20 transition-all flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة عرض / خصم جديد</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 shrink-0">
            <Tag className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-bold">إجمالي العروض</div>
            <div className="text-lg font-black text-slate-800">{stats.total_promotions}</div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-bold">العروض النشطة</div>
            <div className="text-lg font-black text-emerald-600">{stats.active_promotions}</div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-bold">عروض عامة (الكل)</div>
            <div className="text-lg font-black text-blue-600">{stats.general_promotions}</div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 flex items-center justify-center text-purple-600 shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-bold">عروض لعملاء محددين</div>
            <div className="text-lg font-black text-purple-600">{stats.specific_promotions}</div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between items-center gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {[
            { id: 'all', label: 'كافة العروض' },
            { id: 'general', label: 'عامة للجميع' },
            { id: 'specific', label: 'مخصصة لعميل' },
            { id: 'active', label: 'النشطة فقط' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilterType(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                filterType === tab.id
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، الكود، أو العميل..."
            className="w-full p-2.5 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-rose-500"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
        </div>
      </div>

      {/* Promotions Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center min-h-[300px]">
            <div className="w-8 h-8 border-4 border-rose-600 border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : filteredPromotions.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-500">
              <Tag className="w-8 h-8" />
            </div>
            <h3 className="font-bold text-slate-800 text-sm">لا توجد عروض ترويجية تطابق البحث</h3>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              يمكنك إنشاء عرض ترويجي جديد الآن لمنح خصومات ونسب للعملاء وتحفيز المبيعات.
            </p>
            <button
              onClick={() => handleOpenModal()}
              className="px-5 py-2 bg-rose-600 text-white font-bold rounded-xl text-xs cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة أول عرض</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50/80 text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-4">العرض الترويجي</th>
                  <th className="p-4">نطاق الاستهداف</th>
                  <th className="p-4">قيمة الخصم</th>
                  <th className="p-4">الحد الأدنى للفاتورة</th>
                  <th className="p-4 text-center">مرات الاستخدام</th>
                  <th className="p-4">تاريخ الصلاحية</th>
                  <th className="p-4 text-center">الحالة</th>
                  <th className="p-4 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {filteredPromotions.map((promo) => {
                  const isExpired = promo.end_date && new Date(promo.end_date) < new Date();
                  const isLimitReached = promo.max_usage_limit && promo.used_count >= promo.max_usage_limit;

                  return (
                    <tr key={promo.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="p-4">
                        <div className="font-bold text-slate-900 text-sm">{promo.name}</div>
                        {promo.code ? (
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="font-mono text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-bold">
                              {promo.code}
                            </span>
                            <button
                              onClick={() => handleCopyCode(promo.code)}
                              className="text-slate-400 hover:text-slate-600 cursor-pointer"
                              title="نسخ الكود"
                            >
                              {copiedCode === promo.code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : null}
                        {promo.notes && (
                          <div className="text-[10px] text-slate-400 mt-0.5">{promo.notes}</div>
                        )}
                      </td>

                      <td className="p-4">
                        {promo.target_type === 'all' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/60">
                            <Users className="w-3.5 h-3.5" />
                            <span>عام لكافة العملاء</span>
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200/60">
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>عميل محدد</span>
                            </span>
                            <div className="font-bold text-slate-800 text-[11px]">
                              {promo.customer_name || 'عميل محدد'}
                            </div>
                            {promo.customer_business && (
                              <div className="text-[10px] text-slate-400">{promo.customer_business}</div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-4">
                        <div className="font-black text-rose-600 text-sm">
                          {promo.discount_type === 'percentage'
                            ? `${promo.discount_value}%`
                            : `${Number(promo.discount_value).toLocaleString('ar-EG')} ج.م`}
                        </div>
                        {promo.discount_type === 'percentage' && promo.max_discount_amount > 0 && (
                          <div className="text-[10px] text-slate-400">
                            بحد أقصى {Number(promo.max_discount_amount).toLocaleString('ar-EG')} ج.م
                          </div>
                        )}
                      </td>

                      <td className="p-4">
                        {promo.min_subtotal > 0 ? (
                          <span className="text-slate-800 font-bold">
                            {Number(promo.min_subtotal).toLocaleString('ar-EG')} ج.م
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">بدون حد أدنى</span>
                        )}
                      </td>

                      <td className="p-4 text-center">
                        <span className="font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg">
                          {promo.used_count || 0}
                          {promo.max_usage_limit ? ` / ${promo.max_usage_limit}` : ''}
                        </span>
                      </td>

                      <td className="p-4">
                        {promo.start_date || promo.end_date ? (
                          <div className="text-[11px] space-y-0.5">
                            {promo.start_date && <div>من: {new Date(promo.start_date).toLocaleDateString('ar-EG')}</div>}
                            {promo.end_date && (
                              <div className={isExpired ? 'text-rose-600 font-bold' : ''}>
                                إلى: {new Date(promo.end_date).toLocaleDateString('ar-EG')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px]">دائم (بدون تاريخ انتهاء)</span>
                        )}
                      </td>

                      <td className="p-4 text-center">
                        {isExpired ? (
                          <span className="px-2.5 py-1 bg-amber-50 text-amber-700 rounded-lg font-bold text-[10px]">
                            منتهي الصلاحية
                          </span>
                        ) : isLimitReached ? (
                          <span className="px-2.5 py-1 bg-amber-50 text-amber-700 rounded-lg font-bold text-[10px]">
                            اكتمل الحد
                          </span>
                        ) : promo.is_active ? (
                          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg font-bold text-[10px]">
                            نشط وفعال
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 bg-slate-100 text-slate-500 rounded-lg font-bold text-[10px]">
                            متوقف
                          </span>
                        )}
                      </td>

                      <td className="p-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => handleTogglePromo(promo)}
                            title={promo.is_active ? 'تعطيل العرض' : 'تفعيل العرض'}
                            className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                              promo.is_active
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-600 hover:bg-emerald-100'
                                : 'bg-slate-50 border-slate-200 text-slate-400 hover:bg-slate-100'
                            }`}
                          >
                            <Sparkles className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleOpenModal(promo)}
                            title="تعديل العرض"
                            className="p-1.5 bg-blue-50 border border-blue-200 text-blue-600 rounded-lg hover:bg-blue-100 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleDeletePromo(promo)}
                            title="حذف العرض"
                            className="p-1.5 bg-rose-50 border border-rose-200 text-rose-600 rounded-lg hover:bg-rose-100 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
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

      {/* Create / Edit Promotion Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl p-6 max-w-xl w-full border border-slate-200 shadow-2xl space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                <Tag className="w-5 h-5 text-rose-600" />
                <span>{editingPromo ? 'تعديل بيانات العرض الترويجي' : 'إضافة عرض / خصم جديد'}</span>
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSavePromo} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم العرض الترويجي <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="مثال: خصم عملاء الجمعة البيضاء 15% أو خصم خاص للشركات"
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-rose-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    كود الخصم الترويجي (Promo Code)
                  </label>
                  <input
                    type="text"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                    placeholder="مثال: VIP10 أو SUMMER2026"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-rose-500 uppercase"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">اختياري - يتيح التطبيق بالكود في الكاشير</span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نطاق استهداف العرض <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.target_type}
                    onChange={(e) => setFormData({ ...formData, target_type: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-rose-500 cursor-pointer"
                  >
                    <option value="all">عام لجميع العملاء (General All)</option>
                    <option value="specific">مخصص لعميل معين بعينه (Specific Customer)</option>
                  </select>
                </div>
              </div>

              {formData.target_type === 'specific' && (
                <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2">
                  <label className="block text-xs font-bold text-purple-900">
                    اختر العميل المستهدف بالخصم <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.customer_id}
                    onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })}
                    className="w-full p-3 bg-white border border-purple-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-purple-500 cursor-pointer"
                  >
                    <option value="">-- اضغط لاختيار العميل --</option>
                    {customers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.business_name ? `(${c.business_name})` : ''} {c.is_offer_eligible ? '✨ (مؤهل للعروض)' : ''} - {c.phone}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نوع الخصم <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, discount_type: 'percentage' })}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        formData.discount_type === 'percentage'
                          ? 'border-rose-600 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Percent className="w-3.5 h-3.5" />
                      <span>نسبة مئوية %</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, discount_type: 'fixed' })}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        formData.discount_type === 'fixed'
                          ? 'border-rose-600 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>مبلغ ثابت ج.م</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    قيمة الخصم ({formData.discount_type === 'percentage' ? '%' : 'ج.م'}) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={formData.discount_value}
                    onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })}
                    placeholder={formData.discount_type === 'percentage' ? 'مثال: 15' : 'مثال: 100'}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-rose-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الحد الأدنى لقيمة الفاتورة (ج.م)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={formData.min_subtotal}
                    onChange={(e) => setFormData({ ...formData, min_subtotal: e.target.value })}
                    placeholder="مثال: 500 (0 يعني أي فاتورة)"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                  />
                </div>

                {formData.discount_type === 'percentage' ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الحد الأقصى لمبلغ الخصم (ج.م)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={formData.max_discount_amount}
                      onChange={(e) => setFormData({ ...formData, max_discount_amount: e.target.value })}
                      placeholder="مثال: 200 (اختياري لتقييد النسبة)"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الحد الأقصى لمرات الاستخدام
                    </label>
                    <input
                      type="number"
                      value={formData.max_usage_limit}
                      onChange={(e) => setFormData({ ...formData, max_usage_limit: e.target.value })}
                      placeholder="مثال: 50 مرة (فارغ يعني بلا حدود)"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ البدء</label>
                  <input
                    type="date"
                    value={formData.start_date}
                    onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الانتهاء</label>
                  <input
                    type="date"
                    value={formData.end_date}
                    onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">شروط وملاحظات العرض</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="ملاحظات تظهر للكاشير أو المحاسب..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-7 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs shadow-lg shadow-rose-500/20 transition-all cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'جاري الحفظ...' : editingPromo ? 'حفظ التعديلات' : 'إضافة العرض الآن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
