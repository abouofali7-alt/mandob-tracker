import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Navbar from './components/Navbar';
import LoginPage from './pages/LoginPage';
import RepBackgroundTracker from './components/RepBackgroundTracker';
import ErrorBoundary from './components/ErrorBoundary';

// Admin Pages
import AdminDashboard from './pages/admin/AdminDashboard';
import ActiveTripsPage from './pages/admin/ActiveTripsPage';
import LiveTrackingPage from './pages/admin/LiveTrackingPage';
import TripDispatchPage from './pages/admin/TripDispatchPage';
import SettlementPage from './pages/admin/SettlementPage';
import ProductsPage from './pages/admin/ProductsPage';
import CustomersPage from './pages/admin/CustomersPage';
import RepsPage from './pages/admin/RepsPage';

// Rep Pages
import RepHome from './pages/rep/RepHome';
import RepInvoicing from './pages/rep/RepInvoicing';
import RepHistory from './pages/rep/RepHistory';

function MainApp() {
  const { user, loading } = useAuth();
  const [adminTab, setAdminTab] = useState('dashboard');
  const [repTab, setRepTab] = useState('rep-home');
  const [targetCustomerForInvoice, setTargetCustomerForInvoice] = useState(null);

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
    return <LoginPage />;
  }

  const isAdmin = user.role === 'admin';
  const activeTab = isAdmin ? adminTab : repTab;
  const setActiveTab = isAdmin ? setAdminTab : setRepTab;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6">
        {isAdmin ? (
          <>
            {adminTab === 'dashboard' && <AdminDashboard setActiveTab={setAdminTab} />}
            {(adminTab === 'active-trips' || adminTab === 'tracking') && (
              <ErrorBoundary>
                <ActiveTripsPage setActiveTab={setAdminTab} />
              </ErrorBoundary>
            )}
            {adminTab === 'dispatch' && <TripDispatchPage setActiveTab={setAdminTab} />}
            {adminTab === 'settlement' && <SettlementPage />}
            {adminTab === 'products' && <ProductsPage />}
            {adminTab === 'customers' && <CustomersPage />}
            {adminTab === 'reps' && <RepsPage />}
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
            {repTab === 'rep-history' && <RepHistory setActiveTab={setRepTab} />}
          </>
        )}
      </main>

      {/* Global Continuous Background GPS Tracker for Representatives */}
      {!isAdmin && <RepBackgroundTracker />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
