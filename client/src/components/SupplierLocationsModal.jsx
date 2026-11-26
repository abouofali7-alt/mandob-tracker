import React, { useState, useEffect } from 'react';
import { Warehouse, Plus, Trash2, Edit2, Check, Star, X, MapPin, Phone, Navigation } from 'lucide-react';
import Modal from './Modal';
import LocationMapPicker from './LocationMapPicker';
import { api } from '../services/api';

export default function SupplierLocationsModal({ isOpen, onClose, supplier, onUpdated }) {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [isEditing, setIsEditing] = useState(false);
  const [editingLocId, setEditingLocId] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    address: '',
    phone: '',
    notes: '',
    latitude: null,
    longitude: null,
    is_default: false
  });
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    if (isOpen && supplier?.id) {
      loadLocations();
      setShowForm(false);
      resetForm();
    }
  }, [isOpen, supplier]);

  const loadLocations = async () => {
    if (!supplier?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.getSupplierLocations(supplier.id);
      if (res.success) {
        setLocations(res.locations || []);
      }
    } catch (err) {
      setError(err.message || 'فشل في تحميل مواقع المورد');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      address: '',
      phone: '',
      notes: '',
      latitude: null,
      longitude: null,
      is_default: false
    });
    setIsEditing(false);
    setEditingLocId(null);
  };

  const handleOpenAdd = () => {
    resetForm();
    setShowForm(true);
  };

  const handleOpenEdit = (loc) => {
    setFormData({
      name: loc.name || '',
      address: loc.address || '',
      phone: loc.phone || '',
      notes: loc.notes || '',
      latitude: loc.latitude ? Number(loc.latitude) : null,
      longitude: loc.longitude ? Number(loc.longitude) : null,
      is_default: Boolean(loc.is_default)
    });
    setIsEditing(true);
    setEditingLocId(loc.id);
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setError('يرجى إدخال اسم موقع أو مستودع المورد');
      return;
    }

    setError('');
    setSuccess('');
    try {
      if (isEditing && editingLocId) {
        await api.updateSupplierLocation(supplier.id, editingLocId, formData);
        setSuccess('تم تحديث بيانات الموقع بنجاح');
      } else {
        await api.addSupplierLocation(supplier.id, formData);
        setSuccess('تمت إضافة موقع المورد بنجاح');
      }
      setShowForm(false);
      resetForm();
      await loadLocations();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message || 'فشل في حفظ بيانات الموقع');
    }
  };

  const handleDelete = async (locId) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الموقع للمورد؟')) return;
    setError('');
    setSuccess('');
    try {
      const res = await api.deleteSupplierLocation(supplier.id, locId);
      if (res.success) {
        setSuccess('تم حذف الموقع بنجاح');
        await loadLocations();
        if (onUpdated) onUpdated();
      }
    } catch (err) {
      setError(err.message || 'فشل في حذف الموقع');
    }
  };

  const handleSetDefault = async (loc) => {
    if (!loc.id || loc.is_default) return;
    try {
      await api.updateSupplierLocation(supplier.id, loc.id, { ...loc, is_default: true });
      await loadLocations();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    }
  };

  if (!supplier) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Warehouse className="w-5 h-5 text-indigo-600" />
          <span>مواقع ومستودعات المورد: {supplier.name} {supplier.company_name ? `(${supplier.company_name})` : ''}</span>
        </div>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-right" dir="rtl">
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold animate-shake">
            {error}
          </div>
        )}
        {success && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold">
            {success}
          </div>
        )}

        {/* Top Action Bar */}
        <div className="flex items-center justify-between bg-slate-50 p-3 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-600">
            إجمالي المستودعات والمواقع المسجلة: <span className="font-bold text-slate-900">{locations.length}</span>
          </div>
          {!showForm && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مستودع / موقع للمورد</span>
            </button>
          )}
        </div>

        {/* Add/Edit Location Form with Map Picker */}
        {showForm && (
          <form onSubmit={handleSubmit} className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-200 space-y-3.5 animate-in fade-in duration-200">
            <div className="flex items-center justify-between pb-2 border-b border-indigo-200/60">
              <h4 className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                <Warehouse className="w-4 h-4 text-indigo-600" />
                <span>{isEditing ? 'تعديل بيانات موقع المورد' : 'إضافة مستودع أو فرع جديد للمورد'}</span>
              </h4>
              <button
                type="button"
                onClick={() => { setShowForm(false); resetForm(); }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">اسم الموقع / المستودع *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: المستودع الرئيسي، مصنع 6 أكتوبر، مخزن العاشر..."
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">رقم الهاتف أو المسؤول بالموقع</label>
                <input
                  type="text"
                  placeholder="01xxxxxxxxx"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Interactive Map Picker with Place Search */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                  <span>تحديد موقع مستودع أو مصنع المورد بالخريطة (GPS):</span>
                </span>
                {formData.latitude && formData.longitude && (
                  <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-lg border border-indigo-200">
                    GPS: {Number(formData.latitude).toFixed(4)}, {Number(formData.longitude).toFixed(4)}
                  </span>
                )}
              </label>

              <LocationMapPicker
                latitude={formData.latitude}
                longitude={formData.longitude}
                onChange={({ latitude, longitude, address, placeName }) => {
                  setFormData(prev => ({
                    ...prev,
                    latitude,
                    longitude,
                    address: (address != null && address !== '') ? address : prev.address,
                    name: prev.name ? prev.name : (placeName ? `مستودع ${placeName}` : '')
                  }));
                }}
                height="h-56"
                placeholder="ابحث عن مكان، حي، أو منطقة صناعية بالخريطة..."
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">العنوان التفصيلي</label>
              <input
                type="text"
                placeholder="الشارع، المنطقة، المدينة..."
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
              {formData.address && (
                <span className="text-[10px] text-indigo-600 font-medium block mt-1 flex items-center gap-1">
                  <Check className="w-3 h-3 text-indigo-600 shrink-0" />
                  <span>تم تعيين العنوان تلقائياً بناءً على مكان الدبوس المختار (يمكنك التعديل اليدوي عليه)</span>
                </span>
              )}
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">ملاحظات التوريد أو مواعيد العمل</label>
              <input
                type="text"
                placeholder="ملاحظات اختيارية..."
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="supp_loc_default"
                checked={formData.is_default}
                onChange={(e) => setFormData({ ...formData, is_default: e.target.checked })}
                className="w-4 h-4 text-indigo-600 rounded-md border-slate-300 focus:ring-indigo-500"
              />
              <label htmlFor="supp_loc_default" className="text-xs font-bold text-slate-800 cursor-pointer">
                تعيين هذا الموقع كموقع افتراضي رئيسي للمورد في فواتير الشراء
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => { setShowForm(false); resetForm(); }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isEditing ? 'حفظ التعديلات' : 'إضافة الموقع'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Locations List */}
        <div className="space-y-2.5 max-h-80 overflow-y-auto">
          {loading ? (
            <div className="p-8 text-center text-slate-400 text-xs font-bold">جاري تحميل مواقع المورد...</div>
          ) : locations.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              لم يتم تسجيل أي مواقع لهذا المورد بعد.
            </div>
          ) : (
            locations.map((loc, idx) => (
              <div
                key={loc.id || idx}
                className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                  loc.is_default
                    ? 'bg-indigo-50/50 border-indigo-300 ring-1 ring-indigo-500/20'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs text-slate-900">{loc.name}</span>
                    {Boolean(loc.is_default) && (
                      <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-full text-[10px] font-black flex items-center gap-1">
                        <Star className="w-3 h-3 fill-indigo-600" />
                        <span>الموقع الافتراضي</span>
                      </span>
                    )}
                    {loc.latitude && loc.longitude && (
                      <a
                        href={`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-mono font-bold text-indigo-700 hover:text-indigo-900 flex items-center gap-1 bg-indigo-50 px-2 py-0.5 rounded-md hover:bg-indigo-100 transition-colors"
                        title="عرض الموقع على خرائط جوجل"
                      >
                        <Navigation className="w-2.5 h-2.5" />
                        <span>GPS: {Number(loc.latitude).toFixed(4)}, {Number(loc.longitude).toFixed(4)}</span>
                      </a>
                    )}
                  </div>

                  {loc.address && (
                    <div className="text-[11px] text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{loc.address}</span>
                    </div>
                  )}

                  {loc.phone && (
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{loc.phone}</span>
                    </div>
                  )}

                  {loc.notes && (
                    <div className="text-[10px] text-slate-400">
                      ملاحظة: {loc.notes}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!loc.is_default && loc.id && (
                    <button
                      type="button"
                      onClick={() => handleSetDefault(loc)}
                      title="تعيين كموقع رئيسي افتراضي"
                      className="px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                    >
                      تعيين كافتراضي
                    </button>
                  )}

                  {loc.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(loc)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                        title="تعديل الموقع"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(loc.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="حذف الموقع"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </Modal>
  );
}
