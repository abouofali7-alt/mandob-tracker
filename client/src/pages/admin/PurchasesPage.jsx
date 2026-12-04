import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import SearchableSelect from '../../components/SearchableSelect';
import QRScannerModal from '../../components/QRScannerModal';
import ManagerActionModal from '../../components/ManagerActionModal';
import { useActionGuard } from '../../utils/actionGuard';
import { useDebounce } from '../../hooks/useDebounce';
import { 
  ShoppingBag, Plus, Search, Printer, Calendar, DollarSign, 
  Tag, Package, Building2, CheckCircle2, Clock, AlertCircle, 
  Trash2, X, RefreshCw, FileText, Camera, QrCode, Layers, ArrowRight, MapPin,
  AlertTriangle, ShieldAlert, Check, Truck
} from 'lucide-react';

const parseSerialsText = (txt) => (txt ? String(txt).split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : []);

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modals
  const [isNewPurchaseOpen, setIsNewPurchaseOpen] = useState(false);
  const [editingPurchaseId, setEditingPurchaseId] = useState(null);
  const [editingPurchaseNumber, setEditingPurchaseNumber] = useState('');
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [activeScanItemIndex, setActiveScanItemIndex] = useState(null);
  const [scanTarget, setScanTarget] = useState({ type: 'main', vehicleId: '' }); // { type: 'main' | 'vehicle', vehicleId }

  // New Purchase Form State
  const [formSupplierId, setFormSupplierId] = useState('');
  const [formPaymentMethod, setFormPaymentMethod] = useState('cash');
  const [formPaidAmount, setFormPaidAmount] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formSupplierLocationId, setFormSupplierLocationId] = useState('');
  const [formItems, setFormItems] = useState([
    { product_id: '', quantity: 1, unit_cost: '', main_quantity: 1, side_allocations: [], track_serials: false, main_serials_text: '', serials_text: '' }
  ]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dbSerialIssues, setDbSerialIssues] = useState([]);
  const [isCheckingSerials, setIsCheckingSerials] = useState(false);

  // Quick Add Supplier in Purchase Form
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false);
  const [quickSuppName, setQuickSuppName] = useState('');
  const [quickSuppPhone, setQuickSuppPhone] = useState('');
  const [quickSuppCompany, setQuickSuppCompany] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [purRes, suppRes, prodRes, vehRes] = await Promise.all([
        api.getPurchases(),
        api.getSuppliers(),
        api.getProducts(),
        api.getSideVehicles().catch(() => ({ success: false }))
      ]);
      if (purRes.success) setPurchases(purRes.purchases || []);
      if (suppRes.success) setSuppliers(suppRes.suppliers || []);
      if (prodRes.success) setProducts(prodRes.products || []);
      if (vehRes.success) setVehicles(vehRes.vehicles || []);
    } catch (err) {
      console.error('Error loading purchases data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const extractItemSerials = (it) => {
    const main = parseSerialsText(it.main_serials_text);
    const allocLists = (Array.isArray(it.side_allocations) ? it.side_allocations : []).map(a => ({
      vehicle_id: a.vehicle_id,
      quantity: Number(a.quantity) || 0,
      list: parseSerialsText(a.serials_text)
    }));
    const sideAll = allocLists.flatMap(a => a.list);
    if (main.length > 0 || sideAll.length > 0) {
      return { main, allocLists, sideAll, all: [...main, ...sideAll], hasExplicit: true };
    }
    const fallback = parseSerialsText(it.serials_text);
    return { main: fallback, allocLists, sideAll: [], all: fallback, hasExplicit: false };
  };

  // Real-time duplicate serials calculation across formItems
  const duplicateSerialsSummary = useMemo(() => {
    const serialOccurrences = new Map(); // serial -> array of { itemIndex, warehouse, productName }
    formItems.forEach((it, idx) => {
      const prod = products.find(p => String(p.id) === String(it.product_id));
      const prodName = prod?.name || `البند ${idx + 1}`;
      const m = parseSerialsText(it.main_serials_text);
      const allocs = Array.isArray(it.side_allocations) ? it.side_allocations : [];
      const sEntries = allocs.flatMap(a => parseSerialsText(a.serials_text).map(x => ({ serial: x, wh: `veh_${a.vehicle_id}` })));
      const f = parseSerialsText(it.serials_text);
      const combined = (m.length > 0 || sEntries.length > 0)
        ? [...m.map(x => ({ serial: x, wh: 'main' })), ...sEntries]
        : f.map(x => ({ serial: x, wh: 'main' }));

      combined.forEach(entry => {
        const list = serialOccurrences.get(entry.serial) || [];
        list.push({ itemIndex: idx, warehouse: entry.wh, productName: prodName });
        serialOccurrences.set(entry.serial, list);
      });
    });

    const duplicates = [];
    serialOccurrences.forEach((list, sn) => {
      if (list.length > 1) {
        duplicates.push({ serial: sn, occurrences: list });
      }
    });

    return { serialOccurrences, duplicates };
  }, [formItems, products]);

  // Debounced check of entered serials against database
  useEffect(() => {
    const allSerials = [];
    formItems.forEach(it => {
      const m = parseSerialsText(it.main_serials_text);
      const allocs = Array.isArray(it.side_allocations) ? it.side_allocations : [];
      const s = allocs.flatMap(a => parseSerialsText(a.serials_text));
      const f = parseSerialsText(it.serials_text);
      const combined = (m.length > 0 || s.length > 0) ? [...m, ...s] : f;
      combined.forEach(sn => allSerials.push(sn));
    });

    if (allSerials.length === 0) {
      setDbSerialIssues([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsCheckingSerials(true);
        const res = await api.checkSerialsAvailability({
          serials: allSerials,
          exclude_purchase_id: editingPurchaseId
        });
        if (res && res.success) {
          setDbSerialIssues(res.existing_in_db || []);
        }
      } catch (e) {
        console.error('Serial availability check error:', e);
      } finally {
        setIsCheckingSerials(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [formItems, editingPurchaseId]);

  const handleOpenNewPurchase = () => {
    setEditingPurchaseId(null);
    setEditingPurchaseNumber('');
    const firstSupp = suppliers.length > 0 ? suppliers[0] : null;
    const firstSuppId = firstSupp ? String(firstSupp.id) : '';
    setFormSupplierId(firstSuppId);
    const defLoc = firstSupp?.locations?.find(l => l.is_default) || firstSupp?.locations?.[0];
    setFormSupplierLocationId(defLoc && defLoc.id !== null && defLoc.id !== undefined ? String(defLoc.id) : '');
    setFormPaymentMethod('cash');
    setFormPaidAmount('');
    setFormNotes('');
    const firstProd = products.length > 0 ? products[0] : null;
    const hasSerial = Boolean(firstProd && firstProd.has_serial);
    setFormItems([
      {
        product_id: firstProd ? String(firstProd.id) : '',
        quantity: 1,
        unit_cost: firstProd?.purchase_price > 0 ? firstProd.purchase_price : '',
        discount: '',
        discount_type: 'fixed',
        main_quantity: 1,
        side_allocations: [],
        track_serials: hasSerial,
        main_serials_text: '',
        serials_text: ''
      }
    ]);
    setFormError('');
    setDbSerialIssues([]);
    setIsNewPurchaseOpen(true);
  };

  const handleAddItemRow = () => {
    const firstProd = products.length > 0 ? products[0] : null;
    const hasSerial = Boolean(firstProd && firstProd.has_serial);
    setFormItems(prev => [
      {
        product_id: firstProd ? String(firstProd.id) : '',
        quantity: 1,
        unit_cost: firstProd?.purchase_price > 0 ? firstProd.purchase_price : '',
        discount: '',
        discount_type: 'fixed',
        main_quantity: 1,
        side_allocations: [],
        track_serials: hasSerial,
        main_serials_text: '',
        serials_text: ''
      },
      ...prev
    ]);
  };

  const handleRemoveItemRow = (index) => {
    if (formItems.length === 1) return;
    setFormItems(prev => prev.filter((_, i) => i !== index));
  };

  const syncItemCountsFromBuckets = (itemObj) => {
    const mCount = parseSerialsText(itemObj.main_serials_text).length;
    const allocs = Array.isArray(itemObj.side_allocations) ? itemObj.side_allocations : [];
    const allocCounts = allocs.map(a => parseSerialsText(a.serials_text).length);
    const totalSideSerials = allocCounts.reduce((s, c) => s + c, 0);

    if (mCount > 0 || totalSideSerials > 0) {
      const updatedAllocs = allocs.map((a, ai) => ({
        ...a,
        quantity: allocCounts[ai]
      }));
      return {
        ...itemObj,
        main_quantity: mCount,
        side_allocations: updatedAllocs,
        quantity: mCount + totalSideSerials
      };
    }
    return itemObj;
  };

  const handleItemChange = (index, field, value) => {
    setFormItems(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      
      // Auto-fill unit_cost if product changed and purchase_price exists
      if (field === 'product_id') {
        const prod = products.find(p => String(p.id) === String(value));
        if (prod) {
          if (prod.purchase_price > 0 && !updated[index].unit_cost) {
            updated[index].unit_cost = prod.purchase_price;
          }
          if (prod.has_serial) {
            updated[index].track_serials = true;
          }
        }
      }

      // When total quantity changes, put unassigned/new balance into main warehouse if no side allocations exist or keep existing allocations balanced
      if (field === 'quantity') {
        const newQ = Math.max(1, Number(value) || 1);
        const sideSum = (updated[index].side_allocations || []).reduce((s, a) => s + (Number(a.quantity) || 0), 0);
        if (sideSum <= newQ) {
          updated[index].main_quantity = newQ - sideSum;
        } else {
          updated[index].main_quantity = newQ;
          updated[index].side_allocations = (updated[index].side_allocations || []).map(a => ({ ...a, quantity: 0 }));
        }
      }

      if (field === 'main_serials_text') {
        updated[index] = syncItemCountsFromBuckets(updated[index]);
      } else if (field === 'serials_text') {
        const serialsCount = parseSerialsText(value).length;
        if (serialsCount > 0) {
          updated[index].quantity = serialsCount;
          updated[index].main_quantity = serialsCount;
          updated[index].side_allocations = [];
        }
      }

      return updated;
    });
  };

  const handleAddSideAllocation = (index, preferredVehicleId = null) => {
    if (vehicles.length === 0) {
      alert('لا توجد عربيات / مخازن جانبية مسجلة بعد. يمكنك إضافتها من صفحة المخزن الجانبي.');
      return;
    }
    setFormItems(prev => {
      const updated = [...prev];
      const cur = updated[index];
      const existing = Array.isArray(cur.side_allocations) ? cur.side_allocations : [];
      const chosenVeh = preferredVehicleId
        ? vehicles.find(v => String(v.id) === String(preferredVehicleId))
        : (vehicles.find(v => !existing.some(e => String(e.vehicle_id) === String(v.id))) || vehicles[0]);
      if (!chosenVeh) return prev;
      if (existing.some(e => String(e.vehicle_id) === String(chosenVeh.id))) return prev;

      updated[index] = {
        ...cur,
        side_allocations: [
          ...existing,
          { vehicle_id: String(chosenVeh.id), quantity: 0, serials_text: '' }
        ]
      };
      return updated;
    });
  };

  const handleRemoveSideAllocation = (index, allocIndex) => {
    setFormItems(prev => {
      const updated = [...prev];
      const cur = updated[index];
      const allocs = Array.isArray(cur.side_allocations) ? cur.side_allocations : [];
      const removed = allocs[allocIndex];
      const remainingAllocs = allocs.filter((_, i) => i !== allocIndex);
      updated[index] = {
        ...cur,
        side_allocations: remainingAllocs,
        main_quantity: (Number(cur.main_quantity) || 0) + (Number(removed?.quantity) || 0)
      };
      return updated;
    });
  };

  const handleAllocationChange = (index, allocIndex, field, value) => {
    setFormItems(prev => {
      const updated = [...prev];
      const cur = updated[index];
      const allocs = [...(cur.side_allocations || [])];
      if (!allocs[allocIndex]) return prev;

      allocs[allocIndex] = { ...allocs[allocIndex], [field]: value };
      let nextItem = { ...cur, side_allocations: allocs };

      if (field === 'quantity') {
        const qVal = Math.max(0, Number(value) || 0);
        allocs[allocIndex] = { ...allocs[allocIndex], quantity: qVal };
        const totalItemQty = Number(cur.quantity) || 0;
        const sideSum = allocs.reduce((s, a) => s + (Number(a.quantity) || 0), 0);
        if (sideSum <= totalItemQty) {
          nextItem.main_quantity = totalItemQty - sideSum;
        }
      } else if (field === 'serials_text') {
        nextItem = syncItemCountsFromBuckets(nextItem);
      }

      updated[index] = nextItem;
      return updated;
    });
  };

  // Calculate Totals with Per-Item Discounts
  const totalBillAmount = formItems.reduce((sum, item) => {
    const q = Number(item.quantity) || 0;
    const c = Number(item.unit_cost) || 0;
    const gross = q * c;
    const dVal = Number(item.discount) || 0;
    let disc = 0;
    if (item.discount_type === 'percent') {
      disc = (gross * Math.min(100, Math.max(0, dVal))) / 100;
    } else {
      disc = Math.min(gross, Math.max(0, dVal));
    }
    return sum + Math.max(0, gross - disc);
  }, 0);

  const calculatedPaid = formPaymentMethod === 'credit' 
    ? 0 
    : (formPaidAmount !== '' ? Number(formPaidAmount) : totalBillAmount);
  const calculatedRemaining = Math.max(0, totalBillAmount - calculatedPaid);

  const handleSubmitPurchase = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formSupplierId) {
      setFormError('يرجى اختيار المورد');
      return;
    }

    // Validate items
    for (let i = 0; i < formItems.length; i++) {
      const it = formItems[i];
      if (!it.product_id) {
        setFormError(`يرجى اختيار الصنف في البند رقم ${i + 1}`);
        return;
      }
      if (Number(it.quantity) <= 0) {
        setFormError(`الكمية يجب أن تكون أكبر من صفر في البند رقم ${i + 1}`);
        return;
      }
      if (Number(it.unit_cost) <= 0) {
        setFormError(`سعر التكلفة مطلوب في البند رقم ${i + 1}`);
        return;
      }
    }

    // 1. Validate warehouse distribution sums & serial counts per item
    for (let i = 0; i < formItems.length; i++) {
      const it = formItems[i];
      const prod = products.find(p => String(p.id) === String(it.product_id));
      const qty = Number(it.quantity) || 1;
      const mainQty = Number(it.main_quantity) || 0;
      const sideQty = (it.side_allocations || []).reduce((s, a) => s + (Number(a.quantity) || 0), 0);
      if (mainQty + sideQty !== qty) {
        setFormError(`مجموع الكميات الموزعة على المقر والمخازن الجانبية (${mainQty + sideQty}) لا يطابق إجمالي كمية البند (${qty}) للصنف (${prod?.name || i + 1}).`);
        return;
      }

      const { main, allocLists, all, hasExplicit } = extractItemSerials(it);

      if (prod && prod.has_serial) {
        if (all.length === 0) {
          setFormError(`الصنف (${prod.name}) مفعل به نظام السيريال، ويجب إدخال أرقام السيريال بعدد الكمية (${qty}) قطعة.`);
          return;
        }
        if (all.length !== qty) {
          setFormError(`أرقام السيريال المدخلة للصنف (${prod.name}) هي (${all.length}) ولا تطابق إجمالي الكمية المطلوبة (${qty}) قطعة.`);
          return;
        }
      }

      if (hasExplicit) {
        if (main.length !== mainQty) {
          setFormError(`عدد سرايل المقر الرئيسي (${main.length}) للصنف (${prod?.name || i + 1}) يجب أن يطابق الكمية المخصصة للمقر (${mainQty}).`);
          return;
        }
        for (const a of allocLists) {
          const veh = vehicles.find(v => String(v.id) === String(a.vehicle_id));
          if (a.list.length !== a.quantity) {
            setFormError(`عدد سرايل (${veh?.name || 'العربية'}) للصنف (${prod?.name || i + 1}) هو (${a.list.length}) ويجب أن يطابق الكمية المخصصة لها (${a.quantity}).`);
            return;
          }
        }
      }
    }

    // 2. Strict Client-side Serial Duplicate Validation across all items
    const seenSerialsMap = new Map();
    for (let i = 0; i < formItems.length; i++) {
      const it = formItems[i];
      const prod = products.find(p => String(p.id) === String(it.product_id));
      const currentProd = prod?.name || `البند ${i + 1}`;
      const { all } = extractItemSerials(it);

      for (const s of all) {
        if (seenSerialsMap.has(s)) {
          const prev = seenSerialsMap.get(s);
          if (prev.itemIndex === i) {
            setFormError(`خطأ: السيريال (${s}) مكرر أكثر من مرة في نفس البند (${currentProd})!`);
          } else {
            setFormError(`خطأ: السيريال (${s}) مكرر بين (${currentProd}) و (${prev.prodName})! لا يمكن لنفس المنتج أو لمنتج مختلف احتواء نفس السيريال.`);
          }
          return;
        }
        seenSerialsMap.set(s, { itemIndex: i, prodName: currentProd });
      }
    }

    // 3. Check if any serial is already registered in DB from live check
    if (dbSerialIssues.length > 0) {
      const firstIssue = dbSerialIssues[0];
      setFormError(`خطأ: السيريال (${firstIssue.serial}) مسجل مسبقاً في النظام للصنف (${firstIssue.product_name}) بحالة [${firstIssue.status}]! لا يمكن تكراره أو تسجيله مجدداً.`);
      return;
    }

    // 4. Prepare items with clean serials array and multi-vehicle warehouse allocations
    const preparedItems = formItems.map(it => {
      const { main, all } = extractItemSerials(it);
      const qty = Number(it.quantity) || 1;
      const mainQty = Number(it.main_quantity) || 0;
      const sideAllocsPayload = (it.side_allocations || [])
        .map(a => {
          const veh = vehicles.find(v => String(v.id) === String(a.vehicle_id));
          return {
            vehicle_id: Number(a.vehicle_id),
            vehicle_name: veh?.name || '',
            quantity: Number(a.quantity) || 0,
            serials: parseSerialsText(a.serials_text)
          };
        })
        .filter(a => a.quantity > 0 || a.serials.length > 0);
      const sideQty = sideAllocsPayload.reduce((s, a) => s + a.quantity, 0);

      const dVal = Number(it.discount) || 0;
      const dType = it.discount_type === 'percent' ? 'percent' : 'fixed';
      const gross = qty * (Number(it.unit_cost) || 0);
      let discAmt = 0;
      let discPct = 0;
      if (dType === 'percent') {
        discPct = Math.min(100, Math.max(0, dVal));
        discAmt = (gross * discPct) / 100;
      } else {
        discAmt = Math.min(gross, Math.max(0, dVal));
        discPct = gross > 0 ? (discAmt / gross) * 100 : 0;
      }

      return {
        product_id: Number(it.product_id),
        quantity: qty,
        unit_cost: Number(it.unit_cost),
        discount: dVal,
        discount_type: dType,
        discount_percent: discPct,
        discount_amount: discAmt,
        main_quantity: mainQty,
        side_quantity: sideQty,
        side_allocations: sideAllocsPayload,
        main_serials: main,
        serial_numbers: all
      };
    });

    setSubmitting(true);
    try {
      const selectedSupp = suppliers.find(s => String(s.id) === String(formSupplierId));
      const selectedLoc = selectedSupp?.locations?.find(l => String(l.id) === String(formSupplierLocationId));

      const payload = {
        supplier_id: Number(formSupplierId),
        supplier_location_id: selectedLoc?.id || (formSupplierLocationId ? Number(formSupplierLocationId) : null),
        supplier_location_name: selectedLoc?.name || 'المقر الرئيسي / المستودع',
        supplier_location_address: selectedLoc?.address || selectedSupp?.address || '',
        items: preparedItems,
        paid_amount: calculatedPaid,
        payment_method: formPaymentMethod,
        notes: formNotes
      };

      const res = editingPurchaseId 
        ? await api.updatePurchase(editingPurchaseId, payload)
        : await api.createPurchase(payload);

      if (res.success) {
        setIsNewPurchaseOpen(false);
        await loadData();
      } else {
        setFormError(res.message || 'فشل في حفظ فاتورة الشراء');
      }
    } catch (err) {
      setFormError(err.message || 'حدث خطأ في الاتصال');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddSupplier = async (e) => {
    e.preventDefault();
    if (!quickSuppName.trim()) return;
    try {
      const res = await api.addSupplier({
        name: quickSuppName.trim(),
        company_name: quickSuppCompany.trim(),
        phone: quickSuppPhone.trim()
      });
      if (res.success && res.supplier) {
        setSuppliers(prev => [res.supplier, ...prev]);
        setFormSupplierId(String(res.supplier.id));
        setIsQuickSupplierOpen(false);
        setQuickSuppName('');
        setQuickSuppPhone('');
        setQuickSuppCompany('');
      }
    } catch (err) {
      alert(err.message || 'فشل في إضافة المورد');
    }
  };

  
  const handleOpenEditPurchase = async (purId) => {
    setFormError('');
    try {
      const res = await api.getPurchaseDetails(purId);
      if (res.success && res.purchase) {
        setEditingPurchaseId(purId);
        setEditingPurchaseNumber(res.purchase.purchase_number || '');
        setFormSupplierId(String(res.purchase.supplier_id));
        setFormPaymentMethod(res.purchase.payment_method || 'cash');
        setFormPaidAmount(res.purchase.paid_amount !== undefined ? String(res.purchase.paid_amount) : '');
        setFormNotes(res.purchase.notes || '');

        const mapped = (res.items || []).map(it => {
          const itemSerials = (res.serials || []).filter(s => Number(s.product_id) === Number(it.product_id));
          const mainSerialsText = itemSerials.filter(s => s.warehouse === 'main' || !s.warehouse).map(s => s.serial_number).join('\n');
          const sideSerialsAll = itemSerials.filter(s => s.warehouse === 'side');

          let sideAllocs = [];
          if (Array.isArray(it.side_allocations) && it.side_allocations.length > 0) {
            sideAllocs = it.side_allocations.map(a => ({
              vehicle_id: String(a.vehicle_id),
              quantity: Number(a.quantity) || 0,
              serials_text: sideSerialsAll
                .filter(s => Number(s.side_warehouse_id) === Number(a.vehicle_id) || (!s.side_warehouse_id && it.side_allocations.length === 1))
                .map(s => s.serial_number)
                .join('\n')
            }));
          } else if (Number(it.side_quantity || 0) > 0 || sideSerialsAll.length > 0) {
            const grouped = new Map();
            sideSerialsAll.forEach(s => {
              const vId = String(s.side_warehouse_id || vehicles[0]?.id || 1);
              if (!grouped.has(vId)) grouped.set(vId, []);
              grouped.get(vId).push(s.serial_number);
            });
            if (grouped.size > 0) {
              grouped.forEach((sns, vId) => {
                sideAllocs.push({ vehicle_id: vId, quantity: sns.length || Number(it.side_quantity || 0), serials_text: sns.join('\n') });
              });
            } else {
              const defVId = String(vehicles[0]?.id || 1);
              sideAllocs.push({ vehicle_id: defVId, quantity: Number(it.side_quantity || 0), serials_text: '' });
            }
          }

          const prod = products.find(p => p.id === it.product_id);
          const track = Boolean(itemSerials.length > 0 || (prod && prod.has_serial));

          const dType = it.discount_type || 'fixed';
          const dVal = dType === 'percent' ? (it.discount_percent || 0) : (it.discount_amount || 0);

          return {
            product_id: String(it.product_id),
            quantity: Number(it.quantity) || 1,
            unit_cost: it.unit_cost,
            discount: dVal > 0 ? dVal : '',
            discount_type: dType,
            main_quantity: it.main_quantity !== undefined ? Number(it.main_quantity) : Number(it.quantity),
            side_allocations: sideAllocs,
            track_serials: track,
            main_serials_text: mainSerialsText,
            serials_text: itemSerials.map(s => s.serial_number).join('\n')
          };
        });

        setFormItems(mapped.length > 0 ? mapped : [
          { product_id: products.length > 0 ? String(products[0].id) : '', quantity: 1, unit_cost: '', main_quantity: 1, side_allocations: [], track_serials: false, main_serials_text: '', serials_text: '' }
        ]);

        if (selectedPurchase) {
          setSelectedPurchase(null);
        }
        setIsNewPurchaseOpen(true);
      }
    } catch (err) {
      console.error('Error opening edit purchase:', err);
      alert('فشل في جلب تفاصيل فاتورة الشراء للتعديل');
    }
  };

  const { guardModal, runGuardedAction, closeGuardModal } = useActionGuard();

  const handleGuardedEditPurchase = (purchase) => {
    runGuardedAction({
      actionType: 'edit',
      resourceName: 'فاتورة شراء',
      resourceId: purchase.id,
      resourceTitle: purchase.purchase_number || `فاتورة #${purchase.id}`,
      onAuthorized: () => handleOpenEditPurchase(purchase.id)
    });
  };

  const handleGuardedDeletePurchase = (purchase) => {
    runGuardedAction({
      actionType: 'delete',
      resourceName: 'فاتورة شراء',
      resourceId: purchase.id,
      resourceTitle: purchase.purchase_number || `فاتورة #${purchase.id}`,
      onAuthorized: () => handleDeletePurchase(purchase.id)
    });
  };

  const handleDeletePurchase = async (purchaseId) => {
    if (!window.confirm('هل أنت متأكد من حذف فاتورة الشراء هذه؟ سيتم استرجاع كميات المخزن وحساب المورد تلقائياً.')) return;
    try {
      const res = await api.deletePurchase(purchaseId);
      if (res.success) {
        if (selectedPurchase && selectedPurchase.purchase?.id === purchaseId) {
          setSelectedPurchase(null);
        }
        await loadData();
      } else {
        alert(res.message || 'فشل في حذف فاتورة الشراء');
      }
    } catch (err) {
      alert(err.message || 'فشل في حذف فاتورة الشراء');
    }
  };

  const handleOpenDetails = async (purId) => {
    setLoadingDetails(true);
    setSelectedPurchase(null);
    try {
      const res = await api.getPurchaseDetails(purId);
      if (res.success) {
        setSelectedPurchase(res);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetails(false);
    }
  };

  // Filtered List
  const filteredPurchases = purchases.filter(p => {
    const q = (debouncedSearch || '').trim().toLowerCase();
    const matchesSearch = !q || 
      p.purchase_number?.toLowerCase().includes(q) ||
      p.supplier_name?.toLowerCase().includes(q) ||
      p.supplier_company?.toLowerCase().includes(q);
    const matchesSupplier = supplierFilter === 'all' || String(p.supplier_id) === String(supplierFilter);
    const matchesStatus = statusFilter === 'all' || p.payment_status === statusFilter;
    return matchesSearch && matchesSupplier && matchesStatus;
  });

  // KPI Calculations
  const totalPurchasesVolume = purchases.reduce((sum, p) => sum + (Number(p.total_amount) || 0), 0);
  const totalPaidVolume = purchases.reduce((sum, p) => sum + (Number(p.paid_amount) || 0), 0);
  const totalRemainingPayables = purchases.reduce((sum, p) => sum + (Number(p.remaining_amount) || 0), 0);

  return (
    <div className="space-y-6">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">نظام المشتريات وتوريد البضاعة</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              إصدار فواتير الشراء، زيادة المخزن تلقائياً، وتتبع أرقام السيريال الاختياري
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            onClick={handleOpenNewPurchase}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-md shadow-indigo-500/25 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>فاتورة شراء جديدة</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي المشتريات</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{totalPurchasesVolume.toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-indigo-600 font-medium mt-1">{purchases.length} فواتير توريد مسجلة</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">المبالغ المسددة للموردين</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600">{totalPaidVolume.toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-slate-500 mt-1">مدفوع نقدياً / محافظ / شيكات</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">مستحقات الموردين (الآجل)</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-rose-600">{totalRemainingPayables.toLocaleString('ar-EG')} <span className="text-xs font-normal text-slate-400">ج.م</span></div>
          <div className="text-[11px] text-rose-600 font-medium mt-1">ديون آجلة بانتظار السداد</div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold">إجمالي الموردين</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">{suppliers.length} <span className="text-xs font-normal text-slate-400">مورد</span></div>
          <div className="text-[11px] text-blue-600 font-medium mt-1">شركات وتجار جملة مسجلين</div>
        </div>
      </div>

      {/* 3. Filters & Search */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full md:w-auto">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم الفاتورة، اسم المورد، أو الشركة..."
            className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
          >
            <option value="all">كل الموردين</option>
            {suppliers.map(s => (
              <option key={s.id} value={s.id}>{s.company_name || s.name}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
          >
            <option value="all">كل حالات السداد</option>
            <option value="paid">مسدد بالكامل ✓</option>
            <option value="partial">مسدد جزئياً ⏳</option>
            <option value="unpaid">آجل بالكامل ❌</option>
          </select>
        </div>
      </div>

      {/* 4. Purchases List Table */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200">
          <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin mx-auto mb-2" />
          <p className="text-xs">جاري تحميل فواتير المشتريات...</p>
        </div>
      ) : filteredPurchases.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200 space-y-3">
          <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-700">لا توجد فواتير مشتريات مطابقة</h3>
          <p className="text-xs max-w-sm mx-auto">
            اضغط على زر "فاتورة شراء جديدة" أعلاه لتسجيل أول فاتورة توريد وتحديث رصيد المخزن تلقائياً.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="py-3 px-4">رقم الفاتورة</th>
                  <th className="py-3 px-4">المورد / الشركة</th>
                  <th className="py-3 px-4">التاريخ</th>
                  <th className="py-3 px-4">الأصناف والسريالات</th>
                  <th className="py-3 px-4">طريقة الدفع</th>
                  <th className="py-3 px-4">إجمالي الفاتورة</th>
                  <th className="py-3 px-4">المدفوع / المتبقي</th>
                  <th className="py-3 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredPurchases.map(p => {
                  const isPaid = p.payment_status === 'paid';
                  const isPartial = p.payment_status === 'partial';

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-indigo-700">
                        {p.purchase_number}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{p.supplier_company || p.supplier_name}</div>
                        {p.supplier_company && <div className="text-[10px] text-slate-400">المسؤول: {p.supplier_name}</div>}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 font-medium whitespace-nowrap">
                        {new Date(p.created_at).toLocaleDateString('ar-EG')}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-lg text-[11px] font-bold">
                          <Package className="w-3.5 h-3.5 text-slate-500" />
                          <span>{p.items_count} أصناف</span>
                        </span>
                        {p.serials_count > 0 && (
                          <span className="mr-1.5 inline-flex items-center gap-1 px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">
                            <Tag className="w-3 h-3 text-indigo-600" />
                            <span>{p.serials_count} سريال</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-bold">
                        {p.payment_method === 'cash' ? '💵 نقداً' : (p.payment_method === 'credit' ? '⏳ آجل' : (p.payment_method === 'wallet' ? '📱 محفظة' : '📝 شيك'))}
                      </td>
                      <td className="py-3.5 px-4 font-black text-slate-900">
                        {Number(p.total_amount).toLocaleString('ar-EG')} ج.م
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-emerald-600 font-bold">مسدد: {Number(p.paid_amount).toLocaleString('ar-EG')} ج.م</div>
                        {p.remaining_amount > 0 ? (
                          <div className="text-rose-600 font-bold text-[11px]">متبقي: {Number(p.remaining_amount).toLocaleString('ar-EG')} ج.م</div>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">خالص ✓</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenDetails(p.id)}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1"
                            title="عرض الفاتورة"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>عرض</span>
                          </button>
                          <button
                            onClick={() => handleGuardedEditPurchase(p)}
                            className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 border border-amber-200"
                            title="تعديل فاتورة الشراء (يتطلب إذن المدير)"
                          >
                            <span>✏️ تعديل</span>
                          </button>
                          <button
                            onClick={() => handleGuardedDeletePurchase(p)}
                            className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 border border-rose-200"
                            title="حذف فاتورة الشراء (يتطلب إذن المدير)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: NEW PURCHASE INVOICE (فاتورة شراء جديدة)                     */}
      {/* =================================================================== */}
      <Modal
        isOpen={isNewPurchaseOpen}
        onClose={() => setIsNewPurchaseOpen(false)}
        title={editingPurchaseId ? `تعديل فاتورة شراء (${editingPurchaseNumber})` : "تسجيل فاتورة شراء وتوريد بضاعة جديدة"}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleSubmitPurchase} className="space-y-5">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Supplier Row & Quick Add */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">المورد المعتمد *</label>
                <button
                  type="button"
                  onClick={() => setIsQuickSupplierOpen(true)}
                  className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة مورد جديد</span>
                </button>
              </div>
              <SearchableSelect
                options={suppliers.map(s => ({
                  value: s.id,
                  label: s.company_name ? `${s.company_name} (${s.name})` : s.name,
                  sublabel: s.phone || s.address || '',
                  badge: s.balance > 0 ? `مستحق له: ${Number(s.balance).toLocaleString()} ج.م` : null,
                  icon: <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                }))}
                value={formSupplierId}
                onChange={(val) => {
                  const sId = val ? String(val) : '';
                  setFormSupplierId(sId);
                  const selectedSupp = suppliers.find(s => String(s.id) === sId);
                  const defLoc = selectedSupp?.locations?.find(l => l.is_default) || selectedSupp?.locations?.[0];
                  setFormSupplierLocationId(defLoc && defLoc.id !== null && defLoc.id !== undefined ? String(defLoc.id) : '');
                }}
                placeholder="-- اضغط للبحث واختيار المورد --"
                searchPlaceholder="ابحث باسم المورد أو الشركة أو الهاتف..."
                clearable={true}
              />
            </div>

            {/* Supplier Location / Warehouse Searchable Selector */}
            {formSupplierId && (() => {
              const selectedSupp = suppliers.find(s => String(s.id) === String(formSupplierId));
              const suppLocs = selectedSupp?.locations || [{ id: '', name: 'المقر الرئيسي / المستودع', address: selectedSupp?.address }];
              return (
                <div className="sm:col-span-2 bg-indigo-50/50 p-3 rounded-2xl border border-indigo-100 space-y-1.5 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between text-xs font-bold text-indigo-950">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-indigo-600" />
                      <span>موقع أو مستودع المورد المستلم منه البضاعة:</span>
                    </span>
                    {suppLocs.length > 1 && (
                      <span className="text-[10px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-bold">
                        {suppLocs.length} مواقع مسجلة للمورد
                      </span>
                    )}
                  </div>
                  <SearchableSelect
                    options={suppLocs.map(l => ({
                      value: l.id !== undefined && l.id !== null ? String(l.id) : '',
                      label: l.name || 'المقر الرئيسي / المستودع',
                      sublabel: l.address || '',
                      badge: l.is_default ? 'الموقع الافتراضي' : null,
                      icon: <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                    }))}
                    value={formSupplierLocationId}
                    onChange={(val) => setFormSupplierLocationId(val ? String(val) : '')}
                    placeholder="-- اختر موقع أو مستودع المورد --"
                    searchPlaceholder="ابحث في مواقع ومستودعات المورد..."
                    clearable={false}
                  />
                </div>
              );
            })()}

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">طريقة الدفع *</label>
              <SearchableSelect
                options={[
                  { value: 'cash', label: '💵 نقداً (كاش)' },
                  { value: 'credit', label: '⏳ آجل على الحساب' },
                  { value: 'wallet', label: '📱 محفظة إلكترونية / انستاباي' },
                  { value: 'cheque', label: '📝 شيك بنكي' }
                ]}
                value={formPaymentMethod}
                onChange={(val) => setFormPaymentMethod(val || 'cash')}
                placeholder="-- طريقة الدفع --"
                searchPlaceholder="ابحث في طرق الدفع..."
                clearable={false}
              />
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-indigo-600" />
                <span>أصناف الفاتورة وأسعار التكلفة والسريالات:</span>
              </h3>
              <button
                type="button"
                onClick={handleAddItemRow}
                className="px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف آخر</span>
              </button>
            </div>

            <div className="space-y-3">
              {formItems.map((item, idx) => {
                const prod = products.find(p => String(p.id) === String(item.product_id));
                const isSerialMandatory = Boolean(prod && prod.has_serial);
                const lineGross = (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0);
                let itemDiscountAmount = 0;
                const dVal = Number(item.discount) || 0;
                if (item.discount_type === 'percent') {
                  itemDiscountAmount = (lineGross * Math.min(100, Math.max(0, dVal))) / 100;
                } else {
                  itemDiscountAmount = Math.min(lineGross, Math.max(0, dVal));
                }
                const lineTotal = Math.max(0, lineGross - itemDiscountAmount);
                const mainSerialsList = parseSerialsText(item.main_serials_text);
                const sideAllocs = Array.isArray(item.side_allocations) ? item.side_allocations : [];
                const sideAllocsQtySum = sideAllocs.reduce((s, a) => s + (Number(a.quantity) || 0), 0);
                const mainSerialsCount = mainSerialsList.length;
                const sideSerialsList = sideAllocs.flatMap(a => parseSerialsText(a.serials_text));
                const sideSerialsCount = sideSerialsList.length;
                const totalSerialsCount = (mainSerialsCount + sideSerialsCount) > 0 
                  ? (mainSerialsCount + sideSerialsCount) 
                  : parseSerialsText(item.serials_text).length;

                const thisItemSerials = [...mainSerialsList, ...sideSerialsList];
                const allocatedQtySum = (Number(item.main_quantity) || 0) + sideAllocsQtySum;

                // Duplicates within this item
                const internalCounts = {};
                thisItemSerials.forEach(s => { internalCounts[s] = (internalCounts[s] || 0) + 1; });
                const internalDuplicates = Object.keys(internalCounts).filter(s => internalCounts[s] > 1);

                // Duplicates across items (using duplicateSerialsSummary)
                const crossDuplicates = thisItemSerials.filter(s => {
                  const occ = duplicateSerialsSummary.serialOccurrences.get(s) || [];
                  return occ.some(o => o.itemIndex !== idx);
                });

                // Issues in DB for this item's serials
                const thisItemDbIssues = dbSerialIssues.filter(iss => thisItemSerials.includes(iss.serial));

                return (
                  <div key={idx} className="p-3.5 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-2.5">
                    <div className="grid grid-cols-12 gap-2.5 items-center">
                      <div className="col-span-12 sm:col-span-4">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">الصنف *</label>
                        <SearchableSelect
                          options={products.map(p => ({
                            value: p.id,
                            label: p.name,
                            sublabel: `الكود: ${p.code || 'بدون'} • الوحدة: ${p.unit || 'قطعة'} • التكلفة الحالية: ${p.purchase_price || 0} ج.م`,
                            badge: p.has_serial ? 'سريال' : null,
                            icon: <Package className="w-3.5 h-3.5 text-indigo-500" />
                          }))}
                          value={item.product_id}
                          onChange={(val) => handleItemChange(idx, 'product_id', val)}
                          placeholder="-- ابحث واختر الصنف --"
                          searchPlaceholder="ابحث باسم الصنف أو الكود..."
                          clearable={false}
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">الكمية *</label>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none text-center"
                          required
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">سعر الشراء *</label>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            placeholder="0.00"
                            value={item.unit_cost}
                            onChange={(e) => handleItemChange(idx, 'unit_cost', e.target.value)}
                            className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none text-left font-mono"
                            required
                          />
                          <span className="absolute left-1.5 top-1.5 text-[9px] text-slate-400">ج.م</span>
                        </div>
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600">خصم الصنف</label>
                          <button
                            type="button"
                            onClick={() => handleItemChange(idx, 'discount_type', item.discount_type === 'percent' ? 'fixed' : 'percent')}
                            className="text-[9px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-1 py-0.5 rounded cursor-pointer transition-colors"
                            title="تبديل نوع الخصم"
                          >
                            {item.discount_type === 'percent' ? '%' : 'ج.م'}
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            placeholder="0"
                            value={item.discount || ''}
                            onChange={(e) => handleItemChange(idx, 'discount', e.target.value)}
                            className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none text-left font-mono"
                          />
                          <span className="absolute left-1.5 top-1.5 text-[9px] text-slate-400">
                            {item.discount_type === 'percent' ? '%' : 'ج.م'}
                          </span>
                        </div>
                      </div>

                      <div className="col-span-3 sm:col-span-1 text-left">
                        <div className="text-[10px] text-slate-400 font-bold">الإجمالي</div>
                        <div className="text-xs font-black text-indigo-700 mt-1 whitespace-nowrap">
                          {lineTotal.toLocaleString('ar-EG')} ج.م
                        </div>
                      </div>

                      <div className="col-span-1 text-center">
                        {formItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemRow(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="حذف البند"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Serial Numbers Section */}
                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        {isSerialMandatory ? (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-xl">
                            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>تتبع أرقام السيريال إجباري لهذا الصنف (أجهزة وتكييفات)</span>
                          </div>
                        ) : (
                          <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                            <input
                              type="checkbox"
                              checked={item.track_serials}
                              onChange={(e) => handleItemChange(idx, 'track_serials', e.target.checked)}
                              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                            <Tag className="w-3.5 h-3.5 text-indigo-600" />
                            <span>تتبع أرقام السيريال وتقسيمها بين المقر الرئيسي والمخزن</span>
                          </label>
                        )}

                        {(item.track_serials || isSerialMandatory) && (
                          <div className="flex items-center gap-2">
                            {totalSerialsCount > 0 && totalSerialsCount !== Number(item.quantity) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFormItems(prev => {
                                    const updated = [...prev];
                                    updated[idx] = syncItemCountsFromBuckets(updated[idx]);
                                    return updated;
                                  });
                                }}
                                className="text-[10px] bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-lg font-bold transition-colors cursor-pointer"
                                title="مزامنة الكمية في الأعلى لتطابق عدد السرايل المدخلة"
                              >
                                مزامنة الكمية لتصبح ({totalSerialsCount})
                              </button>
                            )}
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-black ${
                              totalSerialsCount === Number(item.quantity) && totalSerialsCount > 0
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : totalSerialsCount > Number(item.quantity)
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}>
                              {totalSerialsCount} / {item.quantity} سيريال
                            </span>
                          </div>
                        )}
                      </div>

                      {(item.track_serials || isSerialMandatory) && (
                        <div className="space-y-2.5 animate-fade-in">
                          {/* Split Serials between Main HQ and Selected Side Warehouses (Vehicles) */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Main Headquarters Serials */}
                            <div className="p-2.5 bg-blue-50/70 rounded-2xl border border-blue-200 space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-blue-900 flex items-center gap-1">
                                  <span>🏢 سرايل المقر الرئيسي</span>
                                  <span className="bg-blue-200 text-blue-800 text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold">
                                    {mainSerialsCount} قطعة
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveScanItemIndex(idx);
                                    setScanTarget({ type: 'main', vehicleId: '' });
                                    setIsScannerOpen(true);
                                  }}
                                  className="text-[10px] text-blue-700 hover:bg-blue-100 bg-white border border-blue-200 px-2 py-0.5 rounded-md font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Camera className="w-3 h-3 text-blue-600" />
                                  <span>مسح للمقر</span>
                                </button>
                              </div>
                              <textarea
                                rows="2"
                                placeholder="أدخل أرقام سرايل المقر الرئيسي (كل سيريال في سطر أو مفصولة بفواصل)..."
                                value={item.main_serials_text || ''}
                                onChange={(e) => handleItemChange(idx, 'main_serials_text', e.target.value)}
                                className={`w-full p-2 bg-white rounded-xl text-xs font-mono text-slate-800 outline-none transition-all ${
                                  internalDuplicates.length > 0 || crossDuplicates.length > 0 || thisItemDbIssues.length > 0
                                    ? 'border-2 border-rose-400 focus:border-rose-500'
                                    : 'border border-blue-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500'
                                }`}
                              />
                            </div>

                            {/* Side Vehicles Serials Boxes */}
                            {sideAllocs.map((alloc, allocIdx) => {
                              const vehObj = vehicles.find(v => String(v.id) === String(alloc.vehicle_id));
                              const vehLabel = vehObj?.name || `مخزن جانبي #${alloc.vehicle_id}`;
                              const allocSerialCount = parseSerialsText(alloc.serials_text).length;
                              return (
                                <div key={`${alloc.vehicle_id}-${allocIdx}`} className="p-2.5 bg-indigo-50/70 rounded-2xl border border-indigo-200 space-y-1.5">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[11px] font-bold text-indigo-900 flex items-center gap-1 flex-wrap">
                                      <span>🚐 سرايل {vehLabel}</span>
                                      <span className="bg-indigo-200 text-indigo-800 text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold">
                                        {allocSerialCount} قطعة
                                      </span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveScanItemIndex(idx);
                                        setScanTarget({ type: 'vehicle', vehicleId: String(alloc.vehicle_id) });
                                        setIsScannerOpen(true);
                                      }}
                                      className="text-[10px] text-indigo-700 hover:bg-indigo-100 bg-white border border-indigo-200 px-2 py-0.5 rounded-md font-bold flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                                    >
                                      <Camera className="w-3 h-3 text-indigo-600" />
                                      <span>مسح للعربية</span>
                                    </button>
                                  </div>
                                  <textarea
                                    rows="2"
                                    placeholder={`أدخل سرايل ${vehLabel} (كل سيريال في سطر أو مفصولة بفواصل)...`}
                                    value={alloc.serials_text || ''}
                                    onChange={(e) => handleAllocationChange(idx, allocIdx, 'serials_text', e.target.value)}
                                    className={`w-full p-2 bg-white rounded-xl text-xs font-mono text-slate-800 outline-none transition-all ${
                                      internalDuplicates.length > 0 || crossDuplicates.length > 0 || thisItemDbIssues.length > 0
                                        ? 'border-2 border-rose-400 focus:border-rose-500'
                                        : 'border border-indigo-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500'
                                    }`}
                                  />
                                </div>
                              );
                            })}

                            {/* Quick Add Side Warehouse for Serials when none or more available */}
                            {vehicles.length > 0 && sideAllocs.length < vehicles.length && (
                              <div className="p-2.5 bg-slate-100/70 rounded-2xl border border-dashed border-indigo-300 flex flex-col items-center justify-center gap-1.5 text-center">
                                <span className="text-[11px] font-bold text-slate-600">
                                  {sideAllocs.length === 0 ? 'هل توجد أجهزة متجهة إلى مخزن جانبي (عربية)؟' : 'إضافة مخزن جانبي (عربية) آخر لتوزيع السرايل'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleAddSideAllocation(idx)}
                                  className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-300 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                                >
                                  <Truck className="w-3.5 h-3.5" />
                                  <span>+ إضافة عربية وتخصيص سرايلها</span>
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Duplicate within this item warning */}
                          {internalDuplicates.length > 0 && (
                            <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-[11px] font-bold space-y-1">
                              <div className="flex items-center gap-1.5 text-rose-700">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>خطأ: تم تكرار نفس السيريال أكثر من مرة في هذا البند:</span>
                              </div>
                              <div className="flex flex-wrap gap-1 font-mono">
                                {internalDuplicates.map(d => (
                                  <span key={d} className="px-1.5 py-0.5 bg-rose-200/80 text-rose-900 rounded font-black">
                                    {d}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Cross-item duplicate warning */}
                          {crossDuplicates.length > 0 && (
                            <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-[11px] font-bold space-y-1">
                              <div className="flex items-center gap-1.5 text-rose-700">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>خطأ: سيريال مستخدم في صنف آخر في الفاتورة (لا يمكن تشابه السيريال بين أصناف مختلفة):</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5 font-mono">
                                {Array.from(new Set(crossDuplicates)).map(d => {
                                  const otherOccs = (duplicateSerialsSummary.serialOccurrences.get(d) || []).filter(o => o.itemIndex !== idx);
                                  return (
                                    <span key={d} className="px-2 py-0.5 bg-rose-100 border border-rose-300 text-rose-900 rounded font-black text-[10px]">
                                      {d} (مكرر مع: {otherOccs.map(o => o.productName).join(', ')})
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Database duplicate warning */}
                          {thisItemDbIssues.length > 0 && (
                            <div className="p-2.5 bg-red-50 border border-red-300 rounded-xl text-red-900 text-[11px] font-bold space-y-1.5">
                              <div className="flex items-center gap-1.5 text-red-700">
                                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                                <span>أرقام سيريال مسجلة مسبقاً في قاعدة البيانات (لا يمكن تكرارها نهائياً):</span>
                              </div>
                              <div className="space-y-1">
                                {thisItemDbIssues.map(iss => (
                                  <div key={iss.serial} className="flex items-center justify-between bg-white/90 p-1.5 rounded-lg border border-red-200 text-[10px]">
                                    <span className="font-mono font-black text-red-800 underline">{iss.serial}</span>
                                    <span className="text-slate-600">مسجل لصنف: <b className="text-slate-900">{iss.product_name}</b></span>
                                    <span className="text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                      الحالة: {iss.status === 'in_stock' ? 'بالمخزن' : iss.status === 'sold' ? 'مباع' : iss.status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="text-[10px] text-slate-500 flex items-center justify-between px-1">
                            <span>إجمالي السرايل المدخلة: <b className="text-slate-800 font-mono">{totalSerialsCount}</b> (المقر: {mainSerialsCount} + المخزن: {sideSerialsCount}) من إجمالي المطلوب: <b className="text-slate-800 font-mono">{item.quantity}</b></span>
                            {totalSerialsCount > 0 && totalSerialsCount === Number(item.quantity) && (
                              <span className="text-emerald-600 font-bold flex items-center gap-1">
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>تم توزيع كامل سرايل الكمية بنجاح</span>
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Warehouse Allocation Section (Main + Multi-Vehicle Side Warehouses) */}
                    <div className="pt-2 border-t border-slate-200/60 bg-slate-50 p-3 rounded-xl space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                          <Building2 className="w-3.5 h-3.5 text-blue-600" />
                          <span>تقسيم وتوزيع الكمية بين المقر الرئيسي والمخازن الجانبية (العربيات):</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black ${
                            allocatedQtySum === Number(item.quantity)
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            الموزع: {allocatedQtySum} / {item.quantity}
                          </span>
                          {vehicles.length > 0 && sideAllocs.length < vehicles.length && (
                            <button
                              type="button"
                              onClick={() => handleAddSideAllocation(idx)}
                              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                            >
                              <Plus className="w-3 h-3" />
                              <span>إضافة مخزن جانبي (عربية)</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {/* Main HQ Box */}
                        <div className="p-2 bg-white border border-blue-200 rounded-xl flex items-center justify-between gap-2 shadow-2xs">
                          <span className="text-[11px] text-blue-900 font-bold">🏢 المقر الرئيسي:</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              max={item.quantity}
                              value={item.main_quantity !== undefined ? item.main_quantity : item.quantity}
                              onChange={(e) => {
                                const m = Math.max(0, Math.min(Number(item.quantity) || 0, Number(e.target.value) || 0));
                                handleItemChange(idx, 'main_quantity', m);
                              }}
                              className="w-16 px-2 py-1 bg-blue-50/50 border border-blue-200 rounded-lg text-xs font-bold font-mono text-center outline-none focus:border-blue-500 text-blue-900"
                            />
                            {allocatedQtySum !== Number(item.quantity) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const rem = Math.max(0, (Number(item.quantity) || 0) - sideAllocsQtySum);
                                  handleItemChange(idx, 'main_quantity', rem);
                                }}
                                className="text-[9px] px-1.5 py-0.5 bg-blue-100 hover:bg-blue-200 text-blue-800 rounded font-bold cursor-pointer"
                                title="وضع الباقي في المقر الرئيسي"
                              >
                                الباقي
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Multiple Selected Side Warehouses (Vehicles) */}
                        {sideAllocs.map((alloc, allocIdx) => (
                          <div key={`${alloc.vehicle_id}-${allocIdx}`} className="p-2 bg-white border border-indigo-200 rounded-xl flex items-center justify-between gap-1.5 shadow-2xs">
                            <select
                              value={alloc.vehicle_id}
                              onChange={(e) => handleAllocationChange(idx, allocIdx, 'vehicle_id', e.target.value)}
                              className="flex-1 min-w-0 px-1.5 py-1 bg-indigo-50/60 border border-indigo-200 rounded-lg text-[11px] font-bold text-indigo-900 outline-none"
                            >
                              {vehicles.map(v => {
                                const takenElsewhere = sideAllocs.some((o, oi) => oi !== allocIdx && String(o.vehicle_id) === String(v.id));
                                return (
                                  <option key={v.id} value={v.id} disabled={takenElsewhere}>
                                    🚐 {v.name} {takenElsewhere ? '(مختار)' : ''}
                                  </option>
                                );
                              })}
                            </select>
                            <input
                              type="number"
                              min="0"
                              max={item.quantity}
                              value={alloc.quantity}
                              onChange={(e) => handleAllocationChange(idx, allocIdx, 'quantity', e.target.value)}
                              className="w-14 px-1.5 py-1 bg-indigo-50/40 border border-indigo-200 rounded-lg text-xs font-bold font-mono text-center outline-none focus:border-indigo-500 text-indigo-800"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveSideAllocation(idx, allocIdx)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer shrink-0"
                              title="إزالة هذه العربية وإرجاع كميتها للمقر"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
          </div>

          {/* Payment & Totals Summary */}
          <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white p-5 rounded-2xl space-y-3 shadow-md">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <span className="text-xs text-indigo-200 block">إجمالي قيمة الفاتورة</span>
                <span className="text-xl font-black text-white">{totalBillAmount.toLocaleString('ar-EG')} ج.م</span>
              </div>

              <div>
                <label className="text-xs text-indigo-200 block mb-1">المبلغ المسدد الآن</label>
                {formPaymentMethod === 'credit' ? (
                  <span className="text-sm font-bold text-amber-300">0 ج.م (آجل بالكامل)</span>
                ) : (
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max={totalBillAmount}
                    placeholder={String(totalBillAmount)}
                    value={formPaidAmount}
                    onChange={(e) => setFormPaidAmount(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white/10 border border-white/20 rounded-xl text-sm font-bold text-white outline-none focus:bg-white/20"
                  />
                )}
              </div>

              <div>
                <span className="text-xs text-indigo-200 block">المتبقي على الحساب (آجل)</span>
                <span className={`text-xl font-black ${calculatedRemaining > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {calculatedRemaining.toLocaleString('ar-EG')} ج.م
                </span>
              </div>
            </div>

            <div>
              <input
                type="text"
                placeholder="ملاحظات إضافية على فاتورة الشراء..."
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-xl text-xs text-white placeholder-white/40 outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsNewPurchaseOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || totalBillAmount <= 0}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'جاري الحفظ...' : (editingPurchaseId ? 'حفظ التعديلات وتحديث المخزون' : 'حفظ الفاتورة وتوريد البضاعة')}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: QUICK ADD SUPPLIER                                         */}
      {/* =================================================================== */}
      <Modal
        isOpen={isQuickSupplierOpen}
        onClose={() => setIsQuickSupplierOpen(false)}
        title="إضافة مورد جديد سريعاً"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleQuickAddSupplier} className="space-y-3">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">اسم المورد المسؤول *</label>
            <input
              type="text"
              required
              value={quickSuppName}
              onChange={(e) => setQuickSuppName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              placeholder="مثال: الحاج محمود العربي"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">اسم الشركة / المعرض</label>
            <input
              type="text"
              value={quickSuppCompany}
              onChange={(e) => setQuickSuppCompany(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              placeholder="مثال: شركة النصر للتوريدات"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">رقم الهاتف</label>
            <input
              type="tel"
              value={quickSuppPhone}
              onChange={(e) => setQuickSuppPhone(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
              placeholder="010XXXXXXXX"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsQuickSupplierOpen(false)}
              className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold"
            >
              حفظ المورد
            </button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: PURCHASE DETAILS & PRINT                                   */}
      {/* =================================================================== */}
      <Modal
        isOpen={Boolean(selectedPurchase)}
        onClose={() => setSelectedPurchase(null)}
        title={`فاتورة شراء #${selectedPurchase?.purchase?.purchase_number || ''}`}
        maxWidth="max-w-2xl"
      >
        {selectedPurchase && (
          <div className="space-y-4">
            
            {/* Printable Container */}
            <div id="printable-purchase-bill" className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4 text-xs">
              
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-base font-black text-slate-900">فاتورة توريد مشتريات</h2>
                  <div className="text-slate-500 font-mono text-[11px] mt-0.5">
                    كود: {selectedPurchase.purchase.purchase_number}
                  </div>
                </div>

                <div className="text-left">
                  <div className="text-slate-500">التاريخ: {new Date(selectedPurchase.purchase.created_at).toLocaleDateString('ar-EG')}</div>
                  <div className="font-bold text-indigo-700">
                    {selectedPurchase.purchase.payment_method === 'cash' ? '💵 مسدد نقداً' : (selectedPurchase.purchase.payment_method === 'credit' ? '⏳ آجل على الحساب' : '💳 سداد بنكي')}
                  </div>
                </div>
              </div>

              {/* Supplier Info */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-400">المورد: </span>
                  <span className="font-bold text-slate-800">{selectedPurchase.purchase.supplier_company || selectedPurchase.purchase.supplier_name}</span>
                </div>
                {selectedPurchase.purchase.supplier_phone && (
                  <div>
                    <span className="text-slate-400">الهاتف: </span>
                    <span className="font-mono font-bold text-slate-800" dir="ltr">{selectedPurchase.purchase.supplier_phone}</span>
                  </div>
                )}
                {(selectedPurchase.purchase.supplier_location_name || selectedPurchase.purchase.supplier_location_address) && (
                  <div className="col-span-2 pt-2 border-t border-slate-200/80 flex items-center gap-1.5 text-indigo-900 font-bold">
                    <span>📍 موقع / مستودع التوريد:</span>
                    <span className="text-indigo-950 font-black">{selectedPurchase.purchase.supplier_location_name || 'المقر الرئيسي / المستودع'}</span>
                    {selectedPurchase.purchase.supplier_location_address && (
                      <span className="text-slate-500 font-medium">({selectedPurchase.purchase.supplier_location_address})</span>
                    )}
                  </div>
                )}
              </div>

              {/* Items Table */}
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <th className="py-2 px-3">الصنف</th>
                    <th className="py-2 px-3 text-center">الكمية</th>
                    <th className="py-2 px-3">سعر الشراء</th>
                    <th className="py-2 px-3 text-center">الخصم</th>
                    <th className="py-2 px-3 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedPurchase.items.map((it, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-bold text-slate-900">
                        <div>{it.product_name} <span className="text-[10px] text-slate-400 font-mono">({it.product_code})</span></div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {Number(it.main_quantity || 0) > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded font-bold">
                              🏢 المقر: {it.main_quantity}
                            </span>
                          )}
                          {Array.isArray(it.side_allocations) && it.side_allocations.length > 0 ? (
                            it.side_allocations.map((sa, sai) => (
                              <span key={sai} className="text-[10px] px-1.5 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded font-bold">
                                🚐 {sa.vehicle_name || `عربية #${sa.vehicle_id}`}: {sa.quantity}
                              </span>
                            ))
                          ) : Number(it.side_quantity || 0) > 0 ? (
                            <span className="text-[10px] px-1.5 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded font-bold">
                              🚐 المخزن الجانبي: {it.side_quantity}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-center font-bold">{it.quantity} {it.unit}</td>
                      <td className="py-2 px-3 font-mono">{Number(it.unit_cost).toLocaleString('ar-EG')} ج.م</td>
                      <td className="py-2 px-3 text-center font-bold text-amber-700">
                        {Number(it.discount_amount || 0) > 0 ? (
                          <span>
                            {Number(it.discount_amount).toLocaleString('ar-EG')} ج.م
                            {it.discount_type === 'percent' && (
                              <span className="text-[10px] text-slate-400 block font-mono">({it.discount_percent}%)</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-left font-black text-slate-900">
                        {Number(it.total_cost).toLocaleString('ar-EG')} ج.م
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Tracked Serials List if available */}
              {selectedPurchase.serials && selectedPurchase.serials.length > 0 && (
                <div className="bg-indigo-50/70 p-3 rounded-xl border border-indigo-100 space-y-1.5">
                  <span className="font-bold text-indigo-900 flex items-center gap-1.5 text-xs">
                    <Tag className="w-3.5 h-3.5 text-indigo-600" />
                    <span>أرقام السيريال المسجلة في هذه الفاتورة ({selectedPurchase.serials.length} جهاز):</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedPurchase.serials.map((s, si) => (
                      <span key={si} className="px-2 py-0.5 bg-white text-indigo-800 rounded-lg text-[10px] font-mono font-bold border border-indigo-200 inline-flex items-center gap-1">
                        <span>{s.serial_number}</span>
                        <span className={`font-sans text-[9px] px-1 rounded ${
                          s.warehouse === 'side' ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'
                        }`}>
                          {s.warehouse === 'side' ? `🚐 ${s.side_vehicle_name || 'جانبى'}` : '🏢 المقر'}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Financial Summary */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-center justify-between text-xs font-bold">
                <div>
                  <span className="text-slate-500">الإجمالي: </span>
                  <span className="text-slate-900 font-black">{Number(selectedPurchase.purchase.total_amount).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div>
                  <span className="text-slate-500">المدفوع: </span>
                  <span className="text-emerald-700 font-black">{Number(selectedPurchase.purchase.paid_amount).toLocaleString('ar-EG')} ج.م</span>
                </div>
                <div>
                  <span className="text-slate-500">المتبقي: </span>
                  <span className="text-rose-700 font-black">{Number(selectedPurchase.purchase.remaining_amount).toLocaleString('ar-EG')} ج.م</span>
                </div>
              </div>

            </div>

            {/* Action Buttons */}
            <div className="flex justify-end gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleGuardedEditPurchase(selectedPurchase.purchase)}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <span>✏️ تعديل هذه الفاتورة</span>
              </button>
              <button
                type="button"
                onClick={() => handleGuardedDeletePurchase(selectedPurchase.purchase)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>حذف الفاتورة</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة الفاتورة</span>
              </button>
            </div>

          </div>
        )}
      </Modal>

      {/* Camera Barcode Scanner for item serials */}
      <QRScannerModal
        isOpen={isScannerOpen}
        onClose={() => {
          setIsScannerOpen(false);
          setActiveScanItemIndex(null);
        }}
        onScan={async (scannedSerial) => {
          if (activeScanItemIndex !== null && scannedSerial) {
            const clean = String(scannedSerial).trim();
            if (!clean) return;

            // Check if already in current invoice
            if (duplicateSerialsSummary.serialOccurrences.has(clean)) {
              const occs = duplicateSerialsSummary.serialOccurrences.get(clean);
              alert(`السيريال (${clean}) تم إدخاله مسبقاً في (${occs[0].productName})! لا يمكن لنفس المنتج أو لمنتج مختلف احتواء نفس السيريال.`);
              return;
            }

            // Check if already in database
            try {
              const checkRes = await api.lookupSerial(clean);
              if (checkRes.success && checkRes.serial) {
                alert(`السيريال (${clean}) مسجل مسبقاً في النظام للصنف (${checkRes.serial.product_name}) بحالة [${checkRes.serial.status}]!`);
                return;
              }
            } catch (err) {
              // 404 is good for new purchase
            }

            setFormItems(prev => {
              const updated = [...prev];
              const cur = updated[activeScanItemIndex];
              if (!cur) return prev;

              if (scanTarget.type === 'vehicle' && scanTarget.vehicleId) {
                const allocs = [...(cur.side_allocations || [])];
                const ai = allocs.findIndex(a => String(a.vehicle_id) === String(scanTarget.vehicleId));
                if (ai >= 0) {
                  const curText = allocs[ai].serials_text || '';
                  allocs[ai] = { ...allocs[ai], serials_text: curText ? `${curText}\n${clean}` : clean };
                }
                updated[activeScanItemIndex] = syncItemCountsFromBuckets({
                  ...cur,
                  side_allocations: allocs,
                  track_serials: true
                });
              } else {
                const curText = cur.main_serials_text || '';
                const newText = curText ? `${curText}\n${clean}` : clean;
                updated[activeScanItemIndex] = syncItemCountsFromBuckets({
                  ...cur,
                  main_serials_text: newText,
                  track_serials: true
                });
              }
              return updated;
            });
          }
          setIsScannerOpen(false);
          setActiveScanItemIndex(null);
        }}
        title={`مسح سيريال الجهاز لإضافته إلى (${
          scanTarget.type === 'vehicle'
            ? (vehicles.find(v => String(v.id) === String(scanTarget.vehicleId))?.name || 'العربية / المخزن الجانبي')
            : 'المقر الرئيسي'
        })`}
      />

      {/* Manager Action Authorization Guard Modal */}
      <ManagerActionModal {...guardModal} onClose={closeGuardModal} />

    </div>
  );
}
