import React, { useState, useEffect, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { api } from '../../services/api';
import AttendancePolicySection from '../../components/AttendancePolicySection';
import DangerZoneSection from '../../components/DangerZoneSection';
import { 
  Building2, MapPin, Phone, Save, CheckCircle2, 
  Crosshair, Search, ShieldCheck, Radio, AlertCircle, ExternalLink,
  Printer, Type, Moon, Sun, Monitor, Check, Sliders, Palette, Barcode
} from 'lucide-react';
import { getMapboxTokenSync, setMapboxToken, getGeocodingUrl } from '../../services/mapboxConfig';
import { geocodeEgyptianAddress } from '../../services/egyptianLocations';
import { AVAILABLE_FONTS, applySystemFont, applySystemTheme, getCurrentTheme } from '../../utils/themeAndFont';

const DEFAULT_MAPBOX_TOKEN = getMapboxTokenSync();

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [dbStatus, setDbStatus] = useState(null);

  // Store & HQ and System Customization form state
  const [storeData, setStoreData] = useState({
    name: 'المقر الرئيسي / المخزن العام',
    phone: '',
    address: '',
    lat: 30.0444,
    lng: 31.2357,
    notes: '',
    // Printer settings
    default_invoice_printer: 'thermal_80', // 'thermal_80', 'thermal_57', 'a4'
    default_barcode_printer: '40x30',      // '38x25', '40x30', '50x25', '50x30', 'a4_sheet'
    print_auto_print: '1',
    print_show_barcode: '1',
    print_store_header: '1',
    print_receipt_footer: 'شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً',
    // System Font & Theme
    system_font: 'Cairo',
    system_theme: getCurrentTheme() || 'light'
  });

  // Tracking tokens state
  const [trackingConfig, setTrackingConfig] = useState({
    mapboxToken: '',
    makeWebhookUrl: '',
    googlePlacesKey: ''
  });

  // Geocoding search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  // Mapbox refs
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  useEffect(() => {
    loadSettings();

    const handleThemeEvent = (e) => {
      const updatedTheme = e.detail?.theme || (document.documentElement.classList.contains('dark') ? 'dark' : 'light');
      setStoreData(prev => ({ ...prev, system_theme: updatedTheme }));
    };
    window.addEventListener('system_theme_changed', handleThemeEvent);
    return () => window.removeEventListener('system_theme_changed', handleThemeEvent);
  }, []);

  const loadSettings = async () => {
    try {
      const [storeRes, cfgRes, statusRes] = await Promise.all([
        api.getStoreSettings(),
        api.getTrackingConfig(),
        api.getSystemStatus().catch(() => null)
      ]);

      if (statusRes) {
        setDbStatus(statusRes);
      }

      if (storeRes.success && storeRes.store) {
        const s = storeRes.store;
        const currentSavedTheme = localStorage.getItem('system_theme') || s.system_theme || 'light';
        const loadedData = {
          name: s.name || 'المقر الرئيسي / المخزن العام',
          phone: s.phone || '',
          address: s.address || '',
          lat: s.lat || 30.0444,
          lng: s.lng || 31.2357,
          notes: s.notes || '',
          default_invoice_printer: s.default_invoice_printer || 'thermal_80',
          default_barcode_printer: s.default_barcode_printer || '40x30',
          print_auto_print: s.print_auto_print !== undefined ? String(s.print_auto_print) : '1',
          print_show_barcode: s.print_show_barcode !== undefined ? String(s.print_show_barcode) : '1',
      print_store_header: s.print_store_header !== undefined ? String(s.print_store_header) : '1',
          print_receipt_footer: s.print_receipt_footer || 'شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً',
          system_font: s.system_font || 'Cairo',
          system_theme: currentSavedTheme
        };

        setStoreData(loadedData);
        localStorage.setItem('store_settings', JSON.stringify(loadedData));

        if (loadedData.system_font) applySystemFont(loadedData.system_font);
        applySystemTheme(currentSavedTheme);
      }

      if (cfgRes.success) {
        setTrackingConfig({
          mapboxToken: cfgRes.mapboxToken || '',
          makeWebhookUrl: cfgRes.makeWebhookUrl || '',
          googlePlacesKey: cfgRes.googlePlacesKey || ''
        });
        if (cfgRes.mapboxToken) {
          setMapboxToken(cfgRes.mapboxToken);
        }
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('تعذر تحميل الإعدادات من السيرفر');
    } finally {
      setLoading(false);
    }
  };

  // Initialize Mapbox map for HQ location picker
  useEffect(() => {
    if (loading || !mapContainerRef.current) return;

    const token = trackingConfig.mapboxToken?.trim().startsWith('pk.')
      ? trackingConfig.mapboxToken.trim()
      : DEFAULT_MAPBOX_TOKEN;

    mapboxgl.accessToken = token;

    const initialLng = storeData.lng || 31.2357;
    const initialLat = storeData.lat || 30.0444;

    const map = new mapboxgl.Map({
      container: mapContainerRef.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [initialLng, initialLat],
      zoom: 14
    });

    map.addControl(new mapboxgl.NavigationControl(), 'top-left');

    const marker = new mapboxgl.Marker({
      draggable: true,
      color: '#2563eb'
    })
      .setLngLat([initialLng, initialLat])
      .addTo(map);

    marker.on('dragend', () => {
      const lngLat = marker.getLngLat();
      setStoreData(prev => ({
        ...prev,
        lat: Number(lngLat.lat.toFixed(6)),
        lng: Number(lngLat.lng.toFixed(6))
      }));
    });

    map.on('click', (e) => {
      marker.setLngLat(e.lngLat);
      setStoreData(prev => ({
        ...prev,
        lat: Number(e.lngLat.lat.toFixed(6)),
        lng: Number(e.lngLat.lng.toFixed(6))
      }));
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => map.remove();
  }, [loading]);

  // Handle live place search debouncing
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const results = await geocodeEgyptianAddress(searchQuery.trim(), 8);
        setSearchResults(results);
      } catch (e) {
        console.warn('Geocoding search error:', e);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectPlace = (place) => {
    setStoreData(prev => ({
      ...prev,
      lat: Number(place.lat.toFixed(6)),
      lng: Number(place.lng.toFixed(6)),
      address: prev.address ? prev.address : place.fullName
    }));

    if (mapRef.current && markerRef.current) {
      mapRef.current.flyTo({ center: [place.lng, place.lat], zoom: 16 });
      markerRef.current.setLngLat([place.lng, place.lat]);
    }

    setSearchResults([]);
    setSearchQuery('');
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      alert('المتصفح لا يدعم تحديد الموقع');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const lat = Number(latitude.toFixed(6));
        const lng = Number(longitude.toFixed(6));
        setStoreData(prev => ({ ...prev, lat, lng }));
        if (mapRef.current && markerRef.current) {
          mapRef.current.flyTo({ center: [lng, lat], zoom: 16 });
          markerRef.current.setLngLat([lng, lat]);
        }
      },
      (err) => {
        alert('تعذر جلب موقعك، يرجى السماح بالوصول للموقع');
      },
      { enableHighAccuracy: true }
    );
  };

  const handleFontChange = (fontId) => {
    setStoreData(prev => ({ ...prev, system_font: fontId }));
    applySystemFont(fontId);
  };

  const handleThemeChange = (themeMode) => {
    setStoreData(prev => ({ ...prev, system_theme: themeMode }));
    applySystemTheme(themeMode);
    try {
      const saved = JSON.parse(localStorage.getItem('store_settings') || '{}');
      localStorage.setItem('store_settings', JSON.stringify({ ...saved, system_theme: themeMode }));
    } catch (e) {}
    api.saveStoreSettings({ ...storeData, system_theme: themeMode }).catch(() => {});
  };

  const handleSaveAll = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      await Promise.all([
        api.saveStoreSettings(storeData),
        api.saveTrackingConfig(trackingConfig)
      ]);

      localStorage.setItem('store_settings', JSON.stringify(storeData));

      if (trackingConfig.mapboxToken) {
        setMapboxToken(trackingConfig.mapboxToken);
      }

      setSuccessMsg('✅ تم حفظ كافة إعدادات المقر، الطابعات، الخطوط، والمظهر بنجاح!');
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'فشل في حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
        <AttendancePolicySection />
        <DangerZoneSection />
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-800 flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-blue-600" />
            إعدادات المقر، الطابعات والمظهر العام
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            إدارة بيانات المقر الرئيسي، الطابعات الافتراضية، باركود الفواتير، خطوط النظام، والوضع المظلم.
          </p>
        </div>

        <button
          onClick={handleSaveAll}
          disabled={saving}
          className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl text-xs shadow-lg shadow-blue-500/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
        </button>
      </div>

      {/* Database Persistence Status Banner */}
      {dbStatus && (
        dbStatus.isTurso ? (
          <div className="bg-emerald-50 border border-emerald-300 rounded-3xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                ☁️
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-black text-emerald-950">قاعدة البيانات السحابية الدائمة (Turso LibSQL)</h2>
                  <span className="px-2.5 py-0.5 bg-emerald-200 text-emerald-900 rounded-full text-[10px] font-bold">متصلة ونشطة 100%</span>
                </div>
                <p className="text-xs text-emerald-800 mt-0.5">
                  بياناتك متصلة بالسحابة الدائمة؛ لن يتم مسح أي بيانات عند نوم سيرفر Render أو إعادة تشغيله.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-amber-50 border-2 border-amber-400 rounded-3xl p-5 shadow-xs flex flex-col gap-3 animate-in fade-in">
            <div className="flex items-start md:items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                  ⚠️
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-black text-amber-950">قاعدة البيانات الحالية: وضع محلي مؤقت (Local SQLite)</h2>
                    <span className="px-2.5 py-0.5 bg-rose-100 text-rose-800 border border-rose-300 rounded-full text-[10px] font-bold">تنبيه: غير دائمة على Render</span>
                  </div>
                  <p className="text-xs text-amber-900 mt-0.5">
                    إذا كان هذا الموقع يعمل على Render، فإن ريندر يقوم <strong>بمسح كافة البيانات</strong> تلقائياً عند نوم السيرفر (بعد 15 دقيقة خمول) لعدم ربط سحابة Turso بعد!
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white/90 p-4 rounded-2xl border border-amber-200 text-xs text-slate-800 space-y-2">
              <div className="font-bold text-amber-950 flex items-center gap-1.5">
                <span>💡 خطوات حفظ البيانات للأبد على Render (دقيقة واحدة ومجاني 100%):</span>
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-700 font-medium">
                <li>سجل دخول مجاناً بحساب GitHub على موقع <a href="https://turso.tech" target="_blank" rel="noreferrer" className="text-blue-600 font-bold underline">turso.tech</a>.</li>
                <li>اضغط <strong>Create Database</strong> وسميها مثلاً <code className="bg-slate-100 px-1 py-0.5 rounded text-indigo-700 font-bold font-mono">mandob-db</code>، وانسخ رابط القاعدة (Database URL) والتوكن (Auth Token).</li>
                <li>افتح لوحة تحكم <strong>Render.com</strong> ⬅️ ادخل على مشروع السيرفر ⬅️ من القائمة على اليسار اختر <strong>Environment</strong> ⬅️ اضغط <strong>Add Environment Variable</strong> وأضف:
                  <div className="my-1.5 mr-4 font-mono text-[11px] bg-slate-900 text-emerald-400 p-2.5 rounded-xl border border-slate-700 space-y-1">
                    <div><span className="text-amber-400">TURSO_DATABASE_URL</span> = libsql://mandob-db-xxxx.turso.io</div>
                    <div><span className="text-amber-400">TURSO_AUTH_TOKEN</span> = eyJhbGciOi... (التوكن السري)</div>
                  </div>
                </li>
                <li>اضغط تحت على <strong>Save Changes</strong> في Render. سيعاد تشغيل السيرفر وتتحول هذه الإشارة إلى اللون الأخضر للأبد ولن تُمسح بياناتك أبداً!</li>
              </ol>
            </div>
          </div>
        )
      )}

      {/* Alerts */}
      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSaveAll} className="space-y-6">
        {/* SECTION 1: Store / Headquarters Info */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building2 className="w-5 h-5 text-blue-600" />
            <h3 className="font-bold text-sm text-slate-800">بيانات المقر الرئيسي والمخزن العام</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                اسم المقر / المنشأة <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={storeData.name}
                onChange={(e) => setStoreData({ ...storeData, name: e.target.value })}
                placeholder="مثال: شركة البركة للمستلزمات"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                رقم هاتف المقر الرئيسي
              </label>
              <input
                type="tel"
                value={storeData.phone}
                onChange={(e) => setStoreData({ ...storeData, phone: e.target.value })}
                placeholder="010xxxxxxxx"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-blue-500 text-left"
                dir="ltr"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              العنوان التفصيلي للمقر والمخزن
            </label>
            <input
              type="text"
              value={storeData.address}
              onChange={(e) => setStoreData({ ...storeData, address: e.target.value })}
              placeholder="مثال: 15 شارع النصر، المعادي، القاهرة"
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              ملاحظات أو تعليمات خاصة بالمقر
            </label>
            <textarea
              rows={2}
              value={storeData.notes}
              onChange={(e) => setStoreData({ ...storeData, notes: e.target.value })}
              placeholder="أي تعليمات للمناديب عند التواجد أو استلام العهدة بالمخزن..."
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-blue-500"
            />
          </div>
        </div>

        {/* SECTION 2: Printers & Printing Configuration */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-sm text-slate-800">إعدادات الطابعات وحجم الطباعة الافتراضي</h3>
            </div>
            <span className="text-[11px] bg-indigo-50 text-indigo-700 font-bold px-2.5 py-1 rounded-lg">
              محرك الطباعة الموحد
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Sales Invoice Default Printer */}
            <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                طابعة فواتير المبيعات الافتراضية
              </label>
              <p className="text-[11px] text-slate-500">
                يحدد حجم التقرير ومقاس الصفحة المعروض في نافذة الطباعة التلقائية.
              </p>
              <select
                value={storeData.default_invoice_printer}
                onChange={(e) => setStoreData({ ...storeData, default_invoice_printer: e.target.value })}
                className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-indigo-500 cursor-pointer"
              >
                <option value="thermal_80">طابعة حرارية رول 80 مم (80mm Thermal Receipt)</option>
                <option value="thermal_57">طابعة حرارية صغيرة 57 مم (57mm Thermal Receipt)</option>
                <option value="a4">طابعة ليزر / عادية مقاس A4 كامل (A4 Laser Document)</option>
              </select>
            </div>

            {/* Barcode Sticker Label Default Size */}
            <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                طابعة وملصقات الباركود الافتراضية
              </label>
              <p className="text-[11px] text-slate-500">
                المقاس المفضل عند طباعة ملصقات الباركود للمنتجات والأجهزة.
              </p>
              <select
                value={storeData.default_barcode_printer}
                onChange={(e) => setStoreData({ ...storeData, default_barcode_printer: e.target.value })}
                className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-indigo-500 cursor-pointer"
              >
                <option value="40x30">ملصق حراري 40 × 30 مم (الأكثر شيوعاً)</option>
                <option value="38x25">ملصق حراري 38 × 25 مم</option>
                <option value="50x25">ملصق حراري 50 × 25 مم</option>
                <option value="50x30">ملصق حراري 50 × 30 مم</option>
                <option value="60x40">ملصق حراري 60 × 40 مم</option>
                <option value="a4_single">ورقة A4 عادية (ملصق فردي بحجمه الفعلي للقص)</option>
                <option value="a4_sheet">ورقة A4 كاملة متعددة الملصقات (Sheet)</option>
              </select>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2 sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700">شكل الفاتورة المطبوعة</label>
              <p className="text-[11px] text-slate-500">
                اختر الشكل الافتراضي. ويمكن طباعة أي فاتورة بالشكل الآخر مباشرة من شاشة الفواتير.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStoreData({ ...storeData, print_store_header: '1' })}
                  className={`p-3 rounded-xl border text-[11px] font-black cursor-pointer text-right ${storeData.print_store_header === '1' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'}`}
                >
                  🏢 ببيانات المقر
                  <div className={`text-[10px] font-normal mt-0.5 ${storeData.print_store_header === '1' ? 'text-indigo-100' : 'text-slate-500'}`}>
                    اسم المقر + الهاتف + العنوان في أعلى الفاتورة
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setStoreData({ ...storeData, print_store_header: '0' })}
                  className={`p-3 rounded-xl border text-[11px] font-black cursor-pointer text-right ${storeData.print_store_header === '0' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'}`}
                >
                  📄 بدون بيانات المقر
                  <div className={`text-[10px] font-normal mt-0.5 ${storeData.print_store_header === '0' ? 'text-indigo-100' : 'text-slate-500'}`}>
                    عنوان «فاتورة» فقط بدون بيانات المقر
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* Printing toggles & options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <label className="flex items-center gap-3 p-3.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200/80 rounded-2xl cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={storeData.print_auto_print === '1' || storeData.print_auto_print === true}
                onChange={(e) => setStoreData({ ...storeData, print_auto_print: e.target.checked ? '1' : '0' })}
                className="w-4 h-4 text-blue-600 rounded cursor-pointer"
              />
              <div>
                <span className="text-xs font-bold text-slate-800 block">فتح نافذة الطباعة تلقائياً</span>
                <span className="text-[10px] text-slate-400">إطلاق أمر الطباعة مباشرة بمجرد حفظ الفاتورة</span>
              </div>
            </label>

            <label className="flex items-center gap-3 p-3.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200/80 rounded-2xl cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={storeData.print_show_barcode === '1' || storeData.print_show_barcode === true}
                onChange={(e) => setStoreData({ ...storeData, print_show_barcode: e.target.checked ? '1' : '0' })}
                className="w-4 h-4 text-blue-600 rounded cursor-pointer"
              />
              <div className="flex items-center gap-2">
                <Barcode className="w-4 h-4 text-slate-600 shrink-0" />
                <div>
                  <span className="text-xs font-bold text-slate-800 block">طباعة باركود الفاتورة</span>
                  <span className="text-[10px] text-slate-400">تضمين كود خطي Code128 أعلى كل فاتورة لسرعة المسح</span>
                </div>
              </div>
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              نص تذييل الفاتورة المطبوعة (Footer Text)
            </label>
            <input
              type="text"
              value={storeData.print_receipt_footer}
              onChange={(e) => setStoreData({ ...storeData, print_receipt_footer: e.target.value })}
              placeholder="مثال: شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً | البضاعة المباعة ترد خلال 14 يوماً"
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-blue-500"
            />
          </div>
        </div>

        {/* SECTION 3: System Font & Theme Customizer */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-purple-600" />
              <h3 className="font-bold text-sm text-slate-800">تخصيص الخطوط والمظهر (Fonts & Theme)</h3>
            </div>
            <span className="text-[11px] bg-purple-50 text-purple-700 font-bold px-2.5 py-1 rounded-lg">
              معاينة فورية
            </span>
          </div>

          {/* Theme Mode Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-3">
              نمط المظهر (Theme Mode)
            </label>
            <div className="grid grid-cols-3 gap-3">
              {[
                { id: 'light', label: 'الوضع الفاتح (Light)', icon: Sun, color: 'text-amber-500' },
                { id: 'dark', label: 'الوضع الداكن (Dark)', icon: Moon, color: 'text-indigo-400' },
                { id: 'auto', label: 'تلقائي حسب الجهاز', icon: Monitor, color: 'text-slate-500' }
              ].map(th => {
                const Icon = th.icon;
                const isSelected = storeData.system_theme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => handleThemeChange(th.id)}
                    className={`p-3.5 rounded-2xl border text-center transition-all flex flex-col items-center gap-2 cursor-pointer relative ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-950 dark:text-indigo-200 shadow-md ring-2 ring-indigo-500/50 font-black'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute top-2 left-2 text-[9px] bg-indigo-600 text-white px-1.5 py-0.5 rounded-full font-bold">
                        مفعل ✓
                      </span>
                    )}
                    <Icon className={`w-6 h-6 ${th.color}`} />
                    <span className="text-xs">{th.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* System Font Switcher */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-3">
              خط النظام العربي (System Font)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {AVAILABLE_FONTS.map(font => {
                const isSelected = storeData.system_font === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => handleFontChange(font.id)}
                    style={{ fontFamily: font.family }}
                    className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                      isSelected
                        ? 'border-purple-600 bg-purple-50 text-purple-950 font-bold shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-bold">{font.id}</span>
                      {isSelected && <Check className="w-4 h-4 text-purple-600 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-slate-500">نظام متابعة الفواتير والمناديب 12345</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Live Preview Box */}
          <div className="p-4 bg-gradient-to-r from-purple-50 to-indigo-50 border border-purple-200/70 rounded-2xl" style={{ fontFamily: AVAILABLE_FONTS.find(f => f.id === storeData.system_font)?.family || 'var(--app-font)' }}>
            <div className="text-xs font-bold text-purple-900 mb-1">
              معاينة الخط النشط حالياً ({storeData.system_font || 'Cairo'}):
            </div>
            <div className="text-sm font-bold text-slate-800">
              « بسم الله الرحمن الرحيم - نظام إدارة المبيعات والمناديب الذكي، فواتير إلكترونية، باركود وعروض أسعار »
            </div>
            <div className="text-xs text-slate-600 mt-1 font-bold">
              الأرقام: 1234567890 | EGP 2,450.00
            </div>
          </div>
        </div>

        {/* SECTION 4: Map & Geolocation */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-5 h-5 text-emerald-600" />
              <h3 className="font-bold text-sm text-slate-800">موقع المقر الجغرافي على الخريطة</h3>
            </div>
            <button
              type="button"
              onClick={handleDetectGPS}
              className="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>تحديد موقعي الحالي (GPS)</span>
            </button>
          </div>

          {/* Place Search Input */}
          <div className="relative">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن عنوان أو حي في مصر لتحديد موقع المقر..."
                className="w-full p-3 pr-10 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-blue-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              {isSearching && (
                <div className="absolute left-3 top-3.5">
                  <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                </div>
              )}
            </div>

            {/* Results dropdown */}
            {searchResults.length > 0 && (
              <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectPlace(item)}
                    className="w-full text-right p-3 hover:bg-blue-50 transition-colors flex items-center gap-2.5 cursor-pointer text-xs"
                  >
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{item.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">{item.fullName}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Map Mount */}
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-inner">
            <div ref={mapContainerRef} className="w-full h-72" />
            <div className="absolute bottom-2 right-2 bg-slate-900/80 backdrop-blur-md text-white text-[10px] px-2.5 py-1 rounded-lg pointer-events-none">
              💡 يمكنك النقر على الخريطة أو سحب العلامة لتحديد الموقع بدقة
            </div>
          </div>

          {/* Coordinates readout */}
          <div className="grid grid-cols-2 gap-3" dir="ltr">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Latitude (خط العرض)</label>
              <input
                type="number"
                step="any"
                value={storeData.lat || ''}
                onChange={(e) => setStoreData({ ...storeData, lat: parseFloat(e.target.value) || 0 })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Longitude (خط الطول)</label>
              <input
                type="number"
                step="any"
                value={storeData.lng || ''}
                onChange={(e) => setStoreData({ ...storeData, lng: parseFloat(e.target.value) || 0 })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
              />
            </div>
          </div>
        </div>

        {/* SECTION 5: Mapbox & Make Integrations Config */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Radio className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-sm text-slate-800">إعدادات الخرائط والربط السحابي (Mapbox & Make)</h3>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                مفتاح Mapbox العام (Public Token)
              </label>
              <input
                type="text"
                dir="ltr"
                value={trackingConfig.mapboxToken}
                onChange={(e) => setTrackingConfig({ ...trackingConfig, mapboxToken: e.target.value })}
                placeholder="pk.eyJ1IjoieW91ci11c2VybmFtZSI..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:outline-blue-500"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                توصية أمنية: قم بتقييد التوكن بنطاق موقعك (Domain / URL Restriction) من لوحة تحكم Mapbox.
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                رابط Make.com Webhook URL (اختياري للأتمتة)
              </label>
              <input
                type="url"
                dir="ltr"
                value={trackingConfig.makeWebhookUrl}
                onChange={(e) => setTrackingConfig({ ...trackingConfig, makeWebhookUrl: e.target.value })}
                placeholder="https://hook.eu1.make.com/xxxxxxxxx"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:outline-blue-500"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                الرابط الذي يستقبل أحداث التتبع والبيانات لتوزيعها على أنظمة الشركة
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Save Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-8 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl text-sm shadow-xl shadow-blue-500/25 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-5 h-5" />
            <span>{saving ? 'جاري حفظ التعديلات...' : 'حفظ كافة إعدادات المقر والمتجر'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
