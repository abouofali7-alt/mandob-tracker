import React, { useState } from 'react';
import { 
  QrCode, Camera, Search, Sparkles, Smartphone, 
  History, ArrowRight, ShieldCheck 
} from 'lucide-react';
import QRScannerModal from '../../components/QRScannerModal';
import DevicePublicHistoryCard from '../../components/DevicePublicHistoryCard';

export default function RepScannerPage({ setActiveTab }) {
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [currentSerial, setCurrentSerial] = useState(null);
  const [manualInput, setManualInput] = useState('');

  const handleManualSearch = (e) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    setCurrentSerial(manualInput.trim());
  };

  if (currentSerial) {
    return (
      <div className="max-w-2xl mx-auto space-y-4 pb-20">
        <DevicePublicHistoryCard
          serial={currentSerial}
          backLabel="رجوع لشاشة الفحص"
          onBack={() => setCurrentSerial(null)}
          onScanAnother={() => {
            setCurrentSerial(null);
            setIsScannerOpen(true);
          }}
        />

        <QRScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScan={(serial) => {
            setIsScannerOpen(false);
            setCurrentSerial(serial);
          }}
        />
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-5 pb-20">
      
      {/* Hero Header */}
      <div className="bg-gradient-to-br from-blue-700 via-indigo-700 to-blue-900 text-white rounded-3xl p-6 shadow-xl space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white shadow-inner">
            <QrCode className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-black">فحص باركود / QR جهاز العميل</h1>
            <p className="text-xs text-blue-200">افحص كود الاستيكر المثبت على الجهاز لمعرفة سجل صيانته والقطع المستبدلة</p>
          </div>
        </div>
      </div>

      {/* Main Scan Action Card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm text-center space-y-4">
        <div className="w-20 h-20 bg-blue-50 text-blue-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner border border-blue-100">
          <Camera className="w-10 h-10 animate-pulse" />
        </div>

        <div>
          <h2 className="text-base font-bold text-slate-900">مسح كود الاستيكر بالكاميرا</h2>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            وجّه كاميرا هاتفك نحو ملصق الـ QR أو الباركود على ظهر الجهاز للحصول على تفاصيل الصيانة السابقة وقطع الغيار فورياً.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-blue-500/25 transition-all active:scale-98 flex items-center justify-center gap-2.5 cursor-pointer"
        >
          <Camera className="w-5 h-5" />
          <span>تشغيل كاميرا المسح الآن</span>
        </button>
      </div>

      {/* Manual Search Option */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <h3 className="text-xs font-bold text-slate-700">أو البحث برقم السيريال (S/N) أو رقم أمر الشغل:</h3>
        </div>

        <form onSubmit={handleManualSearch} className="flex gap-2">
          <input
            type="text"
            placeholder="مثال: SN-DELL-9988 أو 9"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:border-blue-500 font-mono"
          />
          <button
            type="submit"
            disabled={!manualInput.trim()}
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>عرض السجل</span>
          </button>
        </form>
      </div>

      {/* Camera Modal */}
      <QRScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={(serial) => {
          setIsScannerOpen(false);
          setCurrentSerial(serial);
        }}
      />
    </div>
  );
}
