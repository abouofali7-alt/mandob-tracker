import React, { useState, useEffect, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import LoginPage from './pages/LoginPage';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineQueueBanner from './components/OfflineQueueBanner';
import InstallAppBanner from './components/InstallAppBanner';
import DevicePublicHistoryCard from './components/DevicePublicHistoryCard';
import AdminDiscountModal from './components/AdminDiscountModal';
import AdminActionApprovalModal from './components/AdminActionApprovalModal';
import AttendanceGateModal from './components/AttendanceGateModal';
import MorningAttendanceModal from './components/MorningAttendanceModal';
import ShiftEndPromptModal from './components/ShiftEndPromptModal';
import AdminOvertimeApprovalModal from './components/AdminOvertimeApprovalModal';
import { api, socket } from './services/api';
import { LogOut } from 'lucide-react';

// Auto-reload once when a lazy chunk hash is stale after a new server deploy
function lazyWithRetry(importFn) {
  return lazy(() =>
    importFn().catch((err) => {
      const msg = String(err?.message || err || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('Loading chunk') ||
        msg.includes('ChunkLoadError');

      if (isChunkError && typeof window !== 'undefined') {
        const lastReload = Number(sessionStorage.getItem('chunk_reload_at') || 0);
        if (Date.now() - lastReload > 10000) {
          sessionStorage.setItem('chunk_reload_at', String(Date.now()));
          window.location.reload();
          return new Promise(() => {});
        }
      }
      throw err;
    })
  );
}

// Attendance & Leaves Pages (Lazy Loaded)
const AttendancePage = lazyWithRetry(() => import('./pages/AttendancePage'));
const LeaveRequestsPage = lazyWithRetry(() => import('./pages/LeaveRequestsPage'));
const AdvanceRequestsPage = lazyWithRetry(() => import('./pages/AdvanceRequestsPage'));
const MyAccountPage = lazyWithRetry(() => import('./pages/MyAccountPage'));

// Admin Pages (Lazy Loaded for Instant Performance)
const AdminDashboard = lazyWithRetry(() => import('./pages/admin/AdminDashboard'));
const SalesPage = lazyWithRetry(() => import('./pages/admin/SalesPage'));
const ReturnsPage = lazyWithRetry(() => import('./pages/admin/ReturnsPage'));
const AllInvoicesPage = lazyWithRetry(() => import('./pages/admin/AllInvoicesPage'));
const WorkPlanPage = lazyWithRetry(() => import('./pages/admin/WorkPlanPage'));
const ActiveTripsPage = lazyWithRetry(() => import('./pages/admin/ActiveTripsPage'));
const TrackingHubPage = lazyWithRetry(() => import('./pages/admin/TrackingHubPage'));
const TripDispatchPage = lazyWithRetry(() => import('./pages/admin/TripDispatchPage'));
const SettlementPage = lazyWithRetry(() => import('./pages/admin/SettlementPage'));
const ProductsPage = lazyWithRetry(() => import('./pages/admin/ProductsPage'));
const CustomersPage = lazyWithRetry(() => import('./pages/admin/CustomersPage'));
const RepsPage = lazyWithRetry(() => import('./pages/admin/RepsPage'));
const SettingsPage = lazyWithRetry(() => import('./pages/admin/SettingsPage'));
const PurchasesPage = lazyWithRetry(() => import('./pages/admin/PurchasesPage'));
const PurchaseReturnsPage = lazyWithRetry(() => import('./pages/admin/PurchaseReturnsPage'));
const SuppliersPage = lazyWithRetry(() => import('./pages/admin/SuppliersPage'));
const ReportsPage = lazyWithRetry(() => import('./pages/admin/ReportsPage'));
const SideWarehousePage = lazyWithRetry(() => import('./pages/admin/SideWarehousePage'));
const InventoryAuditPage = lazyWithRetry(() => import('./pages/admin/InventoryAuditPage'));
const UsersPermissionsPage = lazyWithRetry(() => import('./pages/admin/UsersPermissionsPage'));
const PartnersAccountsPage = lazyWithRetry(() => import('./pages/admin/PartnersAccountsPage'));
const ExpensesPage = lazyWithRetry(() => import('./pages/admin/ExpensesPage'));
const EmployeesPage = lazyWithRetry(() => import('./pages/admin/EmployeesPage'));
const BarcodePrintPage = lazyWithRetry(() => import('./pages/admin/BarcodePrintPage'));
const CustomerOffersPage = lazyWithRetry(() => import('./pages/admin/CustomerOffersPage'));
const PromotionsPage = lazyWithRetry(() => import('./pages/admin/PromotionsPage'));
const ActionAuditPage = lazyWithRetry(() => import('./pages/admin/ActionAuditPage'));

// Rep Pages (Lazy Loaded)
const RepHome = lazyWithRetry(() => import('./pages/rep/RepHome'));
const RepInvoicing = lazyWithRetry(() => import('./pages/rep/RepInvoicing'));
const RepExpensesPage = lazyWithRetry(() => import('./pages/rep/RepExpensesPage'));
const RepHistory = lazyWithRetry(() => import('./pages/rep/RepHistory'));
const RepScannerPage = lazyWithRetry(() => import('./pages/rep/RepScannerPage'));

function MainApp() {
  const { user, loading, isLocked, lockReason, activeLeave, logout, setLockStatus } = useAuth();
  
  // Check for public QR scan URL query (?scan=SN-123 or ?device_serial=SN-123)
  const [scannedSerial, setScannedSerial] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('scan') || params.get('device_serial') || params.get('serial') || null;
    }
    return null;
  });
  const [adminTab, setAdminTab] = useState('dashboard');
  const [repTab, setRepTab] = useState('rep-home');
  const [targetCustomerForInvoice, setTargetCustomerForInvoice] = useState(null);
  const [pendingWorkOrderFromInvoice, setPendingWorkOrderFromInvoice] = useState(null);

  // Today Attendance & Overtime State
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [showEarlyClockOut, setShowEarlyClockOut] = useState(false);

  const userPerms = Array.isArray(user?.permissions) ? user.permissions : [];
  const isRep = user?.role === 'rep' && userPerms.length === 0;
  const isAdmin = user?.role === 'admin';
  const hasAdminPanel = !isRep;

  const refreshTodayAttendance = async () => {
    if (!user) return;
    try {
      const res = await api.getTodayAttendance();
      if (res.success) {
        setTodayAttendance(res);
        if (res.is_locked && !isAdmin && setLockStatus) {
          setLockStatus({ locked: true, reason: res.lock_reason, leave: res.active_leave });
        }
      }
    } catch (err) {
      console.error('Error fetching today attendance:', err);
    }
  };

  useEffect(() => {
    if (user) {
      refreshTodayAttendance();
      const interval = setInterval(refreshTodayAttendance, 60000);
      return () => clearInterval(interval);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (!socket || !user) return;
    const handleUpdate = () => {
      refreshTodayAttendance();
    };
    socket.on('attendance_updated', handleUpdate);
    socket.on('overtime_request_responded', handleUpdate);
    socket.on('overtime_request_submitted', handleUpdate);
    return () => {
      socket.off('attendance_updated', handleUpdate);
      socket.off('overtime_request_responded', handleUpdate);
      socket.off('overtime_request_submitted', handleUpdate);
    };
  }, [user]);

  // Protect Dashboard: only Admin can access dashboard; non-admins are smoothly routed to their authorized tab
  // (Always called at the top level BEFORE any early return!)
  useEffect(() => {
    if (user && !isAdmin && hasAdminPanel && adminTab === 'dashboard') {
      const allowed = userPerms.find(p => p !== 'dashboard') || 'sales';
      setAdminTab(allowed);
    }
  }, [user, isAdmin, hasAdminPanel, adminTab, userPerms]);

  // Safe early returns after all hooks have been declared:
  if (scannedSerial) {
    return (
      <DevicePublicHistoryCard 
        serial={scannedSerial} 
        onBack={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setScannedSerial(null);
        }} 
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center text-white">
        <div className="animate-spin w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full mb-4"></div>
        <div className="font-bold text-lg tracking-tight">نظام متابعة المناديب والعهدة</div>
        <div className="text-xs text-slate-400 mt-1">جاري تحميل الجلسة...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginPage />
        <InstallAppBanner />
      </>
    );
  }

  const activeTab = hasAdminPanel ? adminTab : repTab;
  const setActiveTab = hasAdminPanel ? setAdminTab : setRepTab;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col md:flex-row transition-colors duration-200" style={{ fontFamily: 'var(--app-font)' }}>
      <InstallAppBanner />
      {isAdmin && <AdminDiscountModal />}
      {isAdmin && (
        <AdminActionApprovalModal
          onApproveWorkOrder={(draft) => {
            setPendingWorkOrderFromInvoice(draft);
            setAdminTab('work-plan');
          }}
        />
      )}
      {isAdmin && <AdminOvertimeApprovalModal />}

      {/* 1. Account Lockout Gate (Clocked Out / On Leave) */}
      {isLocked && !isAdmin && (
        <AttendanceGateModal 
          lockReason={lockReason} 
          activeLeave={activeLeave} 
          onLogout={logout}
          onOpenAttendance={() => {
            if (hasAdminPanel) setAdminTab('attendance');
            else setRepTab('attendance');
          }}
        />
      )}

      {/* 2. Morning Biometric Attendance Gate (First login of the day) */}
      {!isLocked && !isAdmin && todayAttendance?.requires_morning_attendance && (
        <MorningAttendanceModal
          user={user}
          todayData={todayAttendance}
          onClockInSuccess={() => {
            refreshTodayAttendance();
          }}
          onLogout={logout}
        />
      )}

      {/* 3. Shift End Action & Early Departure Modal (Biometric Clock-Out or Request Overtime) */}
      {!isLocked && !isAdmin && (todayAttendance?.requires_shift_end_action || showEarlyClockOut) && (
        <ShiftEndPromptModal
          user={user}
          todayData={todayAttendance}
          onClockOutSuccess={(res) => {
            setShowEarlyClockOut(false);
            if (res.is_locked && setLockStatus) {
              setLockStatus({ locked: true, reason: res.lock_reason });
            }
            refreshTodayAttendance();
          }}
          onOvertimeApproved={() => {
            setShowEarlyClockOut(false);
            refreshTodayAttendance();
          }}
        />
      )}

      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <OfflineQueueBanner />

        {/* Active Overtime Floating Alert Banner */}
        {!isAdmin && todayAttendance?.active_overtime && (
          <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between text-xs font-bold shadow-md sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
              <span>⏰ مصرح لك بوقت إضافي معتمد ({todayAttendance.active_overtime.approved_hours} ساعة) حتى الساعة {todayAttendance.active_overtime.expires_at ? todayAttendance.active_overtime.expires_at.split(' ')[1] : ''}</span>
              <span className="text-indigo-200 text-[11px] hidden sm:inline">(يمكنك الانصراف بالبصمة في أي لحظة عند انتهائك من العمل)</span>
            </div>
            <button
              onClick={() => setShowEarlyClockOut(true)}
              className="px-3 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-black transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الانصراف بالبصمة الآن</span>
            </button>
          </div>
        )}

        <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 overflow-y-auto">
          <Suspense fallback={
            <div className="flex flex-col items-center justify-center p-12 text-slate-400 space-y-2">
              <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
              <span className="text-xs font-bold text-slate-500">جاري تحميل الصفحة...</span>
            </div>
          }>
            {hasAdminPanel ? (
              <>
                {adminTab === 'dashboard' && (
                  isAdmin ? (
                    <ErrorBoundary>
                      <AdminDashboard setActiveTab={setAdminTab} />
                    </ErrorBoundary>
                  ) : (
                    <div className="p-8 text-center text-slate-500 bg-white rounded-3xl border border-slate-200">
                      <div className="text-base font-bold text-slate-800 mb-1">الصفحة الرئيسية مخصصة للمدير العام فقط</div>
                      <div className="text-xs text-slate-400">جاري توجيهك إلى شاشتك المعتمدة...</div>
                    </div>
                  )
                )}
                {adminTab === 'attendance' && (
                  <ErrorBoundary>
                    <AttendancePage />
                  </ErrorBoundary>
                )}
                {adminTab === 'leave-requests' && (
                  <ErrorBoundary>
                    <LeaveRequestsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'advance-requests' && (
                  <ErrorBoundary>
                    <AdvanceRequestsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'my-payroll' && (
                  <ErrorBoundary>
                    <MyAccountPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'sales' && (
                  <ErrorBoundary>
                    <SalesPage
                      onConvertToWorkOrder={(draft) => {
                        setPendingWorkOrderFromInvoice(draft);
                        setAdminTab('work-plan');
                      }}
                    />
                  </ErrorBoundary>
                )}
                {adminTab === 'returns' && (
                  <ErrorBoundary>
                    <ReturnsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'all-invoices' && (
                  <ErrorBoundary>
                    <AllInvoicesPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'work-plan' && (
                  <ErrorBoundary>
                    <WorkPlanPage
                      setActiveTab={setAdminTab}
                      pendingWorkOrderDraft={pendingWorkOrderFromInvoice}
                      onConsumeWorkOrderDraft={() => setPendingWorkOrderFromInvoice(null)}
                    />
                  </ErrorBoundary>
                )}
                {adminTab === 'mapbox-tracking' && (
                  <ErrorBoundary>
                    <TrackingHubPage setActiveTab={setAdminTab} />
                  </ErrorBoundary>
                )}
                {adminTab === 'active-trips' && (
                  <ErrorBoundary>
                    <ActiveTripsPage setActiveTab={setAdminTab} />
                  </ErrorBoundary>
                )}
                {adminTab === 'dispatch' && <TripDispatchPage setActiveTab={setAdminTab} />}
                {adminTab === 'settlement' && <SettlementPage />}
                {adminTab === 'products' && <ProductsPage />}
                {adminTab === 'barcode-print' && (
                  <ErrorBoundary>
                    <BarcodePrintPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'customers' && <CustomersPage />}
                {adminTab === 'customer-offers' && (
                  <ErrorBoundary>
                    <CustomerOffersPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'promotions' && (
                  <ErrorBoundary>
                    <PromotionsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'purchases' && (
                  <ErrorBoundary>
                    <PurchasesPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'purchase-returns' && (
                  <ErrorBoundary>
                    <PurchaseReturnsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'side-warehouse' && (
                  <ErrorBoundary>
                    <SideWarehousePage />
                  </ErrorBoundary>
                )}
                {adminTab === 'inventory-audit' && (
                  <ErrorBoundary>
                    <InventoryAuditPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'partners-accounts' && (
                  <ErrorBoundary>
                    <PartnersAccountsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'expenses' && (
                  <ErrorBoundary>
                    <ExpensesPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'employees' && (
                  <ErrorBoundary>
                    <EmployeesPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'suppliers' && (
                  <ErrorBoundary>
                    <SuppliersPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'reports' && (
                  <ErrorBoundary>
                    <ReportsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'reps' && <RepsPage />}
                {adminTab === 'users-permissions' && (
                  <ErrorBoundary>
                    <UsersPermissionsPage />
                  </ErrorBoundary>
                )}
                {adminTab === 'action-audit' && (
                  <ErrorBoundary>
                    {isAdmin ? (
                      <ActionAuditPage />
                    ) : (
                      <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-slate-800 rounded-2xl shadow-sm text-center">
                        <h3 className="text-xl font-bold text-red-600 mb-2">عفواً، هذه الصفحة مخصصة للمدير العام فقط</h3>
                        <p className="text-gray-500">سجل وحركات الرقابة تتطلب صلاحيات الإدارة العليا.</p>
                      </div>
                    )}
                  </ErrorBoundary>
                )}
                {adminTab === 'settings' && <SettingsPage />}
              </>
            ) : (
              <>
                {repTab === 'rep-home' && (
                  <RepHome 
                    setActiveTab={setRepTab} 
                    onSelectCustomerForInvoice={setTargetCustomerForInvoice} 
                  />
                )}
                {repTab === 'rep-invoice' && (
                  <RepInvoicing 
                    setActiveTab={setRepTab} 
                    preSelectedCustomer={targetCustomerForInvoice} 
                  />
                )}
                {repTab === 'rep-expenses' && (
                  <ErrorBoundary>
                    <RepExpensesPage setActiveTab={setRepTab} />
                  </ErrorBoundary>
                )}
                {repTab === 'rep-scanner' && <RepScannerPage setActiveTab={setRepTab} />}
                {repTab === 'rep-history' && <RepHistory setActiveTab={setRepTab} />}
                {repTab === 'attendance' && (
                  <ErrorBoundary>
                    <AttendancePage />
                  </ErrorBoundary>
                )}
                {repTab === 'leave-requests' && (
                  <ErrorBoundary>
                    <LeaveRequestsPage />
                  </ErrorBoundary>
                )}
                {repTab === 'advance-requests' && (
                  <ErrorBoundary>
                    <AdvanceRequestsPage />
                  </ErrorBoundary>
                )}
                {repTab === 'my-payroll' && (
                  <ErrorBoundary>
                    <MyAccountPage />
                  </ErrorBoundary>
                )}
              </>
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
