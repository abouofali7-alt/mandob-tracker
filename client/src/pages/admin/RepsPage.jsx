import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import { 
  Users, Plus, Search, Edit2, Trash2, Phone, KeyRound, 
  UserCheck, Shield, CheckCircle2 
} from 'lucide-react';

export default function RepsPage() {
  const [reps, setReps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRep, setEditingRep] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    password: '',
    phone: '',
    status: 'active'
  });
  const [error, setError] = useState('');

  const loadReps = async () => {
    try {
      const res = await api.getReps();
      if (res.success) setReps(res.reps);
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
      status: 'active'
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
      status: rep.status || 'active'
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingRep) {
        await api.updateRep(editingRep.id, formData);
      } else {
        await api.addRep(formData);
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

  const filteredReps = reps.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    r.username.toLowerCase().includes(search.toLowerCase()) ||
    (r.phone && r.phone.includes(search))
  );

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

      {/* Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المندوب، اسم المستخدم، أو رقم الهاتف..."
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-800"
          />
          <Search className="w-5 h-5 text-slate-400 absolute right-3 top-2.5" />
        </div>
      </div>

      {/* Reps Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredReps.length === 0 ? (
          <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
            لا يوجد مناديب مطابقين للبحث.
          </div>
        ) : (
          filteredReps.map((rep) => (
            <div key={rep.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-700 text-sm">
                      {rep.name.slice(0, 1)}
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm">{rep.name}</h3>
                      <div className="text-xs text-slate-400 font-mono">@{rep.username}</div>
                    </div>
                  </div>
                  <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                    rep.is_on_trip 
                      ? 'bg-emerald-100 text-emerald-800 animate-pulse' 
                      : 'bg-slate-100 text-slate-600'
                  }`}>
                    {rep.is_on_trip ? 'في رحلة نشطة' : 'متوقف'}
                  </span>
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{rep.phone || 'غير مسجل'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                    <span>الحالة: <b className={rep.status === 'active' ? 'text-emerald-600' : 'text-rose-500'}>{rep.status === 'active' ? 'نشط' : 'معطل'}</b></span>
                  </div>
                  {rep.last_active && (
                    <div className="text-slate-400 text-[11px] pt-1">
                      آخر تسجيل دخول: {new Date(rep.last_active).toLocaleDateString('ar-EG')} {new Date(rep.last_active).toLocaleTimeString('ar-EG')}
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
          ))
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
