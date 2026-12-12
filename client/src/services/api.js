import { io } from 'socket.io-client';
import { enqueueInvoice } from './offlineQueue';

const API_BASE = '';

export const socket = io(window.location.origin, {
  autoConnect: typeof window !== 'undefined' && Boolean(localStorage.getItem('token')),
  auth: (cb) => {
    const token = typeof window !== 'undefined' ? (localStorage.getItem('token') || '') : '';
    cb({ token });
  },
  reconnection: true,
  reconnectionAttempts: 20,
  reconnectionDelay: 1000,
});

export function reconnectAuthenticatedSocket() {
  if (!socket) return;
  try {
    if (socket.connected) socket.disconnect();
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (token) socket.connect();
  } catch {}
}

export function disconnectSocket() {
  if (!socket) return;
  try {
    socket.disconnect();
  } catch {}
}

// Money-moving POSTs get a stable key per (payload, 5-minute window) so a retry after a
// lost response replays the original result instead of creating a second invoice.
function stableHash(input) {
  let hash = 2166136261;
  const text = String(input);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function needsIdempotencyKey(endpoint, method) {
  if (method !== 'POST') return false;
  return endpoint === '/api/invoices' || endpoint === '/api/invoices/direct';
}

function buildIdempotencyKey(endpoint, body) {
  const bucket = Math.floor(Date.now() / (5 * 60 * 1000));
  return `auto-${stableHash(endpoint + '|' + (body || ''))}-${bucket}`;
}

let currentActionToken = null;

export function setActionToken(token) {
  currentActionToken = token;
}

export function getActionToken() {
  return currentActionToken;
}

// ============================================================================
// CLIENT-SIDE API CACHING, DEDUPLICATION & OFFLINE FALLBACK LAYER
// ============================================================================
const apiCache = new Map();
const inFlightRequests = new Map();
const DEFAULT_CACHE_TTL = 45 * 1000; // 45 seconds default TTL

export function getCacheKey(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const token = localStorage.getItem('token') || '';
  const tokenHash = token ? token.slice(-12) : 'guest';
  return `${method}:${endpoint}:${tokenHash}`;
}

export function clearApiCache() {
  apiCache.clear();
}

export function invalidateApiCache(pattern) {
  if (!pattern) {
    apiCache.clear();
    return;
  }
  for (const key of apiCache.keys()) {
    if (key.includes(pattern)) {
      apiCache.delete(key);
    }
  }
}

// Invalidate cache on live socket events
if (typeof window !== 'undefined' && socket) {
  socket.onAny(() => {
    invalidateApiCache('/api/reports');
    invalidateApiCache('/api/trips');
    invalidateApiCache('/api/invoices');
    invalidateApiCache('/api/discounts');
    invalidateApiCache('/api/action-requests');
  });
}

// Keep-alive ping for cloud deployments (prevents Render sleep while active)
if (typeof window !== 'undefined') {
  const pingServer = () => {
    if (document.visibilityState === 'visible') {
      fetch(`${API_BASE}/api/system-status`).catch(() => {});
    }
  };
  setInterval(pingServer, 4 * 60 * 1000);
  document.addEventListener('visibilitychange', pingServer);
}

export async function apiFetch(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const bypassCache = options.bypassCache || options.noCache;
  const ttl = options.cacheTtl !== undefined ? options.cacheTtl : DEFAULT_CACHE_TTL;
  const cacheKey = getCacheKey(endpoint, options);

  // 1. If GET and not bypassed, check fresh cache
  if (isGet && !bypassCache && ttl > 0) {
    const cached = apiCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < ttl)) {
      return cached.data;
    }

    // 2. In-flight request deduplication: return existing pending promise
    if (inFlightRequests.has(cacheKey)) {
      return inFlightRequests.get(cacheKey);
    }
  }

  // Execute network request
  const executeFetch = async () => {
    const token = localStorage.getItem('token');
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (!isGet && !headers['Idempotency-Key'] && needsIdempotencyKey(endpoint, method)) {
      headers['Idempotency-Key'] = buildIdempotencyKey(endpoint, options.body);
    }

    if (!isGet && (options.actionToken || currentActionToken)) {
      headers['x-action-token'] = options.actionToken || currentActionToken;
      if (!options.actionToken && currentActionToken) {
        currentActionToken = null;
      }
    }

    try {
      let response;
      try {
        response = await fetch(`${API_BASE}${endpoint}`, {
          ...options,
          headers
        });
      } catch (networkErr) {
        // Retry once automatically on GET requests after brief delay
        if (isGet) {
          await new Promise(r => setTimeout(r, 800));
          response = await fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers
          });
        } else {
          throw networkErr;
        }
      }

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        // Expired or revoked session: drop the dead token once instead of showing
        // "خطأ في الخادم (401)" on every widget while a stale cache keeps rendering.
        if (response.status === 401 && token && !endpoint.startsWith('/api/auth/login')) {
          try {
            localStorage.removeItem('token');
            window.dispatchEvent(new CustomEvent('auth-expired'));
          } catch {}
        }
        const err = new Error(data.message || `خطأ في الخادم (${response.status})`);
        err.status = response.status;
        err.data = data;
        throw err;
      }

      // If GET and successful, store in cache
      if (isGet && ttl > 0) {
        apiCache.set(cacheKey, {
          data,
          timestamp: Date.now()
        });
      }

      // If Mutation (POST/PUT/DELETE/PATCH), invalidate related cache entries!
      if (!isGet) {
        const match = endpoint.match(/^(\/api\/[^\/\?]+)/);
        const prefix = match ? match[1] : '';
        if (prefix) {
          invalidateApiCache(prefix);
        }
        invalidateApiCache('/api/auth');
        invalidateApiCache('/api/reports');
        invalidateApiCache('/api/partners');
        invalidateApiCache('/api/notifications');
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('notifications-updated'));
        }
      }

      return data;
    } catch (err) {
      const isNetworkError = err instanceof TypeError ||
        Boolean(err?.message && err.message.toLowerCase().includes('failed to fetch'));

      // Offline fallback: ONLY when the network itself failed. Serving cached data for an
      // HTTP error (401/403/500) silently hid revoked permissions and stale balances.
      if (isGet && isNetworkError) {
        const fallback = apiCache.get(cacheKey);
        if (fallback) {
          console.warn(`[API Cache Fallback] Network failed, serving cached data for ${endpoint}`);
          return fallback.data;
        }
      }
      // A sale created without a connection is kept on the device and sent automatically once
      // the network returns; the Idempotency-Key makes that retry safe.
      if (isNetworkError && needsIdempotencyKey(endpoint, method) && headers['Idempotency-Key']) {
        const queued = enqueueInvoice({
          endpoint,
          body: options.body,
          idempotencyKey: headers['Idempotency-Key']
        });
        if (queued) {
          throw new Error('تم حفظ الفاتورة على جهازك — سيتم إرسالها تلقائياً عند عودة الشبكة.');
        }
      }

      if (isNetworkError) {
        const friendlyMsg = (typeof navigator !== 'undefined' && !navigator.onLine)
          ? 'لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.'
          : 'تعذر الاتصال بالسيرفر حالياً. تأكد من استمرار عمل السيرفر أو تحديث رابط الموقع ثم أعد المحاولة.';
        throw new Error(friendlyMsg);
      }
      throw err;
    } finally {
      if (isGet) {
        inFlightRequests.delete(cacheKey);
      }
    }
  };

  if (isGet && !bypassCache && ttl > 0) {
    const pendingPromise = executeFetch();
    inFlightRequests.set(cacheKey, pendingPromise);
    return pendingPromise;
  }

  return executeFetch();
}

export const api = {
  // Auth
  login: (username, password) => apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  }),
  logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),
  getMe: () => apiFetch('/api/auth/me', { bypassCache: true }),
  forgotPassword: (username) => apiFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ username })
  }),
  getPasswordResetRequests: () => apiFetch('/api/users/password-reset-requests', { bypassCache: true }),
  getHolidays: () => apiFetch('/api/attendance/holidays', { bypassCache: true }),
  addHoliday: (holiday_date, name) => apiFetch('/api/attendance/holidays', {
    method: 'POST',
    body: JSON.stringify({ holiday_date, name })
  }),
  deleteHoliday: (id) => apiFetch(`/api/attendance/holidays/${id}`, { method: 'DELETE' }),
  exportDatabaseBackup: () => apiFetch('/api/system/backup'),
  resetDatabase: (password, confirmation) => apiFetch('/api/system/reset-database', {
    method: 'POST',
    body: JSON.stringify({ password, confirmation })
  }),
  getDayStatus: (date) => apiFetch(`/api/attendance/day-status?date=${encodeURIComponent(date || '')}`),
  getDayDecisions: () => apiFetch('/api/attendance/day-decisions', { bypassCache: true }),
  setDayDecision: (date, status, note) => apiFetch('/api/attendance/day-decisions', {
    method: 'POST',
    body: JSON.stringify({ date, status, note })
  }),
  suggestHolidays: (year) => apiFetch(`/api/attendance/holidays/suggest?year=${encodeURIComponent(year)}`),
  importHolidays: (year) => apiFetch('/api/attendance/holidays/import', {
    method: 'POST',
    body: JSON.stringify({ year })
  }),
  scanAbsences: (from_date, to_date) => apiFetch('/api/attendance/absences/scan', {
    method: 'POST',
    body: JSON.stringify({ from_date, to_date })
  }),
  resolvePasswordResetRequest: (id, data) => apiFetch(`/api/users/password-reset-requests/${id}/resolve`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  getSystemStatus: () => apiFetch('/api/system-status', { bypassCache: true }),

  // Products
  getProducts: () => apiFetch('/api/products'),
  addProduct: (product) => apiFetch('/api/products', {
    method: 'POST',
    body: JSON.stringify(product)
  }),
  updateProduct: (id, product) => apiFetch(`/api/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(product)
  }),
  updateProductStatus: (id, data) => apiFetch(`/api/products/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  }),
  deleteProduct: (id) => apiFetch(`/api/products/${id}`, {
    method: 'DELETE'
  }),
  adjustStock: (id, adjustment) => apiFetch(`/api/products/${id}/adjust-stock`, {
    method: 'POST',
    body: JSON.stringify({ adjustment })
  }),
  bulkUpdatePrices: (data) => apiFetch('/api/products/bulk-price-update', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getPriceHistory: (params = '') => apiFetch(`/api/products/price-history${params}`),

  // Customers
  getCustomers: () => apiFetch('/api/customers'),
  addCustomer: (customer) => apiFetch('/api/customers', {
    method: 'POST',
    body: JSON.stringify(customer)
  }),
  updateCustomer: (id, customer) => apiFetch(`/api/customers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(customer)
  }),
  updateCustomerStatus: (id, data) => apiFetch(`/api/customers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  }),
  deleteCustomer: (id) => apiFetch(`/api/customers/${id}`, {
    method: 'DELETE'
  }),
  getCustomerLocations: (id) => apiFetch(`/api/customers/${id}/locations`),
  addCustomerLocation: (id, location) => apiFetch(`/api/customers/${id}/locations`, {
    method: 'POST',
    body: JSON.stringify(location)
  }),
  updateCustomerLocation: (id, locId, location) => apiFetch(`/api/customers/${id}/locations/${locId}`, {
    method: 'PUT',
    body: JSON.stringify(location)
  }),
  deleteCustomerLocation: (id, locId) => apiFetch(`/api/customers/${id}/locations/${locId}`, {
    method: 'DELETE'
  }),

  // Customer Location Baskets (سلات مواقع ومناطق العملاء المخصصة)
  getCustomerBaskets: () => apiFetch('/api/customers/baskets'),
  addCustomerBasket: (name) => apiFetch('/api/customers/baskets', {
    method: 'POST',
    body: JSON.stringify({ name })
  }),
  renameCustomerBasket: (old_name, new_name) => apiFetch('/api/customers/baskets/rename', {
    method: 'PUT',
    body: JSON.stringify({ old_name, new_name })
  }),
  deleteCustomerBasket: (name) => apiFetch(`/api/customers/baskets/${encodeURIComponent(name)}`, {
    method: 'DELETE'
  }),
  bulkAssignCustomerBasket: (customer_ids, basket_name) => apiFetch('/api/customers/baskets/bulk-assign', {
    method: 'POST',
    body: JSON.stringify({ customer_ids, basket_name })
  }),

  // Reps (Users)
  getReps: () => apiFetch('/api/users/reps'),
  addRep: (rep) => apiFetch('/api/users/reps', {
    method: 'POST',
    body: JSON.stringify(rep)
  }),
  updateRep: (id, rep) => apiFetch(`/api/users/reps/${id}`, {
    method: 'PUT',
    body: JSON.stringify(rep)
  }),
  deleteRep: (id) => apiFetch(`/api/users/reps/${id}`, {
    method: 'DELETE'
  }),

  // Trips & Custody
  dispatchTrip: (rep_id, items, customer_ids, notes, order_type = 'products', maintenance_notes = '', service_fee = 0, device_model = '', serial_number = '', maintenance_status = 'received', customer_location_id = null, customer_location_name = null, customer_location_address = null, category = 'maintenance', assigned_reps = []) => apiFetch('/api/trips/dispatch', {
    method: 'POST',
    body: JSON.stringify(typeof rep_id === 'object' && rep_id !== null ? rep_id : { rep_id, items, customer_ids, notes, order_type, maintenance_notes, service_fee, device_model, serial_number, maintenance_status, customer_location_id, customer_location_name, customer_location_address, category, assigned_reps })
  }),
  getActiveTrips: () => apiFetch('/api/trips/active'),
  getMyActiveTrip: (tripId = null) => apiFetch(tripId ? `/api/trips/my-active?trip_id=${encodeURIComponent(tripId)}` : '/api/trips/my-active'),
  startTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}/start`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  pauseTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}/pause`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  resumeTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}/resume`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  prepareTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}/prepare`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  markTripPrepared: (tripId, data) => apiFetch(`/api/trips/${tripId}/mark-prepared`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  approveTripExecution: (tripId, data) => apiFetch(`/api/trips/${tripId}/approve-execution`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  arriveAtCustomer: (tripId, data) => apiFetch(`/api/trips/${tripId}/arrive`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  promoteTripStage: (tripId, data) => apiFetch(`/api/trips/${tripId}/promote`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  confirmTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(data || {})
  }),
  returnTrip: (tripId) => apiFetch(`/api/trips/${tripId}/return`, {
    method: 'POST'
  }),
  settleTrip: (tripId, returns, cash_collected, notes, vehicle_returns = []) => apiFetch(`/api/trips/${tripId}/settle`, {
    method: 'POST',
    body: JSON.stringify({ returns, vehicle_returns, cash_collected, notes })
  }),
  getTripHistory: () => apiFetch('/api/trips/history'),
  getTripDetails: (tripId) => apiFetch(`/api/trips/${tripId}`),
  getDeviceHistory: (serial) => apiFetch(`/api/trips/device-history/${encodeURIComponent(serial)}`),
  updateTrip: (tripId, data) => apiFetch(`/api/trips/${tripId}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),


  // Suppliers
  getSuppliers: () => apiFetch('/api/suppliers'),
  addSupplier: (supplier) => apiFetch('/api/suppliers', {
    method: 'POST',
    body: JSON.stringify(supplier)
  }),
  updateSupplier: (id, supplier) => apiFetch(`/api/suppliers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(supplier)
  }),
  updateSupplierStatus: (id, data) => apiFetch(`/api/suppliers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  }),
  deleteSupplier: (id) => apiFetch(`/api/suppliers/${id}`, {
    method: 'DELETE'
  }),
  getSupplierLocations: (id) => apiFetch(`/api/suppliers/${id}/locations`),
  addSupplierLocation: (id, location) => apiFetch(`/api/suppliers/${id}/locations`, {
    method: 'POST',
    body: JSON.stringify(location)
  }),
  updateSupplierLocation: (id, locId, location) => apiFetch(`/api/suppliers/${id}/locations/${locId}`, {
    method: 'PUT',
    body: JSON.stringify(location)
  }),
  deleteSupplierLocation: (id, locId) => apiFetch(`/api/suppliers/${id}/locations/${locId}`, {
    method: 'DELETE'
  }),
  getSupplierLedger: (id) => apiFetch(`/api/suppliers/${id}/ledger`),
  recordSupplierPayment: (id, payment) => apiFetch(`/api/suppliers/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(payment)
  }),

  // Purchases & Serial Tracking
  getPurchases: (params = '') => apiFetch(`/api/purchases${params}`),
  getPurchaseDetails: (id) => apiFetch(`/api/purchases/${id}`),
  createPurchase: (data) => apiFetch('/api/purchases', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updatePurchase: (id, data) => apiFetch(`/api/purchases/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deletePurchase: (id) => apiFetch(`/api/purchases/${id}`, {
    method: 'DELETE'
  }),
  lookupSerial: (serial) => apiFetch(`/api/purchases/serials/lookup/${encodeURIComponent(serial)}`),
  lookupProductSerial: (serial) => apiFetch(`/api/products/serial-lookup/${encodeURIComponent(serial)}`),
  getInStockSerials: (productId, warehouse = '', sideWarehouseId = '') => {
    const q = new URLSearchParams();
    if (warehouse) q.append('warehouse', warehouse);
    if (sideWarehouseId) q.append('side_warehouse_id', sideWarehouseId);
    const qs = q.toString();
    return apiFetch(`/api/purchases/serials/in-stock/${productId}${qs ? `?${qs}` : ''}`);
  },
  checkSerialsAvailability: (data) => apiFetch('/api/purchases/serials/check-availability', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Customer Ledger & Debt Collection
  getCustomerLedger: (id, params = {}) => {
    const query = new URLSearchParams();
    if (params && typeof params === 'object') {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') query.append(k, v);
      });
    }
    const qStr = query.toString();
    return apiFetch(`/api/customers/${id}/ledger${qStr ? `?${qStr}` : ''}`);
  },
  recordCustomerPayment: (id, payment) => apiFetch(`/api/customers/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(payment)
  }),

  // Comprehensive Reports
  getReportsOverview: (params = '') => apiFetch(`/api/reports/overview${params}`),
  getSalesReport: (params = '') => apiFetch(`/api/reports/sales${params}`),
  getCashFlowReport: (params = '') => apiFetch(`/api/reports/cash-flow${params}`),
  getDrawerSafeReport: (params = '') => apiFetch(`/api/reports/drawer-safe${params}`),
  getUserRequestsReport: (params = '') => apiFetch(`/api/reports/user-requests${params}`),
  getDebtsReport: () => apiFetch('/api/reports/debts'),
  getInventorySerialsReport: () => apiFetch('/api/reports/inventory-serials'),
  getRepsPerformanceReport: () => apiFetch('/api/reports/reps-performance'),
  getAttendanceReport: (params = '') => apiFetch(`/api/reports/attendance${params}`),
  getPayrollReport: (params = '') => apiFetch(`/api/reports/payroll${params}`),
  getDashboardCharts: (params = '') => apiFetch(`/api/reports/dashboard-charts${params}`),

  // Partners & General Accounts Financial Hub
  getPartners: () => apiFetch('/api/partners'),
  addPartner: (data) => apiFetch('/api/partners', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updatePartner: (id, data) => apiFetch(`/api/partners/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deletePartner: (id) => apiFetch(`/api/partners/${id}`, {
    method: 'DELETE'
  }),
  recordPartnerTransaction: (id, data) => apiFetch(`/api/partners/${id}/transactions`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getPartnerTransactions: (id) => apiFetch(`/api/partners/${id}/transactions`),
  getPartnersHubOverview: () => apiFetch('/api/partners/overview/hub'),

  // Cash Drawer & Main Safe System (الدرج والخزنة الرئيسية ودفتر اليومية)
  getDrawerHubOverview: () => apiFetch('/api/partners/drawer-hub'),
  getExpensesHub: (query = '') => apiFetch(`/api/partners/expenses-hub${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`),
  getDrawerTransactions: (query = '') => apiFetch(`/api/partners/drawer/transactions${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`),
  createSafeTransfer: (data) => apiFetch('/api/partners/transfers', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  respondSafeTransfer: (id, data) => apiFetch(`/api/partners/transfers/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getSafeTransfers: (query = '') => apiFetch(`/api/partners/transfers${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`),
  addDrawerManualEntry: (data) => apiFetch('/api/partners/drawer/manual-entry', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  adjustSafeBalance: (data) => apiFetch('/api/partners/safe/adjust', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Invoice Discount Approval Workflow
  requestDiscount: (data) => apiFetch('/api/discounts/request', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getPendingDiscounts: () => apiFetch('/api/discounts/pending'),
  getDiscountStatus: (id) => apiFetch(`/api/discounts/status/${id}`),
  respondToDiscount: (id, data) => apiFetch(`/api/discounts/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  cancelDiscountRequest: (id) => apiFetch(`/api/discounts/${id}/cancel`, {
    method: 'POST'
  }),

  // Trip Maintenance & Fee Change (Technician)
  updateTripMaintenance: (tripId, data) => apiFetch(`/api/trips/${tripId}/maintenance`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  requestFeeChange: (tripId, data) => apiFetch(`/api/trips/${tripId}/request-fee-change`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Aliases for convenience across all pages
  createProduct: (product) => api.addProduct(product),
  adjustProductStock: (id, amount, reason) => api.adjustStock(id, amount, reason),
  createCustomer: (customer) => api.addCustomer(customer),
  createRep: (rep) => api.addRep(rep),

  // Invoices & Transactions
  createInvoice: (data) => apiFetch('/api/invoices', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  requestInvoiceCompletion: (data) => apiFetch('/api/invoices/request-completion', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  saveInvoiceSignature: (invoiceId, signature_data_url) => apiFetch(`/api/invoices/${invoiceId}/signature`, {
    method: 'POST',
    body: JSON.stringify({ signature_data_url })
  }),
  getServices: () => apiFetch('/api/products/services'),
  getCatalogProducts: () => apiFetch('/api/products/catalog'),
  createDirectInvoice: (data) => apiFetch('/api/invoices/direct', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getInvoices: (params = '') => apiFetch(`/api/invoices${params}`),
  getInvoiceDetails: (id) => apiFetch(`/api/invoices/${id}`),
  updateInvoice: (id, data) => apiFetch(`/api/invoices/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  getAllTransactions: (params = '') => apiFetch(`/api/invoices/all-transactions${params}`),

  // Users & Permissions Management
  getUsers: () => apiFetch('/api/users'),
  createUser: (data) => apiFetch('/api/users', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateUser: (id, data) => apiFetch(`/api/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteUser: (id) => apiFetch(`/api/users/${id}`, {
    method: 'DELETE'
  }),
  updateSidebarOrder: (sidebar_order, sidebar_baskets) => apiFetch('/api/users/sidebar-order', {
    method: 'PUT',
    body: JSON.stringify({ sidebar_order, sidebar_baskets })
  }),

  // Employees & Payroll
  getEmployees: () => apiFetch('/api/employees'),
  getEmployeeDetails: (id) => apiFetch(`/api/employees/${id}`),
  createEmployee: (data) => apiFetch('/api/employees', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateEmployee: (id, data) => apiFetch(`/api/employees/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteEmployee: (id) => apiFetch(`/api/employees/${id}`, {
    method: 'DELETE'
  }),
  getEmployeeStatement: (id, params = '') => apiFetch(`/api/employees/${id}/statement${params}`),
  linkEmployeeAccount: (employeeId, userId) => apiFetch(`/api/employees/${employeeId}/link-account`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId })
  }),
  unlinkEmployeeAccount: (employeeId, userId) => apiFetch(`/api/employees/${employeeId}/unlink-account/${userId}`, {
    method: 'DELETE'
  }),

  // Returns (مرتجع المبيعات)
  createReturn: (data) => apiFetch('/api/returns', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getReturns: () => apiFetch('/api/returns'),
  getReturnDetails: (id) => apiFetch(`/api/returns/${id}`),
  lookupSalesReturnSerial: (serial) => apiFetch(`/api/returns/lookup-serial/${encodeURIComponent(serial)}`),

  // Purchase Returns (مرتجع المشتريات للمورد)
  getPurchaseReturns: (params = '') => apiFetch(`/api/purchase-returns${params}`),
  getPurchaseReturnDetails: (id) => apiFetch(`/api/purchase-returns/${id}`),
  lookupPurchaseReturnSerial: (serial) => apiFetch(`/api/purchase-returns/lookup-serial/${encodeURIComponent(serial)}`),
  createPurchaseReturn: (data) => apiFetch('/api/purchase-returns', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Categories & Departments
  getCategories: () => apiFetch('/api/categories'),
  createCategory: (data) => apiFetch('/api/categories', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateCategory: (id, data) => apiFetch(`/api/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteCategory: (id) => apiFetch(`/api/categories/${id}`, {
    method: 'DELETE'
  }),

  // Product Serials & Discounts
  getProductSerials: (id) => apiFetch(`/api/products/${id}/serials`),
  updateProductDiscount: (id, data) => apiFetch(`/api/products/${id}/discount`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),

  // Stats
  getStats: () => apiFetch('/api/stats'),

  // Tracking (Mapbox & Make)
  getLiveRepsTracking: () => apiFetch('/api/tracking/live', { cacheTtl: 0 }),
  getTripStockStatement: (tripId) => apiFetch(`/api/trips/${tripId}/stock-statement`, { bypassCache: true }),
  requestTransferFromStatement: (tripId) => apiFetch(`/api/trips/${tripId}/stock-requests/from-statement`, {
    method: 'POST',
    body: JSON.stringify({})
  }),
  advanceWorkOrderStage: (tripId, stage) => apiFetch(`/api/trips/${tripId}/stage`, {
    method: 'POST',
    body: JSON.stringify({ stage })
  }),
  getTripTrail: (tripId) => apiFetch(`/api/tracking/trail/${tripId}`),
  getTrackingConfig: () => apiFetch('/api/tracking/config'),
  saveTrackingConfig: (config) => apiFetch('/api/tracking/config', {
    method: 'POST',
    body: JSON.stringify(config)
  }),
  searchPlaces: (q, lat, lng) => apiFetch(`/api/tracking/places-search?q=${encodeURIComponent(q)}&lat=${lat || ''}&lng=${lng || ''}`),
  sendToMakeWebhook: (payload) => apiFetch('/api/tracking/send-to-make', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  simulateStep: (data) => apiFetch('/api/tracking/simulate-step', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  sendRepLocationPing: (data) => apiFetch('/api/tracking/rep-ping', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getStoreSettings: () => apiFetch('/api/tracking/store-settings'),
  saveStoreSettings: (data) => apiFetch('/api/tracking/store-settings', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Multi-Warehouse & Side Warehouse Vehicles (العربيات)
  getSideVehicles: () => apiFetch('/api/warehouse/vehicles'),
  createSideVehicle: (data) => apiFetch('/api/warehouse/vehicles', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateSideVehicle: (id, data) => apiFetch(`/api/warehouse/vehicles/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteSideVehicle: (id) => apiFetch(`/api/warehouse/vehicles/${id}`, {
    method: 'DELETE'
  }),
  getSideWarehouse: (vehicleId = '') => apiFetch(`/api/warehouse/side${vehicleId && vehicleId !== 'all' ? `?vehicle_id=${encodeURIComponent(vehicleId)}` : ''}`),
  getLowStockAlerts: () => apiFetch('/api/warehouse/low-stock-alerts'),
  transferStock: (data) => apiFetch('/api/warehouse/transfer', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  adjustWarehouseStock: (data) => apiFetch('/api/warehouse/adjust', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getInventoryTransfers: () => apiFetch('/api/warehouse/transfers'),
  commitInventoryAudit: (data) => apiFetch('/api/warehouse/audits', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getInventoryAudits: () => apiFetch('/api/warehouse/audits'),
  getInventoryAuditDetails: (id) => apiFetch(`/api/warehouse/audits/${id}`),

  // Stock Requests (Storekeeper Approval)
  requestStock: (data) => apiFetch('/api/warehouse/request-stock', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getStockRequests: (params = '') => apiFetch(`/api/warehouse/stock-requests${params}`),
  respondStockRequest: (id, data) => apiFetch(`/api/warehouse/stock-requests/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Manager Action Authorization Guard & Audit Logs (Add/Edit/Delete)
  getActionAuditLogs: (params = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') q.append(k, v);
    });
    return apiFetch(`/api/action-requests?${q.toString()}`);
  },
  requestActionPermission: (data) => apiFetch('/api/action-requests/request', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getPendingActionRequests: () => apiFetch('/api/action-requests/pending'),
  getActionRequestStatus: (id) => apiFetch(`/api/action-requests/status/${id}`),
  respondActionRequest: (id, data) => apiFetch(`/api/action-requests/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  verifyActionPin: (data) => apiFetch('/api/action-requests/verify-pin', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  logDirectAuditAction: (data) => apiFetch('/api/action-requests/audit-log', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Categories & Departments
  getCategories: () => apiFetch('/api/categories'),

  // Employees & Payroll
  getEmployees: () => apiFetch('/api/employees'),
  getEmployeeDetails: (id) => apiFetch(`/api/employees/${id}`),
  createEmployee: (data) => apiFetch('/api/employees', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateEmployee: (id, data) => apiFetch(`/api/employees/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteEmployee: (id) => apiFetch(`/api/employees/${id}`, {
    method: 'DELETE'
  }),
  getEmployeeStatement: (id, query = '') => apiFetch(`/api/employees/${id}/statement${query}`),
  getMyPayrollStatement: (query = '') => apiFetch(`/api/employees/my-account/statement${query}`, { bypassCache: true }),
  getMyDeductionNotifications: () => apiFetch('/api/employees/my-account/notifications', { bypassCache: true }),
  markMyDeductionNotificationsSeen: (deduction_ids = null) => apiFetch('/api/employees/my-account/notifications/mark-seen', {
    method: 'POST',
    body: JSON.stringify(deduction_ids ? { deduction_ids } : {})
  }),

  // Employee Advances (السلف)
  getEmployeeAdvances: (id, query = '') => apiFetch(`/api/employees/${id}/advances${query}`),
  createEmployeeAdvance: (id, data) => apiFetch(`/api/employees/${id}/advances`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  deleteEmployeeAdvance: (id, advId) => apiFetch(`/api/employees/${id}/advances/${advId}`, {
    method: 'DELETE'
  }),

  // Advance Requests (طلبات السلف لكافة الحسابات)
  submitAdvanceRequest: (data) => apiFetch('/api/employees/advance-requests', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getMyAdvanceRequests: () => apiFetch('/api/employees/advance-requests/my'),
  getAllAdvanceRequests: (query = '') => apiFetch(`/api/employees/advance-requests${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`),
  respondAdvanceRequest: (id, data) => apiFetch(`/api/employees/advance-requests/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Salary Settlements (تقفيل المرتبات)
  getEmployeePayroll: (id, month) => apiFetch(`/api/employees/${id}/payroll?month=${encodeURIComponent(month || '')}`),
  getAttendanceCalendar: (id, month) => apiFetch(`/api/employees/${id}/attendance-calendar?month=${encodeURIComponent(month || '')}`),
  settleEmployeeSalary: (id, data) => apiFetch(`/api/employees/${id}/settle-salary`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getEmployeeSalarySettlements: (id) => apiFetch(`/api/employees/${id}/salary-settlements`),
  getAllSalarySettlements: (query = '') => apiFetch(`/api/employees/salary-settlements/all${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`),

  // Employee Deductions & Penalties (الخصومات والجزاءات)
  getEmployeeDeductions: (id, query = '') => apiFetch(`/api/employees/${id}/deductions${query}`),
  createEmployeeDeduction: (id, data) => apiFetch(`/api/employees/${id}/deductions`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  deleteEmployeeDeduction: (id, dedId) => apiFetch(`/api/employees/${id}/deductions/${dedId}`, {
    method: 'DELETE'
  }),

  // Employee Leaves & Vacations (الإجازات)
  getEmployeeLeaves: (id) => apiFetch(`/api/employees/${id}/leaves`),
  createEmployeeLeave: (id, data) => apiFetch(`/api/employees/${id}/leaves`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  deleteEmployeeLeave: (id, leaveId) => apiFetch(`/api/employees/${id}/leaves/${leaveId}`, {
    method: 'DELETE'
  }),

  // Employee Self-Service Leaves (طلبات الإجازات)
  getMyLeaves: () => apiFetch('/api/employees/my-leaves'),
  submitMyLeaveRequest: (data) => apiFetch('/api/employees/my-leave-request', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getAllLeaveRequests: (query = '') => apiFetch(`/api/employees/leaves/all-requests${query}`),
  respondLeaveRequest: (leaveId, data) => apiFetch(`/api/employees/leaves/${leaveId}/respond`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),

  // Attendance & Biometrics (الحضور والانصراف البيومتري)
  getTodayAttendance: () => apiFetch('/api/attendance/today'),
  clockInAttendance: (data) => apiFetch('/api/attendance/clock-in', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  clockOutAttendance: (data) => apiFetch('/api/attendance/clock-out', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getMyAttendanceHistory: (query = '') => apiFetch(`/api/attendance/my-history${query}`),
  getAllAttendanceRecords: (query = '') => apiFetch(`/api/attendance/all${query}`),
  deleteAttendanceRecord: (id) => apiFetch(`/api/attendance/${id}`, {
    method: 'DELETE'
  }),
  getAttendanceSettings: () => apiFetch('/api/attendance/settings'),
  updateAttendanceSettings: (data) => apiFetch('/api/attendance/settings', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getBiometricsChallenge: () => apiFetch('/api/attendance/biometrics/challenge', {
    method: 'POST'
  }),
  registerBiometrics: (data) => apiFetch('/api/attendance/biometrics/register', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  registerFaceBiometric: (data) => apiFetch('/api/attendance/biometrics/register-face', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Overtime Management (إدارة الوقت الإضافي)
  submitOvertimeRequest: (data) => apiFetch('/api/attendance/overtime-requests', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getActiveOvertime: () => apiFetch('/api/attendance/overtime-requests/active'),
  getPendingOvertimeRequests: () => apiFetch('/api/attendance/overtime-requests/pending'),
  respondOvertimeRequest: (id, data) => apiFetch(`/api/attendance/overtime-requests/${id}/respond`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),

  // Expenses & Rep Transportation Requests
  getExpenses: (params = '') => apiFetch(`/api/expenses${params}`),
  getExpenseTree: (params = '') => apiFetch(`/api/expenses/tree${params}`),
  createExpense: (data) => apiFetch('/api/expenses', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  deleteExpense: (id) => apiFetch(`/api/expenses/${id}`, {
    method: 'DELETE'
  }),
  getRepExpenseRequests: (params = '') => apiFetch(`/api/expenses/rep-requests${params}`),
  respondRepExpenseRequest: (id, data) => apiFetch(`/api/expenses/rep-requests/${id}/respond`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  getMyExpenseRequests: (params = '') => apiFetch(`/api/expenses/my-requests${params}`),
  submitMyExpenseRequest: (data) => apiFetch('/api/expenses/my-requests', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Barcode Generation & Batch Processing
  generateBarcode: (exclude = '') => {
    const qs = new URLSearchParams({ t: String(Date.now()) });
    if (exclude && String(exclude).trim()) {
      qs.set('exclude', String(exclude).trim());
    }
    return apiFetch(`/api/products/generate-barcode?${qs.toString()}`, {
      noCache: true,
      cacheTtl: 0
    });
  },
  batchGenerateBarcodes: (options = {}) => apiFetch('/api/products/batch-generate-barcodes', {
    method: 'POST',
    body: JSON.stringify(options)
  }),

  // Customer Offers & Quotations (عروض الأسعار والعملاء)
  getOffers: (params = '') => apiFetch(`/api/offers${params}`),
  getOffer: (id) => apiFetch(`/api/offers/${id}`),
  createOffer: (data) => apiFetch('/api/offers', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateOffer: (id, data) => apiFetch(`/api/offers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  updateOfferStatus: (id, status) => apiFetch(`/api/offers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  }),
  deleteOffer: (id) => apiFetch(`/api/offers/${id}`, {
    method: 'DELETE'
  }),
  reserveOffer: (id, data) => apiFetch(`/api/offers/${id}/reserve`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getReservedInventorySummary: () => apiFetch('/api/offers/reserved-summary'),
  convertOfferToInvoice: (id, data = {}) => apiFetch(`/api/offers/${id}/convert-to-invoice`, {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Admin Central Notifications
  getNotificationsSummary: () => apiFetch('/api/notifications/summary', { bypassCache: true }),

  // Customer Promotions & Discounts (العروض والخصومات)
  getPromotions: (params = '') => apiFetch(`/api/promotions${params}`),
  getAvailablePromotions: (params = {}) => {
    const q = new URLSearchParams();
    if (params.customer_id) q.set('customer_id', params.customer_id);
    if (params.subtotal !== undefined) q.set('subtotal', params.subtotal);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return apiFetch(`/api/promotions/available${qs}`);
  },
  getPromotion: (id) => apiFetch(`/api/promotions/${id}`),
  createPromotion: (data) => apiFetch('/api/promotions', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updatePromotion: (id, data) => apiFetch(`/api/promotions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deletePromotion: (id) => apiFetch(`/api/promotions/${id}`, {
    method: 'DELETE'
  }),
  togglePromotion: (id) => apiFetch(`/api/promotions/${id}/toggle`, {
    method: 'PATCH'
  }),

  // Entity Status Logs (Customers, Suppliers, Products)
  getStatusLogs: (entityType, id) => apiFetch(`/api/status-logs/${entityType}/${id}`),

  // Cache Utilities
  clearCache: clearApiCache,
  invalidateCache: invalidateApiCache
};

export default api;

