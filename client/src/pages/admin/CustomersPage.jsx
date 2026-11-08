import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import LeafletMap from '../../components/LeafletMap';
import { 
  MapPin, Plus, Search, Edit2, Trash2, Phone, Building2, 
  Crosshair, CheckCircle2 
} from 'lucide-react';

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    business_name: '',
    phone: '',
    address: '',
    latitude: 30.0444,
    longitude: 31.2357,
    notes: ''
  });
  const [error, setError] = useState('');

  const loadCustomers = async () => {
    try {
      const res = await api.getCustomers();
      if (res.success) setCustomers(res.customers);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleOpenAdd = () => {
    setEditingCustomer(null);
    setFormData({
      name: '',
      business_name: '',
      phone: '',
      address: '',
      latitude: 30.0444,
      longitude: 31.2357,
      notes: ''
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      business_name: customer.business_name,
      phone: customer.phone,
      address: customer.address,
      latitude: customer.latitude || 30.0444,
      longitude: customer.longitude || 31.2357,
      notes: customer.notes || ''
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      alert('المتصفح لا يدعم تحديد الموقع الجغرافي');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFormData((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6))
        }));
      },
      (err) => {
        alert('تعذر جلب موقعك، تأكد من إعطاء إذن الموقع للمتصفح');
      },
      { enableHighAccuracy: true }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, formData);
      } else {
        await api.addCustomer(formData);
      }
      setIsModalOpen(false);
      loadCustomers();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا العميل؟')) return;
    try {
      const res = await api.deleteCustomer(id);
      if (res.success) loadCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const filteredCustomers = customers.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.business_name && c.business_name.toLowerCase().includes(search.toLowerCase())) ||
    (c.phone && c.phone.includes(search)) ||
    (c.address && c.address.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">إدارة العملاء ونقاط البيع</h2>
            <div className="text-xs text-slate-500">
              تسجيل العملاء والمحلات وتثبيت مواقعهم الجغرافية لزيارة المناديب
            </div>
          </div>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة عميل جديد</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المحل، اسم المسؤول، رقم الهاتف، أو المنطقة..."
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-800"
          />
          <Search className="w-5 h-5 text-slate-400 absolute right-3 top-2.5" />
        </div>
      </div>

      {/* Customers List Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCustomers.length === 0 ? (
          <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
            لا يوجد عملاء مطابقين للبحث.
          </div>
        ) : (
          filteredCustomers.map((c) => (
            <div key={c.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-blue-300 transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-base text-slate-900">{c.business_name}</h3>
                    <div className="text-xs text-slate-500 font-medium mt-0.5">المسؤول: {c.name}</div>
                  </div>
                  <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
                    <MapPin className="w-4 h-4" />
                  </span>
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{c.phone || 'غير مسجل'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>{c.address || 'لا يوجد عنوان نصي'}</span>
                  </div>
                  {c.latitude && c.longitude && (
                    <div className="text-[11px] font-mono text-blue-600 mt-1">
                      GPS: {Number(c.latitude).toFixed(4)}, {Number(c.longitude).toFixed(4)}
                    </div>
                  )}
                  {c.notes && (
                    <div className="text-slate-400 text-[11px] bg-slate-50 p-2 rounded-lg mt-2">
                      ملاحظة: {c.notes}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  onClick={() => handleOpenEdit(c)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
                <button
                  onClick={() => handleDelete(c.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Customer Modal with Map Location Picker */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingCustomer ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-100 text-rose-700 text-xs rounded-xl">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">اسم المحل / الشركة *</label>
              <input
                type="text"
                value={formData.business_name}
                onChange={(e) => setFormData({ ...formData, business_name: e.target.value })}
                placeholder="مثال: سوبر ماركت النصر"
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">اسم الشخص المسؤول *</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="مثال: أ. محمود سعيد"
                required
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
              <label className="block text-xs font-semibold text-slate-600 mb-1">العنوان بالتفصيل</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                placeholder="الشارع، المنطقة، علامة مميزة"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>

          {/* Map Location Picker */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                <span>حدد موقع المكان بدقة على الخريطة (اضغط على أي مكان بالخريطة لتثبيت العلامة):</span>
              </label>
              <button
                type="button"
                onClick={handleDetectGPS}
                className="text-[11px] text-blue-600 hover:bg-blue-50 px-2 py-1 rounded font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                <span>موقعي الآن</span>
              </button>
            </div>

            <div className="h-64 rounded-xl overflow-hidden border border-slate-200">
              <LeafletMap
                center={[formData.latitude || 30.0444, formData.longitude || 31.2357]}
                zoom={14}
                pickerMode={true}
                pickerLocation={{ lat: formData.latitude, lng: formData.longitude }}
                onLocationPick={(lat, lng) => setFormData({ ...formData, latitude: lat, longitude: lng })}
                className="w-full h-full"
              />
            </div>

            <div className="text-[11px] text-slate-500 font-mono mt-1 text-left" dir="ltr">
              Selected Lat: {Number(formData.latitude).toFixed(6)} | Lng: {Number(formData.longitude).toFixed(6)}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ملاحظات إضافية</label>
            <textarea
              rows="2"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="مثال: تفضيل الاستلام صباحاً..."
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            />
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
              حفظ العميل
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
