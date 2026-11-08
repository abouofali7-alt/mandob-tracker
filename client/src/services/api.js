import { io } from 'socket.io-client';

const API_BASE = '';

export const socket = io(window.location.origin, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 20,
  reconnectionDelay: 1000,
});

export async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem('token');
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || `خطأ في الخادم (${response.status})`);
  }

  return data;
}

export const api = {
  // Auth
  login: (username, password) => apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  }),
  getMe: () => apiFetch('/api/auth/me'),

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
  deleteProduct: (id) => apiFetch(`/api/products/${id}`, {
    method: 'DELETE'
  }),
  adjustStock: (id, adjustment) => apiFetch(`/api/products/${id}/adjust-stock`, {
    method: 'POST',
    body: JSON.stringify({ adjustment })
  }),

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
  deleteCustomer: (id) => apiFetch(`/api/customers/${id}`, {
    method: 'DELETE'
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
  dispatchTrip: (rep_id, items, customer_ids, notes) => apiFetch('/api/trips/dispatch', {
    method: 'POST',
    body: JSON.stringify({ rep_id, items, customer_ids, notes })
  }),
  getActiveTrips: () => apiFetch('/api/trips/active'),
  getMyActiveTrip: () => apiFetch('/api/trips/my-active'),
  startTrip: (tripId) => apiFetch(`/api/trips/${tripId}/start`, {
    method: 'POST'
  }),
  returnTrip: (tripId) => apiFetch(`/api/trips/${tripId}/return`, {
    method: 'POST'
  }),
  settleTrip: (tripId, returns, cash_collected, notes) => apiFetch(`/api/trips/${tripId}/settle`, {
    method: 'POST',
    body: JSON.stringify({ returns, cash_collected, notes })
  }),
  getTripHistory: () => apiFetch('/api/trips/history'),

  // Invoices
  createInvoice: (data) => apiFetch('/api/invoices', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  getInvoices: (params = '') => apiFetch(`/api/invoices${params}`),

  // Tracking
  getActiveRepsTracking: () => apiFetch('/api/tracking/active-reps'),
  getTripTrail: (tripId) => apiFetch(`/api/tracking/trip-trail/${tripId}`),
  clearTripTrail: (tripId) => apiFetch(`/api/tracking/clear-trail/${tripId}`, {
    method: 'POST'
  }),
  updateLocationREST: (coords) => apiFetch('/api/tracking/update-location', {
    method: 'POST',
    body: JSON.stringify(coords)
  }),
  simulateMovement: (rep_id, enable) => apiFetch('/api/tracking/simulate-movement', {
    method: 'POST',
    body: JSON.stringify({ rep_id, enable })
  }),

  // Stats
  getStats: () => apiFetch('/api/stats'),

  // Settings
  getGoogleMapsKey: () => apiFetch('/api/settings/google-maps-key'),
  saveGoogleMapsKey: (key) => apiFetch('/api/settings/google-maps-key', {
    method: 'POST',
    body: JSON.stringify({ key })
  }),
  getMapboxToken: () => apiFetch('/api/settings/mapbox-token'),
  saveMapboxToken: (token) => apiFetch('/api/settings/mapbox-token', {
    method: 'POST',
    body: JSON.stringify({ token })
  }),
  getMapConfig: () => apiFetch('/api/settings/map-config'),
  saveMapConfig: (provider) => apiFetch('/api/settings/map-config', {
    method: 'POST',
    body: JSON.stringify({ provider })
  })
};
