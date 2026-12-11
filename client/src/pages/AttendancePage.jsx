import React, { useState, useEffect, useRef } from 'react';
import { 
  Fingerprint, Clock, CheckCircle2, AlertTriangle, Calendar, 
  Camera, Lock, ShieldCheck, Sparkles, UserCheck, RefreshCw, 
  Settings, Award, TrendingUp, TrendingDown, MapPin, Eye,
  LogOut, Play, Square, ChevronRight, X, AlertCircle, Trash2
} from 'lucide-react';
import { api, socket } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';
import ManagerActionModal from '../components/ManagerActionModal';
import { useActionGuard } from '../utils/actionGuard';
import { verifyBiometricFingerprint, enrollDeviceBiometricFingerprint } from '../utils/biometrics';
import { formatTime12hAr, isOvernightShift, formatShiftDurationAr } from '../utils/shiftTime';

function LiveClock() {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <div className="text-xs text-blue-200 font-bold mb-1">
        {now.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
      </div>
      <div className="text-3xl sm:text-4xl font-mono font-black tracking-wider text-emerald-400 dir-ltr">
        {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
      </div>
    </>
  );
}

export default function AttendancePage() {
  const { user, refreshUser, setLockStatus } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();
  const [clockOutToken, setClockOutToken] = useState(null);

  // The ticking clock lives in <LiveClock /> so a second passing re-renders only that widget
  // instead of the whole page (which lists every employee and every attendance row).

  const [activeTab, setActiveTab] = useState('today'); // 'today' | 'my_history' | 'admin_overview'
  const [loading, setLoading] = useState(true);
  const [todayData, setTodayData] = useState(null);

  // My History State
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyTotals, setHistoryTotals] = useState(null);

  // Admin Overview State
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminDate, setAdminDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [adminRecords, setAdminRecords] = useState([]);
  const [adminStats, setAdminStats] = useState(null);

  // Admin Settings Modal State
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    work_start_time: '09:00',
    work_end_time: '17:00',
    late_grace_minutes: '15',
    late_hourly_rate_multiplier: '1.0',
    overtime_hourly_multiplier: '1.5',
    clock_out_lockout_enabled: true,
    apply_to_all_users: true
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Biometric / Camera Modal State
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraAction, setCameraAction] = useState('clock-in'); // 'clock-in' | 'clock-out'
  const [cameraStream, setCameraStream] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedPhoto, setCapturedPhoto] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [pendingCredential, setPendingCredential] = useState(null);
  const videoRef = useRef(null);

  // Photo Preview Modal
  const [previewPhotoModal, setPreviewPhotoModal] = useState(false);
  const [selectedPreviewPhoto, setSelectedPreviewPhoto] = useState(null);

  // Action Feedback Message
  const [actionFeedback, setActionFeedback] = useState(null);

  // Device Biometrics Enrollment State (for employee phone registration)
  const [deviceEnrolling, setDeviceEnrolling] = useState(false);

  // 1. Load Today's Attendance
  const loadTodayAttendance = async () => {
    try {
      setLoading(true);
      const res = await api.getTodayAttendance();
      if (res.success) {
        setTodayData(res);
        if (res.settings) {
          setSettingsForm({
            work_start_time: res.settings.work_start_time || '09:00',
            work_end_time: res.settings.work_end_time || '17:00',
            late_grace_minutes: res.settings.late_grace_minutes || '15',
            late_hourly_rate_multiplier: res.settings.late_hourly_rate_multiplier || '1.0',
            overtime_hourly_multiplier: res.settings.overtime_hourly_multiplier || '1.5',
            clock_out_lockout_enabled: res.settings.clock_out_lockout_enabled !== '0',
            apply_to_all_users: true
          });
        }
      }
    } catch (err) {
      console.error('Error loading today attendance:', err);
    } finally {
      setLoading(false);
    }
  };

  // 2. Load My Attendance History
  const loadMyHistory = async () => {
    try {
      setHistoryLoading(true);
      const res = await api.getMyAttendanceHistory();
      if (res.success) {
        setHistoryRecords(res.records || []);
        setHistoryTotals(res.totals || null);
      }
    } catch (err) {
      console.error('Error loading history:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  // 3. Load Admin Overview
  const loadAdminOverview = async () => {
    if (!isAdmin) return;
    try {
      setAdminLoading(true);
      const res = await api.getAllAttendanceRecords(`?date=${adminDate}`);
      if (res.success) {
        setAdminRecords(res.records || []);
        setAdminStats(res.stats || null);
      }
    } catch (err) {
      console.error('Error loading admin attendance:', err);
    } finally {
      setAdminLoading(false);
    }
  };

  useEffect(() => {
    loadTodayAttendance();
  }, []);

  useEffect(() => {
    if (activeTab === 'my_history') {
      loadMyHistory();
    } else if (activeTab === 'admin_overview') {
      loadAdminOverview();
    }
  }, [activeTab, adminDate]);

  // Socket listener
  useEffect(() => {
    function onAttUpdated() {
      loadTodayAttendance();
      if (activeTab === 'admin_overview') loadAdminOverview();
      if (activeTab === 'my_history') loadMyHistory();
    }
    socket.on('attendance_updated', onAttUpdated);
    return () => socket.off('attendance_updated', onAttUpdated);
  }, [activeTab, adminDate]);

  // -------------------------------------------------------------
  // Camera & Face Biometrics Handling
  // -------------------------------------------------------------
  const startCamera = async () => {
    setCameraError('');
    setCapturedPhoto(null);
    try {
      // Request Location coordinates in parallel
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          (err) => console.log('Location denied/skipped:', err)
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error('Camera access error:', err);
      setCameraError('تعذر فتح الكاميرا، يرجى التأكد من السماح بصلاحية الكاميرا بالمتصفح.');
    }
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
  };

  const proceedAttendanceFlow = async (action) => {
    setActionFeedback(null);
    setLoading(true);
    try {
      // Step 1: Verify Biometric Fingerprint via device sensor
      const bioRes = await verifyBiometricFingerprint({ user, todayData });
      setPendingCredential(bioRes.credential);
      // Step 2: Open Camera modal for Live Selfie capture
      setCameraAction(action);
      setCameraModalOpen(true);
      await startCamera();
    } catch (err) {
      setActionFeedback({ type: 'error', message: err.message || 'فشل التحقق من بصمة الإصبع' });
    } finally {
      setLoading(false);
    }
  };

  const handleStartAttendanceFlow = async (action) => {
    if (action === 'clock-out' && !isAdmin) {
      const existingToken = clockOutToken || todayData?.approved_clock_out_token;
      if (!existingToken) {
        runGuardedAction({
          actionType: 'clock_out',
          resourceName: 'attendance_clock_out',
          resourceId: String(todayData?.record?.id || user?.id || ''),
          resourceTitle: `تسجيل انصراف (${user?.name || 'موظف'})`,
          onAuthorized: (token) => {
            setClockOutToken(token);
            proceedAttendanceFlow('clock-out');
          }
        });
        return;
      }
    }
    await proceedAttendanceFlow(action);
  };

  const handleCloseCameraModal = () => {
    stopCamera();
    setCameraModalOpen(false);
    setCapturedPhoto(null);
    setCameraError('');
  };

  const handleCaptureAndSubmit = async () => {
    if (!videoRef.current) return;
    try {
      setCapturing(true);
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const photoBase64 = canvas.toDataURL('image/jpeg', 0.85);
      setCapturedPhoto(photoBase64);

      const payload = {
        method: 'fingerprint_photo',
        credential: pendingCredential,
        photo: photoBase64,
        latitude: userLocation?.lat || null,
        longitude: userLocation?.lng || null,
        notes: cameraAction === 'clock-in' ? 'تسجيل حضور مؤكد: بصمة إصبع + صورة لايف' : 'تسجيل انصراف مؤكد: بصمة إصبع + صورة لايف',
        ...(cameraAction === 'clock-out' ? { action_token: clockOutToken || todayData?.approved_clock_out_token || undefined } : {})
      };

      if (cameraAction === 'clock-in') {
        const res = await api.clockInAttendance(payload);
        if (res.success) {
          setActionFeedback({ type: 'success', message: res.message });
          handleCloseCameraModal();
          loadTodayAttendance();
        } else {
          setCameraError(res.message || 'فشل تسجيل الحضور');
        }
      } else {
        const res = await api.clockOutAttendance(payload);
        if (res.success) {
          setActionFeedback({ type: 'success', message: res.message });
          handleCloseCameraModal();
          loadTodayAttendance();
          if (res.is_locked && !isAdmin) {
            setLockStatus({ locked: true, reason: 'clocked_out' });
          }
        } else {
          setCameraError(res.message || 'فشل تسجيل الانصراف');
        }
      }
    } catch (err) {
      setCameraError(err.message || 'فشل تسجيل الحضور/الانصراف');
    } finally {
      setCapturing(false);
    }
  };

  // -------------------------------------------------------------
  // Employee Device Biometrics Enrollment Handlers
  // -------------------------------------------------------------
  const handleEnrollThisDeviceFingerprint = async () => {
    setDeviceEnrolling(true);
    setActionFeedback(null);
    try {
      const res = await enrollDeviceBiometricFingerprint({ user });
      if (res.success) {
        setActionFeedback({ type: 'success', message: res.message || 'تم ربط بصمة إصبع هذا الهاتف بنجاح!' });
        loadTodayAttendance();
        if (refreshUser) refreshUser();
      } else {
        setActionFeedback({ type: 'error', message: res.message || 'تعذر ربط بصمة الهاتف' });
      }
    } catch (err) {
      setActionFeedback({ type: 'error', message: err.message || 'خطأ أثناء ربط بصمة الهاتف' });
    } finally {
      setDeviceEnrolling(false);
    }
  };

  // Cancel / Delete Attendance Record + Linked Late Deduction (Admin)
  const handleDeleteAttendanceRecord = async (rec) => {
    const empName = rec.employee_name || rec.user_name || 'الموظف';
    const ok = window.confirm(
      `هل أنت متأكد من إلغاء وحذف سجل حضور (${empName}) بتاريخ ${rec.attendance_date}؟\nسيتم أيضاً مسح أي خصم تأخير تلقائي ناتج عنه وفك قفل الحساب.`
    );
    if (!ok) return;

    try {
      const res = await api.deleteAttendanceRecord(rec.id);
      if (res?.success) {
        setActionFeedback({ type: 'success', message: res.message || 'تم إلغاء سجل الحضور بنجاح' });
        loadAdminOverview();
        loadTodayAttendance();
      } else {
        setActionFeedback({ type: 'error', message: res?.message || 'تعذر إلغاء سجل الحضور' });
      }
    } catch (err) {
      setActionFeedback({ type: 'error', message: err.message || 'حدث خطأ أثناء إلغاء سجل الحضور' });
    }
  };

  // Save Settings (Admin)
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (settingsForm.work_start_time === settingsForm.work_end_time) {
      alert('لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف.');
      return;
    }
    setSavingSettings(true);
    try {
      const res = await api.updateAttendanceSettings(settingsForm);
      if (res.success) {
        setSettingsModalOpen(false);
        setActionFeedback({ type: 'success', message: res.message || 'تم حفظ إعدادات مواعيد العمل بنجاح' });
        await loadTodayAttendance();
        if (refreshUser) refreshUser();
      }
    } catch (err) {
      alert(err.message || 'فشل حفظ الإعدادات');
    } finally {
      setSavingSettings(false);
    }
  };

  const record = todayData?.record;
  const isClockedIn = Boolean(record && record.clock_in);
  const isClockedOut = Boolean(record && record.clock_out);
  const settings = todayData?.settings || settingsForm;

  return (
    <div className="space-y-6 pb-12" dir="rtl">
      
      {/* Top Banner Card with Live Digital Clock */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-slate-950/20 relative overflow-hidden border border-slate-800">
        <div className="absolute top-0 left-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold border border-blue-500/30">
              <Fingerprint className="w-4 h-4 text-blue-400" />
              <span>نظام الحضور والانصراف البيومتري الذكي</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">تسجيل الحضور والانصراف بالبصمة</h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
              تسجيل أوقات الحضور والانصراف ببصمة الإصبع وبصمة الوجه المباشرة، مع احتساب التأخير والإضافي آلياً وإضافته للراتب، وقفل الحساب بعد انتهاء الدوام.
            </p>
          </div>

          {/* Live Digital Clock Widget */}
          <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl p-4 sm:p-5 text-center min-w-[200px] shadow-lg">
            <LiveClock />
            <div className="text-[11px] text-slate-400 mt-1">توقيت جمهورية مصر العربية الرسمي</div>
          </div>
        </div>
      </div>

      {/* Official Shift Schedule Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
            <span className="text-slate-500 dark:text-slate-400">موعد الحضور الرسمي:</span>
            <span className="font-bold text-slate-900 dark:text-white">{formatTime12hAr(settings.work_start_time || '09:00')}</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-amber-500"></div>
            <span className="text-slate-500 dark:text-slate-400">فترة السماح بدون خصم:</span>
            <span className="font-bold text-slate-900 dark:text-white">{settings.late_grace_minutes || '15'} دقيقة</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-indigo-500"></div>
            <span className="text-slate-500 dark:text-slate-400">موعد الانصراف الرسمي:</span>
            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span>{formatTime12hAr(settings.work_end_time || '17:00')}</span>
              {isOvernightShift(settings.work_start_time, settings.work_end_time) && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  اليوم التالي (وردية ليلية)
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <span>مدة الدوام:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200">{formatShiftDurationAr(settings.work_start_time, settings.work_end_time)}</span>
          </div>
        </div>

        {isAdmin && (
          <button
            onClick={() => setSettingsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>تعديل مواعيد العمل</span>
          </button>
        )}
      </div>

      {/* Feedback Alert Banner */}
      {actionFeedback && (
        <div className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between ${
          actionFeedback.type === 'success' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300' 
            : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
        }`}>
          <div className="flex items-center gap-2">
            {actionFeedback.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <span>{actionFeedback.message}</span>
          </div>
          <button onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2">
        <button
          onClick={() => setActiveTab('today')}
          className={`pb-3 px-4 font-bold text-sm relative transition-colors ${
            activeTab === 'today' 
              ? 'text-blue-600 dark:text-blue-400' 
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
          }`}
        >
          <span>تسجيل دوام اليوم</span>
          {activeTab === 'today' && (
            <div className="absolute bottom-0 right-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t-full"></div>
          )}
        </button>

        <button
          onClick={() => setActiveTab('my_history')}
          className={`pb-3 px-4 font-bold text-sm relative transition-colors ${
            activeTab === 'my_history' 
              ? 'text-blue-600 dark:text-blue-400' 
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
          }`}
        >
          <span>سجل حضوري وانصرافي</span>
          {activeTab === 'my_history' && (
            <div className="absolute bottom-0 right-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t-full"></div>
          )}
        </button>

        {isAdmin && (
          <button
            onClick={() => setActiveTab('admin_overview')}
            className={`pb-3 px-4 font-bold text-sm relative transition-colors ${
              activeTab === 'admin_overview' 
                ? 'text-blue-600 dark:text-blue-400' 
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
            }`}
          >
            <span>متابعة حضور وانصراف الموظفين</span>
            {activeTab === 'admin_overview' && (
              <div className="absolute bottom-0 right-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t-full"></div>
            )}
          </button>
        )}
      </div>

      {/* Tab 1: Today Attendance Card & Actions */}
      {activeTab === 'today' && (
        <div className="space-y-6">
          
          {/* Main Today Status Card */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            
            {/* Status Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">حالة دوامك لليوم</span>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1">
                  {!isClockedIn ? 'لم يتم تسجيل الحضور بعد' :
                   !isClockedOut ? 'في فترة العمل الجارية' :
                   'تم إنهاء وانصراف دوام اليوم'}
                </h2>
              </div>

              <div>
                {!isClockedIn ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs border border-slate-200 dark:border-slate-700">
                    <Clock className="w-4 h-4 text-amber-500" />
                    <span>بانتظار تسجيل الحضور</span>
                  </span>
                ) : !isClockedOut ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 font-bold text-xs border border-emerald-200 dark:border-emerald-800 animate-pulse">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    <span>حاضر ومباشر للعمل</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 font-bold text-xs border border-blue-200 dark:border-blue-800">
                    <Lock className="w-4 h-4" />
                    <span>تم الانصراف والحساب مقفل</span>
                  </span>
                )}
              </div>
            </div>

            {/* Attendance Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-6">
              
              {/* Clock In Info Card */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-bold text-sm">
                    <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-600 flex items-center justify-center">
                      <Play className="w-4 h-4 fill-current" />
                    </div>
                    <span>وقت الحضور</span>
                  </div>
                  {record?.clock_in_method && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200 font-bold">
                      {record.clock_in_method === 'fingerprint' ? 'بصمة إصبع' : record.clock_in_method === 'face' ? 'بصمة وجه' : 'يدوي'}
                    </span>
                  )}
                </div>

                <div className="text-2xl font-black text-slate-900 dark:text-white dir-ltr text-right">
                  {record?.clock_in ? record.clock_in.split(' ')[1] : '— : —'}
                </div>

                {record?.clock_in && (
                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-xs">
                    {record.late_minutes > 0 ? (
                      <div className="text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1">
                        <TrendingDown className="w-4 h-4" />
                        <span>تأخير: {record.late_minutes} دقيقة (تم خصم {record.late_deduction_amount} ج.م)</span>
                      </div>
                    ) : (
                      <div className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>في الموعد المحدد دون أي تأخير ✓</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Clock Out Info Card */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-bold text-sm">
                    <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-600 flex items-center justify-center">
                      <Square className="w-4 h-4 fill-current" />
                    </div>
                    <span>وقت الانصراف</span>
                  </div>
                  {record?.clock_out_method && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200 font-bold">
                      {record.clock_out_method === 'fingerprint' ? 'بصمة إصبع' : record.clock_out_method === 'face' ? 'بصمة وجه' : 'يدوي'}
                    </span>
                  )}
                </div>

                <div className="text-2xl font-black text-slate-900 dark:text-white dir-ltr text-right">
                  {record?.clock_out ? record.clock_out.split(' ')[1] : '— : —'}
                </div>

                {record?.clock_out && (
                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-xs">
                    {record.overtime_minutes > 0 ? (
                      <div className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                        <TrendingUp className="w-4 h-4" />
                        <span>عمل إضافي: {record.overtime_minutes} دقيقة (مكافأة {record.overtime_bonus_amount} ج.م تُضاف للراتب)</span>
                      </div>
                    ) : (
                      <div className="text-slate-500 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>انصراف نظامي في نهاية الدوام</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

            </div>

            {/* Action Buttons Section */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">

              {actionFeedback && (
                <div className={`p-3.5 mb-4 rounded-2xl flex items-center gap-3 text-xs font-bold border transition-all ${
                  actionFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                }`}>
                  {actionFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <div className="flex-1">{actionFeedback.message}</div>
                  <button onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              
              {!isClockedIn ? (
                <div className="space-y-3">
                  <div className="text-xs font-bold text-slate-500 mb-2">تسجيل الحضور:</div>
                  <button
                    onClick={() => handleStartAttendanceFlow('clock-in')}
                    disabled={loading}
                    className="w-full group relative p-5 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white shadow-lg shadow-blue-600/30 hover:shadow-xl hover:shadow-blue-600/40 transition-all hover:scale-[1.01] active:scale-[0.99] text-right flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                        <Fingerprint className="w-8 h-8 group-hover:scale-110 transition-transform" />
                      </div>
                      <div>
                        <div className="font-black text-base flex items-center gap-2">
                          <span>تسجيل الحضور (بصمة إصبع + صورة لايف)</span>
                          <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full font-bold">تأكيد ثنائي</span>
                        </div>
                        <div className="text-xs text-blue-100 mt-0.5">مسح بصمة الإصبع ثم التقاط سيلفي مباشر وفوري بالكاميرا</div>
                      </div>
                    </div>
                    <Camera className="w-6 h-6 text-white/80" />
                  </button>
                </div>
              ) : !isClockedOut ? (
                <div className="space-y-3">
                  <div className="text-xs font-bold text-slate-500 mb-2">تسجيل الانصراف وإنهاء دوام اليوم:</div>
                  <button
                    onClick={() => handleStartAttendanceFlow('clock-out')}
                    disabled={loading}
                    className="w-full group relative p-5 rounded-2xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 text-white shadow-lg shadow-amber-600/30 hover:shadow-xl hover:shadow-amber-600/40 transition-all hover:scale-[1.01] active:scale-[0.99] text-right flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                        <LogOut className="w-8 h-8 group-hover:scale-110 transition-transform" />
                      </div>
                      <div>
                        <div className="font-black text-base flex items-center gap-2">
                          <span>تسجيل الانصراف (بصمة إصبع + صورة لايف)</span>
                          <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full font-bold">إنهاء الدوام</span>
                        </div>
                        <div className="text-xs text-amber-100 mt-0.5">مسح البصمة والتقاط سيلفي مباشر لإنهاء الدوام وقفل الحساب</div>
                      </div>
                    </div>
                    <Camera className="w-6 h-6 text-white/80" />
                  </button>
                </div>
              ) : (
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 text-center border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  <span>تم تسجيل الحضور والانصراف لهذا اليوم بنجاح. حسابك مقفل تلقائياً لمنع أي حركات غير مصرح بها خارج أوقات العمل حتى دوام الغد.</span>
                </div>
              )}

            </div>

          </div>

          {/* My Biometrics Management Section on this Device */}
          <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/20 rounded-3xl p-6 sm:p-7 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-black shadow-xs shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    إدارة البصمات البيومترية على هذا الهاتف / الجهاز
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    يمكنك ربط مستشعر بصمة هذا الهاتف وتحديث بصمة وجهك لتسجيل الحضور والانصراف السريع من جهازك
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Card 1: Phone Fingerprint */}
              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <Fingerprint className="w-5 h-5" />
                    </div>
                    <span className="font-bold text-sm text-slate-800 dark:text-slate-200">بصمة إصبع هذا الهاتف</span>
                  </div>
                  {(user?.fingerprint_credential || todayData?.user_biometrics?.fingerprint_credential) ? (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>مفعلة للحساب ✓</span>
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-500">
                      غير مفعلة
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  إذا قام المدير بإنشاء حسابك من هاتفه، يمكنك الآن بضغطة واحدة مسح وربط بصمة إصبع هاتفك الخاص ليتم التعرف عليك تلقائياً.
                </p>

                <button
                  type="button"
                  disabled={deviceEnrolling}
                  onClick={handleEnrollThisDeviceFingerprint}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{deviceEnrolling ? 'جاري مسح وحفظ البصمة...' : 'مسح وربط بصمة إصبع هذا الهاتف الآن'}</span>
                </button>
              </div>

              {/* Card 2: Live Selfie Security */}
              <div className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                      <Camera className="w-5 h-5" />
                    </div>
                    <span className="font-bold text-sm text-slate-800 dark:text-slate-200">التأكيد بالصورة الحية المباشرة</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>تأكيد حي إلزامي ✓</span>
                  </span>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  في كل عملية تسجيل حضور أو انصراف، تفتح الكاميرا الأمامية تلقائياً لالتقاط صورة سيلفي حية فورية ومباشرة عقب فحص بصمة الإصبع لمنع التلاعب وتوثيق التواجد الفعلي (ممنوع استيراد صور من ذاكرة الجهاز).
                </p>

                <div className="p-3 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl border border-indigo-100 dark:border-indigo-900/40 text-xs text-indigo-900 dark:text-indigo-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>نظام أمني ثنائي موثق بالبصمة والصورة اللحظية</span>
                </div>
              </div>

            </div>
          </div>

        </div>
      )}

      {/* Tab 2: My Attendance History */}
      {activeTab === 'my_history' && (
        <div className="space-y-4">
          
          {/* History Totals Strip */}
          {historyTotals && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">إجمالي أيام الحضور</span>
                <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{historyTotals.count} يوم</div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">دقائق التأخير</span>
                <div className="text-xl font-black text-rose-600 mt-0.5">{historyTotals.total_late_minutes} دقيقة</div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">خصومات التأخير المحسومة</span>
                <div className="text-xl font-black text-rose-600 mt-0.5">{historyTotals.total_late_deductions} ج.م</div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">مكافآت الإضافي المكتسبة</span>
                <div className="text-xl font-black text-emerald-600 mt-0.5">{historyTotals.total_overtime_bonuses} ج.م</div>
              </div>
            </div>
          )}

          {historyLoading ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-500 mb-2" />
              <div className="text-sm font-bold text-slate-600">جاري تحميل سجل حضورك...</div>
            </div>
          ) : historyRecords.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <Calendar className="w-12 h-12 text-slate-300 mx-auto mb-2" />
              <div className="text-base font-bold text-slate-700">لا توجد سجلات حضور سابقة</div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">التاريخ</th>
                      <th className="py-3.5 px-4">الحضور</th>
                      <th className="py-3.5 px-4">الانصراف</th>
                      <th className="py-3.5 px-4">التأخير (دقيقة / خصم)</th>
                      <th className="py-3.5 px-4">الإضافي (دقيقة / مكافأة)</th>
                      <th className="py-3.5 px-4">طريقة البصمة</th>
                      <th className="py-3.5 px-4 text-center">الصورة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {historyRecords.map(rec => (
                      <tr key={rec.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                          {rec.attendance_date}
                        </td>
                        <td className="py-3.5 px-4 dir-ltr text-right font-semibold">
                          {rec.clock_in ? rec.clock_in.split(' ')[1] : '—'}
                        </td>
                        <td className="py-3.5 px-4 dir-ltr text-right font-semibold">
                          {rec.clock_out ? rec.clock_out.split(' ')[1] : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.late_minutes > 0 ? (
                            <span className="text-rose-600 font-bold">
                              {rec.late_minutes} د ({rec.late_deduction_amount} ج.م)
                            </span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">في الموعد</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.overtime_minutes > 0 ? (
                            <span className="text-emerald-600 font-bold">
                              {rec.overtime_minutes} د (+{rec.overtime_bonus_amount} ج.م)
                            </span>
                          ) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-[11px] text-slate-400">
                          {rec.clock_in_method === 'fingerprint' ? 'بصمة إصبع' : rec.clock_in_method === 'face' ? 'بصمة وجه' : 'يدوي'}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {rec.clock_in_photo ? (
                            <button
                              onClick={() => {
                                setSelectedPreviewPhoto(rec.clock_in_photo);
                                setPreviewPhotoModal(true);
                              }}
                              className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 inline-block hover:scale-110 transition-transform"
                            >
                              <img src={rec.clock_in_photo} alt="بصمة وجه" className="w-full h-full object-cover" />
                            </button>
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </div>
      )}

      {/* Tab 3: Admin Overview */}
      {isAdmin && activeTab === 'admin_overview' && (
        <div className="space-y-4">
          
          {/* Admin Date Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">عرض تاريخ:</span>
              <input
                type="date"
                value={adminDate}
                onChange={(e) => setAdminDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
              />
              <button
                onClick={() => setAdminDate(new Date().toISOString().split('T')[0])}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                اليوم
              </button>
            </div>

            <button
              onClick={loadAdminOverview}
              className="inline-flex items-center gap-1.5 text-xs text-blue-600 font-bold hover:underline"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث البيانات</span>
            </button>
          </div>

          {/* Admin Stats Strip */}
          {adminStats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">إجمالي الحضور اليوم</span>
                <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{adminStats.total_records}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">في فترة العمل</span>
                <div className="text-xl font-black text-blue-600 mt-0.5">{adminStats.present_count}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">حالات التأخير</span>
                <div className="text-xl font-black text-rose-600 mt-0.5">{adminStats.late_count} ({adminStats.total_late_deductions} ج.م)</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">المنصرفين (المغلق حسابهم)</span>
                <div className="text-xl font-black text-slate-700 dark:text-slate-200 mt-0.5">{adminStats.departed_count}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">مكافآت الإضافي</span>
                <div className="text-xl font-black text-emerald-600 mt-0.5">{adminStats.total_overtime_bonuses} ج.م</div>
              </div>
            </div>
          )}

          {adminLoading ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-500 mb-2" />
              <div className="text-sm font-bold text-slate-600">جاري تحميل سجلات الموظفين...</div>
            </div>
          ) : adminRecords.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
              <CheckCircle2 className="w-12 h-12 text-slate-300 mx-auto mb-2" />
              <div className="text-base font-bold text-slate-700">لا توجد سجلات حضور مسجلة في هذا التاريخ</div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">الموظف</th>
                      <th className="py-3.5 px-4">وقت الحضور</th>
                      <th className="py-3.5 px-4">وقت الانصراف</th>
                      <th className="py-3.5 px-4">التأخير المخصوم</th>
                      <th className="py-3.5 px-4">الإضافي المضاف</th>
                      <th className="py-3.5 px-4">حالة الحساب</th>
                      <th className="py-3.5 px-4 text-center">الصورة</th>
                      <th className="py-3.5 px-4 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {adminRecords.map(rec => (
                      <tr key={rec.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{rec.employee_name || rec.user_name}</div>
                          <div className="text-[11px] text-slate-400">{rec.employee_job_title || rec.user_role}</div>
                        </td>
                        <td className="py-3.5 px-4 dir-ltr text-right font-semibold">
                          {rec.clock_in ? rec.clock_in.split(' ')[1] : '—'}
                        </td>
                        <td className="py-3.5 px-4 dir-ltr text-right font-semibold">
                          {rec.clock_out ? rec.clock_out.split(' ')[1] : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.late_minutes > 0 ? (
                            <span className="text-rose-600 font-bold">
                              {rec.late_minutes} د (-{rec.late_deduction_amount} ج.م)
                            </span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">في الموعد</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.overtime_minutes > 0 ? (
                            <span className="text-emerald-600 font-bold">
                              {rec.overtime_minutes} د (+{rec.overtime_bonus_amount} ج.م)
                            </span>
                          ) : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.clock_out ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                              <Lock className="w-3 h-3" />
                              <span>انصرف (مقفل)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[11px] font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <span>نشط بالعمل</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {rec.clock_in_photo ? (
                            <button
                              onClick={() => {
                                setSelectedPreviewPhoto(rec.clock_in_photo);
                                setPreviewPhotoModal(true);
                              }}
                              className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 inline-block hover:scale-110 transition-transform"
                            >
                              <img src={rec.clock_in_photo} alt="بصمة وجه" className="w-full h-full object-cover" />
                            </button>
                          ) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteAttendanceRecord(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition-colors cursor-pointer"
                            title="إلغاء الحضور ومسح خصم التأخير المرتبط به"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>إلغاء الحضور</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </div>
      )}

      {/* Camera Live Selfie Modal for 2-Step Attendance Confirmation */}
      <Modal 
        isOpen={cameraModalOpen} 
        onClose={handleCloseCameraModal} 
        title={cameraAction === 'clock-in' ? 'التقاط سيلفي لايف مباشر (تأكيد الحضور)' : 'التقاط سيلفي لايف مباشر (تأكيد الانصراف)'}
      >
        <div className="space-y-4">
          
          {cameraError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Camera Video View with Face Guide Frame */}
          <div className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden shadow-inner flex items-center justify-center border-2 border-indigo-500">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover transform -scale-x-100"
            />
            
            {/* Oval Face Guide Frame */}
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-40 h-52 rounded-[50%] border-2 border-dashed border-indigo-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]"></div>
            </div>

            {/* Live Indicator */}
            <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-red-600/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs">
              <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
              <span>بث حي مباشر</span>
            </div>
          </div>

          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 text-right leading-tight flex items-start gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              الصورة حية ومباشرة من الكاميرا لتوثيق الحضور ومنع التحايل. لا يمكن استخدام أو استيراد صور من الذاكرة.
            </span>
          </div>

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={handleCloseCameraModal}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleCaptureAndSubmit}
              disabled={capturing}
              className={`px-6 py-2.5 rounded-xl text-white font-black text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer ${
                cameraAction === 'clock-in'
                  ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30'
                  : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30'
              }`}
            >
              {capturing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 stroke-[2.5]" />}
              <span>
                {capturing 
                  ? 'جاري التقاط الصورة وتأكيد التسجيل...' 
                  : cameraAction === 'clock-in' 
                  ? 'التقاط الصورة وتأكيد الحضور' 
                  : 'التقاط الصورة وتأكيد الانصراف'}
              </span>
            </button>
          </div>

        </div>
      </Modal>

      {/* Photo Preview Modal */}
      <Modal isOpen={previewPhotoModal} onClose={() => setPreviewPhotoModal(false)} title="صورة البصمة المسجلة">
        <div className="text-center p-2">
          {selectedPreviewPhoto && (
            <img src={selectedPreviewPhoto} alt="بصمة الحضور" className="max-w-full max-h-96 rounded-2xl mx-auto shadow-md" />
          )}
        </div>
      </Modal>

      {/* Admin Shift Settings Modal */}
      <Modal isOpen={settingsModalOpen} onClose={() => setSettingsModalOpen(false)} title="إعدادات مواعيد العمل والدوام">
        <form onSubmit={handleSaveSettings} className="space-y-4">
          
          {/* Quick Shift Presets */}
          <div>
            <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">اختصارات سريعة (أو حدد أي وقت بحرية بالأسفل):</span>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSettingsForm({ ...settingsForm, work_start_time: '09:00', work_end_time: '17:00' })}
                className="py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-blue-50 dark:bg-slate-800 dark:hover:bg-blue-950/40 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                ☀️ صباحي (9 ص - 5 م)
              </button>
              <button
                type="button"
                onClick={() => setSettingsForm({ ...settingsForm, work_start_time: '14:00', work_end_time: '22:00' })}
                className="py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                🌤️ مسائي (2 م - 10 م)
              </button>
              <button
                type="button"
                onClick={() => setSettingsForm({ ...settingsForm, work_start_time: '21:00', work_end_time: '05:00' })}
                className="py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/40 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                🌙 ليلي (9 م - 5 ص)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">موعد الحضور الرسمي</label>
              <input
                type="time"
                value={settingsForm.work_start_time}
                onChange={(e) => setSettingsForm({ ...settingsForm, work_start_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">موعد الانصراف الرسمي</label>
              <input
                type="time"
                value={settingsForm.work_end_time}
                onChange={(e) => setSettingsForm({ ...settingsForm, work_end_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          {/* Live Shift Preview */}
          {settingsForm.work_start_time === settingsForm.work_end_time ? (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300">
              ⚠️ لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف.
            </div>
          ) : (
            <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              isOvernightShift(settingsForm.work_start_time, settingsForm.work_end_time)
                ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
            }`}>
              <div className="font-bold">
                من <span>{formatTime12hAr(settingsForm.work_start_time)}</span> إلى <span>{formatTime12hAr(settingsForm.work_end_time)}</span>
                {isOvernightShift(settingsForm.work_start_time, settingsForm.work_end_time) ? ' (اليوم التالي)' : ''}
              </div>
              <div className="text-[11px] font-black">
                مدة الدوام: {formatShiftDurationAr(settingsForm.work_start_time, settingsForm.work_end_time)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">فترة السماح (دقائق)</label>
              <input
                type="number"
                min="0"
                value={settingsForm.late_grace_minutes}
                onChange={(e) => setSettingsForm({ ...settingsForm, late_grace_minutes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">مضاعف ساعة الإضافي</label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={settingsForm.overtime_hourly_multiplier}
                onChange={(e) => setSettingsForm({ ...settingsForm, overtime_hourly_multiplier: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">قفل الحساب بعد تسجيل الانصراف حتى الدوام التالي</span>
            <input
              type="checkbox"
              checked={settingsForm.clock_out_lockout_enabled}
              onChange={(e) => setSettingsForm({ ...settingsForm, clock_out_lockout_enabled: e.target.checked })}
              className="w-4 h-4 text-blue-600 rounded"
            />
          </div>

          <label className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">تطبيق هذه المواعيد على جميع الموظفين والحسابات الحالية</div>
              <div className="text-[10px] text-emerald-700 dark:text-emerald-400">الغِ التحديد لو حابب تحتفظ بالمواعيد المخصصة لبعض الموظفين في شاشة المستخدمين</div>
            </div>
            <input
              type="checkbox"
              checked={settingsForm.apply_to_all_users}
              onChange={(e) => setSettingsForm({ ...settingsForm, apply_to_all_users: e.target.checked })}
              className="w-4 h-4 text-emerald-600 rounded shrink-0"
            />
          </label>

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md shadow-blue-600/30 flex items-center gap-2"
            >
              {savingSettings ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>حفظ الإعدادات</span>
            </button>
          </div>

        </form>
      </Modal>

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
