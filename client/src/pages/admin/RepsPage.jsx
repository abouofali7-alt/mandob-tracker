import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  Users, Plus, Search, Edit2, Trash2, Phone, KeyRound, 
  UserCheck, Shield, CheckCircle2, Briefcase, DollarSign, Percent, Info, Wallet
} from 'lucide-react';

export default function RepsPage() {
  const [reps, setReps] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [employmentFilter, setEmploymentFilter] = useState('all'); // 'all' | 'salary' | 'piece_rate'
  const debouncedSearch = useDebounce(search, 300);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRep, setEditingRep] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    password: '',
    phone: '',
    status: 'active',
    employee_id: '',
    employment_type: 'salary',
    default_commission_type: 'fixed',
    default_commission_value: 0
  });
  const [error, setError] = useState('');

  const loadReps = async () => {
    try {
      const [res, empRes] = await Promise.all([
        api.getReps(),
        api.getEmployees().catch(() => ({ success: false, employees: [] }))
      ]);
      if (res.success) setReps(res.reps);
      if (empRes?.success) setEmployees(empRes.employees || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReps();
  }, []);

  const handleOpenAdd = () => {
    setEditingRep(null);
    setFormData({
      name: '',
      username: `rep_${Math.floor(10 + Math.random() * 90)}`,
      password: '',
      phone: '',
      status: 'active',
      employee_id: '',
      employment_type: 'salary',
      default_commission_type: 'fixed',
      default_commission_value: 0
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (rep) => {
    setEditingRep(rep);
    setFormData({
      name: rep.name,
      username: rep.username,
      password: '',
      phone: rep.phone || '',
      status: rep.status || 'active',
      employee_id: rep.employee_id ? String(rep.employee_id) : '',
      employment_type: rep.employment_type || 'salary',
      default_commission_type: rep.default_commission_type || 'fixed',
      default_commission_value: rep.default_commission_value || 0
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...formData,
        employee_id: formData.employee_id ? Number(formData.employee_id) : null,
        default_commission_value: Number(formData.default_commission_value) || 0
      };
      if (editingRep) {
        await api.updateRep(editingRep.id, payload);
      } else {
        await api.addRep(payload);
      }
      setIsModalOpen(false);
      loadReps();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من تعطيل حساب هذا المندوب؟')) return;
    try {
      const res = await api.deleteRep(id);
      if (res.success) loadReps();
    } catch (err) {
      alert(err.message);
    }
  };

  const filteredReps = reps.filter(r => {
    if (employmentFilter !== 'all' && (r.employment_type || 'salary') !== employmentFilter) {
      return false;
    }
    const q = (debouncedSearch || '').trim().toLowerCase();
    if (!q) return true;
    return (
      (r.name && r.name.toLowerCase().includes(q)) ||
      (r.username && r.username.toLowerCase().includes(q)) ||
      (r.phone && r.phone.includes(q))
    );
  });

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">إدارة حسابات المناديب</h2>
            <div className="text-xs text-slate-500">
              إنشاء حسابات تسجيل الدخول وتعيين الصلاحيات للمناديب في الميدان
            </div>
          </div>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة مندوب جديد</span>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المندوب، اسم المستخدم، أو رقم الهاتف..."
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-800"
          />
          <Search className="w-5 h-5 text-slate-400 absolute right-3 top-2.5" />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl shrink-0 overflow-x-auto text-xs">
          <button
            type="button"
            onClick={() => setEmploymentFilter('all')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
              employmentFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            الكل ({reps.length})
          </button>
          <button
            type="button"
            onClick={() => setEmploymentFilter('salary')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
              employmentFilter === 'salary'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-blue-700'
            }`}
          >
            🏛️ براتب شهري ({reps.filter(r => (r.employment_type || 'salary') === 'salary').length})
          </button>
          <button
            type="button"
            onClick={() => setEmploymentFilter('piece_rate')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
              employmentFilter === 'piece_rate'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-amber-700'
            }`}
          >
            💼 بالقطعة ({reps.filter(r => r.employment_type === 'piece_rate').length})
          </button>
        </div>
      </div>

      {/* Reps Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredReps.length === 0 ? (
          <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
            لا يوجد مناديب مطابقين للبحث أو الفلتر المحدد.
          </div>
        ) : (
          filteredReps.map((rep) => {
            const isPieceRate = rep.employment_type === 'piece_rate';
            return (
              <div key={rep.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between hover:border-slate-300 transition-all">
                <div>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm ${
                        isPieceRate ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {rep.name.slice(0, 1)}
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">{rep.name}</h3>
                        <div className="text-xs text-slate-400 font-mono">@{rep.username}</div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                        rep.is_on_trip 
                          ? 'bg-emerald-100 text-emerald-800 animate-pulse' 
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {rep.is_on_trip ? 'في أمر شغل نشط' : 'متاح'}
                      </span>
                      {isPieceRate ? (
                        <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                          <Briefcase className="w-3 h-3 text-amber-600" />
                          <span>بالقطعة</span>
                        </span>
                      ) : (
                        <span className="text-[10px] bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded-full font-bold">
                          براتب شهري
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>{rep.phone || 'غير مسجل'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      <span>الحالة: <b className={rep.status === 'active' ? 'text-emerald-600' : 'text-rose-500'}>{rep.status === 'active' ? 'نشط' : 'معطل'}</b></span>
                    </div>

                    {isPieceRate ? (
                      <div className="bg-amber-50/80 border border-amber-200/80 p-2.5 rounded-xl space-y-1">
                        <div className="flex items-center justify-between text-amber-900 font-bold">
                          <span>العمولة لكل أمر:</span>
                          <span className="font-mono text-amber-700">
                            {rep.default_commission_type === 'item_commissions'
                              ? 'حسب عمولة كل صنف 🛍️'
                              : `${rep.default_commission_value || 0} ${rep.default_commission_type === 'percent' ? '%' : 'ج.م'}`}
                          </span>
                        </div>
                        {Number(rep.piece_rate_balance || 0) > 0 && (
                          <div className="flex items-center justify-between text-emerald-700 font-bold pt-1 border-t border-amber-200/60">
                            <span className="flex items-center gap-1">
                              <Wallet className="w-3.5 h-3.5" />
                              <span>رصيد العمولات الفورية:</span>
                            </span>
                            <span className="font-mono">{Number(rep.piece_rate_balance).toFixed(2)} ج.م</span>
                          </div>
                        )}
                        <div className="text-[10px] text-amber-800/80 font-normal">
                          ⚡ لا يخضع للحضور والانصراف - يحاسب فورياً
                        </div>
                      </div>
                    ) : (
                      rep.employee_name && (
                        <div className="flex items-center gap-1.5 text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-lg font-bold">
                          <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span>الموظف: {rep.employee_name} ({rep.employee_code})</span>
                        </div>
                      )
                    )}

                    {rep.last_active && (
                      <div className="text-slate-400 text-[11px] pt-1">
                        آخر نشاط: {new Date(rep.last_active).toLocaleDateString('ar-EG')} {new Date(rep.last_active).toLocaleTimeString('ar-EG')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    onClick={() => handleOpenEdit(rep)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    onClick={() => handleDelete(rep.id)}
                    className="px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>تعطيل</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Rep Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingRep ? 'تعديل بيانات المندوب' : 'إضافة حساب مندوب جديد'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-100 text-rose-700 text-xs rounded-xl">
              {error}
            </div>
          )}

          {/* Employment Type Toggle */}
          <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 space-y-3">
            <label className="block text-xs font-bold text-slate-700">نظام العمل والتوظيف للمندوب *</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, employment_type: 'salary' })}
                className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                  formData.employment_type === 'salary'
                    ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-xs ring-1 ring-blue-500/30'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  🏛️
                </div>
                <div className="text-right">
                  <div>مندوب براتب شهري</div>
                  <div className="text-[10px] text-slate-400 font-normal">يخضع للحضور والرواتب</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormData({ ...formData, employment_type: 'piece_rate' })}
                className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                  formData.employment_type === 'piece_rate'
                    ? 'bg-amber-50 border-amber-500 text-amber-800 shadow-xs ring-1 ring-amber-500/30'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div className="text-right">
                  <div>مندوب بالقطعة</div>
                  <div className="text-[10px] text-slate-400 font-normal">يحاسب فورياً لكل أمر</div>
                </div>
              </button>
            </div>

            {formData.employment_type === 'piece_rate' ? (
              <div className="pt-2 border-t border-slate-200/80 space-y-3">
                <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-100/70 p-2.5 rounded-xl font-medium leading-relaxed">
                  <Info className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                  <span>
                    <strong>تنبيه الإدارة:</strong> المندوب بالقطعة مستثنى تلقائياً من مواعيد الحضور والانصراف الشهرية ومن مسيرات الرواتب. يتم احتساب عمولته وصرفها بشكل فوري ومباشر عند إنهاء وتأكيد كل أمر شغل.
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">طريقة احتساب العمولة</label>
                    <select
                      value={formData.default_commission_type}
                      onChange={(e) => setFormData({ ...formData, default_commission_type: e.target.value })}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                    >
                      <option value="fixed">مبلغ ثابت لكل أمر (ج.م)</option>
                      <option value="percent">نسبة مئوية من إجمالي الأمر (%)</option>
                      <option value="item_commissions">عمولة محددة لكل صنف من جدول المنتجات 🛍️</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {formData.default_commission_type === 'item_commissions'
                        ? 'نظام عمولة الأصناف'
                        : `قيمة العمولة الافتراضية ${formData.default_commission_type === 'percent' ? '(%)' : '(ج.م)'}`}
                    </label>
                    {formData.default_commission_type === 'item_commissions' ? (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold rounded-xl text-center">
                        ✓ تُحسب من عمولة كل صنف مباع
                      </div>
                    ) : (
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={formData.default_commission_value}
                        onChange={(e) => setFormData({ ...formData, default_commission_value: e.target.value })}
                        placeholder={formData.default_commission_type === 'percent' ? 'مثال: 10' : 'مثال: 150'}
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold font-mono"
                      />
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1 flex items-center justify-between">
                  <span>الموظف صاحب هذا الحساب (لربط الراتب والعمولات)</span>
                  <span className="text-[10px] text-slate-400 font-normal">اختياري</span>
                </label>
                <select
                  value={formData.employee_id || ''}
                  onChange={(e) => setFormData({ ...formData, employee_id: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm"
                >
                  <option value="">-- بدون ربط بموظف (حساب مستقل) --</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.code}) — {emp.job_title || 'موظف'}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">اسم المندوب كاملاً *</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="مثال: أحمد عبد الله"
              required
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">اسم المستخدم (Login) *</label>
              <input
                type="text"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                placeholder="rep_ahmed"
                disabled={!!editingRep}
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                كلمة المرور {editingRep ? '(اتركها فارغة إن لم ترد التغيير)' : '*'}
              </label>
              <input
                type="password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder={editingRep ? '••••••••' : 'أدخل كلمة مرور قوية'}
                required={!editingRep}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">رقم الهاتف</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="01xxxxxxxxx"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">حالة الحساب</label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              >
                <option value="active">نشط</option>
                <option value="inactive">معطل</option>
              </select>
            </div>
          </div>

          <div className="pt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
            >
              حفظ المندوب
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
