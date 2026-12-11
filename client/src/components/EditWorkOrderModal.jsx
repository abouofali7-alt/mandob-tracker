import React, { useState, useEffect } from 'react';
import { 
  X, Save, Wrench, Smartphone, User, Phone, DollarSign, 
  Layers, Package, AlertCircle, CheckCircle, Clock, ShieldCheck, 
  Trash2, Plus, Search, Users, Briefcase, Star, Percent, Sparkles, Check
} from 'lucide-react';
import { api } from '../services/api';
import SearchableSelect from './SearchableSelect';

const WORK_ORDER_CATEGORIES = [
  { id: 'maintenance', label: 'صيانة', icon: '🔧', color: 'blue' },
  { id: 'installation', label: 'تركيب', icon: '🛠️', color: 'emerald' },
  { id: 'setup', label: 'تجهيزات', icon: '📦', color: 'purple' },
  { id: 'inspection', label: 'معاينات', icon: '🔍', color: 'amber' }
];

const STATUS_OPTIONS = [
  { value: 'en_route', label: 'في الطريق إلى العميل' },
  { value: 'received', label: 'استلام الجهاز في الموقع' },
  { value: 'under_inspection', label: 'قيد الفحص والتشخيص' },
  { value: 'in_progress', label: 'جاري الإصلاح' },
  { value: 'waiting_parts', label: 'بانتظار قطع غيار' },
  { value: 'repaired', label: 'تم الإصلاح بنجاح' },
  { value: 'delivered', label: 'تم التسليم للعميل' }
];

const TRIP_STATE_OPTIONS = [
  { value: 'pending_start', label: 'قيد الانتظار (لم تبدأ)' },
  { value: 'in_progress', label: 'جاري التنفيذ (ميدانياً)' },
  { value: 'prepared', label: '✨ مجهز (بانتظار اعتماد المدير)' },
  { value: 'confirmed', label: '✅ مؤكد ومعتمد' },
  { value: 'returned', label: 'عائد للمقر' },
  { value: 'settled', label: 'تمت التسوية والإغلاق' }
];

export default function EditWorkOrderModal({ trip, reps = [], customers = [], products = [], onClose, onUpdated }) {
  const [category, setCategory] = useState(trip?.category || 'maintenance');
  const [repId, setRepId] = useState(trip?.rep_id || '');
  const [orderType, setOrderType] = useState(trip?.order_type || 'service');
  const [deviceModel, setDeviceModel] = useState(trip?.device_model || '');
  const [serialNumber, setSerialNumber] = useState(trip?.serial_number || '');
  const [maintenanceStatus, setMaintenanceStatus] = useState(trip?.maintenance_status || 'received');
  const [maintenanceNotes, setMaintenanceNotes] = useState(trip?.maintenance_notes || '');
  const [serviceFee, setServiceFee] = useState(trip?.service_fee || '');
  const [generalNotes, setGeneralNotes] = useState(trip?.notes || '');
  const [tripStatus, setTripStatus] = useState(trip?.status || 'pending_start');

  // Multi-Rep Assignment State
  const [assignedReps, setAssignedReps] = useState(() => {
    if (trip?.assigned_reps && trip.assigned_reps.length > 0) {
      return trip.assigned_reps.map(r => ({
        rep_id: r.rep_id,
        name: r.rep_name || r.name,
        phone: r.rep_phone || r.phone || '',
        employment_type: r.employment_type || 'salary',
        commission_type: r.commission_type || 'fixed',
        commission_value: Number(r.commission_value) || 0,
        is_primary: r.is_primary ? 1 : 0
      }));
    }
    const defaultRep = reps.find(r => r.id === trip?.rep_id);
    return [{
      rep_id: trip?.rep_id,
      name: trip?.rep_name || defaultRep?.name || 'المندوب الأساسي',
      phone: trip?.rep_phone || defaultRep?.phone || '',
      employment_type: defaultRep?.employment_type || 'salary',
      commission_type: defaultRep?.default_commission_type || 'fixed',
      commission_value: Number(defaultRep?.default_commission_value) || 0,
      is_primary: 1
    }];
  });

  // Customer selection
  const initialCustomerId = (trip?.assigned_customers && trip?.assigned_customers[0]?.customer_id) 
    || (trip?.invoices && trip?.invoices[0]?.customer_id) || '';
  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomerId);

  // Items (if products or both)
  const [items, setItems] = useState(
    (trip?.items || []).map(it => ({
      product_id: it.product_id,
      quantity: it.quantity_given || it.quantity || 1,
      unit_price: it.unit_price || 0,
      name: it.product_name || it.name || ''
    }))
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Available stock products only
  const availableProducts = products.filter(p => p.item_type !== 'service');

  // Reps Management handlers
  const handleAddRep = (newRepId) => {
    if (!newRepId) return;
    const rObj = reps.find(r => r.id === Number(newRepId));
    if (!rObj) return;

    if (assignedReps.some(r => r.rep_id === rObj.id)) {
      alert('هذا المندوب مضاف بالفعل في أمر الشغل');
      return;
    }

    const isFirst = assignedReps.length === 0;
    const isPiece = rObj.employment_type === 'piece_rate';
    const cType = isPiece ? (rObj.default_commission_type || 'fixed') : 'fixed';
    const cVal = isPiece ? Number(rObj.default_commission_value || 0) : 0;

    setAssignedReps([...assignedReps, {
      rep_id: rObj.id,
      name: rObj.name,
      phone: rObj.phone || '',
      employment_type: rObj.employment_type || 'salary',
      commission_type: cType,
      commission_value: cVal,
      is_primary: isFirst ? 1 : 0
    }]);
  };

  const handleRemoveRep = (rId) => {
    if (assignedReps.length <= 1) {
      alert('يجب الإبقاء على مندوب واحد على الأقل في أمر الشغل');
      return;
    }
    const updated = assignedReps.filter(r => r.rep_id !== rId);
    if (!updated.some(r => r.is_primary)) {
      updated[0].is_primary = 1;
    }
    setAssignedReps(updated);
  };

  const handleSetPrimary = (rId) => {
    setAssignedReps(assignedReps.map(r => ({
      ...r,
      is_primary: r.rep_id === rId ? 1 : 0
    })));
  };

  const handleUpdateCommission = (rId, field, val) => {
    setAssignedReps(assignedReps.map(r => {
      if (r.rep_id === rId) {
        return { ...r, [field]: val };
      }
      return r;
    }));
  };

  const handleAddItem = (productId) => {
    if (!productId) return;
    const prod = products.find(p => p.id === Number(productId));
    if (!prod) return;

    if (items.some(i => i.product_id === prod.id)) {
      setItems(items.map(i => i.product_id === prod.id ? { ...i, quantity: i.quantity + 1 } : i));
    } else {
      setItems([...items, { product_id: prod.id, quantity: 1, unit_price: prod.unit_price, name: prod.name }]);
    }
  };

  const handleUpdateItemQty = (prodId, qty) => {
    const val = Math.max(1, Number(qty) || 1);
    setItems(items.map(i => i.product_id === prodId ? { ...i, quantity: val } : i));
  };

  const handleRemoveItem = (prodId) => {
    setItems(items.filter(i => i.product_id !== prodId));
  };

  // Estimated order total for live commission preview
  const estimatedTotal = Number(serviceFee || 0) + items.reduce((s, it) => s + (Number(it.quantity || 1) * Number(it.unit_price || 0)), 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (assignedReps.length === 0) {
      setError('يرجى اختيار مندوب واحد على الأقل لأمر الشغل');
      return;
    }

    const primaryRep = assignedReps.find(r => r.is_primary) || assignedReps[0];

    setSubmitting(true);

    try {
      const payload = {
        rep_id: Number(primaryRep.rep_id),
        assigned_reps: assignedReps,
        category,
        order_type: orderType,
        device_model: deviceModel.trim(),
        serial_number: serialNumber.trim(),
        maintenance_status: maintenanceStatus,
        maintenance_notes: maintenanceNotes.trim(),
        service_fee: Number(serviceFee || 0),
        notes: generalNotes.trim(),
        status: tripStatus,
        customer_ids: selectedCustomerId ? [Number(selectedCustomerId)] : []
      };

      if (orderType !== 'service') {
        payload.items = items.map(it => ({
          product_id: it.product_id,
          quantity: it.quantity
        }));
      }

      const res = await api.updateTrip(trip.id, payload);
      if (res.success) {
        setSuccess('تم تحديث بيانات أمر الشغل والعمولات بنجاح!');
        if (onUpdated) onUpdated();
        setTimeout(() => {
          onClose();
        }, 800);
      } else {
        setError(res.message || 'فشل في حفظ التعديلات');
      }
    } catch (err) {
      console.error('Update trip error:', err);
      setError(err.message || 'حدث خطأ أثناء تعديل أمر الشغل');
    } finally {
      setSubmitting(false);
    }
  };

  if (!trip) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs overflow-y-auto font-sans">
      <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-3xl w-full overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[92vh]">
        
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 p-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
              <Wrench className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold">تعديل بيانات أمر الشغل #{trip.id}</h2>
                <span className="text-xs bg-blue-500/30 text-blue-200 border border-blue-400/30 px-2 py-0.5 rounded-full font-bold">
                  {trip.status === 'prepared' ? '✨ حالة مجهز' : trip.status}
                </span>
              </div>
              <p className="text-gray-300 text-xs mt-0.5">
                تعديل القسم، المناديب والعمولات، مواصفات الجهاز، وقطع الغيار
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* 1. Category Selector (صيانة / تركيب / تجهيزات / معاينات) */}
          <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
            <label className="block text-xs font-bold text-slate-800">1. قسم وتصنيف أمر الشغل *</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {WORK_ORDER_CATEGORIES.map(c => {
                const isSelected = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20 ring-2 ring-blue-400'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="text-sm">{c.icon}</span>
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Multi-Rep Assignment & Commission Configuration */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Users className="w-4 h-4 text-blue-600" />
                <span>2. المناديب والفنيين وتوزيع العمولات ({assignedReps.length}) *</span>
              </div>
              <div className="text-[11px] text-slate-500">
                إجمالي أمر الشغل التقديري: <b className="text-emerald-700 font-mono">{estimatedTotal.toFixed(2)} ج.م</b>
              </div>
            </div>

            {/* Quick Add Rep dropdown */}
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <SearchableSelect
                  options={reps
                    .filter(r => !assignedReps.some(ar => ar.rep_id === r.id))
                    .map(r => ({
                      value: r.id,
                      label: `${r.name} (${r.employment_type === 'piece_rate' ? 'بالقطعة' : 'براتب'})`,
                      sublabel: r.phone || r.username
                    }))}
                  value=""
                  onChange={(val) => { if (val) handleAddRep(val); }}
                  placeholder="➕ أضف مندوب أو فني إضافي لهذا الأمر..."
                  searchPlaceholder="ابحث باسم المندوب..."
                  clearable={false}
                />
              </div>
            </div>

            {/* Assigned Reps List */}
            <div className="space-y-2.5">
              {assignedReps.map((rep) => {
                const isPiece = rep.employment_type === 'piece_rate';
                const calculatedComm = rep.commission_type === 'percent'
                  ? ((estimatedTotal * Number(rep.commission_value || 0)) / 100)
                  : Number(rep.commission_value || 0);

                return (
                  <div 
                    key={rep.rep_id} 
                    className={`p-3 rounded-2xl border transition-all text-xs bg-white ${
                      rep.is_primary ? 'border-blue-400 shadow-xs' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSetPrimary(rep.rep_id)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                            rep.is_primary 
                              ? 'bg-blue-600 text-white' 
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                          title="تعيين كمندوب رئيسي مسؤول"
                        >
                          <Star className="w-3 h-3 fill-current" />
                          <span>{rep.is_primary ? 'قائد المأمورية (الرئيسي)' : 'جعله رئيسي'}</span>
                        </button>
                        <span className="font-bold text-slate-900 text-sm">{rep.name}</span>
                        {isPiece ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-bold">
                            💼 بالقطعة
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-blue-100 text-blue-800 font-bold">
                            🏛️ براتب
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">
                          العمولة المستحقة: <b className="text-emerald-700 font-mono text-xs">{calculatedComm.toFixed(2)} ج.م</b>
                        </span>
                        {assignedReps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRep(rep.rep_id)}
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="حذف من أمر الشغل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Commission Configuration row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-600 font-bold shrink-0">طريقة العمولة:</span>
                        <div className="grid grid-cols-2 gap-1 flex-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateCommission(rep.rep_id, 'commission_type', 'fixed')}
                            className={`py-1 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                              rep.commission_type === 'fixed'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            مبلغ ثابت (ج.م)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateCommission(rep.rep_id, 'commission_type', 'percent')}
                            className={`py-1 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                              rep.commission_type === 'percent'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            نسبة مئوية (%)
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-600 font-bold shrink-0">
                          قيمة العمولة ({rep.commission_type === 'percent' ? '%' : 'ج.م'}):
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={rep.commission_value}
                          onChange={(e) => handleUpdateCommission(rep.rep_id, 'commission_value', Number(e.target.value) || 0)}
                          className="w-full px-2.5 py-1 text-xs font-bold font-mono bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Customer Selection */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">العميل المستهدف:</label>
            <SearchableSelect
              options={customers.map(c => ({
                value: c.id,
                label: `${c.name} ${c.business_name ? `(${c.business_name})` : ''}`,
                sublabel: c.phone || c.address || ''
              }))}
              value={selectedCustomerId}
              onChange={(val) => setSelectedCustomerId(val ? String(val) : '')}
              placeholder="-- اضغط للبحث واختيار العميل --"
              searchPlaceholder="ابحث باسم العميل أو الشركة أو الهاتف..."
              clearable={true}
            />
          </div>

          {/* 4. Maintenance Fields (If service or both) */}
          {(orderType === 'service' || orderType === 'both') && (
            <div className="bg-blue-50/50 border border-blue-200 rounded-2xl p-4 space-y-4">
              <span className="text-xs font-bold text-blue-900 flex items-center gap-1.5 border-b border-blue-200 pb-2">
                <Smartphone className="w-4 h-4 text-blue-600" />
                بيانات ومواصفات الجهاز والسيريال نمبر
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">مواصفات وموديل الجهاز:</label>
                  <input
                    type="text"
                    value={deviceModel}
                    onChange={(e) => setDeviceModel(e.target.value)}
                    placeholder="مثال: لابتوب Dell G15 / كاميرات هيكفيجن"
                    className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">الرقم التسلسلي (السيريال نمبر S/N):</label>
                  <input
                    type="text"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="مثال: SN-99882310"
                    className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">حالة الصيانة / التنفيذ:</label>
                  <SearchableSelect
                    options={STATUS_OPTIONS.map(opt => ({ value: opt.value, label: opt.label }))}
                    value={maintenanceStatus}
                    onChange={(val) => setMaintenanceStatus(val || 'received')}
                    placeholder="-- اختر حالة الصيانة --"
                    searchPlaceholder="ابحث في الحالات..."
                    clearable={false}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">تكلفة المصنعية / الخدمة (ج.م):</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={serviceFee}
                    onChange={(e) => setServiceFee(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 font-bold text-emerald-700 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظات وتشخيص الصيانة وما تم إنجازه:</label>
                <textarea
                  rows="3"
                  value={maintenanceNotes}
                  onChange={(e) => setMaintenanceNotes(e.target.value)}
                  placeholder="اكتب العطل والتشخيص وقطع الغيار التي تم تغييرها ونتائج الفحص..."
                  className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 leading-relaxed"
                ></textarea>
              </div>
            </div>
          )}

          {/* 5. Products / Custody Items (If products or both) */}
          {(orderType === 'products' || orderType === 'both') && (
            <div className="border border-gray-200 rounded-2xl p-4 space-y-3 bg-gray-50/60">
              <div className="flex items-center justify-between border-b border-gray-200 pb-2">
                <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-emerald-600" />
                  الأصناف وقطع الغيار الملحقة بأمر الشغل
                </span>
                
                {/* Quick Add Product Dropdown */}
                <div className="min-w-[220px]">
                  <SearchableSelect
                    options={[
                      ...availableProducts.map(p => ({
                        value: p.id,
                        label: p.name,
                        sublabel: `السعر: ${p.unit_price} ج.م • متاح بالمخزن: ${p.stock_quantity}`
                      }))
                    ]}
                    value=""
                    onChange={(val) => { if (val) handleAddItem(val); }}
                    placeholder="➕ إضافة صنف من المخزن"
                    searchPlaceholder="ابحث باسم الصنف..."
                    clearable={false}
                  />
                </div>
              </div>

              {items.length === 0 ? (
                <p className="text-xs text-gray-400 py-2 text-center">لا توجد قطع غيار أو أصناف مضافة حالياً.</p>
              ) : (
                <div className="space-y-2">
                  {items.map(it => (
                    <div key={it.product_id} className="bg-white p-2.5 rounded-xl border border-gray-200 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <span className="font-bold text-gray-800 block">{it.name}</span>
                        <span className="text-[11px] text-gray-400">{it.unit_price} ج.م للوحدة</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5">
                          <span className="text-[10px] text-gray-500">الكمية:</span>
                          <input
                            type="number"
                            min="1"
                            value={it.quantity}
                            onChange={(e) => handleUpdateItemQty(it.product_id, e.target.value)}
                            className="w-12 text-center font-bold text-xs bg-transparent focus:outline-hidden"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveItem(it.product_id)}
                          className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 6. General Order State & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">حالة أمر الشغل:</label>
              <SearchableSelect
                options={TRIP_STATE_OPTIONS.map(st => ({ value: st.value, label: st.label }))}
                value={tripStatus}
                onChange={(val) => setTripStatus(val || 'in_progress')}
                placeholder="-- اختر حالة أمر الشغل --"
                searchPlaceholder="ابحث في الحالات..."
                clearable={false}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظات عامة:</label>
              <input
                type="text"
                value={generalNotes}
                onChange={(e) => setGeneralNotes(e.target.value)}
                placeholder="ملاحظات إضافية للتسليم والتسوية..."
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Form Actions */}
          <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold text-xs hover:bg-gray-100 transition-colors cursor-pointer"
            >
              إلغاء
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>حفظ التعديلات</span>
                </>
              )}
            </button>
          </div>

        </form>

      </div>
    </div>
  );
}
