import React, { useState, useRef, useEffect } from 'react';
import { 
  Clock, LogOut, Sparkles, Send, CheckCircle2, 
  AlertTriangle, Fingerprint, Camera, AlertCircle, X, ShieldCheck 
} from 'lucide-react';
import { api, socket } from '../services/api';
import { verifyBiometricFingerprint } from '../utils/biometrics';
import ManagerActionModal from './ManagerActionModal';
import { useActionGuard } from '../utils/actionGuard';
import { formatTime12hAr } from '../utils/shiftTime';

export default function ShiftEndPromptModal({
  user,
  todayData,
  onClockOutSuccess,
  onOvertimeApproved
}) {
  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();
  const [clockOutToken, setClockOutToken] = useState(null);
  const [view, setView] = useState('choice'); // 'choice' | 'clock_out' | 'request_overtime' | 'waiting'
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [waitingStatus, setWaitingStatus] = useState(todayData?.pending_overtime ? 'pending' : null);
  const [pendingId, setPendingId] = useState(todayData?.pending_overtime?.id || null);

  // 2-Step clock out flow: 'fingerprint' -> 'camera'
  const [clockOutStep, setClockOutStep] = useState('fingerprint');
  const [savedCredential, setSavedCredential] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const rawEndTime = user?.work_end_time || todayData?.settings?.work_end_time || '17:00';
  const endTime = formatTime12hAr(rawEndTime);

  useEffect(() => {
    if (todayData?.pending_overtime) {
      setView('waiting');
      setWaitingStatus('pending');
      setPendingId(todayData.pending_overtime.id);
    }
  }, [todayData]);

  // Socket listener for real-time manager response
  useEffect(() => {
    if (!socket) return;

    const handleOvertimeResponse = (data) => {
      // Check if this response is for this user
      if (String(data.user_id) === String(user.id)) {
        if (data.status === 'approved') {
          setWaitingStatus('approved');
          setTimeout(() => {
            onOvertimeApproved(data);
          }, 2000);
        } else if (data.status === 'rejected') {
          setWaitingStatus('rejected');
          setError('تم رفض طلب الوقت الإضافي من قبل الإدارة. يجب عليك تسجيل الانصراف فوراً.');
        }
      }
    };

    socket.on('overtime_request_responded', handleOvertimeResponse);
    return () => {
      socket.off('overtime_request_responded', handleOvertimeResponse);
      stopCamera();
    };
  }, [user, onOvertimeApproved]);

  const startCamera = async () => {
    setError('');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('متصفحك لا يدعم فتح الكاميرا.');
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
      setError('تعذر فتح الكاميرا: ' + err.message);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  // Step 0: Require manager approval before starting biometric clock-out
  const handleStartClockOut = () => {
    setError('');
    const existingToken = clockOutToken || todayData?.approved_clock_out_token;
    if (user?.role !== 'admin' && !existingToken) {
      runGuardedAction({
        actionType: 'clock_out',
        resourceName: 'attendance_clock_out',
        resourceId: String(todayData?.record?.id || user?.id || ''),
        resourceTitle: `تسجيل انصراف (${user?.name || 'موظف'})`,
        onAuthorized: (token) => {
          setClockOutToken(token);
          setView('clock_out');
          setClockOutStep('fingerprint');
        }
      });
      return;
    }
    setView('clock_out');
    setClockOutStep('fingerprint');
  };

  // Step 1: Verify Fingerprint
  const handleVerifyFingerprintClockOut = async () => {
    setLoading(true);
    setError('');
    try {
      const bioRes = await verifyBiometricFingerprint({ user, todayData });
      setSavedCredential(bioRes.credential);
      setClockOutStep('camera');
      await startCamera();
    } catch (err) {
      setError(err.message || 'خطأ في التحقق من بصمة الإصبع');
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Live Photo Capture & Clock Out
  const handleCaptureLivePhotoAndClockOut = async () => {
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

      const res = await api.clockOutAttendance({
        method: 'fingerprint_photo',
        photo,
        credential: savedCredential,
        action_token: clockOutToken || todayData?.approved_clock_out_token || undefined,
        notes: 'تسجيل انصراف بيومتري مؤكد: بصمة إصبع + صورة لايف'
      });

      if (res.success) {
        stopCamera();
        onClockOutSuccess(res);
      } else {
        setError(res.message || 'فشل تسجيل الانصراف');
      }
    } catch (err) {
      setError(err.message || 'خطأ أثناء تسجيل الانصراف');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitOvertime = async (e) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('يرجى كتابة سبب طلب الوقت الإضافي');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await api.submitOvertimeRequest({ reason: reason.trim() });
      if (res.success) {
        setPendingId(res.request?.id);
        setWaitingStatus('pending');
        setView('waiting');
      } else {
        setError(res.message || 'فشل إرسال طلب الوقت الإضافي');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" dir="rtl">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 text-center relative overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Glow ambient background */}
        <div className="absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl opacity-25 bg-amber-500"></div>
        <div className="absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl opacity-25 bg-purple-500"></div>

        {/* 1. CHOICE VIEW */}
        {view === 'choice' && (
          <div className="space-y-4">
            <div className="w-18 h-18 mx-auto rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center text-white shadow-xl shadow-amber-500/30">
              <Clock className="w-9 h-9" />
            </div>

            <h2 className="text-xl font-black text-slate-900 dark:text-white">
              انتهى موعد دوام العمل الرسمي ({endTime})
            </h2>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-right text-amber-900 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>سياسة احتساب الوقت الإضافي:</span>
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                لا يُحسب أي وقت إضافي إلا إذا طلبت وقتاً إضافياً ووافق عليه المدير العام. في حال الانصراف الآن، يُحسب انصرافك في موعد نهاية الدوام الرسمي ({endTime}) دون أي زيادة.
              </p>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              وفقاً لمواعيد العمل المحددة لحسابك، يرجى اختيار أحد الإجرائين أدناه:
            </p>

            {error && (
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2 text-right">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={handleStartClockOut}
                className="w-full p-4 rounded-2xl bg-slate-900 hover:bg-black dark:bg-slate-800 dark:hover:bg-slate-700 text-white flex items-center justify-between text-right shadow-lg transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <LogOut className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-black">تسجيل الانصراف (إذن المدير + بصمة + صورة)</div>
                    <div className="text-[11px] text-slate-400">طلب موافقة المدير أولاً ثم تأكيد الانصراف وقفل الحساب</div>
                  </div>
                </div>
                <span className="text-slate-400 group-hover:text-white text-xs font-bold font-mono">←</span>
              </button>

              <button
                type="button"
                onClick={() => setView('request_overtime')}
                className="w-full p-4 rounded-2xl bg-gradient-to-r from-indigo-50 to-blue-50 hover:from-indigo-100 hover:to-blue-100 dark:from-indigo-950/40 dark:to-blue-950/40 dark:hover:from-indigo-900/50 dark:hover:to-blue-900/50 border border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200 flex items-center justify-between text-right shadow-sm transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-black">طلب وقت إضافي من المدير العام</div>
                    <div className="text-[11px] text-indigo-700 dark:text-indigo-400">تقديم طلب للمدير لتحديد ساعات إضافية</div>
                  </div>
                </div>
                <span className="text-indigo-400 group-hover:text-indigo-600 text-xs font-bold font-mono">←</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. CLOCK OUT 2-STEP VIEW (Fingerprint -> Live Camera) */}
        {view === 'clock_out' && (
          <div className="space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-500/30">
              <LogOut className="w-8 h-8" />
            </div>

            <h3 className="text-lg font-black text-slate-900 dark:text-white">
              تسجيل الانصراف (بصمة + صورة لايف)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يتطلب تسجيل الانصراف التحقق من البصمة ثم التقاط صورة سيلفي حية لتأكيد المغادرة
            </p>

            {/* Step Progress Indicator */}
            <div className="flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/60">
              <div className={`flex-1 py-1 px-2 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all ${
                clockOutStep === 'fingerprint' 
                  ? 'bg-rose-600 text-white shadow-xs' 
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
              }`}>
                {clockOutStep === 'camera' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Fingerprint className="w-3.5 h-3.5" />}
                <span>١. بصمة الإصبع</span>
              </div>
              <span className="text-slate-400 text-xs font-bold">←</span>
              <div className={`flex-1 py-1 px-2 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all ${
                clockOutStep === 'camera' 
                  ? 'bg-rose-600 text-white shadow-xs' 
                  : 'text-slate-400 dark:text-slate-500'
              }`}>
                <Camera className="w-3.5 h-3.5" />
                <span>٢. سيلفي لايف مباشر</span>
              </div>
            </div>

            {error && (
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2 text-right">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: FINGERPRINT VIEW */}
            {clockOutStep === 'fingerprint' && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center space-y-3 animate-in fade-in duration-200">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <Fingerprint className="w-8 h-8 animate-pulse" />
                </div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  اضغط أدناه لمسح بصمة إصبعك عبر مستشعر الجهاز
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  بعد التحقق من البصمة، سيتم فتح الكاميرا فوراً لالتقاط صورة السيلفي الحية وتأكيد الانصراف.
                </p>

                <button
                  type="button"
                  onClick={handleVerifyFingerprintClockOut}
                  disabled={loading}
                  className="w-full py-3 px-4 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{loading ? 'جاري التحقق من البصمة...' : 'التحقق من بصمة الإصبع الآن'}</span>
                </button>
              </div>
            )}

            {/* STEP 2: LIVE CAMERA VIEW */}
            {clockOutStep === 'camera' && (
              <div className="space-y-3 animate-in fade-in duration-300">
                <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>تم التحقق من بصمة الإصبع ✓</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => { stopCamera(); setClockOutStep('fingerprint'); }}
                    className="text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    إعادة البصمة
                  </button>
                </div>

                <div className="relative rounded-2xl overflow-hidden bg-black aspect-video max-h-48 flex items-center justify-center border-2 border-rose-500 shadow-md">
                  {cameraActive ? (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover transform -scale-x-100"
                      />
                      <div className="absolute inset-0 border-2 border-dashed border-rose-400/90 rounded-full w-28 h-36 m-auto pointer-events-none flex items-center justify-center">
                        <span className="text-[9px] text-white/90 bg-black/60 px-2 py-0.5 rounded-full backdrop-blur-xs font-bold">
                          انظر للكاميرا
                        </span>
                      </div>
                      <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
                        <span>بث حي</span>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 text-white space-y-2">
                      <Camera className="w-7 h-7 mx-auto text-rose-400 animate-pulse" />
                      <p className="text-xs">جاري تشغيل الكاميرا الأمامية...</p>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="py-1 px-3 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold rounded-lg cursor-pointer"
                      >
                        إعادة فتح الكاميرا
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 text-right leading-tight flex items-start gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    الصورة حية ومباشرة من الكاميرا حصراً لتوثيق الانصراف ومنع التحايل. لا يمكن رفع صور من الجهاز.
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCaptureLivePhotoAndClockOut}
                  disabled={loading || !cameraActive}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{loading ? 'جاري تأكيد وتسجيل الانصراف...' : 'التقاط الصورة الحية وتأكيد الانصراف وقفل الحساب'}</span>
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => { setView('choice'); stopCamera(); setError(''); }}
                className="py-2 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                رجوع للخيارات
              </button>
            </div>
          </div>
        )}

        {/* 3. REQUEST OVERTIME VIEW */}
        {view === 'request_overtime' && (
          <form onSubmit={handleSubmitOvertime} className="space-y-4 text-right">
            <div className="text-center">
              <div className="w-16 h-16 mx-auto mb-2 rounded-2xl bg-indigo-500 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30">
                <Sparkles className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                طلب إذن عمل إضافي (Overtime)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                سيصل إشعار فوري للمدير العام للموافقة وتحديد عدد الساعات المسموحة
              </p>
            </div>

            {error && (
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                سبب طلب الوقت الإضافي *
              </label>
              <textarea
                required
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: استكمال تسليم طلبات متبقية للعملاء، متابعة جرد المعرض..."
                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => { setView('choice'); setError(''); }}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                رجوع
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{loading ? 'جاري الإرسال...' : 'إرسال الطلب للمدير العام'}</span>
              </button>
            </div>
          </form>
        )}

        {/* 4. WAITING / RESPONDED VIEW */}
        {view === 'waiting' && (
          <div className="space-y-4 py-3">
            {waitingStatus === 'approved' ? (
              <div className="space-y-3 animate-in fade-in zoom-in duration-300">
                <div className="w-20 h-20 mx-auto rounded-3xl bg-emerald-500 text-white flex items-center justify-center shadow-xl shadow-emerald-500/30">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">
                  تم اعتماد الوقت الإضافي من المدير!
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  تمت الموافقة بنجاح على مواصلة العمل، ويمكنك تسجيل الانصراف في أي وقت قبل انتهاء المدة.
                </p>
                <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800">
                  جاري توجيهك لشاشتك...
                </div>
              </div>
            ) : waitingStatus === 'rejected' ? (
              <div className="space-y-3 animate-in fade-in zoom-in duration-300">
                <div className="w-20 h-20 mx-auto rounded-3xl bg-rose-500 text-white flex items-center justify-center shadow-xl shadow-rose-500/30">
                  <X className="w-10 h-10" />
                </div>
                <h3 className="text-xl font-black text-rose-600 dark:text-rose-400">
                  تم رفض طلب الوقت الإضافي
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  رفض المدير العام طلب العمل الإضافي لهذا اليوم. يتوجب عليك تسجيل الانصراف بالبصمة فوراً.
                </p>
                <button
                  type="button"
                  onClick={handleStartClockOut}
                  className="w-full py-3 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>طلب إذن الانصراف وتسجيل البصمة</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full border-4 border-indigo-600 border-t-transparent animate-spin flex items-center justify-center">
                </div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  بانتظار موافقة المدير العام...
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  تم إرسال إشعار فوري لشاشة المدير لتحديد ساعات العمل الإضافي المعتمدة. سيتم تحديث هذه الشاشة تلقائياً فور الرد!
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleStartClockOut}
                    className="text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>تغيير الرأي وطلب إذن الانصراف الآن</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      </div>

      <ManagerActionModal
        isOpen={guardModal.isOpen}
        onClose={closeGuardModal}
        actionType={guardModal.actionType}
        resourceName={guardModal.resourceName}
        resourceId={guardModal.resourceId}
        resourceTitle={guardModal.resourceTitle}
        onAuthorized={guardModal.onAuthorized}
      />
    </div>
  );
}
