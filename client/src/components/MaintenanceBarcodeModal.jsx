import { printDeviceSticker } from '../utils/stickerPrinter';
import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { 
  X, Printer, QrCode, Wrench, Smartphone, User, Phone, Package,
  MapPin, Calendar, Clock, DollarSign, History, CheckCircle, 
  AlertCircle, ShieldCheck, Tag, Copy, Check, ChevronDown, Layers, FileText
} from 'lucide-react';
import { api } from '../services/api';

const STATUS_MAP = {
  received: { label: 'استلام الجهاز', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  under_inspection: { label: 'قيد الفحص والتشخيص', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  in_progress: { label: 'جاري الإصلاح', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  waiting_parts: { label: 'بانتظار قطع غيار', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  repaired: { label: 'تم الإصلاح بنجاح', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  delivered: { label: 'تم التسليم للعميل', color: 'bg-teal-100 text-teal-800 border-teal-200' },
  settled: { label: 'تمت التسوية', color: 'bg-gray-100 text-gray-800 border-gray-200' }
};

const formatDateSafe = (dateVal) => {
  if (!dateVal) return 'غير محدد';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleDateString('ar-EG');
  } catch (e) {
    return String(dateVal);
  }
};

export default function MaintenanceBarcodeModal({ trip, onClose }) {
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState('');
  const [deviceHistory, setDeviceHistory] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const [printMode, setPrintMode] = useState('sticker'); // 'sticker' | 'full'
  const barcodeSvgRef = useRef(null);
  const stickerBarcodeSvgRef = useRef(null);

  const serial = trip?.serial_number ? trip.serial_number.trim() : '';
  const customer = trip?.assigned_customers && trip?.assigned_customers[0] ? trip.assigned_customers[0] : (trip?.invoices && trip?.invoices[0] ? trip.invoices[0] : null);
  const statusInfo = STATUS_MAP[trip?.maintenance_status] || STATUS_MAP.received;

  // Direct Mobile Scan URL (Opens Device History Card immediately on phone camera scan!)
  const scanUrl = typeof window !== 'undefined' 
    ? `${window.location.origin}/?scan=${encodeURIComponent(serial || ('WO-' + (trip?.id || '0')))}`
    : '';

  // 1. Generate QR Code & Barcode
  useEffect(() => {
    if (!trip) return;

    const rawBarcode = serial || `WO-${trip.id}`;
    const isAscii = /^[\x20-\x7E]+$/.test(rawBarcode);
    const barcodeValue = isAscii ? rawBarcode : `WO-${trip.id}`;
    const barcodeFn = typeof JsBarcode === 'function' ? JsBarcode : (JsBarcode && JsBarcode.default ? JsBarcode.default : null);

    const renderBarcode = (ref) => {
      if (ref && barcodeFn) {
        try {
          barcodeFn(ref, barcodeValue, {
            format: 'CODE128',
            width: 1.6,
            height: 38,
            displayValue: true,
            font: 'sans-serif',
            fontSize: 12,
            textMargin: 2,
            margin: 2
          });
        } catch (err) {
          console.warn('JsBarcode render error:', err);
        }
      }
    };

    renderBarcode(barcodeSvgRef.current);
    renderBarcode(stickerBarcodeSvgRef.current);

    // QR Code with direct Mobile Inspection URL
    if (scanUrl) {
      QRCode.toDataURL(scanUrl, {
        width: 180,
        margin: 1,
        color: {
          dark: '#0f172a',
          light: '#ffffff'
        }
      })
        .then(url => setQrCodeDataUrl(url))
        .catch(err => console.error('Error generating QR code:', err));
    }
  }, [trip, serial, scanUrl]);

  // 2. Fetch full device maintenance history
  useEffect(() => {
    if (!serial) return;
    setLoadingHistory(true);
    api.getDeviceHistory(serial)
      .then(res => {
        if (res.success) {
          setDataHistory(res);
        }
      })
      .catch(err => console.error('Error fetching device history:', err))
      .finally(() => setLoadingHistory(false));

    function setDataHistory(res) {
      setDeviceHistory(res);
    }
  }, [serial]);

  // Print Handlers
  const handlePrintSticker = () => {
    printDeviceSticker({
      serialNumber: serial,
      deviceModel: trip?.device_model,
      customerName: customer?.business_name || customer?.customer_name || customer?.name,
      customerPhone: customer?.phone,
      orderNumber: trip?.id,
      date: formatDateSafe(trip?.created_at),
      qrDataUrl
    });
  };

  const handlePrintFull = () => {
    setPrintMode('full');
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const copySerial = () => {
    if (!serial) return;
    try {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(serial);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (e) {}
  };

  const totalHistoryCount = deviceHistory?.total_orders_count || (serial ? 1 : 1);
  const pastOrdersList = deviceHistory?.history || [];

  if (!trip) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs overflow-y-auto">
      
      {/* ------------------------------------------------------------- */}
      {/* PRINT-SPECIFIC CSS: STICKER ONLY VS FULL RECEIPT              */}
      {/* ------------------------------------------------------------- */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }

          ${printMode === 'sticker' ? `
            /* STICKER ONLY PRINTING (75mm x 50mm Compact Label) */
            #printable-thermal-sticker, #printable-thermal-sticker * {
              visibility: visible !important;
            }
            #printable-thermal-sticker {
              position: fixed !important;
              left: 0 !important;
              top: 0 !important;
              width: 76mm !important;
              min-height: 48mm !important;
              margin: 0 !important;
              padding: 2.5mm !important;
              background: white !important;
              color: black !important;
              border: 1px dashed #475569 !important;
              box-sizing: border-box !important;
            }
            @page {
              size: 76mm 50mm;
              margin: 0;
            }
          ` : `
            /* FULL RECEIPT / REPORT PRINTING */
            #printable-maintenance-card, #printable-maintenance-card * {
              visibility: visible !important;
            }
            #printable-maintenance-card {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              margin: 0 !important;
              padding: 10px !important;
              background: white !important;
            }
            .no-print {
              display: none !important;
            }
          `}
        }
      `}</style>

      {/* ------------------------------------------------------------- */}
      {/* 1. DEDICATED THERMAL STICKER (HIDDEN ON SCREEN, SHOWN ON PRINT)*/}
      {/* ------------------------------------------------------------- */}
      <div 
        id="printable-thermal-sticker"
        className="hidden print:block bg-white text-black font-sans leading-tight text-right dir-rtl"
        dir="rtl"
      >
        {/* Sticker Header */}
        <div className="flex items-center justify-between border-b pb-1 mb-1">
          <span className="font-black text-[11px] text-gray-900">مركز الصيانة والدعم الفني</span>
          <span className="font-mono font-bold text-[9px] text-gray-700">#أمر-{trip.id}</span>
        </div>

        {/* Sticker Body: QR on one side, Barcode & Details on other */}
        <div className="flex items-center justify-between gap-1.5 my-1">
          
          {/* Details & Barcode */}
          <div className="flex-1 space-y-0.5 text-[9px]">
            <div className="font-black text-[10px] text-gray-900 truncate">
              {trip.device_model || 'جهاز صيانة'}
            </div>
            <div className="font-mono font-bold text-[9px] text-gray-800">
              S/N: {serial || 'بدون سيريال'}
            </div>
            <div className="truncate text-[8.5px] text-gray-700">
              العميل: {customer?.business_name || customer?.customer_name || customer?.name || 'مسجل'}
            </div>
            {customer?.phone && (
              <div className="font-mono text-[8.5px] text-gray-600" dir="ltr">
                {customer.phone}
              </div>
            )}
            <div className="text-[7.5px] text-gray-500">
              تاريخ: {formatDateSafe(trip.created_at)}
            </div>
          </div>

          {/* QR Code */}
          <div className="flex flex-col items-center justify-center shrink-0">
            {qrCodeDataUrl ? (
              <img src={qrCodeDataUrl} alt="QR" className="w-16 h-16 object-contain" />
            ) : (
              <div className="w-16 h-16 border flex items-center justify-center text-[7px]">QR</div>
            )}
          </div>
        </div>

        {/* Barcode SVG */}
        <div className="flex flex-col items-center justify-center mt-0.5 pt-0.5 border-t">
          <svg ref={stickerBarcodeSvgRef} className="max-w-[70mm] h-7"></svg>
          <span className="text-[7px] text-gray-600 mt-0.5">
            امسح الـ QR بكاميرا الهاتف لعرض سجل صيانة الجهاز وقطع الغيار
          </span>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. MAIN MODAL DIALOG (SCREEN VIEW)                             */}
      {/* ------------------------------------------------------------- */}
      <div 
        id="printable-maintenance-card"
        className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-900 p-4 sm:p-5 text-white flex items-center justify-between shrink-0 no-print">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 shadow-inner">
              <QrCode className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold">كارت صيانة الجهاز والباركود الذكي</h2>
              <p className="text-blue-100 text-xs mt-0.5 flex items-center gap-2">
                <span>أمر شغل #{trip.id}</span>
                <span>•</span>
                <span>تاريخ: {formatDateSafe(trip.created_at)}</span>
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            {/* Quick Print Sticker Button */}
            <button
              onClick={handlePrintSticker}
              className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95 cursor-pointer"
              title="طباعة ملصق ستيكر صغير مخصص للصق على الجهاز فقط"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الاستيكر (QR + باركود)</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-4 sm:p-6 space-y-4 flex-1 overflow-y-auto">
          
          {/* Sticker Preview Box (Shows exactly what will be printed on device sticker) */}
          <div className="bg-gradient-to-br from-emerald-50 via-teal-50 to-blue-50 border-2 border-dashed border-emerald-300 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-emerald-600" />
                <span>معاينة ملصق ستيكر الجهاز (Sticker Label 75×50mm)</span>
              </span>
              <button
                type="button"
                onClick={handlePrintSticker}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all no-print"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة هذا الملصق فقط 🏷️</span>
              </button>
            </div>

            {/* Sticker Visual Representation */}
            <div className="bg-white border-2 border-slate-800 rounded-xl p-3 shadow-md max-w-md mx-auto text-slate-900 text-xs space-y-2">
              <div className="flex items-center justify-between border-b pb-1 font-bold text-[11px]">
                <span>نظام متابعة الصيانة والدعم</span>
                <span className="font-mono text-blue-700">#أمر-{trip.id}</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="font-black text-sm text-slate-900">{trip.device_model || 'جهاز صيانة'}</div>
                  <div className="font-mono font-bold text-blue-700 text-xs">S/N: {serial || 'بدون سيريال'}</div>
                  <div className="text-slate-600 text-[11px]">
                    العميل: {customer?.business_name || customer?.customer_name || 'مسجل'}
                  </div>
                  {customer?.phone && (
                    <div className="font-mono text-slate-500 text-[11px]" dir="ltr">{customer.phone}</div>
                  )}
                </div>

                {/* QR Code */}
                <div className="flex flex-col items-center justify-center shrink-0">
                  {qrCodeDataUrl ? (
                    <img src={qrCodeDataUrl} alt="QR Code" className="w-20 h-20 object-contain" />
                  ) : (
                    <div className="w-20 h-20 bg-slate-100 flex items-center justify-center text-[10px]">QR</div>
                  )}
                  <span className="text-[9px] text-emerald-700 font-bold mt-0.5">امسح للفتح 📱</span>
                </div>
              </div>

              {/* Barcode */}
              <div className="pt-1 border-t flex flex-col items-center justify-center">
                <svg ref={barcodeSvgRef} className="max-w-full h-8"></svg>
                <span className="text-[9px] text-slate-400 mt-0.5">
                  امسح الـ QR بكاميرا الهاتف لعرض سجل صيانة الجهاز وقطع الغيار
                </span>
              </div>
            </div>
          </div>

          {/* Device & Customer Specs Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            
            {/* Device Info */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-blue-600" />
                  بيانات ومواصفات الجهاز
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusInfo.color}`}>
                  {statusInfo.label}
                </span>
              </div>
              
              <div className="space-y-1 text-xs">
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-slate-500">الموديل:</span>
                  <span className="font-bold text-slate-800">{trip.device_model || 'غير محدد'}</span>
                </div>
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-slate-500">السيريال:</span>
                  <span className="font-mono font-bold text-blue-700 bg-white px-2 py-0.5 rounded border border-blue-100">
                    {serial || 'بدون سيريال'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-slate-500">الفني:</span>
                  <span className="font-bold text-slate-800">{trip.rep_name || 'غير محدد'}</span>
                </div>
                {trip.service_fee > 0 && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-500">المصنعية:</span>
                    <span className="font-bold text-emerald-700">{trip.service_fee} ج.م</span>
                  </div>
                )}
              </div>
            </div>

            {/* Customer Info */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-indigo-600" />
                  بيانات العميل
                </span>
                <span className="text-[10px] font-bold text-indigo-700">عميل مسجل</span>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-slate-500">الاسم:</span>
                  <span className="font-bold text-slate-800">{customer?.customer_name || customer?.name || 'غير مسجل'}</span>
                </div>
                {customer?.business_name && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-500">المحل:</span>
                    <span className="font-semibold text-slate-700">{customer.business_name}</span>
                  </div>
                )}
                {customer?.phone && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-500">الهاتف:</span>
                    <span className="font-mono font-bold text-slate-800" dir="ltr">{customer.phone}</span>
                  </div>
                )}
                {customer?.address && (
                  <div className="flex justify-between items-start py-0.5">
                    <span className="text-slate-500 shrink-0">العنوان:</span>
                    <span className="text-slate-700 text-left line-clamp-1">{customer.address}</span>
                  </div>
                )}
              </div>
            </div>

          </div>

          {/* Current Notes & Spare Parts */}
          {trip.maintenance_notes && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3.5 space-y-1.5 text-xs">
              <span className="font-bold text-amber-900 flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-amber-700" />
                ملاحظات الصيانة والتشخيص المنجز في هذا الأمر:
              </span>
              <p className="text-slate-700 bg-white/80 p-2.5 rounded-xl border border-amber-100 whitespace-pre-wrap leading-relaxed">
                {trip.maintenance_notes}
              </p>
            </div>
          )}

          {/* Spare Parts / Items */}
          {trip.items && trip.items.length > 0 && (
            <div className="bg-blue-50/60 border border-blue-200 rounded-2xl p-3.5 space-y-2 text-xs">
              <span className="font-bold text-blue-900 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-blue-600" />
                قطع الغيار والأصناف الملحقة بأمر الشغل:
              </span>
              <div className="flex flex-wrap gap-2">
                {trip.items.map((it, idx) => (
                  <span key={idx} className="bg-white px-2.5 py-1 rounded-lg border border-blue-100 font-medium text-slate-800 flex items-center gap-1 shadow-2xs">
                    <span>{it.product_name || it.name}</span>
                    <span className="bg-blue-600 text-white text-[10px] px-1.5 py-0.2 rounded font-bold font-mono">
                      ×{it.quantity_given || it.quantity || 1} {it.unit || 'قطعة'}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* DEVICE MAINTENANCE HISTORY & WORK ORDERS TIMELINE             */}
          {/* ------------------------------------------------------------- */}
          <div className="border border-indigo-200 rounded-2xl overflow-hidden bg-white shadow-xs">
            <div className="bg-gradient-to-r from-indigo-50 to-blue-50 p-3.5 border-b border-indigo-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900">سجل الصيانات والقطع السابقة للجهاز</h3>
                  <p className="text-[10px] text-slate-500 font-mono">S/N: {serial || 'بدون سيريال'}</p>
                </div>
              </div>

              <div className="flex items-center gap-1 bg-indigo-600 text-white px-2.5 py-0.5 rounded-full text-xs font-bold shadow-2xs">
                <span>إجمالي الصيانات:</span>
                <span className="bg-white text-indigo-700 px-1.5 py-0.2 rounded-full font-black text-xs font-mono">
                  {totalHistoryCount}
                </span>
              </div>
            </div>

            <div className="p-3.5">
              {loadingHistory ? (
                <div className="py-4 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                  <span>جاري فحص السجل التاريخي للجهاز...</span>
                </div>
              ) : pastOrdersList.length > 0 ? (
                <div className="space-y-3">
                  <div className="divide-y divide-slate-100">
                    {pastOrdersList.map((histTrip, idx) => {
                      const hStatus = STATUS_MAP[histTrip.maintenance_status] || STATUS_MAP.received;
                      const isCurrent = histTrip.id === trip.id;

                      return (
                        <div 
                          key={histTrip.id || idx} 
                          className={`py-2.5 first:pt-0 last:pb-0 space-y-1.5 ${isCurrent ? 'bg-blue-50/50 p-2.5 rounded-xl border border-blue-200 my-1' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">أمر شغل #{histTrip.id}</span>
                              {isCurrent && (
                                <span className="bg-blue-600 text-white text-[9px] font-bold px-1.5 py-0.2 rounded">
                                  الأمر الحالي
                                </span>
                              )}
                              <span className={`text-[9px] font-bold px-2 py-0.2 rounded-full border ${hStatus.color}`}>
                                {hStatus.label}
                              </span>
                            </div>

                            <span className="text-[11px] text-slate-500 font-mono">
                              {formatDateSafe(histTrip.created_at)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <div>
                              <span className="text-slate-400">الفني: </span>
                              <span className="font-bold text-slate-800">{histTrip.rep_name || 'غير محدد'}</span>
                            </div>
                            {histTrip.service_fee > 0 && (
                              <div>
                                <span className="text-slate-400">المصنعية: </span>
                                <span className="font-bold text-emerald-700">{histTrip.service_fee} ج.م</span>
                              </div>
                            )}
                          </div>

                          {histTrip.maintenance_notes && (
                            <p className="text-xs text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-100">
                              <span className="font-bold text-slate-600">ما تم في الصيانة: </span>
                              {histTrip.maintenance_notes}
                            </p>
                          )}

                          {/* Historical Parts Replaced */}
                          {histTrip.items && histTrip.items.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                              <span className="text-slate-400 font-semibold">قطع تم استبدالها:</span>
                              {histTrip.items.map((it, itIdx) => (
                                <span key={itIdx} className="bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded border border-slate-200 font-medium">
                                  {it.product_name} (×{it.quantity_given || it.quantity_sold || it.quantity || 1})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="py-3 text-center text-slate-400 text-xs">
                  {serial ? 'لا توجد صيانات سابقة مسجلة لهذا السيريال.' : 'الجهاز بدون سيريال مسجل لمطابقة السجل التاريخي.'}
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Modal Sticky Footer */}
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0 no-print">
          <div className="flex items-center gap-2">
            {/* Print Sticker Button */}
            <button
              onClick={handlePrintSticker}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الاستيكر (للجهاز) 🏷️</span>
            </button>

            {/* Print Full Report Button */}
            <button
              onClick={handlePrintFull}
              className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>طباعة التقرير الكامل</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>

      </div>
    </div>
  );
}
