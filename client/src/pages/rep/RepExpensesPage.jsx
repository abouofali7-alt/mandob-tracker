import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { 
  Truck, Fuel, Wrench, DollarSign, Plus, Clock, 
  CheckCircle2, XCircle, AlertCircle, RefreshCw, 
  Image as ImageIcon, Eye, Camera, Percent, Calendar
} from 'lucide-react';
import Modal from '../../components/Modal';

const EXPENSE_TYPES = [
  { id: 'fuel', label: 'وقود وبنزين' },
  { id: 'vehicle_maintenance', label: 'صيانة وإصلاح سيارات/دراجات' },
  { id: 'oil_change', label: 'تغيير زيوت وشحوم وفلاتر' },
  { id: 'tolls_road_fees', label: 'كارتات ورسوم طرق وموازين' },
  { id: 'parking', label: 'مواقف وجراجات وانتظار' },
  { id: 'spare_parts', label: 'قطع غيار وإطارات' },
  { id: 'travel_allowance', label: 'بدلات سفر وانتقال نقدية' },
  { id: 'other_transport', label: 'مصروفات انتقالات أخرى' },
];

const TYPE_LABELS = {
  fuel: 'وقود وبنزين',
  vehicle_maintenance: 'صيانة وإصلاح سيارات/دراجات',
  oil_change: 'تغيير زيوت وشحوم وفلاتر',
  tolls_road_fees: 'كارتات ورسوم طرق وموازين',
  parking: 'مواقف وجراجات وانتظار',
  spare_parts: 'قطع غيار وإطارات',
  travel_allowance: 'بدلات سفر وانتقال',
  other_transport: 'مصروفات انتقالات أخرى'
};

export default function RepExpensesPage() {
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [summary, setSummary] = useState({
    total_count: 0,
    total_approved_amount: 0,
    total_pending_amount: 0,
    pending_count: 0,
    approved_count: 0,
    rejected_count: 0
  });
  const [loading, setLoading] = useState(true);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);

  // Form State
  const [form, setForm] = useState({
    expense_type: 'fuel',
    requested_amount: '',
    notes: '',
    attachment_url: '',
    odometer_reading: ''
  });
  const [submitting, setSubmitting] = useState(false);
  const [successToast, setSuccessToast] = useState('');

  const loadRequests = async () => {
    setLoading(true);
    try {
      const res = await api.getMyExpenseRequests();
      if (res.success) {
        setRequests(res.requests || []);
        if (res.summary) setSummary(res.summary);
      }
    } catch (err) {
      console.error('Error loading my expense requests:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, []);

  // Listen for Admin's response in real-time
  useEffect(() => {
    if (!socket || !user) return;
    const handleResponded = (data) => {
      if (data.rep_id === user.id) {
        loadRequests();
        const actionLabel = data.status === 'approved' 
          ? `✓ تم اعتماد طلب المصروف بمبلغ ${data.approved_amount} ج.م`
          : data.status === 'adjusted'
            ? `⚡ تم اعتماد طلب المصروف بقيمة معدلة ${data.approved_amount} ج.م`
            : `✕ تم رفض طلب المصروف (${data.admin_notes || 'بناءً على مراجعة الإدارة'})`;
        setSuccessToast(actionLabel);
        setTimeout(() => setSuccessToast(''), 8000);
      }
    };

    socket.on('rep_expense_request_responded', handleResponded);
    return () => {
      socket.off('rep_expense_request_responded', handleResponded);
    };
  }, [user]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!form.requested_amount || Number(form.requested_amount) <= 0 || !form.notes.trim()) {
      alert('يرجى تحديد المبلغ المطلوب وكتابة بيان وتفاصيل المصروف');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitMyExpenseRequest({
        expense_type: form.expense_type,
        requested_amount: Number(form.requested_amount),
        notes: form.notes.trim(),
        attachment_url: form.attachment_url || null,
        odometer_reading: form.odometer_reading ? parseInt(form.odometer_reading, 10) : null
      });

      if (res.success) {
        setIsNewModalOpen(false);
        setForm({
          expense_type: 'fuel',
          requested_amount: '',
          notes: '',
          attachment_url: '',
          odometer_reading: ''
        });
        setSuccessToast('✓ تم إرسال طلب المصروف بنجاح بانتظار مراجعة واعتماد المدير');
        setTimeout(() => setSuccessToast(''), 6000);
        loadRequests();
      }
    } catch (err) {
      alert(err.message || 'فشل في إرسال طلب المصروف');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Toast Notification */}
      {successToast && (
        <div className="p-4 bg-emerald-600 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-lg flex items-center justify-between animate-fadeIn">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{successToast}</span>
          </div>
          <button onClick={() => setSuccessToast('')} className="text-white/80 hover:text-white cursor-pointer">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Top Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-xs">
            <Fuel className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">مصروفات وسائل النقل والوقود</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              تقديم طلبات مصروفات البنزين، تغيير الزيوت، صيانة المركبة، ورسوم الطرق ومتابعة موافقة الإدارة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsNewModalOpen(true)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>طلب مصروف جديد (وقود / صيانة)</span>
          </button>

          <button
            onClick={loadRequests}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* 2. Rep KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        {/* Approved Amount */}
        <div className="bg-gradient-to-br from-emerald-600 to-teal-800 text-white p-5 rounded-3xl shadow-lg shadow-emerald-500/15 space-y-1">
          <span className="text-xs text-emerald-100 font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            إجمالي المصروفات المعتمدة لك
          </span>
          <div className="text-2xl font-black">
            {Number(summary.total_approved_amount || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-emerald-200 pt-1">
            {summary.approved_count || 0} طلب معتمد من المدير
          </div>
        </div>

        {/* Pending Requests */}
        <div className="bg-gradient-to-br from-amber-600 to-orange-700 text-white p-5 rounded-3xl shadow-lg shadow-amber-500/15 space-y-1">
          <span className="text-xs text-amber-100 font-medium flex items-center gap-1.5">
            <Clock className="w-4 h-4" />
            طلبات قيد المراجعة لدى الإدارة
          </span>
          <div className="text-2xl font-black">
            {Number(summary.total_pending_amount || 0).toLocaleString('ar-EG')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[11px] text-amber-200 pt-1">
            {summary.pending_count || 0} طلب بانتظار اتخاذ القرار
          </div>
        </div>

        {/* Rejected Requests */}
        <div className="bg-gradient-to-br from-slate-800 to-slate-900 text-white p-5 rounded-3xl shadow-lg space-y-1">
          <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
            <XCircle className="w-4 h-4 text-rose-400" />
            الطلبات المرفوضة
          </span>
          <div className="text-2xl font-black text-rose-300">
            {summary.rejected_count || 0} <span className="text-xs font-normal text-slate-300">طلب</span>
          </div>
          <div className="text-[11px] text-slate-400 pt-1">
            تم توضيح أسباب الرفض داخل سجل الطلبات
          </div>
        </div>

      </div>

      {/* 3. Requests History Table */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-slate-900">سجل طلبات المصروفات الخاصة بك</h3>
            <p className="text-xs text-slate-500">متابعة حالة كل طلب، المبلغ المعتمد من المدير، وملاحظات الإدارة</p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            {requests.length} طلب
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
              <tr>
                <th className="py-2.5 px-3">رقم الطلب</th>
                <th className="py-2.5 px-3">التاريخ والوقت</th>
                <th className="py-2.5 px-3">نوع المصروف</th>
                <th className="py-2.5 px-3">المبلغ المطلوب</th>
                <th className="py-2.5 px-3">المعتمد للصرف</th>
                <th className="py-2.5 px-3">البيان والملاحظات</th>
                <th className="py-2.5 px-3 text-center">الإيصال</th>
                <th className="py-2.5 px-3 text-center">حالة الطلب</th>
                <th className="py-2.5 px-3">ملاحظات وقرار المدير</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {requests.map(req => {
                const isPending = req.status === 'pending';
                const isApproved = req.status === 'approved';
                const isAdjusted = req.status === 'adjusted';
                const isRejected = req.status === 'rejected';

                return (
                  <tr key={req.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-3 font-mono font-bold text-slate-500 whitespace-nowrap">
                      #{req.id}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(req.created_at).toLocaleDateString('ar-EG')} {new Date(req.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-3 px-3 font-bold text-emerald-700 whitespace-nowrap">
                      {TYPE_LABELS[req.expense_type] || req.expense_type}
                    </td>
                    <td className="py-3 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                      {Number(req.requested_amount).toLocaleString('ar-EG')} ج.م
                    </td>
                    <td className="py-3 px-3 font-mono font-black whitespace-nowrap">
                      {req.approved_amount !== null && req.approved_amount !== undefined ? (
                        <span className={isAdjusted ? 'text-indigo-700' : 'text-emerald-700'}>
                          {Number(req.approved_amount).toLocaleString('ar-EG')} ج.م
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-[200px]">
                      <div className="font-medium text-slate-800 truncate" title={req.notes}>{req.notes}</div>
                      {req.odometer_reading && (
                        <div className="text-[10px] text-slate-400 font-mono">عداد: {req.odometer_reading} كم</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {req.attachment_url ? (
                        <button
                          type="button"
                          onClick={() => setPreviewImage(req.attachment_url)}
                          className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors cursor-pointer"
                          title="عرض الإيصال"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {isPending && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          قيد المراجعة ⏳
                        </span>
                      )}
                      {isApproved && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          معتمد بالكامل ✓
                        </span>
                      )}
                      {isAdjusted && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          معتمد بقيمة معدلة ⚡
                        </span>
                      )}
                      {isRejected && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          مرفوض ✕
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-[200px]">
                      {req.admin_notes ? (
                        <span className={`text-[11px] font-medium block truncate ${isRejected ? 'text-rose-600 font-bold' : 'text-slate-700'}`} title={req.admin_notes}>
                          {req.admin_notes}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {requests.length === 0 && (
          <div className="text-center py-8 text-slate-400 text-xs">
            لم تقم بتقديم أية طلبات مصروفات حتى الآن. يمكنك تقديم طلب جديد عند تزويد المركبة بالوقود أو إجراء صيانة.
          </div>
        )}
      </div>

      {/* 4. New Request Modal */}
      {isNewModalOpen && (
        <Modal
          isOpen={isNewModalOpen}
          onClose={() => setIsNewModalOpen(false)}
          title="تقديم طلب مصروف وسائل نقل جديد"
        >
          <form onSubmit={handleSubmitRequest} className="space-y-4">
            
            {/* Expense Type */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                نوع المصروف <span className="text-rose-500">*</span>
              </label>
              <select
                value={form.expense_type}
                onChange={(e) => setForm({ ...form, expense_type: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden"
                required
              >
                {EXPENSE_TYPES.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>

            {/* Requested Amount */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                المبلغ المطلوب بالجنيه (ج.م) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  placeholder="0.00"
                  value={form.requested_amount}
                  onChange={(e) => setForm({ ...form, requested_amount: e.target.value })}
                  className="w-full pr-3 pl-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden font-black font-mono text-emerald-700"
                  required
                />
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">ج.م</span>
              </div>
            </div>

            {/* Notes / Statement */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                بيان وتفاصيل المصروف والسبب <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows="2"
                placeholder="مثال: تفويل بنزين 92 للمركبة بقيمة 300 ج.م من محطة وطنية أثناء خط سير طنطا..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden resize-none"
                required
              />
            </div>

            {/* Odometer Reading */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                قراءة عداد الكيلومتر الحالية (اختياري)
              </label>
              <input
                type="number"
                placeholder="مثال: 45200"
                value={form.odometer_reading}
                onChange={(e) => setForm({ ...form, odometer_reading: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-hidden font-mono"
              />
            </div>

            {/* Receipt Image Attachment */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                صورة فاتورة المحطة أو إيصال الصيانة (مستحسن)
              </label>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => {
                      setForm({ ...form, attachment_url: reader.result });
                    };
                    reader.readAsDataURL(file);
                  }
                }}
                className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
              />
              {form.attachment_url && (
                <div className="mt-2 flex items-center gap-2">
                  <img src={form.attachment_url} alt="مرفق" className="w-12 h-12 rounded-lg object-cover border" />
                  <span className="text-[11px] text-emerald-600 font-bold">تم إرفاق صورة الإيصال بنجاح ✓</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsNewModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'جاري الإرسال...' : 'إرسال الطلب للإدارة'}
              </button>
            </div>

          </form>
        </Modal>
      )}

      {/* Image Preview Modal */}
      {previewImage && (
        <Modal
          isOpen={!!previewImage}
          onClose={() => setPreviewImage(null)}
          title="معاينة إيصال المصروف"
        >
          <div className="space-y-4">
            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-900 rounded-2xl p-2">
              <img src={previewImage} alt="إيصال المصروف" className="max-w-full max-h-[65vh] object-contain rounded-lg" />
            </div>
            <div className="text-center">
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="px-5 py-2 bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </Modal>
      )}

    </div>
  );
}
