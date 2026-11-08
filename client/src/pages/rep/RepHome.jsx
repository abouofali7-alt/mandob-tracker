import React, { useState, useEffect } from 'react';
import { api, socket } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { 
  Truck, Package, Navigation, ReceiptText, CheckCircle2, 
  MapPin, Phone, Send, ExternalLink, ShieldCheck, ArrowRight, Play 
} from 'lucide-react';

export default function RepHome({ setActiveTab, onSelectCustomerForInvoice }) {
  const { user } = useAuth();
  const [tripData, setTripData] = useState(null);
  const [custody, setCustody] = useState([]);
  const [assignedCustomers, setAssignedCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isTracking, setIsTracking] = useState(true);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [startingTrip, setStartingTrip] = useState(false);

  const loadMyTrip = async () => {
    try {
      const res = await api.getMyActiveTrip();
      if (res.success) {
        setTripData(res.trip);
        setCustody(res.custody || []);
        setAssignedCustomers(res.assigned_customers || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleStartTrip = async () => {
    if (!tripData) return;
    setStartingTrip(true);
    try {
      const res = await api.startTrip(tripData.id);
      if (res.success) {
        setActionMsg('🚀 تم بدء الرحلة بنجاح! بدأ تتبع الـ GPS وتفعلت المتابعة المباشرة للإدارة.');
        await loadMyTrip();
      }
    } catch (err) {
      alert(err.message || 'فشل في بدء الرحلة');
    } finally {
      setStartingTrip(false);
    }
  };

  useEffect(() => {
    loadMyTrip();

    function onTripEvent() { loadMyTrip(); }
    socket.on('trip-dispatched', onTripEvent);
    socket.on('trip-settled', onTripEvent);
    socket.on('new-invoice', onTripEvent);

    return () => {
      socket.off('trip-dispatched', onTripEvent);
      socket.off('trip-settled', onTripEvent);
      socket.off('new-invoice', onTripEvent);
    };
  }, []);

  // Live GPS tracking mechanism
  useEffect(() => {
    if (!isTracking || !navigator.geolocation) return;

    let wakeLockSentinel = null;

    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then(lock => {
        wakeLockSentinel = lock;
        setWakeLockActive(true);
      }).catch(() => {});
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, speed } = pos.coords;
        setCurrentCoords({ lat: latitude, lng: longitude, speed: speed || 0 });

        if (socket.connected && user) {
          socket.emit('send-location', {
            rep_id: user.id,
            latitude,
            longitude,
            speed: speed || 0,
            trip_id: tripData?.id || null
          });
        }
      },
      (err) => {
        console.warn('Geolocation watch error:', err.message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (wakeLockSentinel) wakeLockSentinel.release();
      setWakeLockActive(false);
    };
  }, [isTracking, user, tripData]);

  const handleReturnToBase = async () => {
    if (!tripData) return;
    if (!window.confirm('هل أنت في طريق عودتك للمقر لتسليم المرتجع وتسوية العهدة؟')) return;

    try {
      const res = await api.returnTrip(tripData.id);
      if (res.success) {
        setActionMsg('✅ تم إرسال إشعار العودة للإدارة، يرجى التوجه لمسؤول المخزن لتسوية العهدة.');
        loadMyTrip();
        setTimeout(() => setActionMsg(''), 6000);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleStartInvoiceForCustomer = (cust) => {
    if (onSelectCustomerForInvoice) {
      onSelectCustomerForInvoice(cust);
    }
    setActiveTab('rep-invoice');
  };

  const totalGivenUnits = custody.reduce((sum, item) => sum + item.quantity_given, 0);
  const totalRemainingUnits = custody.reduce((sum, item) => sum + item.quantity_remaining, 0);

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
        <span>جاري تحميل بيانات الجولة والعهدة...</span>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Action Notification Banner */}
      {actionMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs sm:text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* Rep Status Hero Card */}
      <div className="bg-linear-to-br from-blue-600 via-blue-700 to-indigo-800 text-white rounded-3xl p-6 shadow-xl shadow-blue-500/15">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center">
              <Truck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-xs text-blue-200">أهلاً بك</div>
              <div className="text-lg font-bold">{user?.name}</div>
            </div>
          </div>

          <span className={`text-xs px-3 py-1 rounded-full font-bold flex items-center gap-1.5 ${
            tripData
              ? (tripData.status === 'pending_start'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                  : (tripData.status === 'returned'
                      ? 'bg-blue-400/20 text-blue-300 border border-blue-400/30'
                      : 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/30'))
              : 'bg-white/10 text-slate-200'
          }`}>
            <span className={`w-2 h-2 rounded-full ${
              tripData 
                ? (tripData.status === 'pending_start' ? 'bg-amber-400' : (tripData.status === 'returned' ? 'bg-blue-400' : 'bg-emerald-400 animate-pulse'))
                : 'bg-slate-400'
            }`}></span>
            <span>
              {tripData 
                ? (tripData.status === 'pending_start' ? 'بانتظار خروجك وبدء الرحلة' : (tripData.status === 'returned' ? 'في طريق العودة للمقر' : 'في الميدان - رحلة نشطة'))
                : 'لا توجد رحلة حالياً'}
            </span>
          </span>
        </div>

        {/* GPS Live Status Indicator */}
        <div className="bg-black/20 rounded-2xl p-3 backdrop-blur-md flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <Navigation className={`w-4 h-4 ${tripData?.status === 'in_progress' ? 'text-emerald-400 animate-spin-slow' : 'text-slate-400'}`} />
            <span>
              {tripData?.status === 'in_progress'
                ? (currentCoords ? `GPS مباشر متصل (${currentCoords.lat.toFixed(4)}, ${currentCoords.lng.toFixed(4)})` : 'جاري التقاط إشارة الأقمار الصناعية...')
                : (tripData?.status === 'pending_start' ? 'التتبع في وضع الاستعداد حتى تبدأ الرحلة' : 'التتبع متوقف')}
            </span>
          </div>
          {wakeLockActive && (
            <span className="text-[10px] bg-blue-500/40 px-2 py-0.5 rounded-full text-blue-100 font-mono">
              الشاشة مفعلة
            </span>
          )}
        </div>
      </div>

      {/* START TRIP PROMPT BANNER FOR PENDING_START */}
      {tripData && tripData.status === 'pending_start' && (
        <div className="bg-linear-to-r from-amber-500 via-orange-500 to-amber-600 text-white rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-white/20 rounded-2xl flex items-center justify-center text-xl">
                🚗
              </div>
              <div>
                <h2 className="text-base font-bold">لديك رحلة وعهدة جديدة بانتظار الانطلاق!</h2>
                <p className="text-amber-100 text-xs">اضغط على الزر أدناه عند خروجك الفعلي من المقر لبدء الرحلة وتفعيل تتبع الـ GPS</p>
              </div>
            </div>
          </div>

          <button
            onClick={handleStartTrip}
            disabled={startingTrip}
            className="w-full py-3.5 bg-white text-orange-700 hover:bg-amber-50 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            <Play className="w-5 h-5 fill-orange-700" />
            <span>{startingTrip ? 'جاري تأكيد الخروج...' : '🚗 بدء الرحلة الآن (خروج من المخزن للميدان)'}</span>
          </button>
        </div>
      )}

      {tripData ? (
        <div className="space-y-4">
          {/* Quick Stats Bar */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
              <div className="text-xs text-slate-400">إجمالي قطع العهدة</div>
              <div className="text-xl font-bold text-slate-800 mt-0.5">{totalGivenUnits} قطعة</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
              <div className="text-xs text-slate-400">المتبقي في عهدتك</div>
              <div className="text-xl font-bold text-emerald-600 mt-0.5">{totalRemainingUnits} قطعة</div>
            </div>
          </div>

          {/* SECTION 1: Assigned Customers & Locations Sent By Admin */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-slate-800 text-sm">محطات وعملاء الأوردرات المحددة لك</h3>
              </div>
              <span className="text-xs text-slate-400 font-medium">{assignedCustomers.length} محطات</span>
            </div>
            <p className="text-[11px] text-slate-400">
              بيانات ومواقع العملاء محددة لك من الإدارة، اضغط على زر الخريطة للتوجه لموقع العميل:
            </p>

            {assignedCustomers.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs">
                لم يتم تعيين محطات معينة لهذه الرحلة، يمكنك إصدار الفاتورة عند الوصول.
              </div>
            ) : (
              <div className="space-y-3">
                {assignedCustomers.map((c) => {
                  const isDelivered = c.delivery_status === 'delivered';
                  const navUrl = c.latitude && c.longitude 
                    ? `https://www.google.com/maps/dir/?api=1&destination=${c.latitude},${c.longitude}`
                    : null;

                  return (
                    <div 
                      key={c.trip_customer_id}
                      className={`p-4 rounded-2xl border transition-all ${
                        isDelivered 
                          ? 'border-emerald-200 bg-emerald-50/40' 
                          : 'border-slate-200 bg-white hover:border-blue-400'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                            <span>🏪 {c.business_name}</span>
                            {isDelivered && (
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                                تم التسليم ✓
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{c.customer_name}</div>
                          <div className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{c.address || 'موقع مسجل بالـ GPS'}</span>
                          </div>
                        </div>

                        {c.phone && (
                          <a
                            href={`tel:${c.phone}`}
                            className="p-2 bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 rounded-xl transition-colors"
                            title="اتصال بالعميل"
                          >
                            <Phone className="w-4 h-4" />
                          </a>
                        )}
                      </div>

                      {/* Action buttons for this customer stop */}
                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        {navUrl ? (
                          <a
                            href={navUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>فتح الملاحة واللوكيشن</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">لا توجد إحداثيات</span>
                        )}

                        {!isDelivered && tripData.status === 'in_progress' && (
                          <button
                            onClick={() => handleStartInvoiceForCustomer(c)}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                          >
                            <ReceiptText className="w-3.5 h-3.5" />
                            <span>تسجيل تسليم وفاتورة</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: Custody Items List */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-sm">أصناف العهدة المسلمة إليك</h3>
              </div>
              <span className="text-xs text-slate-400">{custody.length} أصناف</span>
            </div>

            <div className="space-y-2.5">
              {custody.map((item) => (
                <div 
                  key={item.product_id}
                  className="p-3 rounded-2xl border border-slate-100 bg-slate-50/60 flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-sm text-slate-900">{item.product_name}</div>
                    <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>السعر الإلزامي: <b className="text-emerald-600">{item.unit_price} ج.م</b></span>
                      <span>•</span>
                      <span>المباع: {item.quantity_sold} {item.unit}</span>
                    </div>
                  </div>

                  <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-bold ${
                    item.quantity_remaining > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-600'
                  }`}>
                    المتبقي: {item.quantity_remaining} {item.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Return to Base Button */}
          {tripData.status === 'in_progress' && (
            <button
              onClick={handleReturnToBase}
              className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-2xl text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>أنهيت الأوردرات وأنا في طريق العودة للمقر</span>
            </button>
          )}

          {tripData.status === 'returned' && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-2xl text-center text-xs font-semibold">
              🚩 تم تسجيل إشعار العودة للمقر. يرجى التوجه لمسؤول المخزن لتسوية العهدة.
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
          <Package className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-800 text-base">لا توجد عهدة أو رحلة نشطة حالياً</h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            ستصلك بيانات الأوردرات واللوكيشنات والعهدة بمجرد اعتماد خروجك من قبل الإدارة.
          </p>
        </div>
      )}
    </div>
  );
}
