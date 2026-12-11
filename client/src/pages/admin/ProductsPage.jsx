import React, { useState, useEffect, useMemo, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import Modal from '../../components/Modal';
import StatusChangeModal from '../../components/StatusChangeModal';
import ManagerActionModal from '../../components/ManagerActionModal';
import BulkPriceUpdateModal from '../../components/BulkPriceUpdateModal';
import PriceHistoryModal from '../../components/PriceHistoryModal';
import SearchableSelect from '../../components/SearchableSelect';
import { useActionGuard } from '../../utils/actionGuard';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  Package, Plus, Search, Edit2, Trash2, ArrowUpDown, 
  AlertCircle, CheckCircle2, Wrench, Layers, Tag, Sparkles,
  FolderTree, Percent, DollarSign, Calendar, Eye, X, Clock, 
  ShieldCheck, ChevronDown, CornerDownLeft, GitBranch, ArrowRight, Building2, ArrowRightLeft, Boxes,
  Barcode, ShoppingBag, Award, Truck, Send, ShieldAlert
} from 'lucide-react';

export default function ProductsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [products, setProducts] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'product' | 'service'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [statusModalProduct, setStatusModalProduct] = useState(null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [productsPage, setProductsPage] = useState(1);
  const PRODUCTS_PAGE_SIZE = 50;

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [isSerialsModalOpen, setIsSerialsModalOpen] = useState(false);
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState(false);
  const [isBulkPriceModalOpen, setIsBulkPriceModalOpen] = useState(false);
  const [isPriceHistoryModalOpen, setIsPriceHistoryModalOpen] = useState(false);
  const [isBatchBarcodeModalOpen, setIsBatchBarcodeModalOpen] = useState(false);
  const [batchBarcodeSubmitting, setBatchBarcodeSubmitting] = useState(false);
  const [batchBarcodeStatus, setBatchBarcodeStatus] = useState(null);

  // Multi-Warehouse Transfer & Adjustment Modal State
  const [stockModalMode, setStockModalMode] = useState('transfer'); // 'transfer' | 'adjust'
  const [transferDirection, setTransferDirection] = useState('side_to_main'); // 'side_to_main' | 'main_to_side' | 'side_to_side'
  const [transferVehicleId, setTransferVehicleId] = useState('');
  const [transferToVehicleId, setTransferToVehicleId] = useState('');
  const [executeDirectTransfer, setExecuteDirectTransfer] = useState(true);
  const [transferQty, setTransferQty] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [adjustWarehouse, setAdjustWarehouse] = useState('main'); // 'main' | 'side'
  const [adjustVehicleId, setAdjustVehicleId] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [stockSubmitting, setStockSubmitting] = useState(false);

  // Current product & form state
  const [currentProduct, setCurrentProduct] = useState(null);
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    department: '',
    subcategory: '',
    category: '',
    item_type: 'product',
    unit: 'قطعة',
    unit_price: '',
    wholesale_price: '',
    price_change_reason: '',
    stock_quantity: 0,
    barcode: '',
    has_serial: false,
    status: 'active',
    status_note: '',
    bundle_items: [],
    installation_fee: '',
    installation_rep_commission: '',
    service_type: 'general',
    commission_type: 'percent',
    commission_value: '',
    commission_base: 'sales'
  });
  const [selectedBundleProductToAdd, setSelectedBundleProductToAdd] = useState('');
  const [bundleProductAddQty, setBundleProductAddQty] = useState(1);
  const [stockAdjustment, setStockAdjustment] = useState('');
  const [error, setError] = useState('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sortOrder, setSortOrder] = useState('addition_asc'); // 'addition_asc' | 'addition_desc' | 'name_asc'
  const nameInputRef = useRef(null);

  // Category modal form state
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState('category'); // 'department' | 'category'
  const [newCatParent, setNewCatParent] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [catError, setCatError] = useState('');
  const [catSubmitting, setCatSubmitting] = useState(false);
  const catNameInputRef = useRef(null);

  // Product Serials viewer state
  const [selectedProductSerials, setSelectedProductSerials] = useState([]);
  const [loadingSerials, setLoadingSerials] = useState(false);
  const [serialsSearch, setSerialsSearch] = useState('');

  // Product Discount modal state
  const [discountType, setDiscountType] = useState('percent'); // 'percent' | 'fixed'
  const [discountValue, setDiscountValue] = useState('');
  const [discountEndDate, setDiscountEndDate] = useState('');
  const [discountSubmitting, setDiscountSubmitting] = useState(false);

  // Barcode Auto Generation & Preview State
  const [isGeneratingBarcode, setIsGeneratingBarcode] = useState(false);
  const barcodeSvgRef = useRef(null);
  const [barcodeValid, setBarcodeValid] = useState(true);

  const handleAutoGenerateBarcode = async () => {
    try {
      setIsGeneratingBarcode(true);
      setError('');
      const res = await api.generateBarcode(formData.barcode || '');
      if (res.success && res.barcode) {
        setFormData(prev => ({ ...prev, barcode: res.barcode }));
      } else {
        setError(res.message || 'تعذر توليد باركود تلقائي');
      }
    } catch (e) {
      console.error('Error generating barcode:', e);
      setError(e.message || 'فشل في الاتصال بالسيرفر لتوليد الباركود');
    } finally {
      setIsGeneratingBarcode(false);
    }
  };

  const barcodeStats = useMemo(() => {
    let missing = 0;
    let duplicates = 0;
    const seen = new Set();
    for (const p of products) {
      const clean = p.barcode ? String(p.barcode).trim() : '';
      if (!clean) {
        missing++;
      } else if (seen.has(clean)) {
        duplicates++;
      } else {
        seen.add(clean);
      }
    }
    return { total: products.length, missing, duplicates, needsFix: missing + duplicates };
  }, [products]);

  const handleBatchGenerateAllBarcodes = async (mode = 'missing_and_duplicates') => {
    try {
      setBatchBarcodeSubmitting(true);
      setBatchBarcodeStatus(null);
      const res = await api.batchGenerateBarcodes({
        mode,
        overwrite_all: mode === 'all'
      });
      if (res.success) {
        setBatchBarcodeStatus({ type: 'success', text: res.message });
        await loadData();
      } else {
        setBatchBarcodeStatus({ type: 'error', text: res.message || 'فشل التوليد الجماعي للباركود' });
      }
    } catch (err) {
      setBatchBarcodeStatus({ type: 'error', text: err.message || 'تعذر توليد الباركودات تلقائياً' });
    } finally {
      setBatchBarcodeSubmitting(false);
    }
  };

  useEffect(() => {
    if (barcodeSvgRef.current && formData.barcode && formData.barcode.trim()) {
      try {
        JsBarcode(barcodeSvgRef.current, formData.barcode.trim(), {
          format: 'CODE128',
          width: 1.6,
          height: 38,
          displayValue: true,
          fontSize: 12,
          font: 'monospace',
          margin: 6,
          background: '#ffffff',
          lineColor: '#0f172a'
        });
        setBarcodeValid(true);
      } catch (err) {
        setBarcodeValid(false);
      }
    } else {
      setBarcodeValid(false);
    }
  }, [formData.barcode, isAddModalOpen, isEditModalOpen]);

  const duplicateBarcodeProduct = useMemo(() => {
    if (!formData.barcode || !formData.barcode.trim()) return null;
    const clean = formData.barcode.trim();
    return products.find(p => p.barcode === clean && p.id !== currentProduct?.id);
  }, [formData.barcode, products, currentProduct]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [prodRes, catRes, vehRes] = await Promise.all([
        api.getProducts(),
        api.getCategories ? api.getCategories() : Promise.resolve({ success: false }),
        api.getSideVehicles().catch(() => ({ success: false }))
      ]);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (catRes.success) setCategories(catRes.categories || []);
      if (vehRes.success) setVehicles(vehRes.vehicles || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Hierarchy Derivations
  const departments = useMemo(() => {
    return categories.filter(c => c.type === 'department');
  }, [categories]);

  const subcategories = useMemo(() => {
    return categories.filter(c => c.type === 'category');
  }, [categories]);

  // Subcategories grouped by Department ID
  const subcategoriesByDepartment = useMemo(() => {
    const map = {};
    departments.forEach(d => { map[d.id] = []; });
    map['unassigned'] = [];

    subcategories.forEach(s => {
      if (s.parent_id && map[s.parent_id]) {
        map[s.parent_id].push(s);
      } else {
        map['unassigned'].push(s);
      }
    });
    return map;
  }, [departments, subcategories]);

  // Subcategories available for selected department in Product Form
  const availableSubcategoriesForForm = useMemo(() => {
    if (!formData.department) return subcategories;
    const dept = departments.find(d => d.name === formData.department);
    if (!dept) return subcategories;
    return subcategories.filter(s => s.parent_id === dept.id);
  }, [formData.department, departments, subcategories]);

  const generateNextProductCode = (type = 'product', list = products) => {
    const prefix = type === 'service' ? 'SRV' : (type === 'bundle' ? 'BND' : 'PRD');
    const nums = (list || [])
      .map(p => {
        const match = (p.code || '').match(new RegExp(`^${prefix}[-_]?(\\d+)$`, 'i'));
        return match ? parseInt(match[1], 10) : null;
      })
      .filter(n => n !== null);
    
    if (nums.length > 0) {
      const maxNum = Math.max(...nums);
      return `${prefix}-${maxNum + 1}`;
    }
    return `${prefix}-${type === 'product' ? '101' : '01'}`;
  };

  const populateFormFromProduct = (product) => {
    if (!product) return;
    setCurrentProduct(product);
    setIsEditModalOpen(true);
    setIsAddModalOpen(false);
    setFormData({
      code: product.code || '',
      name: product.name || '',
      department: product.department || '',
      subcategory: product.subcategory || '',
      category: product.category || '',
      item_type: product.item_type || 'product',
      unit: product.unit || (product.item_type === 'service' ? 'خدمة' : (product.item_type === 'bundle' ? 'سلة' : 'قطعة')),
      unit_price: product.unit_price !== undefined ? product.unit_price : '',
      wholesale_price: product.wholesale_price !== null && product.wholesale_price !== undefined ? product.wholesale_price : product.unit_price,
      price_change_reason: '',
      stock_quantity: product.stock_quantity || 0,
      barcode: product.barcode || '',
      has_serial: Boolean(product.has_serial),
      status: product.status || 'active',
      status_note: product.status_note || '',
      commission_type: product.commission_type || 'percent',
      commission_value: product.commission_value !== undefined && product.commission_value !== null && Number(product.commission_value) > 0 ? String(product.commission_value) : '',
      commission_base: product.commission_base || 'sales',
      installation_fee: product.installation_fee !== undefined && product.installation_fee !== null && Number(product.installation_fee) > 0 ? String(product.installation_fee) : '',
      installation_rep_commission: product.installation_rep_commission !== undefined && product.installation_rep_commission !== null && Number(product.installation_rep_commission) > 0 ? String(product.installation_rep_commission) : '',
      service_type: product.service_type || 'general',
      bundle_items: (product.bundle_items || []).map(bi => ({
        product_id: bi.product_id,
        name: bi.name,
        code: bi.code,
        unit: bi.unit,
        unit_price: bi.unit_price,
        wholesale_price: bi.wholesale_price,
        has_serial: bi.has_serial,
        stock_quantity: bi.stock_quantity,
        quantity: bi.quantity
      }))
    });
    setSelectedBundleProductToAdd('');
    setBundleProductAddQty(1);
    setError('');
    setTimeout(() => {
      nameInputRef.current?.focus();
    }, 100);
  };

  const resetFormForNew = (keepCategory = true, list = products, explicitType = null) => {
    setCurrentProduct(null);
    setIsAddModalOpen(true);
    setIsEditModalOpen(false);
    const targetType = explicitType || formData.item_type || 'product';
    const defaultDept = departments.length > 0 ? departments[0].name : '';
    const defaultSubs = departments.length > 0 ? (subcategoriesByDepartment[departments[0].id] || []) : [];
    const defaultSub = defaultSubs.length > 0 ? defaultSubs[0].name : '';

    const nextCode = generateNextProductCode(targetType, list);

    setFormData(prev => ({
      code: nextCode,
      name: '',
      department: keepCategory && prev.department ? prev.department : defaultDept,
      subcategory: keepCategory && prev.subcategory ? prev.subcategory : defaultSub,
      category: keepCategory && prev.category ? prev.category : (defaultSub ? (defaultDept ? `${defaultDept} > ${defaultSub}` : defaultSub) : defaultDept),
      item_type: targetType,
      unit: targetType === 'service' ? 'خدمة' : (targetType === 'bundle' ? 'سلة' : 'قطعة'),
      unit_price: '',
      wholesale_price: '',
      price_change_reason: '',
      stock_quantity: 0,
      barcode: '',
      has_serial: false,
      status: 'active',
      status_note: '',
      bundle_items: [],
      installation_fee: '',
      installation_rep_commission: '',
      service_type: targetType === 'service' ? (prev.service_type || 'general') : 'general',
      commission_type: prev.commission_type || 'percent',
      commission_value: prev.commission_value || '',
      commission_base: prev.commission_base || 'sales'
    }));
    setSelectedBundleProductToAdd('');
    setBundleProductAddQty(1);
    setError('');
    setTimeout(() => {
      nameInputRef.current?.focus();
    }, 100);
  };

  const handleOpenAdd = () => {
    setSaveSuccessMsg('');
    resetFormForNew(false, products);
  };

  const handleOpenEdit = (product) => {
    setSaveSuccessMsg('');
    populateFormFromProduct(product);
  };

  const currentProdIndex = useMemo(() => {
    if (!currentProduct) return -1;
    return products.findIndex(p => p.id === currentProduct.id);
  }, [currentProduct, products]);

  const previousProductTarget = useMemo(() => {
    if (!products || products.length === 0) return null;
    if (!currentProduct) {
      // On new product form: previous product is the last product added to DB!
      return products[products.length - 1];
    }
    // On existing product: previous product is the one before it in products array
    if (currentProdIndex > 0) {
      return products[currentProdIndex - 1];
    }
    return null;
  }, [products, currentProduct, currentProdIndex]);

  const isPreviousDisabled = !previousProductTarget;

  const handlePreviousProduct = () => {
    if (!previousProductTarget) return;
    setSaveSuccessMsg('');
    populateFormFromProduct(previousProductTarget);
  };

  const handleSwitchToNew = () => {
    setSaveSuccessMsg('');
    resetFormForNew(true, products);
  };

  // Helper: auto-calculate bundle selling prices = sum(components) + installation_fee
  const computeBundleAutoPrices = (itemsList, installFeeValue) => {
    const itemsRetail = (itemsList || []).reduce((acc, bi) => {
      const prod = products.find(p => String(p.id) === String(bi.product_id)) || bi;
      return acc + ((Number(bi.quantity) || 1) * (Number(prod.unit_price) || 0));
    }, 0);
    const itemsWholesale = (itemsList || []).reduce((acc, bi) => {
      const prod = products.find(p => String(p.id) === String(bi.product_id)) || bi;
      return acc + ((Number(bi.quantity) || 1) * (Number(prod.wholesale_price || prod.unit_price) || 0));
    }, 0);
    const fee = Math.max(0, Number(installFeeValue || 0) || 0);
    return {
      unit_price: String(Math.round((itemsRetail + fee) * 100) / 100),
      wholesale_price: String(Math.round((itemsWholesale + fee) * 100) / 100)
    };
  };

  // Bundle Items Builder Handlers
  const handleAddProductToBundle = () => {
    if (!selectedBundleProductToAdd) return;
    const targetProd = products.find(p => String(p.id) === String(selectedBundleProductToAdd));
    if (!targetProd) return;

    setFormData(prev => {
      const existingIdx = (prev.bundle_items || []).findIndex(bi => String(bi.product_id) === String(targetProd.id));
      let updatedItems = [...(prev.bundle_items || [])];
      if (existingIdx > -1) {
        updatedItems[existingIdx] = {
          ...updatedItems[existingIdx],
          quantity: Number(updatedItems[existingIdx].quantity) + Number(bundleProductAddQty || 1)
        };
      } else {
        updatedItems.push({
          product_id: targetProd.id,
          name: targetProd.name,
          code: targetProd.code,
          unit: targetProd.unit,
          unit_price: targetProd.unit_price,
          wholesale_price: targetProd.wholesale_price,
          has_serial: targetProd.has_serial,
          stock_quantity: targetProd.stock_quantity,
          quantity: Number(bundleProductAddQty || 1)
        });
      }
      const autoTotals = computeBundleAutoPrices(updatedItems, prev.installation_fee);
      return { ...prev, bundle_items: updatedItems, ...autoTotals };
    });
    setSelectedBundleProductToAdd('');
    setBundleProductAddQty(1);
  };

  const handleRemoveProductFromBundle = (productId) => {
    setFormData(prev => {
      const updatedItems = (prev.bundle_items || []).filter(bi => String(bi.product_id) !== String(productId));
      const autoTotals = computeBundleAutoPrices(updatedItems, prev.installation_fee);
      return { ...prev, bundle_items: updatedItems, ...autoTotals };
    });
  };

  const handleUpdateBundleItemQty = (productId, newQty) => {
    const q = Math.max(1, Number(newQty) || 1);
    setFormData(prev => {
      const updatedItems = (prev.bundle_items || []).map(bi => {
        if (String(bi.product_id) === String(productId)) {
          return { ...bi, quantity: q };
        }
        return bi;
      });
      const autoTotals = computeBundleAutoPrices(updatedItems, prev.installation_fee);
      return { ...prev, bundle_items: updatedItems, ...autoTotals };
    });
  };

  const handleAutoPriceBundle = () => {
    const autoTotals = computeBundleAutoPrices(formData.bundle_items, formData.installation_fee);
    setFormData(prev => ({
      ...prev,
      ...autoTotals
    }));
  };

  const handleDepartmentChangeInForm = (deptName) => {
    const dept = departments.find(d => d.name === deptName);
    const subs = dept ? (subcategoriesByDepartment[dept.id] || []) : [];
    const newSub = subs.length > 0 ? subs[0].name : '';
    setFormData(prev => ({
      ...prev,
      department: deptName,
      subcategory: newSub,
      category: newSub ? (deptName ? `${deptName} > ${newSub}` : newSub) : deptName
    }));
  };

  const handleSubcategoryChangeInForm = (subName) => {
    setFormData(prev => ({
      ...prev,
      subcategory: subName,
      category: subName ? (prev.department ? `${prev.department} > ${subName}` : subName) : prev.department
    }));
  };

  const handleOpenStock = (product, defaultMode = 'transfer', defaultDirection = 'side_to_main', preferredVehicleId = '') => {
    const breakdown = Array.isArray(product?.vehicle_breakdown) ? product.vehicle_breakdown : [];
    const defaultVeh = preferredVehicleId
      ? String(preferredVehicleId)
      : (breakdown[0]?.warehouse_id ? String(breakdown[0].warehouse_id) : (vehicles[0]?.id ? String(vehicles[0].id) : ''));
    const otherVeh = vehicles.find(v => String(v.id) !== defaultVeh)?.id;

    setCurrentProduct(product);
    setStockModalMode(defaultMode);
    setTransferDirection(defaultDirection);
    setTransferVehicleId(defaultVeh);
    setTransferToVehicleId(otherVeh ? String(otherVeh) : defaultVeh);
    setExecuteDirectTransfer(isAdmin);
    setTransferQty('');
    setTransferNotes('');
    setAdjustWarehouse('main');
    setAdjustVehicleId(defaultVeh);
    setStockAdjustment('');
    setAdjustReason('');
    setError('');
    setIsStockModalOpen(true);
  };

  const handleExecuteStockTransfer = async (e) => {
    e.preventDefault();
    setError('');
    const qty = Number(transferQty);
    if (!qty || qty <= 0) {
      setError('يرجى إدخال كمية صحيحة أكبر من صفر');
      return;
    }
    if (vehicles.length > 0 && !transferVehicleId) {
      setError('يرجى اختيار العربية / المخزن الجانبي المستهدف');
      return;
    }
    if (transferDirection === 'side_to_side' && (!transferToVehicleId || transferToVehicleId === transferVehicleId)) {
      setError('يرجى اختيار عربية مستلمة مختلفة عن العربية المحول منها');
      return;
    }

    const fromWh = transferDirection === 'main_to_side' ? 'main' : 'side';
    const toWh = transferDirection === 'side_to_main' ? 'main' : 'side';

    const payload = {
      product_id: currentProduct.id,
      from_warehouse: fromWh,
      to_warehouse: toWh,
      side_warehouse_id: transferVehicleId ? Number(transferVehicleId) : null,
      to_side_warehouse_id: transferDirection === 'side_to_side'
        ? Number(transferToVehicleId)
        : (transferVehicleId ? Number(transferVehicleId) : null),
      quantity: qty,
      notes: transferNotes || (
        transferDirection === 'side_to_main'
          ? 'طلب كمية من العربية إلى المقر الرئيسي'
          : transferDirection === 'side_to_side'
          ? 'تحويل مباشر بين العربيات'
          : 'تحويل فائض من المقر الرئيسي إلى العربية'
      )
    };

    setStockSubmitting(true);
    try {
      if (isAdmin && executeDirectTransfer) {
        const res = await api.transferStock(payload);
        if (res.success) {
          setIsStockModalOpen(false);
          alert(`✅ ${res.message}`);
          loadData();
        } else {
          setError(res.message || 'فشل في تنفيذ التحويل');
        }
      } else {
        const res = await api.requestStock(payload);
        if (res.success) {
          setIsStockModalOpen(false);
          alert(`تم إرسال طلب صرف الكمية بنجاح إلى أمين المخازن للموافقة والصرف ⏳\nرقم الطلب: ${res.request?.request_number || ''}`);
          loadData();
        } else {
          setError(res.message || 'فشل في إرسال طلب الصرف');
        }
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setStockSubmitting(false);
    }
  };

  const handleOpenSerials = async (product) => {
    setCurrentProduct(product);
    setLoadingSerials(true);
    setIsSerialsModalOpen(true);
    try {
      const res = await api.getProductSerials(product.id);
      if (res.success) {
        setSelectedProductSerials(res.serials || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingSerials(false);
    }
  };

  const handleOpenDiscount = (product) => {
    setCurrentProduct(product);
    setDiscountType(product.discount_type || 'percent');
    setDiscountValue(product.discount_value > 0 ? String(product.discount_value) : '');
    setDiscountEndDate(product.discount_end_date ? product.discount_end_date.slice(0, 10) : '');
    setIsDiscountModalOpen(true);
  };

  const buildProductPayload = () => {
    const unitP = Number(formData.unit_price) || 0;
    const wholesaleP = formData.wholesale_price !== '' && formData.wholesale_price !== null && formData.wholesale_price !== undefined
      ? Number(formData.wholesale_price)
      : unitP;

    const commType = ['percent', 'fixed', 'none'].includes(formData.commission_type) ? formData.commission_type : 'percent';
    const commValue = commType === 'none' ? 0 : (Number(formData.commission_value) || 0);
    const commBase = ['sales', 'profit'].includes(formData.commission_base) ? formData.commission_base : 'sales';

    return {
      ...formData,
      has_serial: formData.item_type === 'bundle' 
        ? (formData.bundle_items.some(bi => bi.has_serial) ? 1 : 0)
        : (formData.has_serial ? 1 : 0),
      stock_quantity: formData.item_type === 'service' || formData.item_type === 'bundle' ? 0 : Number(formData.stock_quantity || 0),
      unit_price: unitP,
      wholesale_price: wholesaleP,
      commission_type: commType,
      commission_value: commValue,
      commission_base: commBase,
      installation_fee: formData.item_type === 'bundle' ? Math.max(0, Number(formData.installation_fee || 0)) : 0,
      installation_rep_commission: formData.item_type === 'bundle' ? Math.max(0, Number(formData.installation_rep_commission || 0)) : 0,
      auto_calculate_price: formData.item_type === 'bundle',
      service_type: formData.item_type === 'service' ? (formData.service_type || 'general') : 'general',
      price_change_reason: formData.price_change_reason || (currentProduct ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد')
    };
  };

  const validateProductForm = () => {
    if (!formData.code || !formData.code.trim()) {
      setError('يرجى إدخال كود الصنف');
      return false;
    }
    if (!formData.name || !formData.name.trim()) {
      setError('يرجى إدخال اسم الصنف أو الخدمة');
      return false;
    }
    if (formData.unit_price === '' || formData.unit_price === undefined || isNaN(Number(formData.unit_price))) {
      setError('يرجى إدخال سعر بيع صحيح');
      return false;
    }
    if (formData.item_type === 'bundle' && (!formData.bundle_items || formData.bundle_items.length === 0)) {
      setError('يرجى إضافة صنف واحد على الأقل داخل سلة المنتجات (الباقة)');
      return false;
    }
    return true;
  };

  const handleSaveAndNext = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setSaveSuccessMsg('');

    if (!validateProductForm()) return;

    try {
      setIsSubmitting(true);
      const payload = buildProductPayload();

      if (currentProduct) {
        // We are updating an existing/previous product!
        const res = await api.updateProduct(currentProduct.id, payload);
        if (res.success) {
          const updatedName = formData.name;
          const freshRes = await api.getProducts();
          const freshList = freshRes.products || [];
          setProducts(freshList);

          const idx = freshList.findIndex(p => p.id === currentProduct.id);
          if (idx !== -1 && idx < freshList.length - 1) {
            // Move to the next product in history
            const nextProd = freshList[idx + 1];
            populateFormFromProduct(nextProd);
            setSaveSuccessMsg(`تم تحديث بيانات الصنف (${updatedName}) بنجاح. انتقلت للصنف التالي في السجل.`);
          } else {
            // We were at the last product, so move to brand new product form!
            resetFormForNew(true, freshList);
            setSaveSuccessMsg(`تم تحديث الصنف (${updatedName}) بنجاح! جاهز الآن لإضافة صنف جديد.`);
          }
        }
      } else {
        // We are adding a brand new product!
        const res = await api.createProduct(payload);
        if (res.success) {
          const savedName = formData.name;
          const freshRes = await api.getProducts();
          const freshList = freshRes.products || [];
          setProducts(freshList);

          // Prepare form for next product:
          resetFormForNew(true, freshList, formData.item_type);
          setSaveSuccessMsg(`✅ تم حفظ الصنف "${savedName}" بنجاح! تم تفريغ النموذج لإضافة الصنف التالي مباشرة.`);
        }
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ البيانات');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAndClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setSaveSuccessMsg('');

    if (!validateProductForm()) return;

    try {
      setIsSubmitting(true);
      const payload = buildProductPayload();

      if (currentProduct) {
        const res = await api.updateProduct(currentProduct.id, payload);
        if (res.success) {
          setIsAddModalOpen(false);
          setIsEditModalOpen(false);
          setCurrentProduct(null);
          loadData();
        }
      } else {
        const res = await api.createProduct(payload);
        if (res.success) {
          setIsAddModalOpen(false);
          setIsEditModalOpen(false);
          setCurrentProduct(null);
          loadData();
        }
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء حفظ البيانات');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveProduct = handleSaveAndNext;

  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();

  const handleGuardedEditProduct = (product) => {
    runGuardedAction({
      actionType: 'edit',
      resourceName: 'منتج / صنف',
      resourceId: product.id,
      resourceTitle: product.name,
      onAuthorized: () => handleOpenEdit(product)
    });
  };

  const handleGuardedDeleteProduct = (product) => {
    runGuardedAction({
      actionType: 'delete',
      resourceName: 'منتج / صنف',
      resourceId: product.id,
      resourceTitle: product.name,
      onAuthorized: () => handleDeleteProduct(product.id)
    });
  };

  const handleDeleteProduct = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الصنف/الخدمة نهائياً؟')) return;
    try {
      const res = await api.deleteProduct(id);
      if (res.success) {
        loadData();
      } else {
        alert(res.message || 'فشل في حذف الصنف');
      }
    } catch (err) {
      const msg = err.message || 'فشل في حذف الصنف';
      if (msg.includes('فاتورة') || msg.includes('سجلات') || msg.includes('مرتجع') || err.data?.canDeactivate) {
        const wantDeactivate = window.confirm(
          `${msg}\n\nهل ترغب في تعطيل الصنف وتغيير حالته إلى "غير نشط" لمنع بيعه وإخفائه من التطبيق؟`
        );
        if (wantDeactivate) {
          try {
            await api.updateProductStatus(id, {
              status: 'inactive',
              status_note: 'تم إيقاف وتجميد الصنف بعد تعذر حذفه لارتباطه بفواتير سابقة'
            });
            loadData();
            alert('تم تعطيل الصنف بنجاح ولم يعد متاحاً للبيع أو للمناديب.');
          } catch (deactErr) {
            alert(deactErr.message || 'فشل في تعطيل الصنف');
          }
        }
      } else {
        alert(msg);
      }
    }
  };

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    setError('');
    const adj = Number(stockAdjustment);
    if (!adj || adj === 0) {
      setError('يرجى إدخال مقدار التعديل (+ للإضافة أو - للعجز)');
      return;
    }

    setStockSubmitting(true);
    try {
      const res = await api.adjustWarehouseStock({
        product_id: currentProduct.id,
        warehouse: adjustWarehouse,
        side_warehouse_id: adjustWarehouse === 'side' && adjustVehicleId ? Number(adjustVehicleId) : null,
        adjustment: adj,
        reason: adjustReason || 'تسوية يدوية من لوحة الإدارة'
      });
      if (res.success) {
        setIsStockModalOpen(false);
        loadData();
      } else {
        setError(res.message || 'خطأ في تعديل الرصيد');
      }
    } catch (err) {
      setError(err.message || 'خطأ في تعديل الرصيد');
    } finally {
      setStockSubmitting(false);
    }
  };

  // Category Management Handlers
  const handleQuickAddSubcategoryForDept = (deptId) => {
    setNewCatType('category');
    setNewCatParent(String(deptId));
    setCatError('');
    if (catNameInputRef.current) {
      catNameInputRef.current.focus();
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    setCatError('');
    if (!newCatName.trim()) return;

    if (newCatType === 'category' && !newCatParent) {
      setCatError('يرجى اختيار القسم الرئيسي الذي تندرج تحته هذه الفئة الفرعية');
      return;
    }

    setCatSubmitting(true);
    try {
      const res = await api.createCategory({
        name: newCatName.trim(),
        type: newCatType,
        parent_id: newCatType === 'category' && newCatParent ? Number(newCatParent) : null,
        description: newCatDesc.trim()
      });
      if (res.success) {
        setNewCatName('');
        setNewCatDesc('');
        const updated = await api.getCategories();
        if (updated.success) setCategories(updated.categories || []);
      } else {
        setCatError(res.message || 'فشل في إضافة القسم');
      }
    } catch (err) {
      setCatError(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setCatSubmitting(false);
    }
  };

  const handleDeleteCategory = async (catId) => {
    if (!window.confirm('هل تريد بالتأكيد حذف هذا القسم/الفئة؟')) return;
    try {
      const res = await api.deleteCategory(catId);
      if (res.success) {
        const updated = await api.getCategories();
        if (updated.success) setCategories(updated.categories || []);
      }
    } catch (err) {
      alert(err.message || 'فشل في حذف الفئة');
    }
  };

  // Discount Handlers
  const handleSaveDiscount = async (e) => {
    e.preventDefault();
    setDiscountSubmitting(true);
    try {
      const val = Number(discountValue) || 0;
      const res = await api.updateProductDiscount(currentProduct.id, {
        discount_type: val > 0 ? discountType : null,
        discount_value: val,
        discount_end_date: val > 0 ? (discountEndDate || null) : null
      });
      if (res.success) {
        setIsDiscountModalOpen(false);
        loadData();
      }
    } catch (err) {
      alert(err.message || 'فشل في حفظ الخصم');
    } finally {
      setDiscountSubmitting(false);
    }
  };

  const handleClearDiscount = async () => {
    setDiscountSubmitting(true);
    try {
      const res = await api.updateProductDiscount(currentProduct.id, {
        discount_type: null,
        discount_value: 0,
        discount_end_date: null
      });
      if (res.success) {
        setIsDiscountModalOpen(false);
        loadData();
      }
    } catch (err) {
      alert(err.message || 'فشل في إلغاء الخصم');
    } finally {
      setDiscountSubmitting(false);
    }
  };

  // Filtered Products
  
  // Products that are low in main branch but available in side warehouse
  const lowStockWithSideAlerts = useMemo(() => {
    return products.filter(p => 
      p.item_type === 'product' && 
      p.stock_quantity <= (p.min_stock || 5) && 
      (Number(p.side_stock_quantity) || 0) > 0
    );
  }, [products]);

  const statusCounts = useMemo(() => {
    return {
      all: products.length,
      active: products.filter(p => (p.status || 'active') === 'active').length,
      inactive: products.filter(p => p.status === 'inactive').length
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const list = products.filter((p) => {
      const q = (debouncedSearch || '').trim().toLowerCase();
      const matchesSearch = !q || 
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.code && p.code.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.department && p.department.toLowerCase().includes(q)) ||
        (p.subcategory && p.subcategory.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q));

      const matchesType = typeFilter === 'all' 
        || (typeFilter === 'product' && (!p.item_type || p.item_type === 'product'))
        || p.item_type === typeFilter;
      
      let matchesCategory = true;
      if (selectedCategoryFilter !== 'all') {
        matchesCategory = p.department === selectedCategoryFilter || 
                          p.subcategory === selectedCategoryFilter || 
                          p.category === selectedCategoryFilter ||
                          (p.category && p.category.includes(selectedCategoryFilter));
      }

      const status = p.status || 'active';
      const matchesStatus = statusFilter === 'all' || status === statusFilter;

      return matchesSearch && matchesType && matchesCategory && matchesStatus;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'addition_asc') return (a.id || 0) - (b.id || 0);
      if (sortOrder === 'addition_desc') return (b.id || 0) - (a.id || 0);
      if (sortOrder === 'name_asc') return (a.name || '').localeCompare(b.name || '', 'ar');
      return 0;
    });
  }, [products, debouncedSearch, typeFilter, selectedCategoryFilter, statusFilter, sortOrder]);

  // Rendering every product at once (and an O(n) includes() per row) froze phones. Only the
  // current page is mounted, and selection lookups use a Set.
  const productsTotalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PAGE_SIZE));
  const safeProductsPage = Math.min(productsPage, productsTotalPages);
  const pagedProducts = useMemo(
    () => filteredProducts.slice((safeProductsPage - 1) * PRODUCTS_PAGE_SIZE, safeProductsPage * PRODUCTS_PAGE_SIZE),
    [filteredProducts, safeProductsPage]
  );
  const selectedProductIdSet = useMemo(() => new Set(selectedProductIds.map(Number)), [selectedProductIds]);

  // Serials Filtered
  const filteredSerials = useMemo(() => {
    return selectedProductSerials.filter(s => {
      if (!serialsSearch) return true;
      const q = serialsSearch.toLowerCase();
      return s.serial_number?.toLowerCase().includes(q) ||
             s.sold_invoice_number?.toLowerCase().includes(q) ||
             s.customer_name?.toLowerCase().includes(q);
    });
  }, [selectedProductSerials, serialsSearch]);

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">المنتجات والخدمات والمخزون</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              هيكلة الأقسام والفئات المندرجة، تتبع السيريالات، والخصومات المؤقتة
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            onClick={() => setIsPriceHistoryModalOpen(true)}
            className="flex-1 sm:flex-none px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            title="عرض تواريخ وسجلات تعديل الأسعار السابقة"
          >
            <Clock className="w-4 h-4 text-slate-500" />
            <span>سجل الأسعار 📜</span>
          </button>

          <button
            onClick={() => setIsBulkPriceModalOpen(true)}
            className="flex-1 sm:flex-none px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            title="زيادة أو خفض الأسعار جماعياً لجميع المنتجات أو قسم أو المحدد"
          >
            <DollarSign className="w-4 h-4 text-emerald-600" />
            <span>تعديل الأسعار جماعياً ⚡</span>
          </button>

          <button
            onClick={() => setIsCatModalOpen(true)}
            className="flex-1 sm:flex-none px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
          >
            <FolderTree className="w-4 h-4 text-indigo-600" />
            <span>إدارة الأقسام والفئات 📁</span>
          </button>

          <button
            onClick={() => {
              setBatchBarcodeStatus(null);
              setIsBatchBarcodeModalOpen(true);
            }}
            className="flex-1 sm:flex-none px-3.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            title="توليد باركود تلقائي ومختلف لكل المنتجات والخدمات والسلات دفعة واحدة"
          >
            <Barcode className="w-4 h-4 text-amber-600" />
            <span>توليد باركود تلقائي 🏷️</span>
            {barcodeStats.needsFix > 0 && (
              <span className="bg-amber-600 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                {barcodeStats.needsFix}
              </span>
            )}
          </button>

          <button
            onClick={handleOpenAdd}
            className="flex-1 sm:flex-none px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة صنف أو خدمة</span>
          </button>
        </div>
      </div>

      {/* 2. Search & Filter Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="بحث بالاسم، الكود، الباركود، القسم، أو الفئة..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pr-10 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto flex-wrap">
          {/* Status Filter */}
          <div className="flex bg-slate-100 p-1 rounded-2xl shrink-0">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              الكل ({statusCounts.all})
            </button>
            <button
              onClick={() => setStatusFilter('active')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 ${
                statusFilter === 'active' ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>نشط ({statusCounts.active})</span>
            </button>
            <button
              onClick={() => setStatusFilter('inactive')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 ${
                statusFilter === 'inactive' ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
              <span>غير نشط ({statusCounts.inactive})</span>
            </button>
          </div>

          {/* Type Filter */}
          <div className="flex bg-slate-100 p-1 rounded-2xl shrink-0">
            <button
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                typeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              الكل ({products.length})
            </button>
            <button
              onClick={() => setTypeFilter('product')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                typeFilter === 'product' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              منتجات ({products.filter(p => !p.item_type || p.item_type === 'product').length})
            </button>
            <button
              onClick={() => setTypeFilter('service')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                typeFilter === 'service' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              خدمات صيانة ({products.filter(p => p.item_type === 'service').length})
            </button>
            <button
              onClick={() => setTypeFilter('bundle')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 ${
                typeFilter === 'bundle' ? 'bg-white text-purple-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <span>🧺 سلات وباقات ({products.filter(p => p.item_type === 'bundle').length})</span>
            </button>
          </div>

          {/* Grouped Category & Department Dropdown */}
          <select
            value={selectedCategoryFilter}
            onChange={(e) => setSelectedCategoryFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">كل الأقسام والفئات</option>
            {departments.length > 0 && (
              <optgroup label="🏢 الأقسام الرئيسية">
                {departments.map(d => (
                  <option key={d.id} value={d.name}>🏢 {d.name}</option>
                ))}
              </optgroup>
            )}
            {subcategories.length > 0 && (
              <optgroup label="🏷️ الفئات الفرعية">
                {subcategories.map(s => (
                  <option key={s.id} value={s.name}>🏷️ {s.name} {s.parent_name ? `(تابع لـ ${s.parent_name})` : ''}</option>
                ))}
              </optgroup>
            )}
          </select>

          {/* Sort Order Selector */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-2xl shadow-2xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
              title="ترتيب عرض الأصناف"
            >
              <option value="addition_asc">ترتيب الإضافة (من الأقدم للأحدث ⏳)</option>
              <option value="addition_desc">ترتيب الإضافة (من الأحدث للأقدم ⚡)</option>
              <option value="name_asc">ترتيب أبجدي (أ - ي)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Selection Action Banner */}
      {selectedProductIds.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 px-4 flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-blue-900 shadow-xs animate-fadeIn">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs">
              {selectedProductIds.length}
            </span>
            <span>أصناف محددة لتعديل الأسعار</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsBulkPriceModalOpen(true)}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>تعديل أسعار المحدد ({selectedProductIds.length})</span>
            </button>
            <button
              onClick={() => setSelectedProductIds([])}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-xs font-bold cursor-pointer"
            >
              إلغاء التحديد
            </button>
          </div>
        </div>
      )}

      {/* 3. Products Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs font-bold">جاري تحميل قائمة الأصناف...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center">
            <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-700">لا توجد منتجات مطابقة</div>
            <p className="text-xs text-slate-400 mt-1">جرب تغيير شروط البحث أو الفرز</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200/80">
                <tr>
                  <th className="py-3 px-3 text-center w-10">
                    <input
                      type="checkbox"
                      checked={filteredProducts.length > 0 && selectedProductIds.length === filteredProducts.length}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedProductIds(filteredProducts.map(p => p.id));
                        } else {
                          setSelectedProductIds([]);
                        }
                      }}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                      title="تحديد الكل"
                    />
                  </th>
                  <th className="py-3 px-2 text-center w-8 text-slate-400">#</th>
                  <th className="py-3 px-4">الكود / الباركود</th>
                  <th className="py-3 px-4">الاسم والقسم والفئة المندرجة</th>
                  <th className="py-3 px-3 text-center">الحالة</th>
                  <th className="py-3 px-4 text-center">سعر القطاعي</th>
                  <th className="py-3 px-4 text-center">سعر الجملة</th>
                  <th className="py-3 px-4 text-center">عمولة الموظف 💼</th>
                  <th className="py-3 px-4 text-center">الخصم المؤقت ⚡</th>
                  <th className="py-3 px-4 text-center">السيريال نامبر</th>
                  <th className="py-3 px-4 text-center">رصيد المخزن</th>
                  <th className="py-3 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedProducts.map((p, index) => {
                  const rowNumber = (safeProductsPage - 1) * PRODUCTS_PAGE_SIZE + index + 1;
                  const isService = p.item_type === 'service';
                  const isLowStock = !isService && p.stock_quantity <= 5;
                  const isOutOfStock = !isService && p.stock_quantity === 0;
                  const isSelected = selectedProductIdSet.has(Number(p.id));
                  const wholesalePrice = p.wholesale_price !== null && p.wholesale_price !== undefined ? Number(p.wholesale_price) : Number(p.unit_price);

                  // Active discount check
                  const hasDiscount = p.discount_value > 0;
                  const isDiscountExpired = p.discount_end_date && new Date(p.discount_end_date) < new Date();
                  const isPromoActive = hasDiscount && !isDiscountExpired;

                  let discountedPrice = p.unit_price;
                  if (isPromoActive) {
                    if (p.discount_type === 'percent') {
                      discountedPrice = Math.max(0, p.unit_price * (1 - p.discount_value / 100));
                    } else {
                      discountedPrice = Math.max(0, p.unit_price - p.discount_value);
                    }
                  }

                  return (
                    <tr key={p.id} className={`hover:bg-slate-50/70 transition-colors ${isSelected ? 'bg-blue-50/40' : ''}`}>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedProductIds(prev => [...prev, p.id]);
                            } else {
                              setSelectedProductIds(prev => prev.filter(id => id !== p.id));
                            }
                          }}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                      </td>

                      <td className="py-3 px-2 text-center text-slate-400 font-mono text-[11px] font-bold">
                        {rowNumber}
                      </td>

                      <td className="py-3 px-4 font-mono font-bold text-slate-600">
                        <div>{p.code}</div>
                        {p.barcode && (
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            باركود: {p.barcode}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 text-sm">{p.name}</div>
                        
                        {/* Hierarchical Department & Subcategory Badges */}
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {p.department && (
                            <span className="text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-full font-bold flex items-center gap-0.5">
                              <span>🏢 {p.department}</span>
                            </span>
                          )}
                          {p.department && p.subcategory && (
                            <span className="text-slate-400 text-[10px]">‹</span>
                          )}
                          {p.subcategory ? (
                            <span className="text-[10px] text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full font-medium flex items-center gap-0.5">
                              <span>🏷️ {p.subcategory}</span>
                            </span>
                          ) : (!p.department && p.category && (
                            <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full inline-block">
                              {p.category}
                            </span>
                          ))}
                          {isService ? (
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                              p.service_type === 'maintenance' ? 'text-indigo-700 bg-indigo-50 border-indigo-200' :
                              p.service_type === 'setup' ? 'text-purple-700 bg-purple-50 border-purple-200' :
                              p.service_type === 'installation' ? 'text-emerald-700 bg-emerald-50 border-emerald-200' :
                              'text-amber-700 bg-amber-50 border-amber-200'
                            }`}>
                              {p.service_type === 'maintenance' ? '🔧 خدمة صيانة' :
                               p.service_type === 'setup' ? '📦 خدمة تجهيزات' :
                               p.service_type === 'installation' ? '🛠️ خدمة تركيب' :
                               '⚙️ خدمة عامة'}
                            </span>
                          ) : p.item_type === 'bundle' ? (
                            <>
                              <span className="text-[10px] text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                                <ShoppingBag className="w-3 h-3 text-purple-600" />
                                <span>سلة منتجات ({p.bundle_items?.length || 0} أصناف)</span>
                              </span>
                              {Number(p.installation_fee || 0) > 0 && (
                                <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                                  🛠️ تركيب: {Number(p.installation_fee).toLocaleString()} ج.م
                                </span>
                              )}
                              {Number(p.installation_rep_commission || 0) > 0 && (
                                <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-bold">
                                  👷 عمولة المندوب: {Number(p.installation_rep_commission).toLocaleString()} ج.م
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full font-bold">
                              منتج مادي
                            </span>
                          )}
                        </div>

                        {/* Bundle Contents Preview */}
                        {p.item_type === 'bundle' && p.bundle_items && p.bundle_items.length > 0 && (
                          <div className="mt-1.5 p-2 bg-purple-50/60 rounded-xl border border-purple-100 text-[11px] text-purple-900 flex flex-wrap gap-1 items-center">
                            <span className="font-bold text-purple-950">محتويات السلة:</span>
                            {p.bundle_items.map((bi, biIdx) => (
                              <span key={biIdx} className="bg-white px-2 py-0.5 rounded-lg border border-purple-200/60 font-mono text-[10px] text-slate-700 font-bold flex items-center gap-1">
                                <span>{bi.quantity} × {bi.name}</span>
                                {Boolean(bi.has_serial) && <span className="text-[9px] text-indigo-600 bg-indigo-50 px-1 rounded">سيريال</span>}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Status Column */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => setStatusModalProduct(p)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-all shadow-2xs hover:scale-105 cursor-pointer ${
                            (p.status || 'active') === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          }`}
                          title="اضغط لتغيير حالة الصنف (نشط / غير نشط) مع تسجيل السبب"
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${ (p.status || 'active') === 'active' ? 'bg-emerald-500' : 'bg-rose-500' }`} />
                          <span>{(p.status || 'active') === 'active' ? 'نشط' : 'غير نشط'}</span>
                        </button>
                        {p.status_note && (
                          <div className="text-[10px] text-slate-500 mt-1 max-w-[120px] truncate mx-auto" title={p.status_note}>
                            {p.status_note}
                          </div>
                        )}
                      </td>

                      {/* Retail Price */}
                      <td className="py-3 px-4 text-center">
                        <div className={`font-bold font-mono text-sm ${isPromoActive ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                          {p.unit_price} ج.م
                        </div>
                        {isPromoActive && (
                          <div className="font-black font-mono text-emerald-600 text-sm">
                            {discountedPrice.toFixed(2)} ج.م
                          </div>
                        )}
                        <span className="text-[10px] text-slate-400">/ {p.unit}</span>
                      </td>

                      {/* Wholesale Price */}
                      <td className="py-3 px-4 text-center">
                        <div className="font-bold font-mono text-sm text-blue-700 bg-blue-50/70 border border-blue-200/60 rounded-xl px-2 py-0.5 inline-block">
                          {wholesalePrice.toFixed(2)} ج.م
                        </div>
                        <div className="text-[10px] text-blue-500 font-bold mt-0.5">
                          {wholesalePrice < p.unit_price ? `(أقل ${(p.unit_price - wholesalePrice).toFixed(1)} ج.م)` : 'نفس القطاعي'}
                        </div>
                      </td>

                      {/* Employee Commission Column */}
                      <td className="py-3 px-4 text-center">
                        {p.commission_value > 0 && p.commission_type !== 'none' ? (
                          <div className="inline-flex flex-col items-center">
                            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1 shadow-2xs ${
                              p.commission_type === 'fixed'
                                ? 'bg-amber-50 text-amber-800 border-amber-300'
                                : p.commission_base === 'profit'
                                ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            }`}>
                              <Award className="w-3 h-3 text-amber-600" />
                              <span>
                                {p.commission_value} {p.commission_type === 'fixed' ? 'ج.م' : '%'}
                                {p.commission_type === 'percent' && (
                                  <span className="text-[9px] mr-0.5 font-normal">
                                    ({p.commission_base === 'profit' ? 'من المكسب' : 'من المبيعات'})
                                  </span>
                                )}
                              </span>
                            </span>
                            {p.commission_type === 'percent' && p.unit_price > 0 && (() => {
                              const basis = p.commission_base === 'profit'
                                ? Math.max(0, Number(p.unit_price) - Number(p.purchase_price || 0))
                                : Number(p.unit_price);
                              return (
                                <span className="text-[9px] font-mono text-slate-400 mt-0.5">
                                  (~{((basis * Number(p.commission_value)) / 100).toFixed(1)} ج.م)
                                </span>
                              );
                            })()}
                          </div>
                        ) : (
                          <span className="text-slate-300 text-xs font-medium">بدون عمولة</span>
                        )}
                      </td>

                      {/* Temporary Promotion / Discount Column */}
                      <td className="py-3 px-4 text-center">
                        {isPromoActive ? (
                          <div className="inline-flex flex-col items-center">
                            <span className="px-2.5 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-full font-bold text-[10px] flex items-center gap-1 shadow-2xs">
                              <Sparkles className="w-3 h-3 text-rose-500" />
                              <span>خصم {p.discount_value} {p.discount_type === 'percent' ? '%' : 'ج.م'}</span>
                            </span>
                            {p.discount_end_date && (
                              <span className="text-[9px] text-slate-400 mt-0.5">
                                حتى {new Date(p.discount_end_date).toLocaleDateString('ar-EG')}
                              </span>
                            )}
                            <button
                              onClick={() => handleOpenDiscount(p)}
                              className="text-[10px] text-blue-600 hover:underline mt-0.5 cursor-pointer font-bold"
                            >
                              تعديل الخصم
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleOpenDiscount(p)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-500 rounded-xl text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            + إضافة خصم
                          </button>
                        )}
                      </td>

                      {/* Serial Tracking Column */}
                      <td className="py-3 px-4 text-center">
                        {p.has_serial ? (
                          <button
                            onClick={() => handleOpenSerials(p)}
                            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-[11px] font-bold transition-colors flex items-center justify-center gap-1 mx-auto cursor-pointer"
                          >
                            <Tag className="w-3 h-3 text-indigo-600" />
                            <span>السيريالات 🏷️</span>
                          </button>
                        ) : (
                          <span className="text-slate-300 text-xs">-</span>
                        )}
                      </td>

                      {/* Stock Quantity */}
                      <td className="py-3 px-4 text-center">
                        {isService ? (
                          <span className="text-slate-400 text-xs">خدمة (غير محدود)</span>
                        ) : p.item_type === 'bundle' ? (
                          <div className="flex flex-col items-center">
                            <span className={`font-mono font-bold px-2.5 py-0.5 rounded-full text-xs ${
                              p.stock_quantity === 0 ? 'bg-rose-100 text-rose-800' : 'bg-purple-100 text-purple-800'
                            }`} title="الرصيد المتاح من السلة بناءً على توفر مكوناتها بالمخزن">
                              🧺 {p.stock_quantity} سلة متاحة
                            </span>
                            <span className="text-[10px] text-slate-400 mt-0.5">بحسب مكوناتها بالمخزن</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-1">
                            <div className="flex items-center justify-center gap-1.5">
                              <span className={`font-mono font-bold px-2.5 py-0.5 rounded-full text-xs ${
                                isOutOfStock 
                                  ? 'bg-rose-100 text-rose-800' 
                                  : isLowStock 
                                  ? 'bg-amber-100 text-amber-800' 
                                  : 'bg-slate-100 text-slate-800'
                              }`} title="رصيد المقر الرئيسي المتاح للبيع المباشر والمناديب">
                                🏢 {p.stock_quantity} {p.unit}
                              </span>
                              <button
                                onClick={() => handleOpenStock(p)}
                                title="تحويل أو تسوية الرصيد"
                                className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                              >
                                <ArrowUpDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {Number(p.side_stock_quantity) > 0 && (
                              <div className="flex flex-wrap items-center justify-center gap-1">
                                {(p.vehicle_breakdown && p.vehicle_breakdown.length > 0) ? (
                                  p.vehicle_breakdown.map(vb => (
                                    <button
                                      key={vb.warehouse_id}
                                      onClick={() => handleOpenStock(p, 'transfer', 'side_to_main', String(vb.warehouse_id))}
                                      className="text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-md flex items-center gap-1 font-mono transition-colors cursor-pointer border border-indigo-200/70"
                                      title={`اضغط لتحويل كمية من ${vb.vehicle_name}`}
                                    >
                                      <span>🚐 {vb.vehicle_name}: {vb.quantity}</span>
                                      <ArrowRight className="w-2.5 h-2.5 rotate-180" />
                                    </button>
                                  ))
                                ) : (
                                  <button
                                    onClick={() => handleOpenStock(p, 'transfer', 'side_to_main')}
                                    className="text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-md flex items-center gap-1 font-mono transition-colors cursor-pointer"
                                    title="اضغط لتحويل كمية من المخزن الجانبي للمقر الرئيسي"
                                  >
                                    <span>🏬 مخزن: {p.side_stock_quantity}</span>
                                    <ArrowRight className="w-2.5 h-2.5 rotate-180" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleGuardedEditProduct(p)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                            title="تعديل بيانات المنتج"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleGuardedDeleteProduct(p)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {productsTotalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 text-xs">
                <span className="text-slate-500 font-semibold">
                  عرض {pagedProducts.length} من {filteredProducts.length} صنف — صفحة {safeProductsPage} من {productsTotalPages}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                    disabled={safeProductsPage <= 1}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductsPage((p) => Math.min(productsTotalPages, p + 1))}
                    disabled={safeProductsPage >= productsTotalPages}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL 1: ADD / EDIT PRODUCT */}
      <Modal
        isOpen={isAddModalOpen || isEditModalOpen}
        onClose={() => { setIsAddModalOpen(false); setIsEditModalOpen(false); setCurrentProduct(null); setSaveSuccessMsg(''); }}
        title={currentProduct ? `تعديل صنف: ${currentProduct.code} - ${currentProduct.name}` : 'إضافة صنف أو خدمة جديدة (الوضع المتتابع)'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveAndNext} className="space-y-4 text-xs">
          {/* Success Banner */}
          {saveSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-2xl flex items-center justify-between gap-2 text-xs font-bold shadow-xs animate-fadeIn">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{saveSuccessMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setSaveSuccessMsg('')}
                className="text-emerald-500 hover:text-emerald-700 text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Previous Product Mode Banner */}
          {currentProduct && (
            <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 rounded-2xl flex items-center justify-between gap-2 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="text-base shrink-0">↩️</span>
                <div className="text-[11px] leading-tight">
                  <span className="font-bold">استعراض وتعديل الصنف السابق: </span>
                  <strong className="font-mono underline text-amber-950">{currentProduct.code} - {currentProduct.name}</strong>
                  {currentProdIndex !== -1 && (
                    <span className="text-[10px] text-amber-700 mr-1.5 font-bold">({currentProdIndex + 1} من {products.length})</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSwitchToNew}
                className="px-2.5 py-1 bg-amber-200 hover:bg-amber-300 text-amber-950 rounded-xl font-bold text-[11px] shrink-0 cursor-pointer transition-colors shadow-2xs"
              >
                + صنف جديد ✨
              </button>
            </div>
          )}

          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Type Selector */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">نوع الصنف *</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextCode = !currentProduct ? generateNextProductCode('product', products) : formData.code;
                  setFormData({ ...formData, item_type: 'product', code: nextCode, unit: formData.unit === 'خدمة' || formData.unit === 'سلة' ? 'قطعة' : formData.unit });
                }}
                className={`p-2.5 rounded-xl border flex flex-col sm:flex-row items-center justify-center gap-1.5 font-bold transition-all cursor-pointer ${
                  formData.item_type === 'product'
                    ? 'border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Package className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-[11px]">منتج مادي</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextCode = !currentProduct ? generateNextProductCode('service', products) : formData.code;
                  setFormData({ ...formData, item_type: 'service', code: nextCode, unit: 'خدمة' });
                }}
                className={`p-2.5 rounded-xl border flex flex-col sm:flex-row items-center justify-center gap-1.5 font-bold transition-all cursor-pointer ${
                  formData.item_type === 'service'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Wrench className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-[11px]">خدمة (صيانة / تجهيزات)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextCode = !currentProduct ? generateNextProductCode('bundle', products) : formData.code;
                  setFormData({ ...formData, item_type: 'bundle', code: nextCode, unit: 'سلة' });
                }}
                className={`p-2.5 rounded-xl border flex flex-col sm:flex-row items-center justify-center gap-1.5 font-bold transition-all cursor-pointer ${
                  formData.item_type === 'bundle'
                    ? 'border-purple-600 bg-purple-50 text-purple-800 ring-2 ring-purple-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ShoppingBag className="w-4 h-4 text-purple-600 shrink-0" />
                <span className="text-[11px]">سلة منتجات</span>
              </button>
            </div>

            {formData.item_type === 'service' && (
              <div className="mt-2.5 p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-2">
                <label className="block text-[11px] font-bold text-indigo-950">
                  تصنيف الخدمة في جداول أوامر الشغل (الصيانة والتجهيزات):
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {[
                    { id: 'maintenance', label: '🔧 خدمة صيانة' },
                    { id: 'setup', label: '📦 خدمة تجهيزات' },
                    { id: 'installation', label: '🛠️ خدمة تركيب' },
                    { id: 'general', label: '⚙️ عامة (الكل)' }
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setFormData({ ...formData, service_type: st.id })}
                      className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        (formData.service_type || 'general') === st.id
                          ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                          : 'bg-white border-indigo-200 text-slate-700 hover:bg-indigo-100/60'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">الكود التعريفي *</label>
              <input
                type="text"
                required
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                  <Barcode className="w-3.5 h-3.5 text-indigo-600" />
                  <span>الباركود (Barcode)</span>
                </label>
                <button
                  type="button"
                  onClick={handleAutoGenerateBarcode}
                  disabled={isGeneratingBarcode}
                  className="text-[10px] bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 transition-colors cursor-pointer border border-indigo-200"
                  title="توليد باركود فريد قياسي تلقائياً"
                >
                  <Sparkles className={`w-3 h-3 text-amber-500 ${isGeneratingBarcode ? 'animate-spin' : ''}`} />
                  <span>{isGeneratingBarcode ? 'جاري التوليد...' : '⚡ توليد تلقائي'}</span>
                </button>
              </div>
              <div className="relative">
                <input
                  type="text"
                  placeholder="أدخل يدوياً أو امسح بالماسح أو اضغط توليد تلقائي"
                  value={formData.barcode}
                  onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                  className={`w-full p-2 bg-slate-50 border rounded-xl font-mono text-xs ${
                    duplicateBarcodeProduct ? 'border-amber-400 bg-amber-50/40 text-amber-900' : 'border-slate-200'
                  }`}
                />
                {formData.barcode && (
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, barcode: '' })}
                    className="absolute left-2 top-2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                    title="مسح"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Barcode Duplicate Warning */}
          {duplicateBarcodeProduct && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-800">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                تنبيه: هذا الباركود مستخدم بالفعل للصنف <strong>({duplicateBarcodeProduct.name})</strong> بالكود: {duplicateBarcodeProduct.code}
              </span>
            </div>
          )}

          {/* Barcode Live Preview Card */}
          {formData.barcode && formData.barcode.trim() && (
            <div className="p-2.5 bg-white border border-slate-200 rounded-xl flex flex-col items-center justify-center space-y-1 shadow-xs">
              <div className="flex items-center justify-between w-full text-[10px] text-slate-500 font-bold px-1">
                <span className="flex items-center gap-1 text-slate-600">
                  <Barcode className="w-3.5 h-3.5 text-indigo-600" />
                  <span>معاينة حية للملصق:</span>
                </span>
                <span className="text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>جاهز للقراءة والطباعة</span>
                </span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100 flex items-center justify-center w-full overflow-x-auto">
                <svg ref={barcodeSvgRef} className="max-w-full"></svg>
              </div>
            </div>
          )}

          {/* Hierarchical Department & Subcategory Selection */}
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                <FolderTree className="w-3.5 h-3.5 text-indigo-600" />
                <span>القسم الرئيسي والفئة الفرعية المندرجة:</span>
              </label>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(true)}
                className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>إضافة قسم/فئة جديدة</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-slate-500 font-bold block mb-1">1. القسم الرئيسي 🏢</label>
                <select
                  value={formData.department}
                  onChange={(e) => handleDepartmentChangeInForm(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-indigo-900 outline-none focus:border-indigo-500"
                >
                  <option value="">-- بدون قسم رئيسي --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.name}>🏢 {d.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-bold block mb-1">2. الفئة الفرعية المندرجة 🏷️</label>
                <select
                  value={formData.subcategory}
                  onChange={(e) => handleSubcategoryChangeInForm(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="">-- بدون فئة فرعية --</option>
                  {availableSubcategoriesForForm.map(s => (
                    <option key={s.id} value={s.name}>🏷️ {s.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم الصنف أو الخدمة أو السلة *</label>
            <input
              ref={nameInputRef}
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder={formData.item_type === 'bundle' ? 'مثال: سلة التوفير (2 ريسيفر + شاحن)' : 'اسم الصنف أو الخدمة'}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
            />
          </div>

          {/* Bundle Items Builder (when item_type is bundle) */}
          {formData.item_type === 'bundle' && (
            <div className="p-4 bg-purple-50/70 rounded-3xl border border-purple-200/90 space-y-3.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-xs text-purple-950">
                  <div className="w-6 h-6 rounded-lg bg-purple-600 text-white flex items-center justify-center shadow-xs">
                    <ShoppingBag className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span>محتويات وأصناف السلة</span>
                    <span className="text-[10px] text-purple-600 font-normal mr-1">
                      ({formData.bundle_items?.length || 0} أصناف مضافة)
                    </span>
                  </div>
                </div>
                {(formData.bundle_items?.length || 0) > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoPriceBundle}
                    className="text-[10px] bg-purple-100 hover:bg-purple-200 text-purple-800 font-bold px-2.5 py-1 rounded-xl transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    title="حساب سعر بيع السلة من مجموع أسعار الأصناف بداخلها"
                  >
                    <span>⚡ تسعير تلقائي من مجموع الأصناف</span>
                  </button>
                )}
              </div>

              {/* Product Picker with SearchableSelect */}
              <div className="bg-white p-3 rounded-2xl border border-purple-100/90 shadow-2xs space-y-2">
                <label className="text-[11px] font-bold text-slate-700 block">
                  إضافة صنف جديد لمكونات السلة:
                </label>
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-12 sm:col-span-8">
                    <SearchableSelect
                      options={products
                        .filter(p => p.item_type !== 'bundle' && p.id !== currentProduct?.id)
                        .map(p => ({
                          value: String(p.id),
                          label: p.name,
                          sublabel: `كود: ${p.code || 'بدون'} • قطاعي: ${p.unit_price || 0} ج.م • جملة: ${p.wholesale_price || p.unit_price || 0} ج.م`,
                          badge: p.has_serial ? 'سيريال 🏷️' : (p.item_type === 'service' ? 'خدمة صيانة' : null),
                          icon: <Package className="w-4 h-4 text-purple-600" />
                        }))}
                      value={selectedBundleProductToAdd}
                      onChange={(val) => setSelectedBundleProductToAdd(val ? String(val) : '')}
                      placeholder="-- ابحث بالاسم أو الكود لاختيار الصنف --"
                      searchPlaceholder="ابحث باسم الصنف، الكود، أو السعر..."
                      clearable={true}
                    />
                  </div>

                  <div className="col-span-6 sm:col-span-2">
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        value={bundleProductAddQty}
                        onChange={(e) => setBundleProductAddQty(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-center font-bold font-mono outline-none focus:bg-white focus:border-purple-500 transition-all"
                        placeholder="الكمية"
                        title="الكمية المطلوبة من الصنف داخل السلة"
                      />
                      <span className="absolute left-2 top-2 text-[10px] text-slate-400 pointer-events-none">ق</span>
                    </div>
                  </div>

                  <div className="col-span-6 sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleAddProductToBundle}
                      disabled={!selectedBundleProductToAdd}
                      className="w-full py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-purple-600/20 cursor-pointer flex items-center justify-center gap-1 active:scale-95"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Items Table in Bundle */}
              {formData.bundle_items && formData.bundle_items.length > 0 ? (
                <div className="bg-white rounded-2xl border border-purple-100 overflow-hidden text-xs shadow-2xs">
                  <table className="w-full text-right border-collapse">
                    <thead className="bg-purple-100/70 text-purple-950 font-bold text-[11px] border-b border-purple-200">
                      <tr>
                        <th className="py-2 px-3">الصنف</th>
                        <th className="py-2 px-2 text-center w-20">الكمية</th>
                        <th className="py-2 px-2 text-center">سعر القطاعي</th>
                        <th className="py-2 px-2 text-center">الإجمالي</th>
                        <th className="py-2 px-2 text-center w-10">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-purple-50">
                      {formData.bundle_items.map((bi, bIdx) => {
                        const prod = products.find(p => String(p.id) === String(bi.product_id)) || bi;
                        const lineTotal = (Number(bi.quantity) || 1) * (Number(prod.unit_price) || 0);
                        return (
                          <tr key={bIdx} className="hover:bg-purple-50/40 transition-colors">
                            <td className="py-2 px-3 font-bold text-slate-900">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{prod.name}</span>
                                {prod.code && <span className="text-[10px] text-slate-400 font-mono">({prod.code})</span>}
                                {Boolean(prod.has_serial) && (
                                  <span className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.2 rounded-md font-bold flex items-center gap-0.5">
                                    <Tag className="w-2.5 h-2.5" />
                                    <span>سيريال</span>
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="number"
                                min="1"
                                value={bi.quantity}
                                onChange={(e) => handleUpdateBundleItemQty(bi.product_id, e.target.value)}
                                className="w-14 py-1 text-center bg-slate-50 border border-slate-200 rounded-lg font-bold font-mono text-xs text-purple-950 outline-none focus:bg-white focus:border-purple-500"
                              />
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-xs text-slate-600">
                              {Number(prod.unit_price).toFixed(2)} ج.م
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-black text-purple-700 text-xs">
                              {lineTotal.toFixed(2)} ج.م
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveProductFromBundle(bi.product_id)}
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="إزالة من السلة"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="p-2.5 bg-gradient-to-r from-purple-50 to-indigo-50 border-t border-purple-100 flex items-center justify-between text-xs font-bold text-purple-950">
                    <span className="flex items-center gap-1">
                      <span>إجمالي قيمة الأصناف منفردة:</span>
                      <span className="text-[10px] text-purple-600 font-normal">
                        ({formData.bundle_items.reduce((s, bi) => s + (Number(bi.quantity) || 1), 0)} قطعة)
                      </span>
                    </span>
                    <span className="font-mono text-sm font-black text-purple-700">
                      {formData.bundle_items.reduce((s, bi) => {
                        const prod = products.find(p => String(p.id) === String(bi.product_id)) || bi;
                        return s + ((Number(bi.quantity) || 1) * (Number(prod.unit_price) || 0));
                      }, 0).toFixed(2)} ج.م
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-white/80 rounded-2xl border border-dashed border-purple-200 text-center text-purple-400 text-xs flex flex-col items-center justify-center gap-1.5">
                  <ShoppingBag className="w-6 h-6 text-purple-300" />
                  <span>لم يتم إضافة أي أصناف إلى السلة بعد. اختر صنفاً من القائمة أعلاه واضغط "إضافة".</span>
                </div>
              )}

              {/* Bundle Installation Fee & Rep Commission Box */}
              <div className="p-3 bg-gradient-to-r from-emerald-50 to-teal-50/80 rounded-2xl border border-emerald-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-[11px] font-black text-emerald-950 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-emerald-600" />
                    <span>إعدادات التركيب وعمولة المندوب لهذه السلة في أوامر الشغل:</span>
                  </label>
                  <span className="text-[10px] font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                    تُحدد العملية «تركيب» وتُضاف العمولة تلقائياً
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-emerald-900 mb-1">
                      قيمة التركيب للعميل (ج.م):
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={formData.installation_fee}
                        onChange={(e) => {
                          const newFee = e.target.value;
                          setFormData(prev => ({
                            ...prev,
                            installation_fee: newFee,
                            ...computeBundleAutoPrices(prev.bundle_items, newFee)
                          }));
                        }}
                        placeholder="0.00 (مثال: 250)"
                        className="w-full p-2 pl-12 bg-white border border-emerald-300 rounded-xl font-bold font-mono text-emerald-700 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <span className="absolute left-3 top-2 text-[10px] font-bold text-emerald-600">ج.م</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-amber-900 mb-1">
                      عمولة المندوب / الفني عن تركيب السلة (ج.م):
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={formData.installation_rep_commission}
                        onChange={(e) => setFormData({ ...formData, installation_rep_commission: e.target.value })}
                        placeholder="0.00 (مثال: 100)"
                        className="w-full p-2 pl-12 bg-white border border-amber-300 rounded-xl font-bold font-mono text-amber-700 text-xs outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="absolute left-3 top-2 text-[10px] font-bold text-amber-600">ج.م</span>
                    </div>
                  </div>
                </div>
                <div className="text-[10px] text-emerald-900 leading-relaxed bg-white/70 p-2 rounded-xl border border-emerald-100">
                  💡 تُحسب قيمة السلة تلقائياً = <strong>قيمة الأصناف المضافة + قيمة التركيب المضافة للسلة</strong>، وعند اختيارها في أمر الشغل يختار النظام عملية <strong>«تركيب»</strong> وتُضاف عمولة المندوب تلقائياً.
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">سعر بيع القطاعي (ج.م) *</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={formData.unit_price}
                onChange={(e) => setFormData({ ...formData, unit_price: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono text-emerald-600 text-xs"
                placeholder="0.00"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">سعر بيع الجملة (ج.م) *</label>
              <input
                type="number"
                step="any"
                min="0"
                value={formData.wholesale_price}
                onChange={(e) => setFormData({ ...formData, wholesale_price: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono text-blue-600 text-xs"
                placeholder="افتراضي: نفس سعر القطاعي"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">وحدة القياس</label>
              <input
                type="text"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                placeholder={formData.item_type === 'service' ? 'خدمة / ساعة' : 'قطعة / متر'}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            {isEditModalOpen && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">سبب التعديل (لسجل الأسعار)</label>
                <input
                  type="text"
                  value={formData.price_change_reason}
                  onChange={(e) => setFormData({ ...formData, price_change_reason: e.target.value })}
                  placeholder="مثال: تحديث قائمة أسعار المورد"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            )}
          </div>

          {/* Employee Commission Configuration Card */}
          <div className="p-3.5 bg-gradient-to-br from-amber-50/90 via-orange-50/50 to-amber-50/90 rounded-2xl border border-amber-200/90 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500 text-white rounded-xl shadow-xs">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-amber-950">
                    عمولة الموظف / المندوب على هذا الصنف 💼
                  </h4>
                  <p className="text-[10px] text-amber-800 font-medium">
                    {formData.item_type === 'service'
                      ? 'قيمة أو نسبة العمولة المستحقة للفني عند إنجاز هذه الخدمة'
                      : formData.item_type === 'bundle'
                      ? 'العمولة المستحقة للموظف عند بيع هذه السلة المجمعة'
                      : 'العمولة المستحقة للموظف/المندوب عند بيع هذا الصنف'}
                  </p>
                </div>
              </div>
              {formData.commission_type !== 'none' && Number(formData.commission_value || 0) > 0 && (
                <span className="text-[11px] font-mono font-black text-amber-800 bg-amber-100/90 border border-amber-300 px-2 py-0.5 rounded-lg">
                  {formData.commission_value} {formData.commission_type === 'fixed' ? 'ج.م' : (formData.commission_base === 'profit' ? '% من المكسب' : '% من المبيعات')}
                </span>
              )}
            </div>

            {/* Commission Type Selector */}
            <div className="grid grid-cols-3 gap-1.5 bg-white/80 p-1 rounded-xl border border-amber-200/70">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, commission_type: 'percent' })}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                  formData.commission_type === 'percent'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                نسبة مئوية (%)
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, commission_type: 'fixed' })}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                  formData.commission_type === 'fixed'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                مبلغ ثابت (ج.م)
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, commission_type: 'none', commission_value: '' })}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                  formData.commission_type === 'none'
                    ? 'bg-slate-600 text-white shadow-xs'
                    : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                بدون عمولة (0)
              </button>
            </div>

            {/* Commission Calculation Base Selector (only for %) */}
            {formData.commission_type === 'percent' && (
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-amber-900">احتساب نسبة العمولة من *</label>
                <div className="grid grid-cols-2 gap-1.5 bg-white/80 p-1 rounded-xl border border-amber-200/70">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, commission_base: 'sales' })}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center ${
                      (formData.commission_base || 'sales') === 'sales'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    💰 من إجمالي المبيعات (سعر البيع)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, commission_base: 'profit' })}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center ${
                      formData.commission_base === 'profit'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    📈 من إجمالي المكسب (الربح)
                  </button>
                </div>
              </div>
            )}

            {/* Commission Value Input & Live Preview */}
            {formData.commission_type !== 'none' && (
              <div className="space-y-2 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-1">
                    {formData.commission_type === 'percent'
                      ? (formData.commission_base === 'profit'
                        ? 'نسبة العمولة من إجمالي المكسب (%) *'
                        : 'نسبة العمولة من إجمالي المبيعات (%) *')
                      : 'مبلغ العمولة الثابت لكل قطعة / خدمة (ج.م) *'}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={formData.commission_value}
                      onChange={(e) => setFormData({ ...formData, commission_value: e.target.value })}
                      placeholder={formData.commission_type === 'percent' ? 'مثال: 5' : 'مثال: 50'}
                      className="w-full pr-3 pl-8 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-amber-500"
                    />
                    <span className="absolute left-2.5 top-2 text-xs font-bold text-amber-600 font-mono">
                      {formData.commission_type === 'percent' ? '%' : 'ج.م'}
                    </span>
                  </div>
                </div>

                {/* Live Calculated Preview */}
                <div className="p-2 bg-white/90 rounded-xl border border-amber-200 text-[11px] text-amber-950 flex items-center justify-between flex-wrap gap-1">
                  <span className="font-bold flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>العمولة المحسوبة للموظف:</span>
                  </span>
                  <span className="font-mono font-black text-emerald-600">
                    {formData.commission_type === 'percent' ? (() => {
                      const sellP = Number(formData.unit_price || 0);
                      const costP = Number(currentProduct?.purchase_price || 0);
                      const isProfit = formData.commission_base === 'profit';
                      const basis = isProfit ? Math.max(0, sellP - costP) : sellP;
                      const calc = (basis * Number(formData.commission_value || 0)) / 100;
                      return (
                        <>
                          {calc.toFixed(2)} ج.م{' '}
                          <span className="text-[9px] text-slate-500 font-normal">
                            {isProfit
                              ? `(من صافي ربح ${basis.toFixed(1)} ج.م = بيع ${sellP} - تكلفة ${costP})`
                              : `(عند البيع بسعر ${sellP} ج.م)`}
                          </span>
                        </>
                      );
                    })() : (
                      <>
                        {Number(formData.commission_value || 0).toFixed(2)} ج.م{' '}
                        <span className="text-[9px] text-slate-400 font-normal">
                          (مبلغ ثابت لكل حركة بيع)
                        </span>
                      </>
                    )}
                  </span>
                </div>
              </div>
            )}
            <p className="text-[10px] text-amber-800/80 leading-normal">
              💡 تُصرف هذه العمولة تلقائياً للموظفين والمناديب المضبوطين على نظام (عمولة الأصناف المحددة) في شاشة إدارة الموظفين عند بيع الصنف أو تنفيذ الخدمة.
            </p>
          </div>

          {formData.item_type !== 'service' && formData.item_type !== 'bundle' && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">الرصيد الافتتاحي بالمخزن</label>
              <input
                type="number"
                min="0"
                value={formData.stock_quantity}
                onChange={(e) => setFormData({ ...formData, stock_quantity: e.target.value })}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs"
              />
            </div>
          )}

          {/* Status Selection & Reason */}
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
            <label className="block text-[11px] font-bold text-slate-700">حالة الصنف / المنتج</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, status: 'active' })}
                className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  formData.status === 'active'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                ✓ نشط
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, status: 'inactive' })}
                className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  formData.status === 'inactive'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                ✕ غير نشط
              </button>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-600 block mb-1">
                سبب الحالة / ملاحظة التغيير {formData.status === 'inactive' && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                value={formData.status_note || ''}
                onChange={(e) => setFormData({ ...formData, status_note: e.target.value })}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                placeholder={formData.status === 'inactive' ? 'مثال: نفاذ الكمية من المصنع أو إيقاف استيراده...' : 'مثال: متوفر ومتاح للبيع...'}
              />
            </div>
          </div>

          {/* Serial Tracking Option */}
          {formData.item_type !== 'service' && formData.item_type !== 'bundle' && (
            <div className="p-3 bg-indigo-50/80 rounded-2xl border border-indigo-200/80">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-900">
                <input
                  type="checkbox"
                  checked={formData.has_serial}
                  onChange={(e) => setFormData({ ...formData, has_serial: e.target.checked })}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <Tag className="w-4 h-4 text-indigo-600" />
                <span>يخضع هذا الصنف لنظام تتبع السيريال نامبر (Serial Tracking)</span>
              </label>
              <p className="text-[10px] text-indigo-600 mt-1 mr-6">
                يتيح تسجيل أرقام السيريال أثناء المشتريات وتتبع حركة بيع واسترجاع كل قطعة على حدة
              </p>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            {/* Left: Previous Product Button */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviousProduct}
                disabled={isPreviousDisabled}
                className={`px-3.5 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  isPreviousDisabled
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 shadow-xs active:scale-95'
                }`}
                title={currentProduct ? 'الانتقال للصنف السابق في القائمة' : 'استعراض آخر صنف تمت إضافته'}
              >
                <span>⬅️ السابق</span>
                {previousProductTarget && (
                  <span className="hidden md:inline font-mono text-[10px] bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded">
                    ({previousProductTarget.code})
                  </span>
                )}
              </button>

              {currentProduct && (
                <button
                  type="button"
                  onClick={handleSwitchToNew}
                  className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  title="الخروج من الصنف السابق وبدء إضافة صنف جديد"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جديد ✨</span>
                </button>
              )}
            </div>

            {/* Right: Next & Save & Close */}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => { setIsAddModalOpen(false); setIsEditModalOpen(false); setCurrentProduct(null); setSaveSuccessMsg(''); }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs cursor-pointer"
              >
                إغلاق
              </button>

              <button
                type="button"
                onClick={handleSaveAndClose}
                disabled={isSubmitting}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
                title="حفظ الصنف الحالي وإغلاق النافذة"
              >
                💾 حفظ وإنهاء
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer transition-all"
                title={currentProduct ? 'حفظ التعديلات والانتقال للتالي' : 'حفظ الصنف الحالي وتفريغ النموذج لإضافة الصنف التالي مباشرة'}
              >
                <span>{isSubmitting ? 'جاري الحفظ...' : (currentProduct ? 'التالي (تحديث ومتابعة) ➡️' : 'التالي (حفظ وإضافة التالي) ➡️')}</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: CATEGORY & DEPARTMENT MANAGEMENT WITH HIERARCHICAL SUB-CATEGORIES */}
      <Modal
        isOpen={isCatModalOpen}
        onClose={() => setIsCatModalOpen(false)}
        title="هيكلة وإدارة الأقسام والفئات المندرجة (Categories Hierarchy)"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5 text-xs">
          
          {/* Add Form */}
          <form onSubmit={handleCreateCategory} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="font-bold text-slate-800 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-indigo-600" />
                <span>إضافة قسم أو فئة مندرجة:</span>
              </span>
              <span className="text-[10px] text-slate-400">
                {newCatType === 'department' ? 'قسم رئيسي جديد' : 'فئة فرعية تندرج تحت قسم'}
              </span>
            </div>

            {catError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[11px] font-bold flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{catError}</span>
              </div>
            )}

            {/* Type Switcher */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setNewCatType('department');
                  setNewCatParent('');
                  setCatError('');
                }}
                className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  newCatType === 'department'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>🏢 قسم رئيسي (Main Department)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setNewCatType('category');
                  if (departments.length > 0 && !newCatParent) {
                    setNewCatParent(String(departments[0].id));
                  }
                  setCatError('');
                }}
                className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  newCatType === 'category'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>🏷️ فئة فرعية مندرجة (Subcategory)</span>
              </button>
            </div>

            {/* Subcategory Parent Selector */}
            {newCatType === 'category' && (
              <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-1">
                <label className="text-[11px] font-bold text-indigo-900 block">
                  اختر القسم الرئيسي الذي تندرج تحته هذه الفئة *
                </label>
                {departments.length === 0 ? (
                  <div className="text-rose-600 text-[11px] font-bold">
                    ⚠️ يرجى إضافة قسم رئيسي أولاً قبل إضافة فئات فرعية مندرجة
                  </div>
                ) : (
                  <select
                    value={newCatParent}
                    onChange={(e) => setNewCatParent(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl font-bold text-indigo-950 outline-none focus:ring-2 focus:ring-indigo-400"
                    required
                  >
                    <option value="">-- اختر القسم الرئيسي --</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>🏢 {d.name}</option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">
                {newCatType === 'department' ? 'اسم القسم الرئيسي *' : 'اسم الفئة الفرعية *'}
              </label>
              <input
                ref={catNameInputRef}
                type="text"
                placeholder={newCatType === 'department' ? 'مثال: أجهزة كهربائية، فلاتر مياه، قطع غيار...' : 'مثال: غسالات، شمعات فلتر، صمامات، خراطيم...'}
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-bold outline-none focus:border-indigo-500"
                required
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={catSubmitting || (newCatType === 'category' && departments.length === 0)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
              >
                {catSubmitting ? 'جاري الإضافة...' : (newCatType === 'department' ? '+ إضافة القسم الرئيسي' : '+ إضافة الفئة المندرجة')}
              </button>
            </div>
          </form>

          {/* Hierarchical Tree View */}
          <div className="space-y-2">
            <div className="font-bold text-slate-800 flex items-center justify-between pb-1 border-b border-slate-200">
              <span className="flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-indigo-600" />
                <span>شجرة الأقسام والفئات المسجلة ({departments.length} أقسام رئيسية):</span>
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
              {departments.length === 0 ? (
                <div className="p-8 text-center text-slate-400">لا توجد أقسام مسجلة حالياً</div>
              ) : (
                departments.map(d => {
                  const children = subcategoriesByDepartment[d.id] || [];

                  return (
                    <div key={d.id} className="p-3.5 bg-slate-50/90 rounded-2xl border border-slate-200/90 space-y-2">
                      {/* Department Row */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-2xs">
                            🏢
                          </span>
                          <div>
                            <span className="font-black text-slate-900 text-sm">{d.name}</span>
                            <span className="text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full mr-2 font-bold">
                              قسم رئيسي ({children.length} فئات مندرجة)
                            </span>
                            {d.products_count > 0 && (
                              <span className="text-[10px] text-slate-500 mr-1.5 font-bold">
                                • {d.products_count} منتج
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickAddSubcategoryForDept(d.id)}
                            className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                            title="إضافة فئة فرعية مندرجة تحت هذا القسم"
                          >
                            <Plus className="w-3 h-3" />
                            <span>فئة مندرجة</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(d.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="حذف القسم بالكامل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Nested Subcategories Tree */}
                      {children.length > 0 ? (
                        <div className="border-r-2 border-indigo-300 pr-3 mr-3.5 space-y-1.5 pt-1">
                          {children.map(sub => (
                            <div key={sub.id} className="p-2 bg-white rounded-xl border border-slate-200/80 flex items-center justify-between hover:border-indigo-300 transition-colors">
                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-400 font-mono text-xs">↳</span>
                                <span className="font-bold text-slate-800 text-xs">🏷️ {sub.name}</span>
                                {sub.products_count > 0 && (
                                  <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-2 py-0.5 rounded-full mr-1">
                                    {sub.products_count} صنف
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(sub.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded-md transition-colors cursor-pointer"
                                title="حذف الفئة الفرعية"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400 border-r-2 border-slate-200 pr-3 mr-3.5 py-1">
                          لا توجد فئات فرعية مضافة تحت هذا القسم حتى الآن. انقر على "+ فئة مندرجة" لإضافة فئة.
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Unassigned categories if any */}
              {subcategoriesByDepartment['unassigned'] && subcategoriesByDepartment['unassigned'].length > 0 && (
                <div className="p-3 bg-amber-50/70 rounded-2xl border border-amber-200 space-y-1.5">
                  <div className="font-bold text-amber-900 text-xs">فئات عامة غير منسوبة لقسم محدد:</div>
                  <div className="space-y-1">
                    {subcategoriesByDepartment['unassigned'].map(sub => (
                      <div key={sub.id} className="p-1.5 bg-white rounded-xl border border-amber-200 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">🏷️ {sub.name}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(sub.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* MODAL 3: PRODUCT SERIALS VIEWER */}
      <Modal
        isOpen={isSerialsModalOpen}
        onClose={() => setIsSerialsModalOpen(false)}
        title={`سيريالات المنتج: ${currentProduct?.name || ''}`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <div>
              <span className="text-slate-500 font-bold">إجمالي السيريالات المسجلة: </span>
              <span className="font-black text-slate-800 font-mono">{selectedProductSerials.length}</span>
            </div>
            <div className="flex gap-2">
              <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full font-bold">
                متاح بالمخزن: {selectedProductSerials.filter(s => s.status === 'in_stock').length}
              </span>
              <span className="px-2.5 py-0.5 bg-slate-100 text-slate-700 rounded-full font-bold">
                مباع: {selectedProductSerials.filter(s => s.status === 'sold').length}
              </span>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 absolute right-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="بحث برقم السيريال، رقم الفاتورة، أو اسم العميل..."
              value={serialsSearch}
              onChange={(e) => setSerialsSearch(e.target.value)}
              className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-indigo-500"
            />
          </div>

          {loadingSerials ? (
            <div className="p-8 text-center text-slate-400 font-bold">جاري تحميل السيريالات...</div>
          ) : filteredSerials.length === 0 ? (
            <div className="p-8 text-center text-slate-400">لا توجد أرقام سيريال مسجلة لهذا الصنف</div>
          ) : (
            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-2xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                  <tr>
                    <th className="p-2.5">رقم السيريال (S/N)</th>
                    <th className="p-2.5 text-center">الحالة</th>
                    <th className="p-2.5">رقم الفاتورة المباع بها</th>
                    <th className="p-2.5">العميل</th>
                    <th className="p-2.5 text-center">تاريخ التوريد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSerials.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-bold text-indigo-700">
                        {s.serial_number}
                      </td>
                      <td className="p-2.5 text-center">
                        {s.status === 'in_stock' ? (
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-bold text-[10px]">
                            متاح بالمخزن ✓
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-rose-50 text-rose-700 rounded-full font-bold text-[10px]">
                            مباع
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-mono text-slate-700">
                        {s.sold_invoice_number || '-'}
                      </td>
                      <td className="p-2.5 text-slate-700">
                        {s.customer_name || '-'}
                      </td>
                      <td className="p-2.5 text-center text-slate-400 font-mono text-[10px]">
                        {s.created_at ? new Date(s.created_at).toLocaleDateString('ar-EG') : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL 4: TEMPORARY PRODUCT DISCOUNT */}
      <Modal
        isOpen={isDiscountModalOpen}
        onClose={() => setIsDiscountModalOpen(false)}
        title={`تحديد خصم مؤقت للصنف: ${currentProduct?.name || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveDiscount} className="space-y-4 text-xs">
          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold">السعر الرسمي الحالي:</span>
              <span className="font-bold font-mono text-slate-900 text-sm">{currentProduct?.unit_price} ج.م</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">نوع الخصم *</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold outline-none focus:border-rose-500"
              >
                <option value="percent">نسبة مئوية (%)</option>
                <option value="fixed">مبلغ ثابت (ج.م)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">قيمة الخصم *</label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder={discountType === 'percent' ? 'مثال: 15' : 'مثال: 50'}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold font-mono outline-none focus:border-rose-500 text-center"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-slate-700 block mb-1">تاريخ انتهاء الخصم (اختياري - يظل سارياً حتى هذا اليوم):</label>
            <input
              type="date"
              value={discountEndDate}
              onChange={(e) => setDiscountEndDate(e.target.value)}
              className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono outline-none focus:border-rose-500"
            />
          </div>

          {/* Live Price Preview */}
          {Number(discountValue) > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-slate-600 font-bold">السعر النهائي بعد الخصم:</span>
                <div className="text-lg font-black text-rose-700 font-mono mt-0.5">
                  {(
                    discountType === 'percent'
                      ? Math.max(0, currentProduct?.unit_price * (1 - Number(discountValue) / 100))
                      : Math.max(0, currentProduct?.unit_price - Number(discountValue))
                  ).toFixed(2)} ج.م
                </div>
              </div>
              <Sparkles className="w-6 h-6 text-rose-500" />
            </div>
          )}

          <div className="flex justify-between items-center pt-2">
            {currentProduct?.discount_value > 0 && (
              <button
                type="button"
                onClick={handleClearDiscount}
                disabled={discountSubmitting}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-rose-600 rounded-xl font-bold cursor-pointer"
              >
                إلغاء الخصم كلياً
              </button>
            )}

            <div className="flex gap-2 mr-auto">
              <button
                type="button"
                onClick={() => setIsDiscountModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-600 rounded-xl font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={discountSubmitting}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold cursor-pointer shadow-md disabled:opacity-50"
              >
                {discountSubmitting ? 'جاري الحفظ...' : 'حفظ وتفعيل الخصم'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL 5: MULTI-WAREHOUSE STOCK TRANSFER & ADJUSTMENT */}
      <Modal
        isOpen={isStockModalOpen}
        onClose={() => setIsStockModalOpen(false)}
        title={`إدارة وتحويل رصيد: ${currentProduct?.name || ''}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          {/* Product Current Stock Overview */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-center">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-white p-2 rounded-xl border border-blue-100">
                <span className="text-[11px] text-slate-500 font-bold block">🏢 المقر الرئيسي (للبيع):</span>
                <span className="text-base font-black font-mono text-blue-700">
                  {currentProduct?.stock_quantity} {currentProduct?.unit}
                </span>
              </div>
              <div className="bg-white p-2 rounded-xl border border-indigo-100">
                <span className="text-[11px] text-slate-500 font-bold block">
                  {stockModalMode === 'transfer' && transferVehicleId
                    ? `🚐 ${vehicles.find(v => String(v.id) === String(transferVehicleId))?.name || 'العربية المختارة'}:`
                    : '🚐 إجمالي العربيات (الجانبي):'}
                </span>
                <span className="text-base font-black font-mono text-indigo-700">
                  {stockModalMode === 'transfer' && transferVehicleId
                    ? ((currentProduct?.vehicle_breakdown || []).find(b => String(b.warehouse_id) === String(transferVehicleId))?.quantity || 0)
                    : (currentProduct?.side_stock_quantity || 0)}{' '}
                  {currentProduct?.unit}
                </span>
              </div>
            </div>
            {Array.isArray(currentProduct?.vehicle_breakdown) && currentProduct.vehicle_breakdown.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
                {currentProduct.vehicle_breakdown.map(vb => (
                  <span key={vb.warehouse_id} className="text-[10px] bg-white border border-indigo-200 text-indigo-800 px-2 py-0.5 rounded-lg font-bold">
                    🚐 {vb.vehicle_name}: {vb.quantity}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl font-bold">
            <button
              type="button"
              onClick={() => { setStockModalMode('transfer'); setError(''); }}
              className={`py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                stockModalMode === 'transfer'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>تحويل بين المخازن</span>
            </button>
            <button
              type="button"
              onClick={() => { setStockModalMode('adjust'); setError(''); }}
              className={`py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                stockModalMode === 'adjust'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>تسوية رصيد يدوي</span>
            </button>
          </div>

          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold">
              {error}
            </div>
          )}

          {/* MODE 1: STOCK TRANSFER */}
          {stockModalMode === 'transfer' && (() => {
            const selectedVehStock = (currentProduct?.vehicle_breakdown || []).find(b => String(b.warehouse_id) === String(transferVehicleId))?.quantity || 0;
            const maxQty = transferDirection === 'main_to_side'
              ? (currentProduct?.stock_quantity || 0)
              : selectedVehStock;

            return (
            <form onSubmit={handleExecuteStockTransfer} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">اتجاه التحويل *</label>
                <div className="space-y-2">
                  <label className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                    transferDirection === 'side_to_main'
                      ? 'border-blue-500 bg-blue-50/60 ring-2 ring-blue-200'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}>
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="transferDir"
                        checked={transferDirection === 'side_to_main'}
                        onChange={() => setTransferDirection('side_to_main')}
                        className="text-blue-600"
                      />
                      <span className="font-bold text-slate-800">📥 جاي من العربية إلى المقر الرئيسي</span>
                    </div>
                    <span className="text-[10px] font-mono text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded">
                      متاح: {selectedVehStock}
                    </span>
                  </label>

                  <label className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                    transferDirection === 'main_to_side'
                      ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}>
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="transferDir"
                        checked={transferDirection === 'main_to_side'}
                        onChange={() => setTransferDirection('main_to_side')}
                        className="text-indigo-600"
                      />
                      <span className="font-bold text-slate-800">📤 رايح من المقر الرئيسي إلى العربية</span>
                    </div>
                    <span className="text-[10px] font-mono text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded">
                      متاح: {currentProduct?.stock_quantity || 0}
                    </span>
                  </label>

                  {vehicles.length > 1 && (
                    <label className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                      transferDirection === 'side_to_side'
                        ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-200'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}>
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="transferDir"
                          checked={transferDirection === 'side_to_side'}
                          onChange={() => setTransferDirection('side_to_side')}
                          className="text-emerald-600"
                        />
                        <span className="font-bold text-slate-800">🚐 تحويل مباشر من عربية إلى عربية أخرى</span>
                      </div>
                    </label>
                  )}
                </div>
              </div>

              {/* Vehicle Selectors */}
              {vehicles.length > 0 && (
                <div className={transferDirection === 'side_to_side' ? 'grid grid-cols-2 gap-2' : ''}>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {transferDirection === 'main_to_side' ? 'العربية المستلمة *' : 'من عربية *'}
                    </label>
                    <select
                      value={transferVehicleId}
                      onChange={(e) => setTransferVehicleId(e.target.value)}
                      required
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                    >
                      {vehicles.map(v => {
                        const vb = (currentProduct?.vehicle_breakdown || []).find(b => String(b.warehouse_id) === String(v.id));
                        return (
                          <option key={v.id} value={v.id}>
                            🚐 {v.name} (متاح: {vb ? vb.quantity : 0})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {transferDirection === 'side_to_side' && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">إلى عربية *</label>
                      <select
                        value={transferToVehicleId}
                        onChange={(e) => setTransferToVehicleId(e.target.value)}
                        required
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                      >
                        {vehicles.filter(v => String(v.id) !== String(transferVehicleId)).map(v => {
                          const vb = (currentProduct?.vehicle_breakdown || []).find(b => String(b.warehouse_id) === String(v.id));
                          return (
                            <option key={v.id} value={v.id}>
                              🚐 {v.name} (الحالي: {vb ? vb.quantity : 0})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">الكمية المراد نقلها *</label>
                <input
                  type="number"
                  min="1"
                  max={maxQty}
                  required
                  placeholder="أدخل عدد القطع المراد تحويلها..."
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-center font-bold text-sm outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات التحويل (اختياري)</label>
                <input
                  type="text"
                  placeholder="سبب التحويل، اسم المستلم..."
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              {isAdmin ? (
                <label className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-900 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="font-bold">⚡ تنفيذ التحويل ونقل الرصيد فوراً (بدون انتظار أمين المخزن)</span>
                  <input
                    type="checkbox"
                    checked={executeDirectTransfer}
                    onChange={(e) => setExecuteDirectTransfer(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded"
                  />
                </label>
              ) : (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>سيتم إرسال طلب صرف معلق لأمين المخازن، ولن تتغير الأرصدة إلا بعد اعتماده وصرفه.</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsStockModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={stockSubmitting}
                  className={`px-5 py-2 text-white rounded-xl font-bold shadow-md cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${
                    isAdmin && executeDirectTransfer ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {stockSubmitting
                      ? 'جاري التنفيذ...'
                      : (isAdmin && executeDirectTransfer ? 'تأكيد ونقل الكمية فوراً ✓' : 'إرسال طلب الصرف لأمين المخازن ⏳')}
                  </span>
                </button>
              </div>
            </form>
            );
          })()}

          {/* MODE 2: DIRECT MANUAL ADJUSTMENT */}
          {stockModalMode === 'adjust' && (
            <form onSubmit={handleAdjustStock} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">تحديد المخزن المراد تعديله *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustWarehouse('main')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all cursor-pointer ${
                      adjustWarehouse === 'main'
                        ? 'border-blue-500 bg-blue-50 text-blue-800 ring-2 ring-blue-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    🏢 المقر الرئيسي
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustWarehouse('side')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all cursor-pointer ${
                      adjustWarehouse === 'side'
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    🚐 مخزن جانبي (عربية)
                  </button>
                </div>
              </div>

              {adjustWarehouse === 'side' && vehicles.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">اختر العربية المستهدفة *</label>
                  <select
                    value={adjustVehicleId}
                    onChange={(e) => setAdjustVehicleId(e.target.value)}
                    required
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                  >
                    {vehicles.map(v => {
                      const vb = (currentProduct?.vehicle_breakdown || []).find(b => String(b.warehouse_id) === String(v.id));
                      return (
                        <option key={v.id} value={v.id}>
                          🚐 {v.name} (الحالي: {vb ? vb.quantity : 0})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  مقدار التعديل (موجب للإضافة أو سالب للعجز) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="مثال: +10 أو -5"
                  value={stockAdjustment}
                  onChange={(e) => setStockAdjustment(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-center font-bold text-sm outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">سبب التعديل والتسوية</label>
                <input
                  type="text"
                  placeholder="مثال: تلف، جرد يدوي، خطأ إدخال..."
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsStockModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={stockSubmitting}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md cursor-pointer disabled:opacity-50"
                >
                  {stockSubmitting ? 'جاري الحفظ...' : 'تأكيد التسوية'}
                </button>
              </div>
            </form>
          )}

        </div>
      </Modal>

      {/* Bulk Price Update Modal */}
      <BulkPriceUpdateModal
        isOpen={isBulkPriceModalOpen}
        onClose={() => setIsBulkPriceModalOpen(false)}
        products={products}
        selectedProductIds={selectedProductIds}
        departments={departments}
        onSuccess={() => {
          setSelectedProductIds([]);
          loadData();
        }}
      />

      {/* Price History & Audit Log Modal */}
      <PriceHistoryModal
        isOpen={isPriceHistoryModalOpen}
        onClose={() => setIsPriceHistoryModalOpen(false)}
        products={products}
      />

      {/* Manager Action Authorization Guard Modal */}
      <ManagerActionModal {...guardModal} onClose={closeGuardModal} />

      {/* Status Change Modal with Audit Reason */}
      <StatusChangeModal
        isOpen={!!statusModalProduct}
        onClose={() => setStatusModalProduct(null)}
        entityType="product"
        item={statusModalProduct}
        onSuccess={() => {
          setStatusModalProduct(null);
          loadData();
        }}
      />

      {/* Batch Unique Barcode Generator Modal */}
      <Modal
        isOpen={isBatchBarcodeModalOpen}
        onClose={() => !batchBarcodeSubmitting && setIsBatchBarcodeModalOpen(false)}
        title="🏷️ توليد باركود تلقائي دفعة واحدة"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-xs text-slate-700">
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl space-y-1.5">
            <div className="font-bold text-amber-950 flex items-center gap-1.5 text-sm">
              <Barcode className="w-4 h-4 text-amber-600" />
              <span>ضمان باركود فريد ومختلف لكل منتج وخدمة وسلة</span>
            </div>
            <p className="text-[11px] text-amber-900 leading-relaxed">
              يقوم النظام بتوليد أرقام باركود قياسية (EAN-13) مع التحقق الفوري من عدم تشابه أي باركود مع أي منتج أو خدمة صيانة أو سلة أخرى.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
              <div className="text-[11px] text-slate-500 font-bold">إجمالي الأصناف</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{barcodeStats.total}</div>
            </div>
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl">
              <div className="text-[11px] text-rose-700 font-bold">بدون باركود</div>
              <div className="text-lg font-black text-rose-700 mt-0.5">{barcodeStats.missing}</div>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl">
              <div className="text-[11px] text-amber-800 font-bold">باركود مكرر</div>
              <div className="text-lg font-black text-amber-800 mt-0.5">{barcodeStats.duplicates}</div>
            </div>
          </div>

          {batchBarcodeStatus && (
            <div className={`p-3 rounded-xl border font-bold flex items-center gap-2 ${
              batchBarcodeStatus.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}>
              {batchBarcodeStatus.type === 'success'
                ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
              <span>{batchBarcodeStatus.text}</span>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={batchBarcodeSubmitting || barcodeStats.total === 0}
              onClick={() => handleBatchGenerateAllBarcodes('missing_and_duplicates')}
              className="w-full p-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-2xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
            >
              <Sparkles className={`w-4 h-4 ${batchBarcodeSubmitting ? 'animate-spin' : ''}`} />
              <span>
                {batchBarcodeSubmitting
                  ? 'جاري توليد الباركودات...'
                  : `توليد للناقص وإصلاح المكرر فقط (${barcodeStats.needsFix})`}
              </span>
            </button>

            <button
              type="button"
              disabled={batchBarcodeSubmitting || barcodeStats.total === 0}
              onClick={() => handleBatchGenerateAllBarcodes('all')}
              className="w-full p-3 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-2xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
            >
              <Barcode className="w-4 h-4" />
              <span>إعادة توليد باركود جديد ومختلف للجميع دفعة واحدة ({barcodeStats.total})</span>
            </button>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={batchBarcodeSubmitting}
              onClick={() => setIsBatchBarcodeModalOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
