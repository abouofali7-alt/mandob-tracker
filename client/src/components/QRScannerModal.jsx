import React, { useState, useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { 
  X, Camera, Image, Keyboard, AlertCircle, RefreshCw,
  QrCode, Search, Sparkles, CheckCircle2, ChevronRight
} from 'lucide-react';

export function extractSerialFromScan(text) {
  if (!text) return '';
  const trimmed = String(text).trim();
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const scanParam = url.searchParams.get('scan') || url.searchParams.get('device_serial') || url.searchParams.get('serial');
      if (scanParam) return scanParam.trim();
    } else if (trimmed.includes('?scan=') || trimmed.includes('&scan=')) {
      const match = trimmed.match(/[?&]scan=([^&#]+)/);
      if (match) return decodeURIComponent(match[1]).trim();
    } else if (trimmed.includes('\n')) {
      const serialMatch = trimmed.match(/^السيريال:\s*(.+)$/m);
      if (serialMatch && serialMatch[1].trim() && serialMatch[1].trim() !== 'بدون سيريال') {
        return serialMatch[1].trim();
      }
      const orderMatch = trimmed.match(/^رقم الأمر:\s*#?(?:أمر-)?(\d+)/m);
      if (orderMatch) return `WO-${orderMatch[1]}`;
      const invMatch = trimmed.match(/^رقم الفاتورة:\s*(.+)$/m);
      if (invMatch && invMatch[1].trim()) return invMatch[1].trim();
    }
  } catch (e) {
    console.warn('URL parsing fallback:', e);
  }
  return trimmed;
}

export default function QRScannerModal({ isOpen, onClose, onScan, title = 'مسح باركود / QR جهاز العميل' }) {
  const [cameras, setCameras] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [cameraError, setCameraError] = useState(null);
  const [manualSerial, setManualSerial] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);
  const containerId = 'qr-camera-viewport-container';

  const stopScannerCleanly = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.getState() === 2 /* SCANNING */) {
          await scannerRef.current.stop();
        }
        try {
          scannerRef.current.clear();
        } catch (_) {}
      } catch (err) {
        console.warn('Error stopping scanner:', err);
      }
    }
    setIsScanning(false);
  };

  const handleScanSuccess = async (rawText) => {
    if (!rawText) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([80, 40, 80]);
      }
    } catch (_) {}

    const cleanSerial = extractSerialFromScan(rawText);
    await stopScannerCleanly();
    if (onScan) {
      onScan(cleanSerial);
    }
    if (onClose) {
      onClose();
    }
  };

  const handleSwitchCamera = async (deviceId) => {
    if (!scannerRef.current) return;
    try {
      setIsScanning(false);
      setCameraError(null);
      if (scannerRef.current.getState() === 2) {
        await scannerRef.current.stop();
      }
      setSelectedCamera(deviceId);
      await scannerRef.current.start(
        deviceId,
        {
          fps: 10,
          qrbox: (w, h) => {
            const size = Math.floor(Math.min(w, h) * 0.75);
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        },
        (decodedText) => handleScanSuccess(decodedText),
        () => {}
      );
      setIsScanning(true);
    } catch (err) {
      console.error('Camera switch error:', err);
      setCameraError('فشل التبديل للكاميرا المختارة: ' + (err.message || ''));
    }
  };

  const handleFileProcess = async (file) => {
    if (!file) return;
    setIsProcessingFile(true);
    try {
      let scanner = scannerRef.current;
      if (!scanner) {
        scanner = new Html5Qrcode(containerId, { verbose: false });
        scannerRef.current = scanner;
      }
      if (scanner.getState() === 2) {
        await scanner.stop();
        setIsScanning(false);
      }
      const decodedResult = await scanner.scanFile(file, true);
      if (decodedResult) {
        handleScanSuccess(decodedResult);
      }
    } catch (err) {
      console.warn('File scan failed:', err);
      alert('لم يتم العثور على باركود أو QR واضح في هذه الصورة، يرجى التقاط صورة أوضح أو إدخال السيريال يدوياً.');
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualSerial.trim()) return;
    handleScanSuccess(manualSerial.trim());
  };

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    let localScanner = null;

    const startCamera = async () => {
      setIsInitializing(true);
      setCameraError(null);

      // Ensure DOM element is mounted
      const element = document.getElementById(containerId);
      if (!element) {
        console.warn('Viewport element not yet mounted, waiting...');
        setTimeout(() => {
          if (isMounted) setRetryCount(prev => prev + 1);
        }, 150);
        return;
      }

      try {
        localScanner = new Html5Qrcode(containerId, { verbose: false });
        scannerRef.current = localScanner;

        let availableDevices = [];
        try {
          availableDevices = await Html5Qrcode.getCameras();
          if (availableDevices && availableDevices.length > 0 && isMounted) {
            setCameras(availableDevices);
          }
        } catch (enumErr) {
          console.warn('Could not enumerate cameras:', enumErr);
        }

        // Build list of camera candidates to try (smart fallback)
        const candidates = [];
        
        // 1. If cameras enumerated: prefer back/rear on mobile, or first available on PC
        if (availableDevices.length > 0) {
          const backCam = availableDevices.find(d => 
            /back|rear|environment|خلف/i.test(d.label)
          );
          if (backCam) {
            candidates.push(backCam.id);
          } else {
            candidates.push(availableDevices[0].id);
          }
          // Also add other cameras as fallbacks
          availableDevices.forEach(d => {
            if (!candidates.includes(d.id)) candidates.push(d.id);
          });
        }

        // 2. Generic facing modes as standard WebRTC fallbacks
        candidates.push({ facingMode: 'environment' });
        candidates.push({ facingMode: 'user' });

        const config = {
          fps: 10,
          qrbox: (w, h) => {
            const size = Math.floor(Math.min(w, h) * 0.72);
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        };

        // Try candidates one by one until one starts
        let started = false;
        let lastError = null;

        for (const camCandidate of candidates) {
          try {
            await localScanner.start(
              camCandidate,
              config,
              (decodedText) => {
                if (isMounted) handleScanSuccess(decodedText);
              },
              () => {
                // normal frame decode pass
              }
            );
            started = true;
            if (typeof camCandidate === 'string') {
              setSelectedCamera(camCandidate);
            }
            break;
          } catch (err) {
            lastError = err;
            console.warn('Camera candidate failed:', camCandidate, err);
          }
        }

        if (!started) {
          throw lastError || new Error('تعذر تشغيل الكاميرا');
        }

        if (isMounted) {
          setIsScanning(true);
          setIsInitializing(false);
          setCameraError(null);
        }
      } catch (err) {
        console.error('Camera startup failed:', err);
        if (isMounted) {
          setIsScanning(false);
          setIsInitializing(false);
          const isNotAllowed = err?.name === 'NotAllowedError' || String(err).includes('NotAllowedError') || String(err).includes('Permission');
          const isNoMediaDevices = !navigator.mediaDevices;
          
          if (isNoMediaDevices) {
            setCameraError('المتصفح يمنع تشغيل بث الكاميرا المباشر عبر هذا الرابط (يتطلب اتصال مشفر HTTPS). يمكنك استخدام زر "التقاط صورة بالكاميرا" أدناه أو إدخال السيريال يدوياً.');
          } else if (isNotAllowed) {
            setCameraError('يرجى السماح بصلاحية الكاميرا في إعدادات المتصفح ثم الضغط على "إعادة المحاولة"، أو التقاط صورة مباشرة.');
          } else {
            setCameraError('تعذر فتح الكاميرا المباشرة (' + (err?.message || 'غير مدعوم') + '). يمكنك التقاط صورة بالكاميرا فوراً أو كتابة السيريال يدوياً.');
          }
        }
      }
    };

    const timer = setTimeout(startCamera, 150);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      if (localScanner) {
        try {
          if (localScanner.getState() === 2) {
            localScanner.stop().then(() => {
              try { localScanner.clear(); } catch (_) {}
            }).catch(e => console.warn('Clean stop err:', e));
          } else {
            try { localScanner.clear(); } catch (_) {}
          }
        } catch (_) {}
      }
    };
  }, [isOpen, retryCount]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[94vh]">
        
        {/* Header */}
        <div className="p-4 bg-slate-800/80 border-b border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">{title}</h2>
              <p className="text-[11px] text-blue-200">وجه الكاميرا نحو ستيكر الباركود أو الـ QR</p>
            </div>
          </div>

          <button
            onClick={() => {
              stopScannerCleanly();
              if (onClose) onClose();
            }}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewport & Scanner Body */}
        <div className="p-4 space-y-3 flex-1 overflow-y-auto">
          
          {/* Camera Viewport Frame */}
          <div className="relative rounded-2xl overflow-hidden bg-black border-2 border-slate-700/80 aspect-square flex items-center justify-center shadow-inner">
            
            {/* HTML5 QR Container */}
            <div 
              id={containerId} 
              className="w-full h-full [&_video]:w-full [&_video]:h-full [&_video]:object-cover"
            />

            {/* Initializing Spinner */}
            {isInitializing && !cameraError && (
              <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center text-center p-4 space-y-2 text-slate-300">
                <RefreshCw className="w-7 h-7 text-blue-500 animate-spin" />
                <span className="text-xs font-medium">جاري تشغيل عدسة الكاميرا...</span>
              </div>
            )}

            {/* Scanning Overlay Visual (Reticle & Laser Line) */}
            {isScanning && !cameraError && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
                {/* Target Corners */}
                <div className="relative w-48 h-48 sm:w-56 sm:h-56 border-2 border-blue-400/40 rounded-2xl">
                  {/* Top-Right */}
                  <span className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-blue-500 rounded-tr-lg"></span>
                  {/* Top-Left */}
                  <span className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-blue-500 rounded-tl-lg"></span>
                  {/* Bottom-Right */}
                  <span className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-blue-500 rounded-br-lg"></span>
                  {/* Bottom-Left */}
                  <span className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-blue-500 rounded-bl-lg"></span>

                  {/* Animated Laser Scan Bar */}
                  <div className="absolute inset-x-2 top-0 h-0.5 bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400 shadow-[0_0_12px_#38bdf8] animate-pulse"></div>
                </div>

                <div className="mt-3 px-3 py-1 bg-black/60 backdrop-blur-md rounded-full text-[11px] font-bold text-white flex items-center gap-1.5 border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                  <span>الكاميرا تعمل.. وجه العدسة نحو الكود</span>
                </div>
              </div>
            )}

            {/* Camera Error / Permission Fallback */}
            {cameraError && (
              <div className="absolute inset-0 bg-slate-900/95 p-5 flex flex-col items-center justify-center text-center space-y-3 text-slate-200">
                <AlertCircle className="w-9 h-9 text-amber-400 animate-bounce shrink-0" />
                <div className="text-xs font-bold text-white leading-relaxed">{cameraError}</div>

                <div className="flex flex-wrap gap-2 justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setRetryCount(prev => prev + 1)}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-md"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-md"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>التقاط صورة بكاميرا الهاتف</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Camera Selection (if multiple cameras available) */}
          {cameras.length > 1 && !cameraError && (
            <div className="flex items-center justify-between text-xs bg-slate-800/60 p-2 rounded-xl border border-slate-700/60">
              <span className="text-slate-400 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-blue-400" />
                <span>تبديل العدسة:</span>
              </span>
              <select
                value={selectedCamera || ''}
                onChange={(e) => handleSwitchCamera(e.target.value)}
                className="bg-slate-750 text-white text-[11px] font-medium rounded-lg px-2 py-1 border border-slate-600 outline-none"
              >
                {cameras.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {c.label || ('عدسة ' + (i + 1))}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Quick Primary Actions: Native Camera Capture / File Upload / Manual Input */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            
            {/* 1. Direct Native Phone Camera Snapper (capture="environment") */}
            <input 
              type="file" 
              ref={nativeCameraInputRef} 
              accept="image/*" 
              capture="environment"
              onChange={(e) => {
                if (e.target.files?.[0]) handleFileProcess(e.target.files[0]);
                e.target.value = '';
              }} 
              className="hidden" 
            />
            <button
              type="button"
              onClick={() => nativeCameraInputRef.current?.click()}
              disabled={isProcessingFile}
              className="py-2.5 px-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-1 transition-all cursor-pointer"
              title="يفتح كاميرا الهاتف لالتقاط صورة الكود فوراً بدون أية تعقيدات"
            >
              <Camera className="w-4 h-4" />
              <span>{isProcessingFile ? 'جاري الفحص...' : 'لقطة كاميرا'}</span>
            </button>

            {/* 2. Upload photo from gallery */}
            <input 
              type="file" 
              ref={fileInputRef} 
              accept="image/*" 
              onChange={(e) => {
                if (e.target.files?.[0]) handleFileProcess(e.target.files[0]);
                e.target.value = '';
              }} 
              className="hidden" 
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessingFile}
              className="py-2.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 flex items-center justify-center gap-1 transition-all cursor-pointer"
            >
              <Image className="w-4 h-4 text-blue-400" />
              <span>من المعرض</span>
            </button>

            {/* 3. Manual Serial Input Toggle */}
            <button
              type="button"
              onClick={() => setShowManual(!showManual)}
              className="py-2.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 flex items-center justify-center gap-1 transition-all cursor-pointer"
            >
              <Keyboard className="w-4 h-4 text-amber-400" />
              <span>{showManual ? 'إخفاء' : 'كتابة يدوي'}</span>
            </button>
          </div>

          {/* Manual Serial Input Form */}
          {showManual && (
            <form onSubmit={handleManualSubmit} className="bg-slate-800/90 p-3 rounded-2xl border border-slate-700 space-y-2 mt-2 animate-in fade-in duration-150">
              <label className="block text-[11px] font-bold text-slate-300">
                أدخل سيريال الجهاز (S/N) أو رقم أمر الشغل (#WO):
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="مثال: SN-DELL-9988 أو 9"
                  value={manualSerial}
                  onChange={(e) => setManualSerial(e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500 font-mono"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!manualSerial.trim()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>فحص</span>
                </button>
              </div>
            </form>
          )}

        </div>

        {/* Footer info */}
        <div className="p-3 bg-slate-950 text-center text-[10px] text-slate-400 border-t border-slate-800/60 flex items-center justify-center gap-2">
          <span>✓ يدعم قراءة أكواد QR وباركود الأشرطة (Code 128 / Code 39)</span>
        </div>
      </div>
    </div>
  );
}
