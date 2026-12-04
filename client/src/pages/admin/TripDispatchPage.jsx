import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { 
  Truck, Package, Plus, Trash2, CheckCircle2, AlertTriangle, 
  MapPin, Clock, ShieldCheck, ChevronRight, Building2, User, X 
} from 'lucide-react';

export default function TripDispatchPage({ setActiveTab }) {
  const [reps, setReps] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [category, setCategory] = useState('maintenance');
  const [selectedRepId, setSelectedRepId] = useState('');
  const [selectedCustomers, setSelectedCustomers] = useState([]);
  const [dispatchItems, setDispatchItems] = useState([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadData = async () => {
    try {
      const [repsRes, prodRes, custRes, vehRes] = await Promise.all([
        api.getReps(),
        api.getProducts(),
        api.getCustomers(),
        api.getSideVehicles().catch(() => ({ success: false }))
      ]);

      if (repsRes.success) setReps(repsRes.reps || []);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (custRes.success) setCustomers(custRes.customers || []);
      if (vehRes.success) setVehicles(vehRes.vehicles || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    function onAttendanceUpdate() {
      loadData();
    }

    socket.on('attendance_updated', onAttendanceUpdate);
    socket.on('rep_clocked_out', onAttendanceUpdate);

    return () => {
      socket.off('attendance_updated', onAttendanceUpdate);
      socket.off('rep_clocked_out', onAttendanceUpdate);
    };
  }, []);

  // Add customer to trip stops
  const handleAddCustomer = (customerId) => {
    if (!customerId) return;
    const cust = customers.find(c => c.id === Number(customerId));
    if (!cust) return;

    if (selectedCustomers.some(c => c.id === cust.id)) {
      alert('هذا العميل مضاف بالفعل في خط سير الرحلة');
      return;
    }

    setSelectedCustomers([...selectedCustomers, cust]);
  };

  const handleRemoveCustomer = (customerId) => {
    setSelectedCustomers(selectedCustomers.filter(c => c.id !== customerId));
  };

  // Add product to custody list
  const handleAddItemRow = (productId) => {
    if (!productId) return;
    const prod = products.find(p => p.id === Number(productId));
    if (!prod) return;

    if (dispatchItems.some(item => item.product_id === prod.id)) {
      alert('هذا الصنف مضاف بالفعل في قائمة العهدة');
      return;
    }

    setDispatchItems([
      ...dispatchItems,
      {
        product_id: prod.id,
        name: prod.name,
        code: prod.code,
        unit_price: prod.unit_price,
        stock_quantity: prod.stock_quantity,
        unit: prod.unit,
        quantity: 1
      }
    ]);
  };

  const handleUpdateQuantity = (index, qty) => {
    const updated = [...dispatchItems];
    updated[index].quantity = Number(qty);
    setDispatchItems(updated);
  };

  const handleRemoveItem = (index) => {
    setDispatchItems(dispatchItems.filter((_, i) => i !== index));
  };

  const totalValue = dispatchItems.reduce((sum, item) => sum + (item.quantity * item.unit_price), 0);
  const totalUnits = dispatchItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedRepId) {
      setError('يرجى اختيار المندوب المستلم للعهدة');
      return;
    }
    if (selectedCustomers.length === 0) {
      setError('يرجى اختيار عميل واحد على الأقل لتحديد اللوكيشن للمندوب');
      return;
    }
    if (dispatchItems.length === 0) {
      setError('يرجى إضافة صنف واحد على الأقل كعهدة للرحلة');
      return;
    }

    // Validate quantities against stock
    for (const item of dispatchItems) {
      if (item.quantity <= 0) {
        setError(`يرجى تحديد كمية صالحة للصنف (${item.name})`);
        return;
      }
      if (item.quantity > item.stock_quantity) {
        setError(`الكمية المطلوبة من (${item.name}) هي ${item.quantity} وتتجاوز الرصيد المتاح بالمخزن (${item.stock_quantity})`);
        return;
      }
    }

    setError('');
    setSubmitting(true);

    try {
      const itemsPayload = dispatchItems.map(item => ({
        product_id: item.product_id,
        quantity: Number(item.quantity)
      }));

      const customerIdsPayload = selectedCustomers.map(c => c.id);

      const res = await api.dispatchTrip({
        rep_id: Number(selectedRepId),
        items: itemsPayload,
        customer_ids: customerIdsPayload,
        notes,
        category,
        vehicle_id: selectedVehicleId ? Number(selectedVehicleId) : null
      });
      if (res.success) {
        setSuccessMsg('✅ تم تسليم العهدة وتثبيت العملاء بنجاح! الرحلة الآن بانتظار خروج المندوب وبدء الرحلة.');
        setDispatchItems([]);
        setSelectedCustomers([]);
        setSelectedRepId('');
        setSelectedVehicleId('');
        setNotes('');
        loadData();
        setTimeout(() => {
          setSuccessMsg('');
          setActiveTab('active-trips');
        }, 1500);
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء تسليم العهدة');
    } finally {
      setSubmitting(false);
    }
  };

  const availableReps = reps.filter(r => !r.is_on_trip && r.status === 'active' && (r.employment_type === 'piece_rate' || (!r.is_clocked_out && !r.is_on_leave)));
  const busyReps = reps.filter(r => r.is_on_trip);
  const clockedOutReps = reps.filter(r => r.is_clocked_out === 1);

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">تسليم العهدة وتحديد عميل الأوردر</h2>
            <div className="text-xs text-slate-500">
              تحديد المندوب، واختيار العميل لتوصيل اللوكيشن إليه، وتخصيص البضاعة من المخزن
            </div>
          </div>
        </div>

        <button
          onClick={() => setActiveTab('settlement')}
          className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
        >
          <span>شاشة تسوية العهد السابقة</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-sm font-semibold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Dispatch Form */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
          <form onSubmit={handleSubmit} className="space-y-6">
            
            {/* STEP 0: Choose Category */}
            <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-2">
              <label className="block text-xs font-bold text-slate-800 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">0</span>
                <span>تصنيف وقسم أمر الشغل / الرحلة *</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'maintenance', label: 'صيانة', icon: '🔧' },
                  { id: 'installation', label: 'تركيب', icon: '🛠️' },
                  { id: 'setup', label: 'تجهيزات', icon: '📦' },
                  { id: 'inspection', label: 'معاينات', icon: '🔍' }
                ].map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      category === cat.id
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs ring-2 ring-blue-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* STEP 1: Choose Rep */}
            <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200">
              <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">1</span>
                <span>اختر المندوب المستلم للعهدة *</span>
              </label>
              <select
                value={selectedRepId}
                onChange={(e) => {
                  const selId = e.target.value;
                  const rObj = reps.find(r => r.id.toString() === selId);
                  if (rObj && rObj.employment_type !== 'piece_rate') {
                    if (rObj.is_clocked_out === 1) {
                      setError(`⚠️ المندوب (${rObj.name}) غير متاح حالياً لأنه سجل انصرافه عن العمل لهذا اليوم!`);
                    } else if (rObj.is_on_leave === 1) {
                      setError(`⚠️ المندوب (${rObj.name}) في إجازة رسمية معتمدة اليوم!`);
                    } else {
                      setError('');
                    }
                  } else {
                    setError('');
                  }
                  setSelectedRepId(selId);
                }}
                required
                className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500"
              >
                <option value="">-- اضغط لاختيار المندوب --</option>
                {reps.map((rep) => {
                  const isBusy = rep.is_on_trip;
                  const isPiece = rep.employment_type === 'piece_rate';
                  const isClockedOut = !isPiece && rep.is_clocked_out === 1;
                  const isOnLeave = !isPiece && rep.is_on_leave === 1;
                  const isDisabled = isBusy || isClockedOut || isOnLeave;

                  let tag = isPiece ? '⚡ متاح (بالقطعة)' : '✅ متاح للعمل';
                  if (isClockedOut) {
                    const outTime = rep.today_clock_out ? (rep.today_clock_out.includes(' ') ? rep.today_clock_out.split(' ')[1] : rep.today_clock_out) : '';
                    tag = `🚫 غير متاح (تم تسجيل الانصراف ${outTime ? `الساعة ${outTime}` : ''})`;
                  } else if (isOnLeave) {
                    tag = '🏖️ غير متاح (إجازة رسمية)';
                  } else if (isBusy) {
                    tag = '🚗 مشغول برحلة جارية';
                  }

                  return (
                    <option 
                      key={rep.id} 
                      value={rep.id} 
                      disabled={isDisabled}
                      className={isClockedOut ? 'text-rose-600 font-bold bg-rose-50' : ''}
                    >
                      🚗 {rep.name} (@{rep.username}) {isPiece ? '⚡[بالقطعة]' : ''} - [{tag}]
                    </option>
                  );
                })}
              </select>
              {availableReps.length === 0 && (
                <div className="text-xs text-amber-600 mt-2">
                  ⚠️ جميع المناديب مسجلين في رحلات جارية حالياً، يمكنك إنشاء مندوب جديد من تبويب "المناديب".
                </div>
              )}
            </div>

            {/* Vehicle Selection */}
            {vehicles.length > 0 && (
              <div className="bg-indigo-50/70 p-4 rounded-2xl border border-indigo-200">
                <label className="block text-xs font-bold text-indigo-900 mb-1.5 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-indigo-600" />
                  <span>العربية المصاحبة للرحلة (اختياري)</span>
                </label>
                <select
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className="w-full p-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">-- بدون تحديد عربية معينة --</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      🚐 {v.name} {v.plate_number ? `(${v.plate_number})` : ''} {v.driver_name ? `- ${v.driver_name}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* STEP 2: Choose Customer / Order Location */}
            <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">2</span>
                  <span>اختيار العميل / المحل المطلوب توصيل الأوردر له (لتحديد اللوكيشن) *</span>
                </label>
                <span className="text-xs text-blue-600 font-bold">
                  تم تحديد ({selectedCustomers.length}) عملاء
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                اختر العميل من القائمة أدناه، وسيصل للمندوب لوكيشن المحل وبياناته للقراءة فقط بدون إمكانية التعديل عليها:
              </p>

              {/* Customer Selector Dropdown */}
              <div className="flex gap-2">
                <select
                  onChange={(e) => {
                    handleAddCustomer(e.target.value);
                    e.target.value = '';
                  }}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">+ اضغط هنا لاختيار عميل لإضافته لرحلة المندوب...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      🏪 {c.business_name} ({c.name}) - {c.address || 'إحداثيات مسجلة'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Selected Customers Cards */}
              {selectedCustomers.length === 0 ? (
                <div className="p-4 bg-white border border-dashed border-amber-300 rounded-xl text-center text-xs text-amber-700">
                  ⚠️ لم تقم باختيار أي عميل بعد! يرجى اختيار العميل الذي سيتوجه إليه المندوب من القائمة أعلاه.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedCustomers.map((cust) => (
                    <div
                      key={cust.id}
                      className="p-3 bg-white border border-blue-200 rounded-xl shadow-xs flex items-center justify-between"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="p-2 bg-amber-50 text-amber-600 rounded-lg mt-0.5">
                          <MapPin className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-bold text-xs text-slate-900">{cust.business_name}</div>
                          <div className="text-[11px] text-slate-500">{cust.name} • {cust.phone || 'بدون هاتف'}</div>
                          <div className="text-[10px] text-blue-600 font-mono mt-0.5">
                            📍 {cust.address || 'إحداثيات GPS مسجلة'}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveCustomer(cust.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="إزالة هذا العميل من الرحلة"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* STEP 3: Choose Products for Custody */}
            <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">3</span>
                  <span>المنتجات المسلمة كعهدة من المخزن *</span>
                </label>
                <span className="text-xs text-slate-500">الأسعار معتمدة ومقفلة</span>
              </div>

              <div className="flex gap-2">
                <select
                  onChange={(e) => {
                    handleAddItemRow(e.target.value);
                    e.target.value = '';
                  }}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="">+ اضغط هنا لاختيار صنف لإضافته للعهدة...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.stock_quantity <= 0}>
                      {p.name} (المتاح: {p.stock_quantity} {p.unit}) - {p.unit_price} ج.م
                    </option>
                  ))}
                </select>
              </div>

              {/* Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">المنتج</th>
                      <th className="py-2.5 px-3">سعر البيع</th>
                      <th className="py-2.5 px-3">المتاح بالمخزن</th>
                      <th className="py-2.5 px-3 w-28">الكمية المسلمة</th>
                      <th className="py-2.5 px-3">إجمالي القيمة</th>
                      <th className="py-2.5 px-3 text-center">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dispatchItems.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="py-8 text-center text-slate-400 text-xs">
                          لم تقم باختيار أي منتجات بعد. اختر أصنافاً من القائمة أعلاه.
                        </td>
                      </tr>
                    ) : (
                      dispatchItems.map((item, index) => (
                        <tr key={item.product_id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {item.name}
                            <span className="text-[10px] text-slate-400 block font-mono">{item.code}</span>
                          </td>
                          <td className="py-2.5 px-3 text-emerald-600 font-bold">{item.unit_price} ج.م</td>
                          <td className="py-2.5 px-3 text-slate-500">{item.stock_quantity} {item.unit}</td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="1"
                              max={item.stock_quantity}
                              value={item.quantity}
                              onChange={(e) => handleUpdateQuantity(index, e.target.value)}
                              className="w-20 p-1.5 bg-white border border-slate-300 rounded-lg text-center font-bold text-slate-900"
                            />
                          </td>
                          <td className="py-2.5 px-3 font-bold text-slate-800">
                            {(item.quantity * item.unit_price).toFixed(2)} ج.م
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(index)}
                              className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* STEP 4: Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">4. ملاحظات أو تعليمات للمندوب</label>
              <textarea
                rows="2"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="أية ملاحظات خاصة بهذه الرحلة..."
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting || dispatchItems.length === 0 || !selectedRepId || selectedCustomers.length === 0}
              className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-sm"
            >
              <Truck className="w-5 h-5" />
              <span>{submitting ? 'جاري تجهيز الرحلة...' : 'تسليم العهدة وتثبيت اللوكيشن وخروج المندوب'}</span>
            </button>
          </form>
        </div>

        {/* Sidebar Summary */}
        <div className="space-y-4">
          <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-md space-y-4">
            <h3 className="font-bold text-sm text-slate-200 border-b border-slate-800 pb-2">
              ملخص الرحلة المجهزة
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>العملاء / اللوكيشنات المحددة:</span>
                <b className="text-white">{selectedCustomers.length} عملاء</b>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>عدد أصناف العهدة:</span>
                <b className="text-white">{dispatchItems.length} صنف</b>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>إجمالي القطع المسلمة:</span>
                <b className="text-white">{totalUnits} قطعة</b>
              </div>
              <div className="flex justify-between text-slate-400 pt-2 border-t border-slate-800">
                <span>إجمالي القيمة المالية:</span>
                <b className="text-emerald-400 text-base font-bold">{totalValue.toFixed(2)} ج.م</b>
              </div>
            </div>
          </div>

          {/* Busy Reps List */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
            <h3 className="font-bold text-xs text-slate-800 mb-3">
              مناديب في رحلات جارية ({busyReps.length})
            </h3>
            {busyReps.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs">
                لا يوجد مناديب في الميدان حالياً.
              </div>
            ) : (
              <div className="space-y-2">
                {busyReps.map((r) => (
                  <div key={r.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">🚗 {r.name}</div>
                      <div className="text-[10px] text-slate-400">{r.phone || 'بدون هاتف'}</div>
                    </div>
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                      نشط
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
