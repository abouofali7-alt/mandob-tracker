import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { 
  ReceiptText, Users, Plus, Minus, CheckCircle2, AlertCircle, 
  MapPin, ShoppingCart, DollarSign, ArrowLeft, Building2, Printer, Share2, Send 
} from 'lucide-react';

export default function RepInvoicing({ setActiveTab, preSelectedCustomer }) {
  const [assignedCustomers, setAssignedCustomers] = useState([]);
  const [custody, setCustody] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(preSelectedCustomer?.customer_id || '');
  const [quantities, setQuantities] = useState({});
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedInvoice, setCompletedInvoice] = useState(null);

  const loadData = async () => {
    try {
      const tripRes = await api.getMyActiveTrip();
      if (tripRes.success) {
        if (tripRes.custody) setCustody(tripRes.custody);
        if (tripRes.assigned_customers) {
          setAssignedCustomers(tripRes.assigned_customers);
          if (!selectedCustomerId && tripRes.assigned_customers.length > 0) {
            const firstPending = tripRes.assigned_customers.find(c => c.delivery_status !== 'delivered');
            if (firstPending) {
              setSelectedCustomerId(firstPending.customer_id);
            }
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleIncrement = (productId, maxAvailable) => {
    const current = quantities[productId] || 0;
    if (current < maxAvailable) {
      setQuantities({ ...quantities, [productId]: current + 1 });
    }
  };

  const handleDecrement = (productId) => {
    const current = quantities[productId] || 0;
    if (current > 0) {
      setQuantities({ ...quantities, [productId]: current - 1 });
    }
  };

  // Calculate total invoice value
  const totalAmount = custody.reduce((sum, item) => {
    const qty = quantities[item.product_id] || 0;
    return sum + (qty * item.unit_price);
  }, 0);

  const totalItemsCount = Object.values(quantities).reduce((sum, q) => sum + q, 0);

  const activeCustomer = assignedCustomers.find(c => c.customer_id === Number(selectedCustomerId));

  const handleSubmitInvoice = async (e) => {
    e.preventDefault();
    if (!selectedCustomerId) {
      setError('يرجى اختيار العميل المسند إليك');
      return;
    }

    const itemsToSubmit = Object.keys(quantities)
      .filter(pId => quantities[pId] > 0)
      .map(pId => ({
        product_id: Number(pId),
        quantity: quantities[pId]
      }));

    if (itemsToSubmit.length === 0) {
      setError('يرجى تحديد كمية لمنتج واحد على الأقل تم تسليمه للعميل');
      return;
    }

    setError('');
    setSubmitting(true);

    let lat = null;
    let lng = null;

    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch (e) {}
    }

    try {
      const res = await api.createInvoice({
        customer_id: Number(selectedCustomerId),
        items: itemsToSubmit,
        notes,
        lat,
        lng
      });

      if (res.success) {
        setCompletedInvoice(res.invoice);
        setQuantities({});
        setNotes('');
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ الفاتورة');
    } finally {
      setSubmitting(false);
    }
  };

  // Function to print / export invoice as PDF
  const handlePrintPDF = (inv) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة (Popups) لتحميل الفاتورة PDF');
      return;
    }

    const itemsRows = (inv.items || []).map((item, idx) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${idx + 1}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${item.product_name}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${item.quantity}</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${Number(item.unit_price).toFixed(2)} ج.م</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: left; font-weight: bold;">${Number(item.total_price).toFixed(2)} ج.م</td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>فاتورة بيع - ${inv.invoice_number}</title>
        <style>
          body {
            font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
            direction: rtl;
            padding: 30px;
            color: #1e293b;
            background: #fff;
          }
          .invoice-box {
            max-width: 700px;
            margin: auto;
            border: 2px solid #2563eb;
            border-radius: 12px;
            padding: 24px;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 2px solid #e2e8f0;
            padding-bottom: 16px;
            margin-bottom: 20px;
          }
          .title {
            font-size: 22px;
            font-weight: bold;
            color: #1d4ed8;
          }
          .meta-table {
            width: 100%;
            margin-bottom: 20px;
            font-size: 13px;
          }
          .meta-table td {
            padding: 4px 0;
          }
          .items-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 13px;
            margin-bottom: 24px;
          }
          .items-table th {
            background: #f1f5f9;
            padding: 10px 8px;
            text-align: right;
            border-bottom: 2px solid #cbd5e1;
          }
          .total-box {
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            padding: 14px;
            border-radius: 8px;
            text-align: left;
            font-size: 16px;
            font-weight: bold;
          }
          .footer {
            text-align: center;
            font-size: 11px;
            color: #94a3b8;
            margin-top: 30px;
            border-top: 1px dashed #cbd5e1;
            padding-top: 12px;
          }
          @media print {
            body { padding: 0; }
            .invoice-box { border: none; }
          }
        </style>
      </head>
      <body>
        <div class="invoice-box">
          <div class="header">
            <div>
              <div class="title">فاتورة تسليم واستلام مبيعات</div>
              <div style="font-size: 12px; color: #64748b; margin-top: 4px;">نظام إدارة وتوزيع المناديب</div>
            </div>
            <div style="text-align: left;">
              <div style="font-weight: bold; font-family: monospace; font-size: 14px;">${inv.invoice_number}</div>
              <div style="font-size: 12px; color: #64748b;">${new Date(inv.created_at || Date.now()).toLocaleDateString('ar-EG')}</div>
            </div>
          </div>

          <table class="meta-table">
            <tr>
              <td style="width: 50%;"><b>اسم المحل / العميل:</b> ${inv.business_name || inv.customer_name}</td>
              <td><b>المندوب المسلم:</b> ${inv.rep_name}</td>
            </tr>
            <tr>
              <td><b>المسؤول:</b> ${inv.customer_name}</td>
              <td><b>حالة الدفع:</b> مدفوع نقداً بالكامل</td>
            </tr>
            <tr>
              <td><b>العنوان:</b> ${inv.customer_address || 'مسجل بالخريطة'}</td>
              <td><b>الوقت:</b> ${new Date(inv.created_at || Date.now()).toLocaleTimeString('ar-EG')}</td>
            </tr>
          </table>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width: 40px; text-align: center;">#</th>
                <th>الصنف والبيان</th>
                <th style="text-align: center;">الكمية</th>
                <th style="text-align: center;">سعر الوحدة</th>
                <th style="text-align: left;">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>

          <div class="total-box">
            إجمالي الفاتورة الصافي: <span style="color: #15803d; font-size: 20px;">${Number(inv.total_amount).toFixed(2)} ج.م</span>
          </div>

          <div class="footer">
            شكراً لتعاملكم معنا • تم إنشاء هذه الفاتورة إلكترونياً واعتمادها لحظياً
          </div>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  };

  // Function to send invoice directly to customer via WhatsApp
  const handleSendWhatsApp = (inv) => {
    let customerPhone = activeCustomer?.phone || '';
    // Format Egyptian numbers to international format
    let cleanPhone = customerPhone.replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('01')) {
      cleanPhone = '2' + cleanPhone;
    }

    const itemsSummary = (inv.items || [])
      .map(item => `• ${item.product_name} × ${item.quantity} = ${Number(item.total_price).toFixed(2)} ج.م`)
      .join('\n');

    const msg = `مرحباً بك عميلنا العزيز (${inv.business_name || inv.customer_name}) 🌸\n` +
      `فاتورة مبيعات جديدة رقم: *${inv.invoice_number}*\n` +
      `تاريخ: ${new Date(inv.created_at || Date.now()).toLocaleDateString('ar-EG')}\n` +
      `المندوب: ${inv.rep_name}\n\n` +
      `*تفاصيل الأصناف المستلمة:*\n${itemsSummary}\n\n` +
      `💰 *إجمالي الفاتورة:* *${Number(inv.total_amount).toFixed(2)} ج.م*\n` +
      `تم الدفع والاستلام بنجاح. شكراً لتعاملكم معنا!`;

    const waUrl = cleanPhone 
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;

    window.open(waUrl, '_blank');
  };

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
        <span>جاري تحميل بيانات الفاتورة...</span>
      </div>
    );
  }

  // Invoice Success Screen with PDF and WhatsApp buttons
  if (completedInvoice) {
    return (
      <div className="max-w-md mx-auto bg-white rounded-3xl border border-slate-200 p-6 shadow-xl space-y-5 text-center">
        <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900">تم تسجيل العملية وإرسالها للإدارة!</h2>
          <p className="text-xs text-slate-500 mt-1">
            تم إشعار الآدمن فوراً وخصم الكميات من عهدتك وتحديث حالة الأوردر
          </p>
        </div>

        {/* Invoice Summary Box */}
        <div className="bg-slate-50 p-4 rounded-2xl text-right text-xs space-y-2 border border-slate-100 font-mono">
          <div className="flex justify-between">
            <span className="text-slate-400">رقم الفاتورة:</span>
            <b className="text-slate-900">{completedInvoice.invoice_number}</b>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">العميل:</span>
            <b className="text-slate-900">{completedInvoice.business_name || completedInvoice.customer_name}</b>
          </div>
          <div className="flex justify-between pt-2 border-t border-slate-200 text-sm">
            <span className="text-slate-700 font-bold">إجمالي المبلغ:</span>
            <b className="text-emerald-600 text-base">{completedInvoice.total_amount.toFixed(2)} ج.م</b>
          </div>
        </div>

        {/* PDF & WhatsApp Action Buttons */}
        <div className="space-y-2.5 pt-2">
          <button
            type="button"
            onClick={() => handlePrintPDF(completedInvoice)}
            className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة / حفظ الفاتورة PDF للعميل</span>
          </button>

          <button
            type="button"
            onClick={() => handleSendWhatsApp(completedInvoice)}
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>إرسال الفاتورة عبر واتساب للعميل</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rep-home')}
            className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs transition-all cursor-pointer mt-2"
          >
            الرجوع لشاشة المحطات والعهدة
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <ReceiptText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">تسليم أوردر وفاتورة بيع</h2>
            <div className="text-[11px] text-slate-400">البيانات والأسعار مقفلة ومحددة من الإدارة</div>
          </div>
        </div>

        <button
          onClick={() => setActiveTab('rep-home')}
          className="p-2 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmitInvoice} className="space-y-4">
        {/* Step 1: Assigned Customer Info (READ ONLY) */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2">
          <label className="block text-xs font-bold text-slate-700">1. العميل المسند إليك لهذه الرحلة</label>
          
          {assignedCustomers.length > 1 ? (
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-blue-500"
            >
              {assignedCustomers.map(c => (
                <option key={c.customer_id} value={c.customer_id} disabled={c.delivery_status === 'delivered'}>
                  {c.business_name} ({c.customer_name}) {c.delivery_status === 'delivered' ? '✓ تم تسليمه' : ''}
                </option>
              ))}
            </select>
          ) : null}

          {activeCustomer ? (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-1">
              <div className="font-bold text-sm text-slate-900">🏪 {activeCustomer.business_name}</div>
              <div className="text-slate-600">المسؤول: <b>{activeCustomer.customer_name}</b> • هاتف: {activeCustomer.phone || 'غير مسجل'}</div>
              <div className="text-slate-400 flex items-center gap-1 text-[11px]">
                <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                <span>العنوان: {activeCustomer.address || 'موقع مسجل بالخريطة'}</span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-amber-600 bg-amber-50 p-2.5 rounded-xl">
              ⚠️ لا يوجد عملاء معينين لهذه الرحلة من قبل الإدارة.
            </div>
          )}
        </div>

        {/* Step 2: Select Items from Custody */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-700">2. حدد الكميات المباعة (من عهدتك المسلمة)</label>
            <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-bold">الأسعار مقفلة</span>
          </div>

          {custody.length === 0 ? (
            <div className="text-center py-6 text-slate-400 text-xs">
              ⚠️ لا توجد عهدة مسجلة لك حالياً.
            </div>
          ) : (
            <div className="space-y-2.5">
              {custody.map((item) => {
                const qty = quantities[item.product_id] || 0;
                const canAdd = qty < item.quantity_remaining;

                return (
                  <div
                    key={item.product_id}
                    className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between ${
                      qty > 0 ? 'border-blue-500 bg-blue-50/40' : 'border-slate-100 bg-slate-50/50'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-900">{item.product_name}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className="font-bold text-emerald-600">{item.unit_price} ج.م</span>
                        <span>•</span>
                        <span className="text-[11px] text-slate-400">
                          المتاح معك: <b>{item.quantity_remaining} {item.unit}</b>
                        </span>
                      </div>
                    </div>

                    {/* Plus / Minus Counter */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDecrement(item.product_id)}
                        disabled={qty === 0}
                        className="w-8 h-8 rounded-xl bg-slate-200 hover:bg-slate-300 disabled:opacity-40 flex items-center justify-center font-bold text-slate-700 transition-colors cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <span className="w-8 text-center font-bold text-sm text-slate-900">
                        {qty}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleIncrement(item.product_id, item.quantity_remaining)}
                        disabled={!canAdd}
                        className="w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 flex items-center justify-center font-bold text-white transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Notes */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <label className="block text-xs font-bold text-slate-700 mb-1">3. ملاحظات على الاستلام (اختياري)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: تم الاستلام والدفع كاش..."
            className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
          />
        </div>

        {/* Invoice Summary & Big Submit Button */}
        <div className="bg-slate-900 text-white p-5 rounded-3xl shadow-xl space-y-3">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400">عدد القطع المباعة:</span>
            <b className="text-slate-200">{totalItemsCount} قطعة</b>
          </div>
          <div className="flex justify-between items-center text-sm pt-2 border-t border-slate-800">
            <span className="font-semibold text-slate-300">إجمالي الفاتورة المطلوب تحصيله:</span>
            <span className="text-2xl font-bold text-emerald-400">{totalAmount.toFixed(2)} ج.م</span>
          </div>

          <button
            type="submit"
            disabled={submitting || totalItemsCount === 0 || !selectedCustomerId}
            className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-2xl text-sm shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{submitting ? 'جاري إرسال الفاتورة...' : 'إتمام الفاتورة وتأكيد تسليم الأوردر للآدمن'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
