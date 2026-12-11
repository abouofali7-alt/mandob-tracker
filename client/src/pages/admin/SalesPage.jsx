import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  ShoppingCart, Search, Barcode, Camera, Plus, Minus, Trash2, 
  Printer, CheckCircle2, User, UserPlus, Phone, MapPin, 
  CreditCard, DollarSign, Clock, Sparkles, Tag, X, ChevronDown, 
  AlertTriangle, RefreshCw, FileText, Check, ShieldCheck, ArrowRight,
  ShieldAlert, Send, ShoppingBag, Wrench, Truck
} from 'lucide-react';
import { api, socket } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import QRScannerModal from '../../components/QRScannerModal';
import DetailedCustomerModal from '../../components/DetailedCustomerModal';
import { printDeviceSticker } from '../../utils/stickerPrinter';
import { printInvoiceDocument } from '../../utils/invoicePrinter';
import { useDebounce } from '../../hooks/useDebounce';
import usePersistentState from '../../hooks/usePersistentState';
import SearchableSelect from '../../components/SearchableSelect';
import { SPLIT_PAYMENT_CHANNELS, formatPaymentMethodSummary } from '../../utils/paymentFormat';

export default function SalesPage({ onConvertToWorkOrder }) {
  // Data states
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Cart state: Array of { product, quantity, serial_numbers: [] }
  // Persisted for the current session so switching tabs or refreshing cannot lose a
  // half-finished invoice (an accidental reload used to wipe the whole cart).
  const [cart, setCart] = usePersistentState('pos_cart_v1', []);
  const [saleType, setSaleType] = useState('retail'); // 'retail' | 'wholesale'
  const [invoiceMode, setInvoiceMode] = useState('regular'); // 'regular' | 'work_order'
  const [vehicles, setVehicles] = useState([]);
  const [stockSource, setStockSource] = useState('main'); // 'main' | 'vehicle'
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [vehicleStockMap, setVehicleStockMap] = useState({});

  const getItemEffectivePrice = (product) => {
    if (!product) return 0;
    const rawWholesale = (product.wholesale_price !== null && product.wholesale_price !== undefined) ? Number(product.wholesale_price) : 0;
    const basePrice = (saleType === 'wholesale' && rawWholesale > 0)
      ? rawWholesale
      : Number(product.unit_price || 0);
    if (product.item_type === 'bundle' && invoiceMode !== 'work_order') {
      const installFee = Math.max(0, Number(product.installation_fee || 0));
      return Math.max(0, Math.round((basePrice - installFee) * 100) / 100);
    }
    return basePrice;
  };

  // Search & Filter state with Debouncing
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [itemTypeFilter, setItemTypeFilter] = useState('all'); // 'all' | 'product' | 'service' | 'bundle'
  const [inStockOnly, setInStockOnly] = useState(false);
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [matchedSerialResult, setMatchedSerialResult] = useState(null);
  const [isCheckingSerial, setIsCheckingSerial] = useState(false);

  // Customer state
  const [isWalkIn, setIsWalkIn] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = usePersistentState('pos_customer_v1', '');
  const [selectedCustomerLocationId, setSelectedCustomerLocationId] = useState('');
  const [custSearchTerm, setCustSearchTerm] = useState('');
  const debouncedCustSearch = useDebounce(custSearchTerm, 300);
  const [isCustDropdownOpen, setIsCustDropdownOpen] = useState(false);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [isDetailedCustomerModalOpen, setIsDetailedCustomerModalOpen] = useState(false);
  const [newCustData, setNewCustData] = useState({ name: '', business_name: '', phone: '', address: '', balance: '' });
  const [submittingCust, setSubmittingCust] = useState(false);
  const custDropdownRef = useRef(null);

  // Close customer dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (custDropdownRef.current && !custDropdownRef.current.contains(event.target)) {
        setIsCustDropdownOpen(false);
      }
    };
    if (isCustDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isCustDropdownOpen]);

  // Filtered customers for dropdown with debounced search
  const filteredDropdownCustomers = useMemo(() => {
    if (!debouncedCustSearch.trim()) return customers;
    const q = debouncedCustSearch.toLowerCase().trim();
    return customers.filter(c => 
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.business_name && c.business_name.toLowerCase().includes(q)) ||
      (c.phone && c.phone.includes(q)) ||
      (c.address && c.address.toLowerCase().includes(q))
    );
  }, [customers, debouncedCustSearch]);

  const handleCustomerCreated = (newCust) => {
    setCustomers(prev => {
      if (prev.some(c => c.id === newCust.id)) return prev;
      return [newCust, ...prev];
    });
    setSelectedCustomerId(newCust.id);
    setIsWalkIn(false);
    setIsCustDropdownOpen(false);
    setCustSearchTerm('');
  };

  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  // Discount state
  const [discountType, setDiscountType] = useState('fixed'); // 'fixed' | 'percent'
  const [discountValue, setDiscountValue] = useState('');
  const [discountNotes, setDiscountNotes] = useState('');

  // Non-admin discount approval states
  const [discountRequestId, setDiscountRequestId] = useState(null);
  const [discountApprovalStatus, setDiscountApprovalStatus] = useState(null); // null | 'pending' | 'approved' | 'modified' | 'rejected'
  const [approvedDiscountAmount, setApprovedDiscountAmount] = useState(0);
  const [discountAdminNotes, setDiscountAdminNotes] = useState('');
  const [requestingDiscount, setRequestingDiscount] = useState(false);

  // Payment state
  const [paymentMethod, setPaymentMethod] = useState('cash'); // 'cash' | 'credit' | 'partial' | 'instapay' | 'vodafone_cash' | 'split'
  const [paymentStatus, setPaymentStatus] = useState('paid'); // 'paid' | 'credit' | 'partial'
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [splitPayments, setSplitPayments] = useState({ cash: '', vodafone_cash: '', instapay: '' });
  const [dueDate, setDueDate] = useState('');
  const [invoiceNotes, setInvoiceNotes] = useState('');

  // Serial Selection Modal state
  const [serialModalProduct, setSerialModalProduct] = useState(null);
  const [availableSerials, setAvailableSerials] = useState([]);
  const [loadingSerials, setLoadingSerials] = useState(false);
  const [tempSelectedSerials, setTempSelectedSerials] = useState([]);

  // Submission & Post-Sale Modal
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedInvoice, setCompletedInvoice] = useState(null);

  // Listen to discount request resolution from Admin via WebSockets
  useEffect(() => {
    if (!discountRequestId) return;

    function onDiscountResponded(data) {
      if (data.id === discountRequestId) {
        if (data.status === 'approved') {
          setDiscountApprovalStatus('approved');
          const finalVal = Number(data.approved_discount !== null && data.approved_discount !== undefined ? data.approved_discount : data.requested_discount);
          setApprovedDiscountAmount(finalVal);
          setDiscountAdminNotes(data.admin_notes || '');
        } else if (data.status === 'modified') {
          setDiscountApprovalStatus('modified');
          const finalVal = Number(data.approved_discount || 0);
          setApprovedDiscountAmount(finalVal);
          setDiscountType('fixed');
          setDiscountValue(String(finalVal));
          setDiscountAdminNotes(data.admin_notes || '');
        } else if (data.status === 'rejected') {
          setDiscountApprovalStatus('rejected');
          setDiscountAdminNotes(data.admin_notes || 'تم رفض الخصم من قبل المدير');
        }
      }
    }

    const eventName = `discount-response-${discountRequestId}`;
    socket.on(eventName, onDiscountResponded);

    return () => {
      socket.off(eventName, onDiscountResponded);
    };
  }, [discountRequestId]);

  // 1. Initial Data Load
  const loadInitialData = async () => {
    try {
      setLoading(true);
      const [prodRes, custRes, vehRes] = await Promise.all([
        api.getProducts(),
        api.getCustomers(),
        api.getSideVehicles().catch(() => ({ success: false }))
      ]);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (custRes.success) setCustomers(custRes.customers || []);
      if (vehRes && vehRes.success) setVehicles(vehRes.vehicles || []);
    } catch (err) {
      console.error('Error loading sales data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  // Load selected side vehicle stock breakdown when deducting from vehicle
  useEffect(() => {
    if (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) {
      api.getSideWarehouse(selectedVehicleId)
        .then(res => {
          if (res?.success && Array.isArray(res.products)) {
            const map = {};
            res.products.forEach(p => {
              map[p.id] = Number(p.vehicle_stock_quantity ?? 0);
            });
            setVehicleStockMap(map);
          } else {
            setVehicleStockMap({});
          }
        })
        .catch(() => setVehicleStockMap({}));
    } else {
      setVehicleStockMap({});
    }
  }, [invoiceMode, stockSource, selectedVehicleId]);

  const getVehicleOnlyStock = (product) => {
    if (!product) return 0;
    if (product.item_type === 'service') return 999999;
    if (product.item_type === 'bundle' && Array.isArray(product.bundle_items) && product.bundle_items.length > 0) {
      const minBundles = Math.min(
        ...product.bundle_items.map(bi => {
          if (bi.item_type === 'service') return 999999;
          const reqQty = Number(bi.quantity) || 1;
          const avail = Number(vehicleStockMap[bi.product_id] ?? 0);
          return Math.floor(avail / reqQty);
        })
      );
      return minBundles >= 0 ? minBundles : 0;
    }
    return Number(vehicleStockMap[product.id] ?? 0);
  };

  const getMainWarehouseStock = (product) => {
    if (!product) return 0;
    if (product.item_type === 'service') return 999999;
    if (product.item_type === 'bundle' && Array.isArray(product.bundle_items) && product.bundle_items.length > 0) {
      const minBundles = Math.min(
        ...product.bundle_items.map(bi => {
          if (bi.item_type === 'service') return 999999;
          const reqQty = Number(bi.quantity) || 1;
          const matched = products.find(p => Number(p.id) === Number(bi.product_id));
          const mainAvail = Number(bi.stock_quantity ?? matched?.stock_quantity ?? 0);
          return Math.floor(mainAvail / reqQty);
        })
      );
      return minBundles >= 0 ? minBundles : 0;
    }
    return Number(product.stock_quantity || 0);
  };

  const getAvailableStockForSource = (product) => {
    if (!product) return 0;
    if (product.item_type === 'service') return 999999;
    if (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) {
      if (product.item_type === 'bundle' && Array.isArray(product.bundle_items) && product.bundle_items.length > 0) {
        const minBundles = Math.min(
          ...product.bundle_items.map(bi => {
            if (bi.item_type === 'service') return 999999;
            const reqQty = Number(bi.quantity) || 1;
            const vehAvail = Number(vehicleStockMap[bi.product_id] ?? 0);
            const matched = products.find(p => Number(p.id) === Number(bi.product_id));
            const mainAvail = Number(bi.stock_quantity ?? matched?.stock_quantity ?? 0);
            return Math.floor((vehAvail + mainAvail) / reqQty);
          })
        );
        return minBundles >= 0 ? minBundles : 0;
      }
      return Number(vehicleStockMap[product.id] ?? 0) + Number(product.stock_quantity || 0);
    }
    return Number(product.stock_quantity || 0);
  };

  // Live real-time stock sync across all open Cashier and Admin screens
  useEffect(() => {
    function onNewInvoice(inv) {
      if (!inv || !inv.items || !Array.isArray(inv.items)) return;
      if (inv.stock_source === 'vehicle') return; // Vehicle deduction does not alter main warehouse stock_quantity
      setProducts(prev => prev.map(p => {
        const soldItem = inv.items.find(it => it.product_id === p.id);
        if (soldItem && p.item_type !== 'service') {
          const qty = Number(soldItem.quantity) || 0;
          return {
            ...p,
            stock_quantity: Math.max(0, (Number(p.stock_quantity) || 0) - qty)
          };
        }
        return p;
      }));
    }

    socket.on('new-invoice', onNewInvoice);
    return () => {
      socket.off('new-invoice', onNewInvoice);
    };
  }, []);

  // 2. Debounced Serial Lookup
  useEffect(() => {
    const q = debouncedSearchQuery.trim();
    if (!q || q.length < 3) {
      setMatchedSerialResult(null);
      return;
    }

    let isCancelled = false;
    const checkSerial = async () => {
      try {
        setIsCheckingSerial(true);
        const res = await api.lookupSerial(q);
        if (!isCancelled && res.success && res.serial) {
          setMatchedSerialResult(res.serial);
        } else if (!isCancelled) {
          setMatchedSerialResult(null);
        }
      } catch (e) {
        if (!isCancelled) setMatchedSerialResult(null);
      } finally {
        if (!isCancelled) setIsCheckingSerial(false);
      }
    };

    checkSerial();

    return () => {
      isCancelled = true;
    };
  }, [debouncedSearchQuery]);

  // Check if user has started searching or selected a specific category or type
  const hasStartedSearch = Boolean(
    searchQuery.trim().length > 0 || 
    debouncedSearchQuery.trim().length > 0 || 
    selectedCategory !== 'all' ||
    itemTypeFilter !== 'all'
  );

  // Filtered Products & Categories
  const userSalesDept = (!isAdmin && user?.sales_department) ? user.sales_department.trim() : null;

  const isProductInSalesDept = (p) => {
    if (!userSalesDept || !p) return true;
    const s = userSalesDept.toLowerCase();
    const deptMatch = p.department && p.department.trim().toLowerCase() === s;
    const catMatch = p.category && (
      p.category.trim().toLowerCase() === s ||
      p.category.toLowerCase().startsWith(s + ' >') ||
      p.category.toLowerCase().includes(s)
    );
    const subMatch = p.subcategory && p.subcategory.trim().toLowerCase() === s;
    return Boolean(deptMatch || catMatch || subMatch);
  };

  const categories = useMemo(() => {
    const pool = userSalesDept ? products.filter(isProductInSalesDept) : products;
    const cats = new Set(pool.map(p => p.category).filter(Boolean));
    return ['all', ...Array.from(cats)];
  }, [products, userSalesDept]);

  const filteredProducts = useMemo(() => {
    // Only display products when the user actively starts searching or picks a category
    if (!hasStartedSearch) return [];

    return products.filter(p => {
      // Restriction to cashier's assigned sales department
      if (!isProductInSalesDept(p)) return false;
      // Item type filter (product | service | bundle)
      if (itemTypeFilter !== 'all' && p.item_type !== itemTypeFilter) return false;
      // Category filter
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      // In-stock filter
      if (inStockOnly && getAvailableStockForSource(p) <= 0 && p.item_type !== 'service') return false;
      // Debounced search term filter (name, code, barcode, or matched serial)
      if (debouncedSearchQuery.trim()) {
        const q = debouncedSearchQuery.trim().toLowerCase();
        const matchName = p.name?.toLowerCase().includes(q);
        const matchCode = p.code?.toLowerCase().includes(q);
        const matchBarcode = p.barcode?.toLowerCase().includes(q);
        const matchSerial = matchedSerialResult && matchedSerialResult.product_id === p.id;
        return matchName || matchCode || matchBarcode || matchSerial;
      }
      return true;
    });
  }, [products, selectedCategory, itemTypeFilter, inStockOnly, debouncedSearchQuery, hasStartedSearch, matchedSerialResult, userSalesDept, invoiceMode, stockSource, selectedVehicleId, vehicleStockMap]);

  // 3. Handle Barcode / Serial Scan or Exact Match
  const handleBarcodeOrSerialScanned = async (scannedCode) => {
    if (!scannedCode) return;
    const clean = scannedCode.trim();

    // A. Check if scanned code matches a product barcode or code
    const matchedProduct = products.find(p => 
      p.code?.toLowerCase() === clean.toLowerCase() || 
      p.barcode?.toLowerCase() === clean.toLowerCase()
    );

    if (matchedProduct) {
      if (userSalesDept && !isProductInSalesDept(matchedProduct)) {
        setError(`غير مصرح لك ببيع هذا الصنف! حسابك مقيد بمنتجات قسم (${userSalesDept}) فقط.`);
        return;
      }
      addToCart(matchedProduct);
      setSearchQuery('');
      setMatchedSerialResult(null);
      return;
    }

    // B. Check if it is a serial number in stock
    try {
      const serialRes = await api.lookupSerial(clean);
      if (serialRes.success && serialRes.serial) {
        const sInfo = serialRes.serial;
        if (sInfo.status !== 'in_stock') {
          setError(`السيريال (${clean}) غير متاح للبيع في المخزن (حالته: ${sInfo.status === 'sold' ? 'مباع مسبقاً' : sInfo.status})`);
          return;
        }
        if (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) {
          if (sInfo.warehouse !== 'side') {
            setError(`السيريال (${clean}) موجود بالمقر الرئيسي وليس في العربية المحددة! غيّر مصدر الخصم إلى "المقر الرئيسي" أو استخدم سيريالاً محملاً على العربية.`);
            return;
          }
          if (sInfo.side_warehouse_id && Number(sInfo.side_warehouse_id) !== Number(selectedVehicleId)) {
            setError(`السيريال (${clean}) مسجل في عربية أخرى غير العربية المحددة حالياً.`);
            return;
          }
        } else if (sInfo.warehouse === 'side') {
          setError(`السيريال (${clean}) موجود بالمخزن الجانبي/العربية؛ اختر "أمر شغل" ثم "خصم من العربية" أو انقله للمقر الرئيسي أولاً.`);
          return;
        }
        const prod = products.find(p => p.id === sInfo.product_id);
        if (prod) {
          if (userSalesDept && !isProductInSalesDept(prod)) {
            setError(`غير مصرح لك ببيع هذا الصنف! الصنف يتبع قسماً آخر وحسابك مقيد بمنتجات قسم (${userSalesDept}) فقط.`);
            return;
          }
          addToCart(prod, clean);
          setSearchQuery('');
          setMatchedSerialResult(null);
          return;
        }
      }
    } catch (e) {
      // Not a registered serial
    }

    // If no exact match, place into search query to filter list
    setSearchQuery(clean);
  };

  // 4. Cart Operations
  const addToCart = (product, specificSerial = null) => {
    setError('');
    if (userSalesDept && !isProductInSalesDept(product)) {
      setError(`غير مصرح لك ببيع هذا الصنف! حسابك مقيد بمنتجات قسم (${userSalesDept}) فقط.`);
      return;
    }
    setCart(prev => {
      const existingIndex = prev.findIndex(item => item.product.id === product.id);

      if (existingIndex > -1) {
        const existing = prev[existingIndex];
        const newQty = existing.quantity + 1;

        // Check stock
        const availQty = getAvailableStockForSource(product);
        if (product.item_type !== 'service' && newQty > availQty) {
          const sourceLabel = (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId)
            ? 'بالعربية والمقر الرئيسي'
            : 'بالمخزن الرئيسي';
          setError(`الكمية المطلوبة من (${product.name}) تتجاوز الرصيد المتاح ${sourceLabel} (${availQty})`);
          return prev;
        }

        const updatedSerials = specificSerial && !existing.serial_numbers.includes(specificSerial)
          ? [...existing.serial_numbers, specificSerial]
          : existing.serial_numbers;

        const updated = [...prev];
        updated[existingIndex] = {
          ...existing,
          quantity: newQty,
          serial_numbers: updatedSerials
        };
        return updated;
      } else {
        const availQty = getAvailableStockForSource(product);
        if (product.item_type !== 'service' && availQty < 1) {
          const sourceLabel = (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId)
            ? 'في العربية أو المقر الرئيسي حالياً'
            : 'من المخزن الرئيسي حالياً';
          setError(`عفواً، الصنف (${product.name}) غير متوفر / نفد ${sourceLabel}`);
          return prev;
        }

        return [...prev, {
          product,
          quantity: 1,
          serial_numbers: specificSerial ? [specificSerial] : [],
          discount: '',
          discount_type: 'fixed',
          component_serials: {}
        }];
      }
    });
  };

  const updateQuantity = (productId, delta) => {
    setError('');
    setCart(prev => {
      return prev.map(item => {
        if (item.product.id === productId) {
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;

          const availQty = getAvailableStockForSource(item.product);
          if (item.product.item_type !== 'service' && newQty > availQty) {
            const sourceLabel = (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId)
              ? 'بالعربية والمقر الرئيسي'
              : 'بالمخزن الرئيسي';
            setError(`الكمية المطلوبة من (${item.product.name}) تتجاوز الرصيد المتاح ${sourceLabel} (${availQty})`);
            return item;
          }

          // Adjust serial numbers array length if needed
          let newSerials = [...item.serial_numbers];
          if (newSerials.length > newQty) {
            newSerials = newSerials.slice(0, newQty);
          }

          // Adjust component serials length if it's a bundle
          let updatedComponentSerials = { ...(item.component_serials || {}) };
          if (item.product.item_type === 'bundle' && item.product.bundle_items) {
            item.product.bundle_items.forEach(comp => {
              if (comp.has_serial && updatedComponentSerials[comp.product_id]) {
                const maxReq = (Number(comp.quantity) || 1) * newQty;
                if (updatedComponentSerials[comp.product_id].length > maxReq) {
                  updatedComponentSerials[comp.product_id] = updatedComponentSerials[comp.product_id].slice(0, maxReq);
                }
              }
            });
          }

          return { ...item, quantity: newQty, serial_numbers: newSerials, component_serials: updatedComponentSerials };
        }
        return item;
      }).filter(Boolean);
    });
  };

  const handleItemDiscountChange = (productId, field, value) => {
    setCart(prev => prev.map(item => {
      if (item.product.id === productId) {
        return { ...item, [field]: value };
      }
      return item;
    }));
  };

  const removeFromCart = (productId) => {
    setCart(prev => prev.filter(item => item.product.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setDiscountValue('');
    setDiscountNotes('');
    setInvoiceNotes('');
    setDiscountRequestId(null);
    setDiscountApprovalStatus(null);
    setApprovedDiscountAmount(0);
    setDiscountAdminNotes('');
    setSplitPayments({ cash: '', vodafone_cash: '', instapay: '' });
    setPaymentMethod('cash');
    setPaymentStatus('paid');
    setPaidAmountInput('');
    setError('');
  };

  const handleRequestDiscountApproval = async () => {
    if (discountAmount <= 0) {
      setError('يرجى تحديد قيمة الخصم أولاً');
      return;
    }
    if (grossSubtotal <= 0) {
      setError('يرجى إضافة أصناف للسلة قبل طلب الخصم');
      return;
    }

    setRequestingDiscount(true);
    setError('');
    try {
      const res = await api.requestDiscount({
        customer_id: isWalkIn ? null : (selectedCustomerId ? Number(selectedCustomerId) : null),
        subtotal: grossSubtotal,
        requested_discount: discountAmount,
        reason: discountNotes || 'طلب تطبيق خصم على فاتورة كاشير'
      });

      if (res.success && res.request_id) {
        setDiscountRequestId(res.request_id);
        setDiscountApprovalStatus('pending');
      } else {
        setError(res.message || 'فشل في إرسال طلب الخصم للمدير');
      }
    } catch (err) {
      setError(err.message || 'خطأ في الاتصال بالخادم');
    } finally {
      setRequestingDiscount(false);
    }
  };

  // 5. Open Serial Picker Modal (Standard Products & Bundle Components)
  const openSerialPicker = async (cartItem) => {
    setSerialModalProduct({
      title: cartItem.product.name,
      productId: cartItem.product.id,
      cartItemProductId: cartItem.product.id,
      isBundleComponent: false,
      requiredQty: cartItem.quantity,
      product: cartItem.product
    });
    setTempSelectedSerials(cartItem.serial_numbers || []);
    setLoadingSerials(true);
    try {
      const whParam = (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) ? 'side' : 'main';
      const vehParam = whParam === 'side' ? selectedVehicleId : '';
      const res = await api.getInStockSerials(cartItem.product.id, whParam, vehParam);
      if (res.success) {
        setAvailableSerials(res.serials || []);
      }
    } catch (e) {
      console.error(e);
      setAvailableSerials([]);
    } finally {
      setLoadingSerials(false);
    }
  };

  const openComponentSerialPicker = async (cartItem, comp) => {
    const requiredQty = (Number(comp.quantity) || 1) * cartItem.quantity;
    const currentSerials = (cartItem.component_serials && cartItem.component_serials[comp.product_id]) || [];
    setSerialModalProduct({
      title: `${comp.name} (داخل سلة: ${cartItem.product.name})`,
      productId: comp.product_id,
      cartItemProductId: cartItem.product.id,
      isBundleComponent: true,
      componentProductId: comp.product_id,
      requiredQty: requiredQty,
      product: { name: `${comp.name} - داخل سلة (${cartItem.product.name})`, id: comp.product_id }
    });
    setTempSelectedSerials(currentSerials);
    setLoadingSerials(true);
    try {
      const whParam = (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) ? 'side' : 'main';
      const vehParam = whParam === 'side' ? selectedVehicleId : '';
      const res = await api.getInStockSerials(comp.product_id, whParam, vehParam);
      if (res.success) {
        setAvailableSerials(res.serials || []);
      }
    } catch (e) {
      console.error(e);
      setAvailableSerials([]);
    } finally {
      setLoadingSerials(false);
    }
  };

  const toggleSerialSelection = (serial) => {
    if (!serialModalProduct) return;
    const maxQty = serialModalProduct.requiredQty || serialModalProduct.quantity || 1;
    setTempSelectedSerials(prev => {
      if (prev.includes(serial)) {
        return prev.filter(s => s !== serial);
      } else {
        if (prev.length >= maxQty) {
          // Replace last or limit to maxQty
          return [...prev.slice(0, maxQty - 1), serial];
        }
        return [...prev, serial];
      }
    });
  };

  const saveSelectedSerials = () => {
    if (!serialModalProduct) return;
    if (serialModalProduct.isBundleComponent) {
      const cId = serialModalProduct.componentProductId;
      setCart(prev => prev.map(item => {
        if (item.product.id === serialModalProduct.cartItemProductId) {
          const compSerials = { ...(item.component_serials || {}) };
          compSerials[cId] = tempSelectedSerials;
          return { ...item, component_serials: compSerials };
        }
        return item;
      }));
    } else {
      setCart(prev => prev.map(item => {
        if (item.product.id === serialModalProduct.cartItemProductId) {
          return { ...item, serial_numbers: tempSelectedSerials };
        }
        return item;
      }));
    }
    setSerialModalProduct(null);
  };

  // 6. Item & Subtotal Calculations
  const getItemCalculations = (item) => {
    const unitPrice = getItemEffectivePrice(item.product);
    const lineGross = (Number(item.quantity) || 0) * unitPrice;
    const dVal = Number(item.discount) || 0;
    let lineDiscount = 0;
    if (item.discount_type === 'percent') {
      lineDiscount = (lineGross * Math.min(100, Math.max(0, dVal))) / 100;
    } else {
      lineDiscount = Math.min(lineGross, Math.max(0, dVal));
    }
    const lineNet = Math.max(0, lineGross - lineDiscount);
    return { unitPrice, lineGross, lineDiscount, lineNet };
  };

  const grossSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const { lineNet } = getItemCalculations(item);
      return sum + lineNet;
    }, 0);
  }, [cart, saleType, invoiceMode]);

  const discountAmount = useMemo(() => {
    const val = Number(discountValue) || 0;
    if (val <= 0) return 0;
    if (discountType === 'percent') {
      return Math.min(grossSubtotal, (grossSubtotal * val) / 100);
    }
    return Math.min(grossSubtotal, val);
  }, [grossSubtotal, discountValue, discountType]);

  const netTotal = Math.max(0, grossSubtotal - discountAmount);

  const selectedCustomer = useMemo(() => {
    if (isWalkIn) return null;
    return customers.find(c => c.id === Number(selectedCustomerId)) || null;
  }, [isWalkIn, selectedCustomerId, customers]);

  // Auto-select default customer location when customer changes
  useEffect(() => {
    if (selectedCustomer && selectedCustomer.locations && selectedCustomer.locations.length > 0) {
      const def = selectedCustomer.locations.find(l => l.is_default) || selectedCustomer.locations[0];
      setSelectedCustomerLocationId(def.id ? String(def.id) : '');
    } else {
      setSelectedCustomerLocationId('');
    }
  }, [selectedCustomerId, selectedCustomer]);

  // Available promotions state
  const [availablePromotions, setAvailablePromotions] = useState([]);
  const [loadingPromos, setLoadingPromos] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoCodeError, setPromoCodeError] = useState('');

  // Fetch promotions matching customer or cart subtotal
  useEffect(() => {
    let isMounted = true;
    const fetchPromos = async () => {
      try {
        setLoadingPromos(true);
        const res = await api.getAvailablePromotions({
          customer_id: selectedCustomer?.id || undefined,
          subtotal: grossSubtotal
        });
        if (isMounted && res.success) {
          setAvailablePromotions(res.promotions || []);
        }
      } catch (e) {
        console.error('Error fetching available promotions:', e);
      } finally {
        if (isMounted) setLoadingPromos(false);
      }
    };
    fetchPromos();
    return () => { isMounted = false; };
  }, [selectedCustomer, grossSubtotal]);

  const handleApplyPromotion = (promo) => {
    if (appliedPromo?.id === promo.id) {
      setAppliedPromo(null);
      setDiscountType('fixed');
      setDiscountValue('');
      setDiscountNotes('');
      return;
    }

    setAppliedPromo(promo);
    if (promo.discount_type === 'percentage') {
      setDiscountType('percent');
      setDiscountValue(String(promo.discount_value));
    } else {
      setDiscountType('fixed');
      setDiscountValue(String(promo.discount_value));
    }
    setDiscountNotes(`عرض ترويجي: ${promo.name}${promo.code ? ` (${promo.code})` : ''}`);
  };

  const handleApplyPromoCode = (e) => {
    if (e) e.preventDefault();
    setPromoCodeError('');
    if (!promoCodeInput.trim()) return;
    const cleanCode = promoCodeInput.trim().toUpperCase();
    const match = availablePromotions.find(p => p.code && p.code.toUpperCase() === cleanCode);
    if (match) {
      handleApplyPromotion(match);
      setPromoCodeInput('');
    } else {
      setPromoCodeError('كود الخصم غير متاح أو لا ينطبق على شروط هذه الفاتورة');
    }
  };

  // Synchronize payment status with payment method
  const handlePaymentMethodChange = (method) => {
    setPaymentMethod(method);
    if (method === 'credit') {
      setPaymentStatus('credit');
      setPaidAmountInput('0');
    } else if (method === 'partial') {
      setPaymentStatus('partial');
      setPaidAmountInput(String(Math.floor(netTotal / 2)));
    } else if (method === 'split') {
      setPaymentStatus('paid');
      setPaidAmountInput(String(netTotal));
    } else {
      setPaymentStatus('paid');
      setPaidAmountInput(String(netTotal));
    }
  };

  const splitPaymentSummary = useMemo(() => {
    const roundedTarget = Math.round((Number(netTotal) || 0) * 100) / 100;
    const activeLegs = SPLIT_PAYMENT_CHANNELS
      .map(ch => ({
        method: ch.key,
        amount: Math.round((Number(splitPayments[ch.key]) || 0) * 100) / 100
      }))
      .filter(l => l.amount > 0);
    const allocatedTotal = Math.round(activeLegs.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    const remainingToAllocate = Math.round((roundedTarget - allocatedTotal) * 100) / 100;
    const isValid = roundedTarget > 0 && activeLegs.length >= 2 && Math.abs(remainingToAllocate) <= 0.01;
    return { activeLegs, allocatedTotal, remainingToAllocate, roundedTarget, isValid };
  }, [splitPayments, netTotal]);

  const handleSplitPaymentChange = (channelKey, rawVal) => {
    if (rawVal === '' || Number(rawVal) >= 0) {
      setSplitPayments(prev => ({ ...prev, [channelKey]: rawVal }));
    }
  };

  const handleFillSplitRemaining = (channelKey) => {
    const cur = Number(splitPayments[channelKey]) || 0;
    const next = Math.max(0, Math.round((cur + splitPaymentSummary.remainingToAllocate) * 100) / 100);
    setSplitPayments(prev => ({ ...prev, [channelKey]: String(next) }));
  };

  const calculatedPaidAmount = useMemo(() => {
    if (paymentStatus === 'credit') return 0;
    if (paymentStatus === 'partial') {
      const val = Number(paidAmountInput) || 0;
      return Math.max(0, Math.min(netTotal, val));
    }
    return netTotal;
  }, [paymentStatus, paidAmountInput, netTotal]);

  const calculatedRemainingAmount = Math.max(0, netTotal - calculatedPaidAmount);

  // 7. Quick Add Customer
  const handleQuickAddCustomer = async (e) => {
    e.preventDefault();
    if (!newCustData.name.trim() || !newCustData.phone.trim()) {
      alert('اسم العميل ورقم الهاتف حقول مطلوبة');
      return;
    }

    setSubmittingCust(true);
    try {
      const res = await api.createCustomer({
        name: newCustData.name.trim(),
        business_name: newCustData.business_name?.trim() || newCustData.name.trim(),
        phone: newCustData.phone.trim(),
        address: newCustData.address?.trim() || '',
        balance: Number(newCustData.balance || 0)
      });

      if (res.success && res.customer) {
        handleCustomerCreated(res.customer);
        setIsAddCustomerOpen(false);
        setNewCustData({ name: '', business_name: '', phone: '', address: '', balance: '' });
      } else {
        alert(res.message || 'فشل في إضافة العميل');
      }
    } catch (err) {
      alert(err.message || 'خطأ في إضافة العميل');
    } finally {
      setSubmittingCust(false);
    }
  };

  // 8. Submit Direct Invoice
  const handleSubmitInvoice = async (e) => {
    e.preventDefault();

    if (cart.length === 0) {
      setError('يرجى إضافة صنف واحد على الأقل إلى السلة');
      return;
    }

    if (!isWalkIn && !selectedCustomerId) {
      setError('يرجى اختيار العميل المسجل لإتمام الفاتورة على حسابه');
      return;
    }

    if (invoiceMode === 'work_order' && isWalkIn) {
      setError('تحويل الفاتورة إلى أمر شغل يتطلب اختيار عميل مسجل (وليس عميل نقدي عام) لتحديد عنوان وتفاصيل التنفيذ');
      return;
    }

    if (invoiceMode === 'work_order' && stockSource === 'vehicle' && !selectedVehicleId) {
      setError('يرجى تحديد العربية الخارجة مع المندوب ليتم خصم الكمية منها');
      return;
    }

    if ((paymentStatus === 'credit' || paymentStatus === 'partial') && isWalkIn) {
      setError('البيع بالآجل أو الدفع الجزئي يتطلب اختيار عميل مسجل لتسجيل المديونية عليه');
      return;
    }

    if (paymentMethod === 'split') {
      if (netTotal <= 0) {
        setError('لا يمكن استخدام الدفع المتعدد لفاتورة قيمتها صفر');
        return;
      }
      if (splitPaymentSummary.activeLegs.length < 2) {
        setError('في الدفع المتعدد يجب إدخال مبالغ في وسيلتي دفع على الأقل (مثلاً نقدي + محفظة أو إنستاباي)');
        return;
      }
      if (Math.abs(splitPaymentSummary.remainingToAllocate) > 0.01) {
        setError(`مجموع الدفع المتعدد (${splitPaymentSummary.allocatedTotal.toFixed(2)} ج.م) يجب أن يساوي إجمالي الفاتورة بالكامل (${netTotal.toFixed(2)} ج.م)`);
        return;
      }
    }

    // Check serial tracking requirements for each cart item (regular products and bundle components)
    // When deferred Work Order deducts from a vehicle, missing items/serials will be transferred by the Rep during preparation.
    const isDeferredVehicleOrder = invoiceMode === 'work_order' && stockSource === 'vehicle';
    for (const item of cart) {
      if (item.product.item_type === 'bundle') {
        const bundleItems = item.product.bundle_items || [];
        for (const comp of bundleItems) {
          if (comp.has_serial) {
            const reqQty = (Number(comp.quantity) || 1) * item.quantity;
            const compSerials = (item.component_serials && item.component_serials[comp.product_id]) || [];
            if (isDeferredVehicleOrder ? compSerials.length > reqQty : compSerials.length !== reqQty) {
              setError(`الصنف (${comp.name}) الموجود داخل سلة (${item.product.name}) يتطلب تحديد ${reqQty} سريالات بدقة (المحدد حالياً: ${compSerials.length})`);
              return;
            }
          }
        }
      } else {
        const isTracked = Boolean(item.product.has_serial || item.product.has_serial_tracking);
        if (isTracked) {
          const sCount = item.serial_numbers?.length || 0;
          if (isDeferredVehicleOrder ? sCount > item.quantity : sCount !== item.quantity) {
            setError(`الصنف (${item.product.name}) مفعل به تتبع السيريال، ويجب تحديد ${item.quantity} سيريال بدقة (المحدد حالياً: ${sCount})`);
            return;
          }
        }
      }
    }

    // Check non-admin discount approval requirement
    if (!isAdmin && discountAmount > 0) {
      if (discountApprovalStatus !== 'approved' && discountApprovalStatus !== 'modified') {
        setError('لا يمكن إصدار فاتورة بخصم لحسابك بدون موافقة مسبقة من المدير العام! يرجى الضغط على "طلب موافقة المدير" وانتظار الرد.');
        return;
      }
    }

    setError('');
    setSubmitting(true);

    const selectedLoc = selectedCustomer?.locations?.find(l => String(l.id) === String(selectedCustomerLocationId));

    const payload = {
      sale_type: saleType,
      customer_id: isWalkIn ? null : Number(selectedCustomerId),
      customer_location_id: (!isWalkIn && selectedLoc?.id) ? Number(selectedLoc.id) : null,
      customer_location_name: (!isWalkIn && selectedLoc?.name) ? selectedLoc.name : (!isWalkIn && selectedCustomer ? 'المقر الرئيسي' : null),
      customer_location_address: (!isWalkIn && selectedLoc?.address) ? selectedLoc.address : (!isWalkIn && selectedCustomer ? (selectedCustomer.address || '') : null),
      items: cart.map(item => {
        const { unitPrice, lineGross, lineDiscount } = getItemCalculations(item);
        const dVal = Number(item.discount) || 0;
        const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
        const dPercent = dType === 'percent' ? Math.min(100, Math.max(0, dVal)) : (lineGross > 0 ? (lineDiscount / lineGross) * 100 : 0);

        return {
          product_id: item.product.id,
          quantity: item.quantity,
          unit_price: unitPrice,
          discount: dVal,
          discount_type: dType,
          discount_amount: lineDiscount,
          discount_percent: dPercent,
          serial_numbers: item.serial_numbers || [],
          component_serials: item.component_serials || {}
        };
      }),
      discount_amount: discountAmount,
      discount_notes: discountNotes,
      discount_request_id: (!isAdmin && discountAmount > 0) ? discountRequestId : null,
      payment_method: paymentMethod,
      payment_status: paymentMethod === 'split' ? 'paid' : paymentStatus,
      payment_breakdown: paymentMethod === 'split' ? splitPaymentSummary.activeLegs : undefined,
      paid_amount: paymentMethod === 'split' ? netTotal : calculatedPaidAmount,
      due_date: dueDate || null,
      notes: invoiceNotes,
      invoice_mode: invoiceMode,
      defer_until_work_order: invoiceMode === 'work_order',
      stock_source: (invoiceMode === 'work_order' && stockSource === 'vehicle') ? 'vehicle' : 'main',
      vehicle_id: (invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId) ? Number(selectedVehicleId) : null
    };

    try {
      let res = await api.createDirectInvoice(payload);

      // Handle Admin confirmation for reserved stock
      if (res && res.requires_admin_confirmation) {
        const proceed = window.confirm(res.message);
        if (proceed) {
          res = await api.createDirectInvoice({
            ...payload,
            confirmed_reserved_stock: true
          });
        } else {
          setSubmitting(false);
          return;
        }
      }

      if (res && res.success && res.deferred) {
        const rawDraft = res.draft || {};
        const woDraft = {
          ...rawDraft,
          _isUnsavedInvoice: true,
          pending_invoice_payload: res.pending_invoice_payload || rawDraft.pending_invoice_payload,
          items: (rawDraft.items || []).map(it => {
            const matchedProd = products.find(p => Number(p.id) === Number(it.product_id));
            return {
              ...it,
              item_type: matchedProd?.item_type || it.item_type || 'product',
              installation_fee: Number(matchedProd?.installation_fee ?? it.installation_fee ?? 0),
              installation_rep_commission: Number(matchedProd?.installation_rep_commission ?? it.installation_rep_commission ?? 0)
            };
          })
        };

        clearCart();
        setInvoiceMode('regular');
        setStockSource('main');
        setSelectedVehicleId('');
        loadInitialData();

        if (isAdmin && onConvertToWorkOrder) {
          onConvertToWorkOrder(woDraft);
        } else {
          setCompletedInvoice({
            ...woDraft,
            payment_method: paymentMethod,
            payment_breakdown: paymentMethod === 'split' ? splitPaymentSummary.activeLegs : [],
            _workOrderRequested: true,
            _deferredInvoice: true
          });
        }
        return;
      }

      if (res.success && res.invoice) {
        const wasWorkOrderMode = invoiceMode === 'work_order';
        const woDraft = wasWorkOrderMode ? {
          invoice_id: res.invoice.id,
          invoice_number: res.invoice.invoice_number,
          customer_id: res.invoice.customer_id,
          customer_name: res.invoice.customer_name,
          business_name: res.invoice.business_name,
          customer_location_id: res.invoice.customer_location_id,
          customer_location_name: res.invoice.customer_location_name,
          total_amount: res.invoice.total_amount,
          notes: res.invoice.notes || '',
          stock_source: res.invoice.stock_source || ((stockSource === 'vehicle' && selectedVehicleId) ? 'vehicle' : 'main'),
          vehicle_id: res.invoice.vehicle_id || (selectedVehicleId ? Number(selectedVehicleId) : null),
          vehicle_name: res.invoice.vehicle_name || '',
          items: (res.invoice.items || []).map(it => {
            const matchedProd = products.find(p => Number(p.id) === Number(it.product_id));
            return {
              product_id: it.product_id,
              product_name: it.product_name,
              item_type: matchedProd?.item_type || it.item_type || 'product',
              installation_fee: Number(matchedProd?.installation_fee ?? it.installation_fee ?? 0),
              installation_rep_commission: Number(matchedProd?.installation_rep_commission ?? it.installation_rep_commission ?? 0),
              quantity: it.quantity,
              unit_price: it.unit_price,
              serial_numbers: it.serial_numbers || []
            };
          })
        } : null;

        clearCart();
        setInvoiceMode('regular');
        setStockSource('main');
        setSelectedVehicleId('');
        loadInitialData(); // Refresh stock & balances

        if (wasWorkOrderMode && isAdmin && onConvertToWorkOrder && woDraft) {
          onConvertToWorkOrder(woDraft);
        } else {
          setCompletedInvoice({
            ...res.invoice,
            _workOrderRequested: wasWorkOrderMode && !isAdmin
          });
        }
      } else {
        setError(res.message || 'فشل في حفظ الفاتورة');
      }
    } catch (err) {
      console.error(err);
      if (err.data && err.data.reserved_stock_blocked) {
        setError(`⚠️ تم حظر البيع: ${err.data.message}`);
      } else {
        setError(err.message || 'خطأ أثناء إنشاء الفاتورة المباشرة');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // 9. Print Invoice Receipt (Unified Printer Engine with Code128 Barcode & Dynamic Profiles)
  const handlePrintReceipt = (inv) => {
    printInvoiceDocument({
      invoice: inv,
      autoPrint: true
    });
  };

  return (
    <div className="space-y-4 animate-fade-in pb-16">
      
      {/* 1. Header Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
            <ShoppingCart className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900 flex items-center gap-2 flex-wrap">
              <span>نقطة البيع والكاشير المباشر</span>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                POS الفوري
              </span>
              {userSalesDept && (
                <span className="text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                  <span>🏷️ قسمك المصرح به:</span>
                  <span className="font-black text-indigo-950 underline">{userSalesDept}</span>
                </span>
              )}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              بيع مباشر من المخزن، مسح باركود وسريال، خصومات، وإدارة الدفع الآجل والنقدي
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {cart.length > 0 && (
            <button
              onClick={clearCart}
              className="px-3.5 py-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تفريغ السلة</span>
            </button>
          )}

          <div className="bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-2">
            <span>عناصر السلة:</span>
            <span className="bg-emerald-600 text-white px-2 py-0.5 rounded-full font-mono text-xs font-black">
              {cart.reduce((sum, it) => sum + it.quantity, 0)}
            </span>
          </div>
        </div>
      </div>

      {userSalesDept && (
        <div className="px-4 py-2.5 bg-indigo-50/80 border border-indigo-200/90 rounded-2xl text-xs font-bold text-indigo-900 flex items-center justify-between shadow-xs animate-fade-in">
          <div className="flex items-center gap-2">
            <span className="text-sm">🏷️</span>
            <span>أنت تسجل المبيعات بصفتك كاشير مخصص لقسم <strong className="font-black text-indigo-950 underline">{userSalesDept}</strong>. تتاح لك في البحث والبيع منتجات هذا القسم فقط.</span>
          </div>
          <span className="text-[10px] bg-indigo-600 text-white px-2.5 py-0.5 rounded-full font-bold">مبيعات مقيدة بالقسم</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-bold text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 2. Main Two-Column POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        
        {/* Left/Middle Column (7 cols): Products Catalog & Search */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* Smart Search Bar with Debouncing */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="relative flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleBarcodeOrSerialScanned(searchQuery);
                    }
                  }}
                  placeholder="ابحث باسم المنتج، كود الصنف، أو امسح الباركود / السيريال..."
                  className="w-full pr-9 pl-16 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                />

                {/* Debounce or Serial checking indicator */}
                {(searchQuery !== debouncedSearchQuery || isCheckingSerial) && (
                  <div className="absolute left-8 top-1/2 -translate-y-1/2 text-emerald-600" title="جاري البحث بالتهدئة...">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  </div>
                )}

                {/* Clear search input button */}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setMatchedSerialResult(null);
                    }}
                    className="p-1 hover:bg-slate-200 text-slate-400 hover:text-slate-600 rounded-lg transition-all cursor-pointer absolute left-2 top-1/2 -translate-y-1/2"
                    title="مسح البحث والعودة للوضع الأساسي"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Barcode Camera Scanner Trigger */}
              <button
                type="button"
                onClick={() => setIsBarcodeScannerOpen(true)}
                className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-xl text-xs flex items-center gap-1.5 border border-indigo-200 transition-all cursor-pointer shrink-0"
                title="مسح باركود المنتج أو السيريال بكاميرا الهاتف/الويب"
              >
                <Camera className="w-4 h-4 text-indigo-600" />
                <span className="hidden sm:inline">مسح بكاميرا</span>
              </button>
            </div>

            {/* Type & Category Chips & Stock Toggle */}
            <div className="space-y-2 pt-1 border-t border-slate-100 text-xs">
              {/* Type Filter Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
                <span className="text-[11px] font-bold text-slate-400 shrink-0">النوع:</span>
                <button
                  type="button"
                  onClick={() => setItemTypeFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-all cursor-pointer ${
                    itemTypeFilter === 'all' 
                      ? 'bg-slate-800 text-white shadow-xs' 
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setItemTypeFilter('product')}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-all cursor-pointer ${
                    itemTypeFilter === 'product' 
                      ? 'bg-emerald-600 text-white shadow-xs' 
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  منتجات
                </button>
                <button
                  type="button"
                  onClick={() => setItemTypeFilter('service')}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-all cursor-pointer ${
                    itemTypeFilter === 'service' 
                      ? 'bg-amber-600 text-white shadow-xs' 
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  خدمات صيانة
                </button>
                <button
                  type="button"
                  onClick={() => setItemTypeFilter('bundle')}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 ${
                    itemTypeFilter === 'bundle' 
                      ? 'bg-purple-600 text-white shadow-xs' 
                      : 'bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200'
                  }`}
                >
                  <ShoppingBag className="w-3 h-3" />
                  <span>سلات وباقات</span>
                </button>
              </div>

              {/* Categories & Stock Filter */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
                  <span className="text-[11px] font-bold text-slate-400 shrink-0">القسم:</span>
                  {categories.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-all cursor-pointer ${
                        selectedCategory === cat 
                          ? 'bg-emerald-600 text-white shadow-xs' 
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                      }`}
                    >
                      {cat === 'all' ? 'جميع الأقسام' : cat}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-600 select-none">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                  />
                  <span>المتوفر بالمخزن فقط</span>
                </label>
              </div>
            </div>
          </div>

          {/* Matched Serial Banner Card (if user searched or scanned a serial number) */}
          {matchedSerialResult && (
            <div className="p-3.5 bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-2xl flex items-center justify-between gap-3 shadow-xs animate-fade-in">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-mono font-bold shadow-xs shrink-0">
                  <Tag className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-900">{matchedSerialResult.product_name}</span>
                    <span className="text-[10px] bg-indigo-100 text-indigo-800 font-mono font-black px-2 py-0.5 rounded-full">
                      سيريال: {matchedSerialResult.serial_number}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      matchedSerialResult.status === 'in_stock' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {matchedSerialResult.status === 'in_stock' ? 'متاح للبيع' : (matchedSerialResult.status === 'sold' ? 'مباع مسبقاً' : matchedSerialResult.status)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                    السعر: {Number(matchedSerialResult.unit_price).toFixed(2)} ج.م • المخزن: {matchedSerialResult.warehouse === 'side' ? 'المخزن الجانبي (يحتاج نقل)' : 'المخزن الرئيسي'}
                  </div>
                </div>
              </div>

              {matchedSerialResult.status === 'in_stock' && (matchedSerialResult.warehouse === 'main' || !matchedSerialResult.warehouse) ? (
                <button
                  type="button"
                  onClick={() => {
                    const prod = products.find(p => p.id === matchedSerialResult.product_id);
                    if (prod) {
                      addToCart(prod, matchedSerialResult.serial_number);
                      setSearchQuery('');
                      setMatchedSerialResult(null);
                    }
                  }}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة الجهاز للسلة</span>
                </button>
              ) : (
                <span className="text-[11px] font-bold text-rose-600 shrink-0">
                  {matchedSerialResult.status !== 'in_stock' ? 'غير متاح للبيع' : 'يرجى نقله للرئيسي'}
                </span>
              )}
            </div>
          )}

          {/* Product Grid Cards or Standby Screen */}
          {loading ? (
            <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center justify-center gap-2">
              <div className="w-6 h-6 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
              <span>جاري تحميل قائمة المنتجات والمخزون...</span>
            </div>
          ) : !hasStartedSearch ? (
            /* Standby State: No products shown until user searches or enters serial */
            <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 sm:p-12 text-center flex flex-col items-center justify-center space-y-4 shadow-xs animate-fade-in">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-50 to-teal-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-inner">
                <Search className="w-8 h-8 text-emerald-600" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-base font-bold text-slate-800">
                  ابدأ بالبحث عن منتج أو كتابة / مسح السيريال
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  لضمان سرعة واستقرار نقطة البيع، تم تفعيل نظام التهدئة (Debouncing)؛ ولن تظهر بطاقات المنتجات إلا عند بدء البحث. اكتب اسم الصنف، كود المنتج، أو امسح الباركود / السيريال نامبر لإظهار المنتجات فوراً.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsBarcodeScannerOpen(true)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>مسح باركود / سيريال بالكاميرا</span>
                </button>
              </div>

              {categories.filter(c => c !== 'all').length > 0 && (
                <div className="pt-3 border-t border-slate-100 w-full max-w-md">
                  <span className="text-[11px] font-bold text-slate-400 block mb-2">أو اختر تصنيفاً لعرض أصنافه مباشرة:</span>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {categories.filter(c => c !== 'all').map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className="px-3 py-1 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 rounded-lg text-[11px] font-bold transition-all cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs space-y-3">
              <p>لا توجد منتجات مطابقة لبحثك: <b className="text-slate-700 font-mono">"{searchQuery}"</b></p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                  setMatchedSerialResult(null);
                }}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3 h-3" />
                <span>إعادة ضبط البحث</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredProducts.map(product => {
                const availStock = getAvailableStockForSource(product);
                const isOutOfStock = availStock <= 0 && product.item_type !== 'service';
                const cartItem = cart.find(c => c.product.id === product.id);
                const cartQty = cartItem ? cartItem.quantity : 0;
                const isMatchedSerialProduct = matchedSerialResult && matchedSerialResult.product_id === product.id;

                return (
                  <div
                    key={product.id}
                    onClick={() => !isOutOfStock && addToCart(product, isMatchedSerialProduct ? matchedSerialResult.serial_number : null)}
                    className={`bg-white p-3 rounded-2xl border transition-all text-right flex flex-col justify-between relative cursor-pointer select-none group ${
                      isOutOfStock 
                        ? 'opacity-60 border-slate-200 cursor-not-allowed bg-slate-50/50' 
                        : isMatchedSerialProduct
                          ? 'border-indigo-400 ring-2 ring-indigo-500 bg-indigo-50/20 shadow-md'
                          : 'border-slate-200 hover:border-emerald-400 hover:shadow-md'
                    } ${cartQty > 0 && !isMatchedSerialProduct ? 'ring-2 ring-emerald-500 border-transparent bg-emerald-50/20' : ''}`}
                  >
                    {/* Top badging */}
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className="text-[10px] font-mono text-slate-400 truncate max-w-[80px]">
                        {product.code}
                      </span>
                      <div className="flex items-center gap-1">
                        {isMatchedSerialProduct && (
                          <span className="bg-indigo-600 text-white text-[9px] font-bold px-1.5 py-0.2 rounded font-mono">
                            سيريال مطابق
                          </span>
                        )}
                        {product.item_type === 'bundle' && (
                          <span className="bg-purple-100 text-purple-800 text-[9px] font-bold px-1.5 py-0.2 rounded flex items-center gap-0.5">
                            <ShoppingBag className="w-2.5 h-2.5" />
                            <span>سلة</span>
                          </span>
                        )}
                        {Boolean(product.has_serial || product.has_serial_tracking) && (
                          <span className="bg-indigo-100 text-indigo-800 text-[9px] font-bold px-1.5 py-0.2 rounded flex items-center gap-0.5">
                            <Tag className="w-2.5 h-2.5" />
                            <span>سيريال</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Product Name */}
                    <div className="font-bold text-xs text-slate-800 line-clamp-2 min-h-[32px] group-hover:text-emerald-700 transition-colors">
                      {product.name}
                    </div>

                    {/* Stock & Category */}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2">
                      <span>{product.category || 'عام'}</span>
                      {(invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId && product.item_type !== 'service') ? (
                        (() => {
                          const vehOnly = getVehicleOnlyStock(product);
                          const mainOnly = getMainWarehouseStock(product);
                          return (
                            <span className={`font-mono font-bold ${vehOnly > 0 ? 'text-indigo-700' : 'text-amber-700'}`}>
                              {vehOnly > 0
                                ? `عربية: ${vehOnly} | مقر: ${mainOnly}`
                                : `بالعربية: 0 (تحويل من المقر: ${mainOnly})`}
                            </span>
                          );
                        })()
                      ) : (
                        <span className={`font-mono font-bold ${
                          availStock > 5 ? 'text-slate-600' : (availStock > 0 ? 'text-amber-600' : 'text-rose-600')
                        }`}>
                          {product.item_type === 'service'
                            ? 'خدمة'
                            : (product.item_type === 'bundle'
                                ? `سلات: ${availStock}`
                                : `متاح: ${availStock}`)}
                        </span>
                      )}
                    </div>

                    {/* Price & Add Button */}
                    <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                      <div>
                        <div className="font-black text-sm font-mono text-emerald-600">
                          {getItemEffectivePrice(product).toFixed(2)} <span className="text-[10px]">ج.م</span>
                        </div>
                        {product.item_type === 'bundle' && Number(product.installation_fee || 0) > 0 && (
                          <div className={`text-[9px] font-bold ${invoiceMode === 'work_order' ? 'text-indigo-700' : 'text-amber-700'}`}>
                            {invoiceMode === 'work_order'
                              ? `🛠️ شامل تركيب (+${Number(product.installation_fee).toLocaleString()} ج.م)`
                              : `بدون تركيب (-${Number(product.installation_fee).toLocaleString()} ج.م)`}
                          </div>
                        )}
                        {saleType === 'wholesale' ? (
                          <div className="text-[9px] text-blue-600 font-bold">
                            جملة (القطاعي: {Number(product.unit_price).toFixed(0)})
                          </div>
                        ) : (
                          product.wholesale_price && Number(product.wholesale_price) < Number(product.unit_price) && (
                            <div className="text-[9px] text-slate-400">
                              الجملة: {Number(product.wholesale_price).toFixed(0)}
                            </div>
                          )
                        )}
                      </div>

                      {cartQty > 0 ? (
                        <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-mono font-black text-xs flex items-center justify-center shadow-xs">
                          {cartQty}
                        </span>
                      ) : (
                        <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 group-hover:bg-emerald-600 group-hover:text-white transition-all flex items-center justify-center">
                          <Plus className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column (5 cols): Customer, Cart, Discounts & Checkout */}
        <div className="lg:col-span-5 space-y-4">
          
          <form onSubmit={handleSubmitInvoice} className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-md space-y-4">
            
            {/* Invoice Mode Selector: Regular Invoice vs Work Order */}
            <div className="bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>نوع الفاتورة / الوجهة:</span>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                  invoiceMode === 'work_order' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-700'
                }`}>
                  {invoiceMode === 'work_order' ? '🔧 محولة لأمر شغل' : '🧾 فاتورة عادية'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceMode('regular');
                    setStockSource('main');
                    setSelectedVehicleId('');
                    setCart(prev => prev.map(it => ({ ...it, serial_numbers: [], component_serials: {} })));
                  }}
                  className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    invoiceMode === 'regular'
                      ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>فاتورة عادية</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInvoiceMode('work_order');
                    if (isWalkIn) setIsWalkIn(false);
                  }}
                  className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    invoiceMode === 'work_order'
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>أمر شغل (تنفيذ)</span>
                </button>
              </div>
              {invoiceMode === 'work_order' && (
                <div className="space-y-2 pt-1">
                  {/* Stock Deduction Source Picker: Main Warehouse vs Side Vehicle */}
                  <div className="p-2.5 bg-white rounded-xl border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-indigo-950">
                      <span className="flex items-center gap-1">
                        <Truck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>مصدر خصم الكمية لأمر الشغل:</span>
                      </span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                        stockSource === 'vehicle' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {stockSource === 'vehicle' ? '🚐 من العربية' : '🏢 المقر الرئيسي'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setStockSource('main');
                          setSelectedVehicleId('');
                          setCart(prev => prev.map(it => ({ ...it, serial_numbers: [], component_serials: {} })));
                        }}
                        className={`py-1.5 px-2 rounded-lg font-bold border transition-all cursor-pointer ${
                          stockSource === 'main'
                            ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        🏢 خصم من المقر
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockSource('vehicle');
                          if (!selectedVehicleId && vehicles.length > 0) {
                            setSelectedVehicleId(String(vehicles[0].id));
                          }
                          setCart(prev => prev.map(it => ({ ...it, serial_numbers: [], component_serials: {} })));
                        }}
                        className={`py-1.5 px-2 rounded-lg font-bold border transition-all cursor-pointer ${
                          stockSource === 'vehicle'
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        🚐 من العربية الخارجة
                      </button>
                    </div>

                    {stockSource === 'vehicle' && (
                      <div className="space-y-1">
                        <select
                          value={selectedVehicleId}
                          onChange={(e) => {
                            setSelectedVehicleId(e.target.value);
                            setCart(prev => prev.map(it => ({ ...it, serial_numbers: [], component_serials: {} })));
                          }}
                          className="w-full p-2 bg-indigo-50/60 border border-indigo-300 rounded-xl text-[11px] font-bold text-indigo-950 outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">-- اختر العربية الخارجة مع المندوب --</option>
                          {vehicles.map(v => (
                            <option key={v.id} value={v.id}>
                              🚐 {v.name} {v.plate_number ? `(${v.plate_number})` : ''} — المتاح: {v.total_pieces || 0} قطعة
                            </option>
                          ))}
                        </select>
                        {vehicles.length === 0 && (
                          <div className="text-[10px] text-rose-600 font-bold">
                            ⚠️ لا توجد عربيات / مخازن جانبية مسجلة حالياً في النظام.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className={`p-2 rounded-xl text-[10px] font-bold border ${
                    isAdmin
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}>
                    {isAdmin
                      ? '🚀 عند الإتمام سيتم تحويل الفاتورة لأمر شغل وفتح صفحة أمر الشغل مباشرةً.'
                      : '⏳ عند الإتمام سيتم إرسال طلب تنفيذ أمر الشغل للمدير العام للموافقة عليه.'}
                  </div>
                </div>
              )}
            </div>

            {/* Sale Type Selector: Retail vs Wholesale */}
            <div className="bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>نظام البيع والتسعير:</span>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                  saleType === 'wholesale' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {saleType === 'wholesale' ? 'أسعار الجملة 🏢' : 'أسعار القطاعي 🛒'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSaleType('retail')}
                  className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    saleType === 'retail'
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>🛒 بيع قطاعي</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSaleType('wholesale')}
                  className={`py-2 px-3 rounded-xl font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    saleType === 'wholesale'
                      ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>🏢 بيع جملة</span>
                </button>
              </div>
            </div>

            {/* A. Customer Selection Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-emerald-600" />
                  <span>بيانات العميل</span>
                </span>

                {/* Split Add Customer Button: Quick + Map */}
                <div className="inline-flex items-center rounded-xl border border-blue-200 bg-blue-50/80 p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setIsAddCustomerOpen(true)}
                    title="إضافة سريعة بالبيانات الأساسية"
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-white hover:text-blue-900 rounded-lg transition-all cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>⚡ إضافة سريعة</span>
                  </button>

                  <div className="w-[1px] h-3.5 bg-blue-200" />

                  <button
                    type="button"
                    onClick={() => setIsDetailedCustomerModalOpen(true)}
                    title="إضافة تفصيلية وتحديد الموقع على الخريطة"
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-white hover:text-blue-900 rounded-lg transition-all cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-blue-600" />
                    <span>🗺️ بالخريطة</span>
                  </button>
                </div>
              </div>

              {/* Customer Type Toggle */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIsWalkIn(true);
                    setSelectedCustomerId('');
                  }}
                  className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                    isWalkIn 
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800' 
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  🛒 عميل نقدي عام (مباشر)
                </button>

                <button
                  type="button"
                  onClick={() => setIsWalkIn(false)}
                  className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                    !isWalkIn 
                      ? 'bg-blue-50 border-blue-500 text-blue-800' 
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  👤 عميل مسجل بالحسابات
                </button>
              </div>

              {/* Registered Customer Searchable Dropdown */}
              {!isWalkIn && (
                <div className="space-y-1.5 animate-fade-in pt-1">
                  <div className="relative" ref={custDropdownRef}>
                    {/* Selected Customer Trigger Button */}
                    <button
                      type="button"
                      onClick={() => setIsCustDropdownOpen(prev => !prev)}
                      className={`w-full p-2.5 bg-slate-50 border rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                        isCustDropdownOpen 
                          ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white shadow-xs' 
                          : selectedCustomer 
                            ? 'border-blue-300 bg-blue-50/60 text-blue-950' 
                            : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <User className={`w-4 h-4 shrink-0 ${selectedCustomer ? 'text-blue-600' : 'text-slate-400'}`} />
                        {selectedCustomer ? (
                          <span className="truncate">
                            {selectedCustomer.name} {selectedCustomer.business_name ? `(${selectedCustomer.business_name})` : ''} - هاتف: {selectedCustomer.phone || 'بدون هاتف'}
                          </span>
                        ) : (
                          <span className="text-slate-500 font-medium">-- اضغط للبحث واختيار العميل المسجل --</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {selectedCustomer && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCustomerId('');
                            }}
                            title="إلغاء اختيار العميل"
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isCustDropdownOpen ? 'rotate-180 text-blue-600' : ''}`} />
                      </div>
                    </button>

                    {/* Dropdown Menu Popover */}
                    {isCustDropdownOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-40 overflow-hidden divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-100">
                        {/* Search Input Box at the TOP with Debouncing */}
                        <div className="p-2.5 bg-slate-50/90 sticky top-0 z-10 border-b border-slate-100">
                          <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                            <input
                              type="text"
                              autoFocus
                              value={custSearchTerm}
                              onChange={(e) => setCustSearchTerm(e.target.value)}
                              placeholder="ابحث باسم العميل، المحل، أو رقم الهاتف..."
                              className="w-full pr-9 pl-7 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                            />
                            {custSearchTerm && (
                              <button
                                type="button"
                                onClick={() => setCustSearchTerm('')}
                                className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {debouncedCustSearch && (
                            <div className="text-[10px] text-slate-500 mt-1.5 px-0.5 flex items-center justify-between">
                              <span>نتائج البحث: {filteredDropdownCustomers.length} عميل</span>
                              <button
                                type="button"
                                onClick={() => setCustSearchTerm('')}
                                className="text-blue-600 hover:underline cursor-pointer"
                              >
                                عرض الكل
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Customer List Items */}
                        <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
                          {filteredDropdownCustomers.length === 0 ? (
                            <div className="p-4 text-center text-slate-400 text-xs space-y-2">
                              <div>لا يوجد عميل مطابق لبحثك.</div>
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsCustDropdownOpen(false);
                                    setIsAddCustomerOpen(true);
                                  }}
                                  className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg font-bold text-[11px] cursor-pointer"
                                >
                                  ⚡ إضافة سريعة
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsCustDropdownOpen(false);
                                    setIsDetailedCustomerModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-bold text-[11px] cursor-pointer"
                                >
                                  🗺️ إضافة بالخريطة
                                </button>
                              </div>
                            </div>
                          ) : (
                            filteredDropdownCustomers.map(c => {
                              const isSelected = Number(selectedCustomerId) === c.id;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomerId(c.id);
                                    setIsCustDropdownOpen(false);
                                  }}
                                  className={`w-full text-right p-2.5 hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer text-xs ${
                                    isSelected ? 'bg-blue-50 font-bold' : ''
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 flex items-center gap-1.5 truncate">
                                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                      <span className="truncate">{c.name}</span>
                                      {c.business_name && (
                                        <span className="text-[10px] text-slate-500 font-normal truncate">
                                          ({c.business_name})
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2">
                                      {c.phone && <span>📞 {c.phone}</span>}
                                      {c.address && <span className="truncate">📍 {c.address}</span>}
                                    </div>
                                  </div>

                                  <div className="shrink-0 text-left">
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      c.balance > 0 
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    }`}>
                                      {c.balance > 0 ? `آجل: ${Number(c.balance).toLocaleString()} ج.م` : 'خالص ✓'}
                                    </span>
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Customer Debt Balance Box */}
                  {selectedCustomer && (
                    <div className="bg-blue-50/70 p-2.5 rounded-xl border border-blue-200 text-xs flex items-center justify-between">
                      <div>
                        <div className="font-bold text-blue-950">{selectedCustomer.name}</div>
                        <div className="text-[10px] text-blue-700">{selectedCustomer.business_name || selectedCustomer.address}</div>
                      </div>
                      <div className="text-left font-mono">
                        <span className="text-[10px] text-slate-500 block">المديونية السابقة:</span>
                        <span className={`font-black text-xs ${selectedCustomer.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                          {Number(selectedCustomer.balance || 0).toLocaleString()} ج.م
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Customer Locations & Branches Selector */}
                  {selectedCustomer && (
                    <div className="bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200/90 text-xs space-y-1.5 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between text-xs font-bold text-emerald-950">
                        <span className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>موقع أو فرع العميل للتسليم والفاتورة:</span>
                        </span>
                        {selectedCustomer.locations && selectedCustomer.locations.length > 1 && (
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                            {selectedCustomer.locations.length} مواقع وفروع
                          </span>
                        )}
                      </div>

                      <SearchableSelect
                        options={(selectedCustomer.locations && selectedCustomer.locations.length > 0 
                          ? selectedCustomer.locations 
                          : [{ id: '', name: 'المقر الرئيسي', address: selectedCustomer.address }]
                        ).map(loc => ({
                          value: loc.id !== undefined && loc.id !== null ? String(loc.id) : '',
                          label: loc.name || 'المقر الرئيسي',
                          sublabel: loc.address || selectedCustomer.address || '',
                          badge: loc.is_default ? 'الموقع الافتراضي' : null,
                          icon: <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        }))}
                        value={selectedCustomerLocationId}
                        onChange={(val) => setSelectedCustomerLocationId(val ? String(val) : '')}
                        placeholder="-- اختر موقع أو فرع العميل --"
                        searchPlaceholder="ابحث في فروع ومواقع العميل..."
                        clearable={false}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* B. Cart Items List */}
            <div className="border-t border-slate-200 pt-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span>أصناف الفاتورة ({cart.length})</span>
                <span className="text-slate-400 font-mono text-[11px]">الإجمالي: {grossSubtotal.toLocaleString()} ج.م</span>
              </div>

              {cart.length === 0 ? (
                <div className="p-6 bg-slate-50 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-xs">
                  السلة فارغة حالياً. اضغط على أي صنف من القائمة أو امسح الباركود لإضافته.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[290px] overflow-y-auto pr-1">
                  {cart.map(item => {
                    const isBundle = item.product.item_type === 'bundle';
                    const bundleItems = item.product.bundle_items || [];
                    const { unitPrice, lineGross, lineDiscount, lineNet } = getItemCalculations(item);

                    return (
                      <div key={item.product.id} className="bg-slate-50 p-2.5 rounded-2xl border border-slate-200 text-xs space-y-2 shadow-2xs">
                        {/* Title, Badges & Qty Controls */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900">{item.product.name}</span>
                              {isBundle && (
                                <span className="text-[10px] bg-purple-100 text-purple-800 font-bold px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                                  <ShoppingBag className="w-2.5 h-2.5" />
                                  <span>سلة تجميعية</span>
                                </span>
                              )}
                              {item.product.code && (
                                <span className="text-[10px] text-slate-400 font-mono">({item.product.code})</span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span>{unitPrice.toFixed(2)} ج.م × {item.quantity}</span>
                              {lineDiscount > 0 && (
                                <span className="text-amber-700 bg-amber-50 px-1 rounded font-bold">
                                  خصم: -{lineDiscount.toFixed(2)} ج.م
                                </span>
                              )}
                              <span>=</span>
                              <b className="text-emerald-700 font-bold font-mono">{lineNet.toFixed(2)} ج.م</b>
                              {saleType === 'wholesale' && (
                                <span className="text-[9px] bg-blue-100 text-blue-700 px-1.5 py-0.2 rounded font-bold">سعر جملة</span>
                              )}
                              {isBundle && Number(item.product.installation_fee || 0) > 0 && (
                                <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${
                                  invoiceMode === 'work_order' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
                                }`}>
                                  {invoiceMode === 'work_order'
                                    ? `شامل تركيب: +${Number(item.product.installation_fee).toLocaleString()} ج.م`
                                    : `بدون تركيب (-${Number(item.product.installation_fee).toLocaleString()} ج.م للفاتورة العادية)`}
                                </span>
                              )}
                              {invoiceMode === 'work_order' && stockSource === 'vehicle' && selectedVehicleId && item.product.item_type !== 'service' && (() => {
                                const vehOnly = getVehicleOnlyStock(item.product);
                                const shortage = Math.max(0, item.quantity - vehOnly);
                                if (shortage <= 0) return null;
                                return (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                    ⚠️ بالعربية {vehOnly} — سيُشعر المندوب بتحويل {shortage} من المقر
                                  </span>
                                );
                              })()}
                            </div>
                          </div>

                          {/* Quantity controls */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product.id, -1)}
                              className="w-6 h-6 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center font-bold cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-6 text-center font-mono font-bold text-slate-900">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product.id, 1)}
                              className="w-6 h-6 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center font-bold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.product.id)}
                              className="w-6 h-6 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 flex items-center justify-center ml-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Per-Item Discount Controls & Regular Product Serial Button */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-slate-500 font-bold">خصم الصنف:</span>
                            <div className="relative w-20">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                placeholder="0"
                                value={item.discount || ''}
                                onChange={(e) => handleItemDiscountChange(item.product.id, 'discount', e.target.value)}
                                className="w-full px-2 py-0.5 bg-white border border-slate-200 rounded-lg text-[11px] font-bold font-mono outline-none text-left"
                              />
                              <span className="absolute left-1.5 top-0.5 text-[9px] text-slate-400">
                                {item.discount_type === 'percent' ? '%' : 'ج.م'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleItemDiscountChange(item.product.id, 'discount_type', item.discount_type === 'percent' ? 'fixed' : 'percent')}
                              className="text-[9px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                              title="تبديل نوع الخصم"
                            >
                              {item.discount_type === 'percent' ? 'نسبة %' : 'مبلغ ج.م'}
                            </button>
                          </div>

                          {/* Regular Product Serial Tracker */}
                          {!isBundle && Boolean(item.product.has_serial || item.product.has_serial_tracking) && (
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className={`font-mono font-bold ${
                                (item.serial_numbers?.length || 0) === item.quantity 
                                  ? 'text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded' 
                                  : 'text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded'
                              }`}>
                                {item.serial_numbers?.length || 0} من {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => openSerialPicker(item)}
                                className="text-indigo-600 hover:text-indigo-800 font-bold underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <Tag className="w-2.5 h-2.5" />
                                <span>تحديد السريالات</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Bundle Breakdown & Component Serials */}
                        {isBundle && (
                          <div className="bg-purple-50/70 p-2 rounded-xl border border-purple-100 space-y-1.5 mt-1 text-[10px]">
                            <div className="font-bold text-purple-900 flex items-center justify-between">
                              <span>📦 مكونات السلة ({bundleItems.length} أصناف):</span>
                              <span className="text-purple-600 font-normal">إجمالي {item.quantity} باقة</span>
                            </div>

                            <div className="space-y-1 divide-y divide-purple-100/60">
                              {bundleItems.map(comp => {
                                const reqQty = (Number(comp.quantity) || 1) * item.quantity;
                                const hasSerial = Boolean(comp.has_serial);
                                const compSerials = (item.component_serials && item.component_serials[comp.product_id]) || [];
                                const isFulfilled = compSerials.length === reqQty;

                                return (
                                  <div key={comp.product_id} className="pt-1 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1 text-slate-700">
                                      <span className="font-bold text-slate-900">{comp.name}</span>
                                      <span className="text-slate-400 font-mono">({reqQty} قطعة)</span>
                                    </div>

                                    {hasSerial ? (
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                                          isFulfilled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                        }`}>
                                          {compSerials.length} / {reqQty} سيريال
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => openComponentSerialPicker(item, comp)}
                                          className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-bold cursor-pointer transition-colors"
                                        >
                                          {isFulfilled ? '✓ تعديل السريال' : '🏷️ إدخال السريال'}
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-slate-400 text-[9px]">بدون سيريال</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* C. Discount & Promotions Section */}
            <div className="border-t border-slate-200 pt-3 space-y-2.5">
              {/* Active & Eligible Promotions Banner */}
              {availablePromotions.length > 0 && (
                <div className="bg-gradient-to-r from-rose-50 to-pink-50 p-2.5 rounded-2xl border border-rose-200/80 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-rose-900">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-rose-600 animate-pulse" />
                      <span>عروض وخصومات متاحة لهذا العميل ({availablePromotions.length}):</span>
                    </span>
                    <span className="text-[10px] text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full font-bold">
                      تطبيق بنقرة واحدة
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {availablePromotions.map(promo => {
                      const isApplied = appliedPromo?.id === promo.id;
                      return (
                        <button
                          key={promo.id}
                          type="button"
                          onClick={() => handleApplyPromotion(promo)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                            isApplied
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-white hover:bg-rose-100 text-rose-800 border border-rose-200'
                          }`}
                        >
                          <Tag className="w-3 h-3 shrink-0" />
                          <span>{promo.name}</span>
                          <span className="font-mono text-[10px] bg-rose-900/10 px-1.5 py-0.2 rounded font-bold">
                            {promo.discount_type === 'percentage' ? `${promo.discount_value}%` : `${promo.discount_value} ج.م`}
                          </span>
                          {isApplied && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Promo Code Input & Custom Discount */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                  placeholder="لديك كود خصم ترويجي؟ (مثال: VIP10)"
                  className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:bg-white focus:outline-rose-500 uppercase"
                />
                <button
                  type="button"
                  onClick={handleApplyPromoCode}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  تطبيق الكود
                </button>
              </div>
              {promoCodeError && (
                <div className="text-[10px] text-rose-600 font-bold">{promoCodeError}</div>
              )}

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="font-bold text-slate-800 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>خصم الفاتورة اليدوي:</span>
                </span>
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType('fixed');
                      if (discountApprovalStatus) {
                        setDiscountApprovalStatus(null);
                        setDiscountRequestId(null);
                      }
                    }}
                    className={`px-2 py-0.5 rounded cursor-pointer ${discountType === 'fixed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                  >
                    مبلغ (ج.م)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType('percent');
                      if (discountApprovalStatus) {
                        setDiscountApprovalStatus(null);
                        setDiscountRequestId(null);
                      }
                    }}
                    className={`px-2 py-0.5 rounded cursor-pointer ${discountType === 'percent' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                  >
                    نسبة (%)
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => {
                    setDiscountValue(e.target.value);
                    if (discountApprovalStatus) {
                      setDiscountApprovalStatus(null);
                      setDiscountRequestId(null);
                    }
                  }}
                  placeholder={discountType === 'fixed' ? 'قيمة الخصم (ج.م)' : 'النسبة المئوية (مثال: 10)'}
                  className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
                {discountAmount > 0 && (
                  <span className="text-xs font-bold font-mono text-rose-600 shrink-0">
                    - {discountAmount.toFixed(2)} ج.م
                  </span>
                )}
              </div>

              {/* Non-admin Discount Approval Action Box */}
              {!isAdmin && discountAmount > 0 && (
                <div className="mt-2 text-xs space-y-2">
                  {!discountApprovalStatus && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 p-2.5 rounded-xl space-y-2 shadow-xs">
                      <div className="flex items-center gap-1.5 font-bold text-amber-800">
                        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>تطبيق الخصم يتطلب اعتماد المدير أولاً</span>
                      </div>
                      <p className="text-[11px] text-amber-700 leading-relaxed">
                        وفقاً لصلاحيات النظام، لا يمكن إتمام الفاتورة بهذا الخصم ({discountAmount.toFixed(2)} ج.م) إلا بعد موافقة المدير العام.
                      </p>
                      <button
                        type="button"
                        onClick={handleRequestDiscountApproval}
                        disabled={requestingDiscount}
                        className="w-full py-1.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white rounded-lg font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer text-xs"
                      >
                        {requestingDiscount ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>جاري إرسال الطلب...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>إرسال طلب اعتماد الخصم للمدير 🔐</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {discountApprovalStatus === 'pending' && (
                    <div className="bg-sky-50 border border-sky-200 text-sky-900 p-2.5 rounded-xl space-y-1.5 shadow-xs">
                      <div className="flex items-center gap-2 font-bold text-sky-800">
                        <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
                        <span>بانتظار موافقة المدير على الخصم ({discountAmount.toFixed(2)} ج.م)...</span>
                      </div>
                      <p className="text-[11px] text-sky-700 leading-relaxed">
                        تم إرسال إشعار فوري للمدير العام على شاشته. ستتحدث شاشتك تلقائياً فور اتخاذ القرار.
                      </p>
                    </div>
                  )}

                  {discountApprovalStatus === 'approved' && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 p-2.5 rounded-xl flex items-center gap-2 shadow-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <span className="font-bold text-emerald-800 block text-xs">تم اعتماد الخصم بالكامل من المدير ✓</span>
                        <span className="text-[11px] text-emerald-700">
                          قيمة الخصم المعتمدة: {approvedDiscountAmount.toFixed(2)} ج.م — يمكنك الآن حفظ وطباعة الفاتورة.
                        </span>
                      </div>
                    </div>
                  )}

                  {discountApprovalStatus === 'modified' && (
                    <div className="bg-indigo-50 border border-indigo-200 text-indigo-900 p-2.5 rounded-xl flex items-center gap-2 shadow-xs">
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div>
                        <span className="font-bold text-indigo-800 block text-xs">وافق المدير مع تعديل قيمة الخصم ✓</span>
                        <span className="text-[11px] text-indigo-700">
                          تم تعديل قيمة الخصم تلقائياً إلى {approvedDiscountAmount.toFixed(2)} ج.م {discountAdminNotes ? `(${discountAdminNotes})` : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {discountApprovalStatus === 'rejected' && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-900 p-2.5 rounded-xl space-y-1.5 shadow-xs">
                      <div className="flex items-center gap-2 font-bold text-rose-800">
                        <X className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>تم رفض طلب الخصم من قِبل المدير ✕</span>
                      </div>
                      {discountAdminNotes && (
                        <p className="text-[11px] text-rose-700">سبب الرفض: {discountAdminNotes}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountValue('');
                          setDiscountApprovalStatus(null);
                          setDiscountRequestId(null);
                        }}
                        className="text-[11px] text-rose-700 hover:text-rose-900 font-bold underline cursor-pointer"
                      >
                        إلغاء الخصم لإتمام الفاتورة بالسعر الكامل
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* D. Payment Methods & Terms */}
            <div className="border-t border-slate-200 pt-3 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">طريقة ونظام الدفع:</label>
              
              <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('cash')}
                  className={`py-2 rounded-xl border flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    paymentMethod === 'cash' ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <DollarSign className="w-3.5 h-3.5" />
                  <span>نقدي (كاش)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('credit')}
                  className={`py-2 rounded-xl border flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    paymentMethod === 'credit' ? 'bg-amber-600 text-white border-amber-600 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>آجل (على الحساب)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('partial')}
                  className={`py-2 rounded-xl border flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    paymentMethod === 'partial' ? 'bg-blue-600 text-white border-blue-600 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>دفع جزئي</span>
                </button>
              </div>

              {/* Extra Electronic & Multi-Method payment methods */}
              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('instapay')}
                  className={`py-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                    paymentMethod === 'instapay' ? 'bg-purple-600 text-white border-purple-600' : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  ⚡ إنستاباي
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('vodafone_cash')}
                  className={`py-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                    paymentMethod === 'vodafone_cash' ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  📱 فودافون كاش
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentMethodChange('split')}
                  className={`py-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                    paymentMethod === 'split' ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-indigo-50'
                  }`}
                >
                  💳 دفع متعدد
                </button>
              </div>

              {/* Multi-method Split Payment panel */}
              {paymentMethod === 'split' && (
                <div className="bg-indigo-50/70 p-2.5 rounded-xl border border-indigo-200 space-y-2 text-xs animate-fade-in">
                  <div className="flex items-center justify-between text-[11px] font-bold text-indigo-950">
                    <span>توزيع سداد الفاتورة بالكامل (وسيلتين أو 3):</span>
                    <span className="font-mono text-indigo-700">{netTotal.toFixed(2)} ج.م</span>
                  </div>

                  <div className="space-y-1.5">
                    {SPLIT_PAYMENT_CHANNELS.map(ch => (
                      <div key={ch.key} className="flex items-center justify-between gap-2 bg-white p-1.5 rounded-lg border border-indigo-100">
                        <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1 min-w-[115px]">
                          <span>{ch.icon}</span>
                          <span>{ch.label}</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {splitPaymentSummary.remainingToAllocate > 0.01 && (
                            <button
                              type="button"
                              onClick={() => handleFillSplitRemaining(ch.key)}
                              className="px-1.5 py-0.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 rounded text-[9px] font-bold cursor-pointer"
                              title="إضافة المتبقي من الفاتورة هنا"
                            >
                              إكمال
                            </button>
                          )}
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0.00"
                            value={splitPayments[ch.key]}
                            onChange={(e) => handleSplitPaymentChange(ch.key, e.target.value)}
                            className="w-24 p-1 bg-slate-50 border border-indigo-200 rounded-lg text-left font-mono font-bold text-slate-900 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-indigo-200">
                    <span className="font-bold text-slate-600">
                      الموزع: <span className="font-mono text-slate-900">{splitPaymentSummary.allocatedTotal.toFixed(2)} ج.م</span>
                    </span>
                    {splitPaymentSummary.isValid ? (
                      <span className="font-bold text-emerald-700">✓ مكتمل ومتطابق</span>
                    ) : splitPaymentSummary.remainingToAllocate < -0.01 ? (
                      <span className="font-bold text-rose-600">
                        زيادة: {Math.abs(splitPaymentSummary.remainingToAllocate).toFixed(2)} ج.م
                      </span>
                    ) : splitPaymentSummary.remainingToAllocate > 0.01 ? (
                      <span className="font-bold text-amber-700">
                        متبقي للتوزيع: {splitPaymentSummary.remainingToAllocate.toFixed(2)} ج.م
                      </span>
                    ) : (
                      <span className="font-bold text-amber-700">أدخل وسيلتي دفع على الأقل</span>
                    )}
                  </div>
                </div>
              )}

              {/* Partial payment inputs */}
              {paymentStatus === 'partial' && (
                <div className="bg-blue-50/70 p-2.5 rounded-xl border border-blue-200 space-y-2 text-xs animate-fade-in">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-blue-900">المدفوع نقداً الآن:</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={netTotal}
                      value={paidAmountInput}
                      onChange={(e) => setPaidAmountInput(e.target.value)}
                      className="w-24 p-1.5 bg-white border border-blue-300 rounded-lg text-left font-mono font-bold text-emerald-700"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-blue-800 border-t border-blue-200 pt-1">
                    <span>المتبقي الآجل للعميل:</span>
                    <span className="font-bold font-mono text-rose-600">{calculatedRemainingAmount.toFixed(2)} ج.م</span>
                  </div>
                </div>
              )}
            </div>

            {/* E. Total Summary Box */}
            <div className="bg-slate-900 text-white p-4 rounded-2xl space-y-2 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>الإجمالي قبل الخصم:</span>
                <span className="font-mono">{grossSubtotal.toFixed(2)} ج.م</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-rose-400">
                  <span>الخصم المطبق:</span>
                  <span className="font-mono">- {discountAmount.toFixed(2)} ج.م</span>
                </div>
              )}
              <div className="flex justify-between items-center text-sm font-black pt-2 border-t border-slate-800">
                <span className="text-white">الصافي المطلوب:</span>
                <span className="text-xl font-mono text-emerald-400">{netTotal.toFixed(2)} ج.م</span>
              </div>
            </div>

            {/* F. Checkout Action Button */}
            <button
              type="submit"
              disabled={submitting || cart.length === 0}
              className={`w-full py-3.5 disabled:opacity-50 text-white font-black rounded-2xl text-xs sm:text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 ${
                invoiceMode === 'work_order'
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 shadow-indigo-600/30'
                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-emerald-600/30'
              }`}
            >
              {submitting ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : invoiceMode === 'work_order' ? (
                <>
                  <Wrench className="w-4 h-4" />
                  <span>{isAdmin ? 'متابعة وتجهيز أمر الشغل (تُحفظ الفاتورة عند الحفظ) 🚀' : 'إرسال طلب أمر الشغل للمدير (تُحفظ الفاتورة عند الاعتماد) ⏳'}</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4" />
                  <span>إتمام وحفظ وطباعة الفاتورة 🖨️</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 3. Post-Sale Completed Invoice Receipt Modal                  */}
      {/* ------------------------------------------------------------- */}
      {completedInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl border border-slate-100">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div>
              <h2 className="text-lg font-black text-slate-900">
                {completedInvoice._deferredInvoice
                  ? 'تم إرسال مسودة الفاتورة وطلب تنفيذ أمر الشغل للمدير العام!'
                  : completedInvoice._workOrderRequested
                  ? 'تم حفظ الفاتورة وإرسال طلب تنفيذ أمر الشغل للمدير العام!'
                  : 'تم تسجيل فاتورة البيع بنجاح!'}
              </h2>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {completedInvoice._deferredInvoice ? `مسودة مؤقتة (${completedInvoice.invoice_number})` : completedInvoice.invoice_number}
              </p>
              {completedInvoice._workOrderRequested && (
                <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] font-bold text-amber-800">
                  {completedInvoice._deferredInvoice
                    ? '⏳ لن يتم حفظ الفاتورة أو خصم المخزون إلا بعد موافقة المدير العام وحفظ أمر الشغل.'
                    : '⏳ طلب تنفيذ أمر الشغل قيد المراجعة الآن في شاشة المدير العام للموافقة والتوجيه.'}
                </div>
              )}
            </div>

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 text-xs text-right space-y-1.5">
              <div className="flex justify-between text-slate-500">
                <span>العميل:</span>
                <span className="font-bold text-slate-800">{completedInvoice.customer_name}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>طريقة الدفع:</span>
                <span className="font-bold text-slate-800">{formatPaymentMethodSummary(completedInvoice.payment_method, completedInvoice.payment_breakdown)}</span>
              </div>
              <div className="flex justify-between text-slate-900 font-bold pt-1.5 border-t border-slate-200">
                <span>إجمالي الفاتورة:</span>
                <span className="text-emerald-700 font-black font-mono">{Number(completedInvoice.total_amount).toFixed(2)} ج.م</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2">
              {!completedInvoice._deferredInvoice && (
                <button
                  type="button"
                  onClick={() => handlePrintReceipt(completedInvoice)}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة الفاتورة والإيصال (PDF)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setCompletedInvoice(null)}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>بدء فاتورة بيع جديدة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. Barcode Camera Scanner Modal                               */}
      {/* ------------------------------------------------------------- */}
      <QRScannerModal
        isOpen={isBarcodeScannerOpen}
        onClose={() => setIsBarcodeScannerOpen(false)}
        onScan={(code) => {
          setIsBarcodeScannerOpen(false);
          handleBarcodeOrSerialScanned(code);
        }}
        title="مسح باركود المنتج أو السيريال نامبر بالكاميرا"
      />

      {/* ------------------------------------------------------------- */}
      {/* 5. In-Stock Serial Numbers Selection Modal                    */}
      {/* ------------------------------------------------------------- */}
      {serialModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-100 text-right">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">تحديد السريالات المباعة</h3>
                <p className="text-[11px] text-slate-500 font-bold">{serialModalProduct.title || serialModalProduct.product?.name}</p>
              </div>
              <button onClick={() => setSerialModalProduct(null)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-600">
              المطلوب تحديد <b className="text-emerald-700">{serialModalProduct.requiredQty || serialModalProduct.quantity}</b> سيريال من السريالات المتوفرة بالمخزن:
            </div>

            {loadingSerials ? (
              <div className="py-8 text-center text-slate-400 text-xs">جاري تحميل السريالات المتاحة...</div>
            ) : availableSerials.length === 0 ? (
              <div className="p-4 bg-amber-50 rounded-xl text-amber-800 text-xs text-center font-bold">
                لا توجد سريالات مسجلة ومتاحة لهذا الصنف حالياً بالمخزن.
              </div>
            ) : (
              <div className="max-h-[220px] overflow-y-auto space-y-1.5 pr-1 text-xs">
                {availableSerials.map(sn => {
                  const isSelected = tempSelectedSerials.includes(sn);
                  return (
                    <div
                      key={sn}
                      onClick={() => toggleSerialSelection(sn)}
                      className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        isSelected ? 'bg-indigo-50 border-indigo-500 text-indigo-950 font-bold' : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="font-mono text-xs">{sn}</span>
                      <div className={`w-4 h-4 rounded flex items-center justify-center ${isSelected ? 'bg-indigo-600 text-white' : 'border border-slate-300'}`}>
                        {isSelected && <Check className="w-3 h-3" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t text-xs">
              <span className="text-slate-500">تم تحديد: <b className="font-mono text-indigo-600">{tempSelectedSerials.length}</b> من {serialModalProduct.requiredQty || serialModalProduct.quantity}</span>
              <button
                type="button"
                onClick={saveSelectedSerials}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                اعتماد السريالات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. Quick Add Customer Modal                                   */}
      {/* ------------------------------------------------------------- */}
      {isAddCustomerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-100 text-right">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-blue-600" />
                <span>إضافة عميل جديد سريعاً</span>
              </h3>
              <button onClick={() => setIsAddCustomerOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleQuickAddCustomer} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">اسم العميل *</label>
                <input
                  type="text"
                  required
                  value={newCustData.name}
                  onChange={(e) => setNewCustData({ ...newCustData, name: e.target.value })}
                  placeholder="مثال: أ. محمد عبد الله"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">اسم المحل / النشاط التجاري</label>
                <input
                  type="text"
                  value={newCustData.business_name}
                  onChange={(e) => setNewCustData({ ...newCustData, business_name: e.target.value })}
                  placeholder="مثال: سوبر ماركت الأمانة"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">رقم الهاتف *</label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={newCustData.phone}
                    onChange={(e) => setNewCustData({ ...newCustData, phone: e.target.value })}
                    placeholder="010XXXXXXXX"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-left"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">الرصيد الافتتاحي</label>
                  <input
                    type="number"
                    step="any"
                    value={newCustData.balance}
                    onChange={(e) => setNewCustData({ ...newCustData, balance: e.target.value })}
                    placeholder="0.00"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">العنوان</label>
                <input
                  type="text"
                  value={newCustData.address}
                  onChange={(e) => setNewCustData({ ...newCustData, address: e.target.value })}
                  placeholder="مثال: شارع التحرير، الدقي"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddCustomerOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingCust}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  {submittingCust ? 'جاري الحفظ...' : 'حفظ واختيار العميل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Detailed Add Customer with Interactive Map Modal        */}
      {/* ------------------------------------------------------------- */}
      <DetailedCustomerModal
        isOpen={isDetailedCustomerModalOpen}
        onClose={() => setIsDetailedCustomerModalOpen(false)}
        onCustomerCreated={handleCustomerCreated}
      />

    </div>
  );
}