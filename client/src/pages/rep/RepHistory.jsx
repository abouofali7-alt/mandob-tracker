import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { FileCheck, ReceiptText, Clock, ShoppingBag, ArrowLeft } from 'lucide-react';

export default function RepHistory({ setActiveTab }) {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadInvoices = async () => {
    try {
      const res = await api.getInvoices();
      if (res.success) setInvoices(res.invoices);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
  }, []);

  const totalSales = invoices.reduce((sum, inv) => sum + Number(inv.total_amount), 0);

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
        <span>جاري تحميل الفواتير...</span>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <FileCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">فواتير رحلة اليوم</h2>
            <div className="text-[11px] text-slate-400">إجمالي {invoices.length} فواتير منفذة</div>
          </div>
        </div>

        <button
          onClick={() => setActiveTab('rep-home')}
          className="p-2 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </div>

      {/* Total Card */}
      <div className="bg-slate-900 text-white p-5 rounded-3xl shadow-md flex items-center justify-between">
        <div>
          <div className="text-xs text-slate-400">إجمالي المبيعات المنفذة</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{totalSales.toFixed(2)} ج.م</div>
        </div>
        <div className="text-xs bg-slate-800 px-3 py-1.5 rounded-xl text-slate-300">
          {invoices.length} فواتير
        </div>
      </div>

      {/* Invoices List */}
      <div className="space-y-3">
        {invoices.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-slate-400 text-xs">
            لم تسجل أية فواتير خلال رحلة اليوم بعد.
          </div>
        ) : (
          invoices.map((inv) => (
            <div key={inv.id} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">{inv.business_name || inv.customer_name}</h3>
                  <div className="text-[11px] text-slate-400 font-mono mt-0.5">{inv.invoice_number}</div>
                </div>
                <div className="text-left font-bold text-sm text-emerald-600">
                  {Number(inv.total_amount).toFixed(2)} ج.م
                </div>
              </div>

              {/* Items summary */}
              <div className="bg-slate-50 p-2.5 rounded-xl text-xs space-y-1 text-slate-600">
                {(inv.items || []).map((item) => (
                  <div key={item.id} className="flex justify-between">
                    <span>{item.product_name} × {item.quantity}</span>
                    <b className="text-slate-800">{Number(item.total_price).toFixed(2)} ج.م</b>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>{new Date(inv.created_at).toLocaleTimeString('ar-EG')}</span>
                </span>
                <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                  مدفوع نقداً
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
