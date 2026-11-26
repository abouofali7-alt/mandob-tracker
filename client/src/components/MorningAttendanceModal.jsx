import React, { useState, useRef, useEffect } from 'react';
import { 
  Camera, Fingerprint, Clock, CheckCircle2, AlertTriangle, 
  LogOut, Sparkles, AlertCircle, Scan, ArrowRight, ShieldCheck 
} from 'lucide-react';
import { api } from '../services/api';
import { verifyBiometricFingerprint, enrollDeviceBiometricFingerprint } from '../utils/biometrics';

export default function MorningAttendanceModal({
  user,
  todayData,
  onClockInSuccess,
  onLogout
}) {
  // 2-Step Flow: 'fingerprint' -> 'camera'
  const [step, setStep] = useState('fingerprint'); 
  const [savedCredential, setSavedCredential] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successResult, setSuccessResult] = useState(null);

  // Live clock
  const [currentTime, setCurrentTime] = useState(
    new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  // Live Camera stream
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setError('');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('متصفحك لا يدعم فتح الكاميرا المباشرة.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 100);
    } catch (err) {
      console.error('Camera error:', err);
      setError('تعذر فتح الكاميرا: ' + (err.message || 'يرجى السماح بصلاحية الكاميرا بالمتصفح'));
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startTime = user?.work_start_time || todayData?.settings?.work_start_time || '09:00';
  const endTime = user?.work_end_time || todayData?.settings?.work_end_time || '17:00';

  // Check if before shift start
  const isBeforeShift = () => {
    if (user?.role === 'admin') return false;
    const now = new Date();
    const [h, m] = startTime.split(':').map(Number);
    const scheduled = new Date();
    scheduled.setHours(h, m, 0, 0);
    return now < scheduled;
  };

  // Check if shift has already ended
  const isAfterShift = () => {
    if (user?.role === 'admin') return false;
    const now = new Date();
    const [h, m] = endTime.split(':').map(Number);
    const scheduledEnd = new Date();
    scheduledEnd.setHours(h, m, 0, 0);
    return now >= scheduledEnd;
  };

  const getRemainingTimeToShift = () => {
    const now = new Date();
    const [h, m] = startTime.split(':').map(Number);
    const scheduled = new Date();
    scheduled.setHours(h, m, 0, 0);
    const diffMs = scheduled - now;
    if (diffMs <= 0) return null;
    const diffMins = Math.ceil(diffMs / 60000);
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    if (hrs > 0 && mins > 0) return `${hrs} ساعة و ${mins} دقيقة`;
    if (hrs > 0) return `${hrs} ساعة`;
    return `${mins} دقيقة`;
  };

  // Check if late
  const isLate = () => {
    const now = new Date();
    const [h, m] = startTime.split(':').map(Number);
    const scheduled = new Date();
    scheduled.setHours(h, m + 15, 0, 0); // 15 mins grace
    return now > scheduled;
  };

  // Step 1: Verify Biometric Fingerprint
  const handleVerifyFingerprint = async () => {
    if (isBeforeShift()) {
      setError(`لا يمكن تسجيل الحضور قبل بدء موعد الدوام الرسمي (${startTime}). متبقي: ${getRemainingTimeToShift() || 'دقائق معدودة'}`);
      return;
    }
    if (isAfterShift()) {
      setError(`انتهى وقت الدوام الرسمي لهذا اليوم في تمام الساعة (${endTime}). لا يمكن تسجيل الحضور بعد انتهاء مواعيد العمل.`);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const bioRes = await verifyBiometricFingerprint({ user, todayData });
      const credentialData = bioRes.credential;
      setSavedCredential(credentialData);
      setStep('camera');
      // Automatically launch camera for Step 2
      await startCamera();
    } catch (err) {
      setError(err.message || 'خطأ في التحقق من بصمة الإصبع');
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Live Camera Snapshot & Final Clock In
  const handleCaptureLivePhotoAndClockIn = async () => {
    if (isBeforeShift()) {
      setError(`لا يمكن تسجيل الحضور قبل بدء موعد الدوام الرسمي (${startTime})`);
      return;
    }
    if (isAfterShift()) {
      setError(`انتهى وقت الدوام الرسمي لهذا اليوم في تمام الساعة (${endTime})`);
      return;
    }

    if (!videoRef.current) {
      setError('يرجى الانتظار حتى فتح الكاميرا المباشرة');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.85);

      const res = await api.clockInAttendance({
        method: 'fingerprint_photo',
        credential: savedCredential,
        photo,
        notes: 'تسجيل حضور صباحي مؤكد: بصمة إصبع + صورة حية مباشرة'
      });

      if (res.success) {
        stopCamera();
        setSuccessResult(res);
        setTimeout(() => {
          onClockInSuccess(res);
        }, 1800);
      } else {
        setError(res.message || 'فشل تسجيل الحضور');
      }
    } catch (err) {
      setError(err.message || 'خطأ أثناء تسجيل الحضور');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" dir="rtl">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 text-center relative overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Glow ambient background */}
        <div className="absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl opacity-25 bg-blue-500"></div>
        <div className="absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl opacity-25 bg-indigo-500"></div>

        {/* Success Screen */}
        {successResult ? (
          <div className="py-6 space-y-4 animate-in fade-in zoom-in duration-300">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-emerald-500 text-white flex items-center justify-center shadow-xl shadow-emerald-500/30">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white">
              تم تسجيل الحضور وتأكيد الصورة الحية بنجاح!
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {successResult.message}
            </p>
            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800">
              جاري فتح حسابك وشاشات النظام...
            </div>
          </div>
        ) : (
          <>
            {/* Header Icon */}
            <div className="relative mx-auto mb-3 w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-xl shadow-blue-500/30">
              {step === 'fingerprint' ? <Fingerprint className="w-8 h-8" /> : <Camera className="w-8 h-8" />}
            </div>

            {/* Title & User Info */}
            <h2 className="text-lg font-black text-slate-900 dark:text-white mb-1">
              تسجيل الحضور الصباحي (بصمة + صورة لايف)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              مرحباً <span className="font-bold text-slate-800 dark:text-slate-200">{user?.name}</span> ({user?.job_title || 'موظف'})
            </p>

            {/* Step Progress Indicator */}
            <div className="flex items-center justify-center gap-2 mb-4 bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/60">
              <div className={`flex-1 py-1 px-2 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all ${
                step === 'fingerprint' 
                  ? 'bg-blue-600 text-white shadow-xs' 
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
              }`}>
                {step === 'camera' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Fingerprint className="w-3.5 h-3.5" />}
                <span>١. بصمة الإصبع</span>
              </div>
              <span className="text-slate-400 text-xs font-bold">←</span>
              <div className={`flex-1 py-1 px-2 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all ${
                step === 'camera' 
                  ? 'bg-indigo-600 text-white shadow-xs' 
                  : 'text-slate-400 dark:text-slate-500'
              }`}>
                <Camera className="w-3.5 h-3.5" />
                <span>٢. سيلفي لايف مباشر</span>
              </div>
            </div>

            {/* Shift & Time Details */}
            <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 text-right text-xs mb-3">
              <div>
                <span className="text-[10px] text-slate-400 block">بدء الدوام الرسمي:</span>
                <span className="font-bold font-mono text-slate-800 dark:text-slate-200">{startTime}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">الساعة الحالية الآن:</span>
                <span className="font-black font-mono text-blue-600 dark:text-blue-400">{currentTime}</span>
              </div>
            </div>

            {/* Early Arrival Alert */}
            {isBeforeShift() && (
              <div className="mb-3 p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-right text-blue-900 dark:text-blue-200 space-y-1">
                <div className="flex items-center gap-1.5 font-black">
                  <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>تنبيه: لم يحن موعد بدء الدوام الرسمي بعد!</span>
                </div>
                <p className="text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed">
                  موعد حضورك الرسمي يبدأ في تمام الساعة <b>{startTime}</b> (متبقي {getRemainingTimeToShift() || 'دقائق معدودة'}). لا يمكن تسجيل الحضور قبل حلول موعد العمل.
                </p>
              </div>
            )}

            {/* Shift Ended Alert */}
            {isAfterShift() && (
              <div className="mb-3 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-right text-rose-900 dark:text-rose-200 space-y-1">
                <div className="flex items-center gap-1.5 font-black text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>انتهى وقت الدوام الرسمي لهذا اليوم!</span>
                </div>
                <p className="text-[11px] text-rose-800 dark:text-rose-300 leading-relaxed">
                  انتهى موعد العمل الرسمي في تمام الساعة <b>{endTime}</b>. لا يمكن تسجيل الحضور بعد انتهاء مواعيد العمل الرسمية. يرجى مراجعة الإدارة أو تسجيل الحضور مع بداية دوام الغد.
                </p>
              </div>
            )}

            {/* Delay Warning Alert */}
            {!isAfterShift() && isLate() && (
              <div className="mb-3 p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-right text-amber-800 dark:text-amber-300 space-y-1">
                <div className="flex items-center gap-1.5 font-black">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>تنبيه: تجاوزت موعد الحضور الرسمي وفترة السماح!</span>
                </div>
                <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                  تسجيل الحضور الآن سيتم اعتباره متأخراً مع تطبيق خصم التأخير تلقائياً على الراتب الشهري.
                </p>
              </div>
            )}

            {error && (
              <div className="mb-3 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2 text-right">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: FINGERPRINT VIEW */}
            {step === 'fingerprint' && (
              <div className="space-y-3 mb-5">
                <div className="p-4 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 rounded-2xl">
                  <div className="w-16 h-16 mx-auto mb-2 rounded-2xl bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 flex items-center justify-center animate-pulse">
                    <Fingerprint className="w-10 h-10" />
                  </div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    الخطوة ١: التحقق من بصمة الإصبع
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    اضغط أدناه لمسح بصمة إصبعك (Windows Hello / مستشعر الهاتف)، وبعدها سيتم فتح الكاميرا فوراً لالتقاط سيلفي التأكيد.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleVerifyFingerprint}
                  disabled={loading || isBeforeShift() || isAfterShift()}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black shadow-lg shadow-blue-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>
                    {loading
                      ? 'جاري التحقق من البصمة...'
                      : isAfterShift()
                        ? `انتهى وقت الدوام لليوم (${endTime})`
                        : isBeforeShift()
                        ? `مغلق حتى حلول موعد الدوام (${startTime})`
                        : 'تحقق من بصمة الإصبع الآن'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    try {
                      setLoading(true);
                      setError('');
                      const res = await enrollDeviceBiometricFingerprint({ user });
                      if (res.success) {
                        alert(res.message || 'تم ربط بصمة إصبع هذا الهاتف بنجاح! يمكنك الآن تسجيل الحضور بضغطة واحدة.');
                      } else {
                        setError(res.message || 'تعذر ربط البصمة');
                      }
                    } catch (e) {
                      setError(e.message || 'خطأ في ربط البصمة');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="w-full py-2 px-3 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-xl border border-blue-200 dark:border-blue-800/80 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>ربط / تسجيل بصمة إصبع هذا الهاتف بحسابي</span>
                </button>
              </div>
            )}

            {/* STEP 2: LIVE CAMERA SELFIE VIEW */}
            {step === 'camera' && (
              <div className="space-y-3 mb-5 animate-in fade-in duration-300">
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>تم التحقق من بصمة الإصبع بنجاح ✓</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => { stopCamera(); setStep('fingerprint'); }}
                    className="text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    إعادة البصمة
                  </button>
                </div>

                {/* Live Camera Stream Container */}
                <div className="relative rounded-2xl overflow-hidden bg-black aspect-video max-h-52 flex items-center justify-center border-2 border-indigo-500 shadow-md">
                  {cameraActive ? (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover transform -scale-x-100"
                      />
                      
                      {/* Face Oval Frame Guide */}
                      <div className="absolute inset-0 border-2 border-dashed border-indigo-400/90 rounded-full w-32 h-40 m-auto pointer-events-none flex items-center justify-center">
                        <span className="text-[10px] text-white/90 bg-black/60 px-2 py-0.5 rounded-full backdrop-blur-xs font-bold">
                          انظر للكاميرا
                        </span>
                      </div>

                      {/* Live Badge */}
                      <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-red-600/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
                        <span>بث حي ومباشر</span>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 text-white space-y-2">
                      <Camera className="w-8 h-8 mx-auto text-indigo-400 animate-pulse" />
                      <p className="text-xs">جاري تشغيل الكاميرا الأمامية...</p>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="py-1 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-lg cursor-pointer"
                      >
                        إعادة محاولة فتح الكاميرا
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 text-right leading-tight flex items-start gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    الصورة حية ومباشرة من الكاميرا حصراً لتوثيق حضورك ومنع التحايل. لا يمكن رفع صور مسجلة من الجهاز.
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCaptureLivePhotoAndClockIn}
                  disabled={loading || !cameraActive || isBeforeShift() || isAfterShift()}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>
                    {loading
                      ? 'جاري التقاط الصورة وتأكيد الحضور...'
                      : 'التقاط الصورة الحية وتأكيد الحضور الصباحي'}
                  </span>
                </button>
              </div>
            )}

            {/* Logout Footer Option */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج والعودة لاحقاً</span>
              </button>
            </div>
          </>
        )}

      </div>
    </div>
  );
}
