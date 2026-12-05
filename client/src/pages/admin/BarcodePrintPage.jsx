import React, { useState, useEffect, useMemo, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { api } from '../../services/api';
import { escapeHtml } from '../../utils/htmlSanitizer';
import { 
  Barcode, Printer, Search, Plus, Trash2, RefreshCw, 
  Settings, CheckSquare, Square, Layers, Store, DollarSign, 
  Tag, QrCode, Sparkles, AlertCircle, CheckCircle2, ChevronRight, Sliders
} from 'lucide-react';

const LABEL_PRESETS = [
  { id: 'roll_38x25', name: 'رول حراري 38 × 25 مم (طابعات الباركود)', type: 'roll', widthMm: 38, heightMm: 25, isDefault: true },
  { id: 'roll_40x30', name: 'رول حراري 40 × 30 مم (طابعات الباركود)', type: 'roll', widthMm: 40, heightMm: 30 },
  { id: 'roll_50x25', name: 'رول حراري 50 × 25 مم (طابعات الباركود)', type: 'roll', widthMm: 50, heightMm: 25 },
  { id: 'roll_50x30', name: 'رول حراري 50 × 30 مم (طابعات الباركود)', type: 'roll', widthMm: 50, heightMm: 30 },
  { id: 'roll_60x40', name: 'رول حراري 60 × 40 مم (طابعات الباركود)', type: 'roll', widthMm: 60, heightMm: 40 },
  { id: 'roll_80x50', name: 'رول حراري 80 × 50 مم (طابعات الباركود الكبيرة)', type: 'roll', widthMm: 80, heightMm: 50 },
  { id: 'roll_custom', name: 'تخصيص مقاس يدوي بالـ مم (Custom Size)', type: 'custom_roll', widthMm: 38, heightMm: 25 },
  { id: 'a4_single', name: 'ورقة A4 عادية (ملصق صغير بحجمه الفعلي في جزء من الورقة للقص)', type: 'a4_single', widthMm: 50, heightMm: 30 },
  { id: 'a4_24', name: 'ورق A4 مقسم ملصقات (24 ملصق - 3×8)', type: 'sheet', cols: 3, rows: 8, widthMm: 65, heightMm: 35 },
  { id: 'a4_30', name: 'ورق A4 مقسم ملصقات (30 ملصق - 3×10)', type: 'sheet', cols: 3, rows: 10, widthMm: 65, heightMm: 28 },
  { id: 'a4_40', name: 'ورق A4 مقسم ملصقات (40 ملصق - 4×10)', type: 'sheet', cols: 4, rows: 10, widthMm: 48, heightMm: 28 }
];

export default function BarcodePrintPage() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyInStock, setOnlyInStock] = useState(false);

  // Print Queue: Array of { product, count }
  const [printQueue, setPrintQueue] = useState([]);

  // Label Configuration
  const [selectedPresetId, setSelectedPresetId] = useState('roll_38x25');
  const [customWidth, setCustomWidth] = useState(38);
  const [customHeight, setCustomHeight] = useState(25);
  const [printOrientation, setPrintOrientation] = useState('preset'); // 'preset' (أبعاد الملصق الأصلية) | 'portrait' (طولي) | 'landscape' (عرضي)
  const [storeName, setStoreName] = useState('المتجر العام');
  const [showStoreName, setShowStoreName] = useState(true);
  const [showProductName, setShowProductName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showProductCode, setShowProductCode] = useState(true);
  const [showBarcodeText, setShowBarcodeText] = useState(true);
  const [fontSizeRatio, setFontSizeRatio] = useState('normal'); // 'compact' | 'normal' | 'large'
  const [currencySymbol, setCurrencySymbol] = useState('ج.م');

  // Load configured store name & default barcode printer on mount
  useEffect(() => {
    try {
      const cached = localStorage.getItem('store_settings');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.name) setStoreName(parsed.name);
        if (parsed.default_barcode_printer) {
          const map = {
            '38x25': 'roll_38x25',
            '40x30': 'roll_40x30',
            '50x25': 'roll_50x25',
            '50x30': 'roll_50x30',
            '60x40': 'roll_60x40',
            'a4_single': 'a4_single',
            'a4_sheet': 'a4_24'
          };
          if (map[parsed.default_barcode_printer]) {
            setSelectedPresetId(map[parsed.default_barcode_printer]);
          }
        }
      }
    } catch (e) {}
  }, []);

  // Batch Barcode generation state
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [batchMessage, setBatchMessage] = useState(null);

  // SVGs refs map
  const svgRefs = useRef({});

  const currentPreset = useMemo(() => {
    return LABEL_PRESETS.find(p => p.id === selectedPresetId) || LABEL_PRESETS[0];
  }, [selectedPresetId]);

  // Active Dimensions considering Preset, Custom size, and Orientation
  const activeDimensions = useMemo(() => {
    let w = currentPreset.widthMm;
    let h = currentPreset.heightMm;

    if (selectedPresetId === 'roll_custom') {
      w = Math.max(15, parseInt(customWidth, 10) || 38);
      h = Math.max(10, parseInt(customHeight, 10) || 25);
    }

    if (printOrientation === 'portrait') {
      return {
        widthMm: Math.min(w, h),
        heightMm: Math.max(w, h)
      };
    } else if (printOrientation === 'landscape') {
      return {
        widthMm: Math.max(w, h),
        heightMm: Math.min(w, h)
      };
    }
    return { widthMm: w, heightMm: h };
  }, [currentPreset, selectedPresetId, customWidth, customHeight, printOrientation]);

  const loadProducts = async () => {
    try {
      setLoading(true);
      const res = await api.getProducts();
      if (res.success && res.products) {
        setProducts(res.products);
      }
    } catch (err) {
      console.error('Error loading products for barcode printing:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  // Categories list for filter
  const categories = useMemo(() => {
    const set = new Set();
    products.forEach(p => {
      if (p.category) set.add(p.category);
      if (p.department) set.add(p.department);
    });
    return Array.from(set);
  }, [products]);

  // Filtered available products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      if (onlyInStock && (!p.stock_quantity || p.stock_quantity <= 0)) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter && p.department !== categoryFilter) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.code && p.code.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, categoryFilter, onlyInStock]);

  // Add to queue
  const addToQueue = (product, count = 1) => {
    setPrintQueue(prev => {
      const idx = prev.findIndex(item => item.product.id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx].count += count;
        return copy;
      }
      return [...prev, { product, count: count || 1 }];
    });
  };

  const updateQueueCount = (productId, count) => {
    const val = Math.max(1, parseInt(count, 10) || 1);
    setPrintQueue(prev => prev.map(item => item.product.id === productId ? { ...item, count: val } : item));
  };

  const removeFromQueue = (productId) => {
    setPrintQueue(prev => prev.filter(item => item.product.id !== productId));
  };

  const clearQueue = () => {
    setPrintQueue([]);
  };

  const addAllFilteredToQueue = () => {
    setPrintQueue(prev => {
      const map = new Map(prev.map(i => [i.product.id, i.count]));
      filteredProducts.forEach(p => {
        if (!map.has(p.id)) {
          map.set(p.id, p.stock_quantity > 0 ? p.stock_quantity : 1);
        }
      });
      return Array.from(map.entries()).map(([id, count]) => {
        const product = products.find(p => p.id === id);
        return { product, count };
      });
    });
  };

  const totalLabelsToPrint = useMemo(() => {
    return printQueue.reduce((sum, item) => sum + (item.count || 0), 0);
  }, [printQueue]);

  // Flat list of individual stickers for rendering
  const flattenedStickers = useMemo(() => {
    const list = [];
    printQueue.forEach(item => {
      const { product, count } = item;
      const barcodeValue = (product.barcode && product.barcode.trim()) ? product.barcode.trim() : (product.code || '000000');
      for (let i = 0; i < count; i++) {
        list.push({
          uid: `${product.id}-${i}`,
          product,
          barcodeValue,
          index: i + 1,
          totalForProduct: count
        });
      }
    });
    return list;
  }, [printQueue]);

  // Render barcodes in SVGs via JsBarcode whenever flattenedStickers or preview changes
  useEffect(() => {
    flattenedStickers.forEach((stk) => {
      const el = svgRefs.current[stk.uid];
      if (el && stk.barcodeValue) {
        try {
          JsBarcode(el, stk.barcodeValue, {
            format: 'CODE128',
            width: activeDimensions.widthMm <= 35 ? 1.05 : (activeDimensions.widthMm <= 45 ? 1.2 : 1.35),
            height: activeDimensions.heightMm <= 25 ? 18 : (activeDimensions.heightMm <= 32 ? 22 : 28),
            displayValue: showBarcodeText,
            fontSize: activeDimensions.heightMm <= 25 ? 8 : 9.5,
            font: 'monospace',
            margin: 2,
            background: 'transparent',
            lineColor: '#000000'
          });
        } catch (e) {
          // If value is invalid for code128 fallback to clean code
          try {
            JsBarcode(el, stk.product.code || '0000', {
              format: 'CODE128',
              width: 1.1,
              height: 18,
              displayValue: showBarcodeText,
              fontSize: 8,
              margin: 2
            });
          } catch (err) {}
        }
      }
    });
  }, [flattenedStickers, activeDimensions, showBarcodeText]);

  // Trigger clean browser print using an isolated popup window containing ONLY the barcode stickers
  const handlePrint = () => {
    if (totalLabelsToPrint === 0) return;

    const printWindow = window.open('', '_blank', 'width=750,height=850');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة (Popups) لإتمام طباعة ملصقات الباركود');
      return;
    }

    const isRoll = currentPreset.type === 'roll' || currentPreset.type === 'custom_roll';
    const isA4Single = currentPreset.type === 'a4_single';
    const isSheet = currentPreset.type === 'sheet';

    const printWidthMm = activeDimensions.widthMm;
    const printHeightMm = activeDimensions.heightMm;

    // Generate stickers HTML with embedded SVG barcodes
    const stickersHtml = flattenedStickers.map((stk) => {
      let barcodeSvgHtml = '';
      try {
        const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        JsBarcode(svgNode, String(stk.barcodeValue || stk.product.code || '0000').trim(), {
          format: 'CODE128',
          width: printWidthMm <= 35 ? 1.05 : (printWidthMm <= 45 ? 1.2 : 1.35),
          height: printHeightMm <= 25 ? 17 : (printHeightMm <= 32 ? 22 : 28),
          displayValue: showBarcodeText,
          fontSize: printHeightMm <= 25 ? 8 : 9.5,
          font: 'monospace',
          margin: 1,
          background: 'transparent',
          lineColor: '#000000'
        });
        barcodeSvgHtml = svgNode.outerHTML;
      } catch (err) {
        barcodeSvgHtml = `<div style="font-family:monospace; font-size:9px; font-weight:bold;">${escapeHtml(stk.barcodeValue)}</div>`;
      }

      return `
        <div class="barcode-sticker-item">
          ${showStoreName && storeName ? `<div class="store-name">${escapeHtml(storeName)}</div>` : ''}
          ${showProductName ? `<div class="product-name">${escapeHtml(stk.product.name)}</div>` : ''}
          <div class="barcode-svg-container">${barcodeSvgHtml}</div>
          <div class="bottom-row">
            ${showProductCode ? `<span class="product-code">#${escapeHtml(stk.product.code || '')}</span>` : ''}
            ${showPrice ? `<span class="product-price">${Number(stk.product.unit_price || 0).toLocaleString('ar-EG')} ${escapeHtml(currencySymbol)}</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    let pageCss = '';
    if (isRoll) {
      pageCss = `
        @page {
          size: ${printWidthMm}mm ${printHeightMm}mm;
          margin: 0;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          width: ${printWidthMm}mm;
          height: ${printHeightMm}mm;
          max-width: ${printWidthMm}mm;
          max-height: ${printHeightMm}mm;
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #000000;
          direction: rtl;
          text-align: right;
          font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
          overflow: hidden;
        }
        .barcode-sticker-item {
          width: ${printWidthMm}mm;
          height: ${printHeightMm}mm;
          max-width: ${printWidthMm}mm;
          max-height: ${printHeightMm}mm;
          box-sizing: border-box;
          margin: 0 auto;
          padding: 0.8mm 1mm;
          page-break-inside: avoid;
          break-inside: avoid;
          page-break-after: always;
          break-after: page;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          align-items: center;
          text-align: center;
          overflow: hidden;
        }
        .barcode-sticker-item:last-child {
          page-break-after: auto !important;
          break-after: auto !important;
        }
        .store-name {
          font-size: 7.5px;
          font-weight: 800;
          color: #222;
          width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          border-bottom: 0.5px solid #eee;
          padding-bottom: 0.2mm;
          margin-bottom: 0.2mm;
        }
        .product-name {
          font-size: 8px;
          font-weight: 700;
          color: #000;
          width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 0.2mm;
        }
        .barcode-svg-container {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          flex: 1;
          overflow: hidden;
        }
        .barcode-svg-container svg {
          max-width: 98%;
          max-height: 100%;
        }
        .bottom-row {
          width: 100%;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 7.5px;
          font-weight: 800;
          border-top: 0.5px solid #eee;
          padding-top: 0.2mm;
          margin-top: 0.2mm;
        }
        .product-code {
          font-family: monospace;
          color: #444;
          font-size: 7px;
        }
        .product-price {
          color: #000;
          font-weight: 900;
          font-size: 8px;
        }
      `;
    } else if (isA4Single) {
      pageCss = `
        @page {
          size: A4 portrait;
          margin: 10mm;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #000000;
          direction: rtl;
          text-align: right;
          font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .a4-single-container {
          display: flex;
          flex-wrap: wrap;
          gap: 4mm;
          align-items: flex-start;
        }
        .barcode-sticker-item {
          width: ${printWidthMm}mm;
          height: ${printHeightMm}mm;
          max-width: ${printWidthMm}mm;
          max-height: ${printHeightMm}mm;
          box-sizing: border-box;
          border: 1px dashed #555555;
          border-radius: 1.5mm;
          margin: 0;
          padding: 1.2mm 1mm;
          page-break-inside: avoid;
          break-inside: avoid;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          align-items: center;
          text-align: center;
          overflow: hidden;
        }
        .store-name {
          font-size: 8px;
          font-weight: 800;
          color: #222;
          width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          border-bottom: 0.5px solid #eee;
          padding-bottom: 0.3mm;
          margin-bottom: 0.3mm;
        }
        .product-name {
          font-size: 8.5px;
          font-weight: 700;
          color: #000;
          width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 0.3mm;
        }
        .barcode-svg-container {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          flex: 1;
          overflow: hidden;
        }
        .barcode-svg-container svg {
          max-width: 98%;
          max-height: 100%;
        }
        .bottom-row {
          width: 100%;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 8px;
          font-weight: 800;
          border-top: 0.5px solid #eee;
          padding-top: 0.3mm;
          margin-top: 0.3mm;
        }
        .product-code {
          font-family: monospace;
          color: #444;
          font-size: 7.5px;
        }
        .product-price {
          color: #000;
          font-weight: 900;
          font-size: 8.5px;
        }
      `;
    } else {
      pageCss = `
        @page {
          size: A4 portrait;
          margin: 6mm 4mm;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          margin: 0;
          padding: 0;
          background: #fff;
          color: #000;
          direction: rtl;
          font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
        }
        .sheet-container {
          display: grid;
          grid-template-columns: repeat(${currentPreset.cols || 3}, minmax(0, 1fr));
          gap: 2mm;
          justify-content: center;
        }
        .barcode-sticker-item {
          width: ${printWidthMm}mm;
          height: ${printHeightMm}mm;
          max-width: ${printWidthMm}mm;
          max-height: ${printHeightMm}mm;
          box-sizing: border-box;
          border: 0.5px dashed #ccc;
          padding: 1.5mm 1mm;
          page-break-inside: avoid;
          break-inside: avoid;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          align-items: center;
          text-align: center;
          overflow: hidden;
        }
        .store-name { font-size: 8px; font-weight: 800; color: #333; width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .product-name { font-size: 9px; font-weight: 700; color: #000; width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .barcode-svg-container { width: 100%; display: flex; align-items: center; justify-content: center; flex: 1; overflow: hidden; }
        .barcode-svg-container svg { max-width: 95%; max-height: 100%; }
        .bottom-row { width: 100%; display: flex; justify-content: space-between; align-items: center; font-size: 8.5px; font-weight: 800; }
        .product-code { font-family: monospace; color: #444; }
        .product-price { color: #000; font-weight: 900; }
      `;
    }

    const html = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>طباعة ملصقات الباركود</title>
        <style>
          ${pageCss}
        </style>
      </head>
      <body>
        ${isRoll ? stickersHtml : (isA4Single ? `<div class="a4-single-container">${stickersHtml}</div>` : `<div class="sheet-container">${stickersHtml}</div>`)}
        <script>
          window.onload = function() {
            window.print();
            window.onafterprint = function() { window.close(); };
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  };

  // Batch generate barcodes for products missing one
  const handleBatchGenerate = async () => {
    try {
      setBatchGenerating(true);
      setBatchMessage(null);
      const res = await api.batchGenerateBarcodes();
      if (res.success) {
        setBatchMessage(res.message);
        await loadProducts();
        setTimeout(() => setBatchMessage(null), 6000);
      }
    } catch (err) {
      console.error(err);
      setBatchMessage('فشل في التوليد الجماعي للباركود');
    } finally {
      setBatchGenerating(false);
    }
  };

  const missingBarcodeCount = useMemo(() => {
    return products.filter(p => !p.barcode || !p.barcode.trim()).length;
  }, [products]);

  return (
    <div className="space-y-6">

      {/* Page Header (Screen Only) */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5">
            <Barcode className="w-7 h-7 text-indigo-600" />
            <span>طباعة وتصميم ملصقات الباركود</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            طباعة ملصقات الباركود لطابعات الرول الحراري (Xprinter / Zebra) وأوراق الملصقات A4 مع تخصيص المقاسات
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {missingBarcodeCount > 0 && (
            <button
              onClick={handleBatchGenerate}
              disabled={batchGenerating}
              className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="توليد باركود قياسي فريد تلقائياً لجميع الأصناف التي ليس لها باركود"
            >
              <Sparkles className={`w-4 h-4 text-amber-600 ${batchGenerating ? 'animate-spin' : ''}`} />
              <span>{batchGenerating ? 'جاري التوليد...' : `توليد باركود للأصناف الناقصة (${missingBarcodeCount})`}</span>
            </button>
          )}

          <button
            onClick={handlePrint}
            disabled={totalLabelsToPrint === 0}
            className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 shadow-md transition-all cursor-pointer ${
              totalLabelsToPrint > 0
                ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Printer className="w-4 h-4" />
            <span>طباعة الملصقات ({totalLabelsToPrint})</span>
          </button>
        </div>
      </div>

      {batchMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{batchMessage}</span>
        </div>
      )}

      {/* Main Grid: Controls + Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Product Picker & Queue (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* Print Queue Card */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-600" />
                <h3 className="font-bold text-slate-800 text-sm">قائمة الطباعة المختارة</h3>
                <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs font-black rounded-lg">
                  {totalLabelsToPrint} ملصق
                </span>
              </div>
              {printQueue.length > 0 && (
                <button
                  onClick={clearQueue}
                  className="text-xs text-rose-500 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إفراغ القائمة</span>
                </button>
              )}
            </div>

            {printQueue.length === 0 ? (
              <div className="p-6 text-center text-slate-400 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200 text-xs">
                لا توجد أصناف في قائمة الطباعة حتى الآن.<br />
                اختر الأصناف من الأسفل لإضافتها إلى قائمة الطباعة.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                {printQueue.map((item) => (
                  <div 
                    key={item.product.id}
                    className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-800 truncate">{item.product.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2 mt-0.5">
                        <span>كود: {item.product.code}</span>
                        {item.product.barcode && <span>• باركود: {item.product.barcode}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                        <button
                          type="button"
                          onClick={() => updateQueueCount(item.product.id, item.count - 1)}
                          className="px-2 py-1 text-slate-600 hover:bg-slate-100 font-bold cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="1"
                          value={item.count}
                          onChange={(e) => updateQueueCount(item.product.id, e.target.value)}
                          className="w-12 text-center font-bold text-xs py-1 border-x border-slate-200 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => updateQueueCount(item.product.id, item.count + 1)}
                          className="px-2 py-1 text-slate-600 hover:bg-slate-100 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeFromQueue(item.product.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                        title="إزالة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Product Search & Selection Card */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <Search className="w-4 h-4 text-indigo-600" />
                <span>اختيار المنتجات</span>
              </h3>
              {filteredProducts.length > 0 && (
                <button
                  onClick={addAllFilteredToQueue}
                  className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة نتائج البحث ({filteredProducts.length})</span>
                </button>
              )}
            </div>

            {/* Filters */}
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  placeholder="بحث باسم الصنف، الكود، أو الباركود..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                >
                  <option value="all">جميع الأقسام والتصنيفات</option>
                  {categories.map((c, i) => (
                    <option key={i} value={c}>{c}</option>
                  ))}
                </select>

                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyInStock}
                    onChange={(e) => setOnlyInStock(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>المتوفر بالمخزن فقط</span>
                </label>
              </div>
            </div>

            {/* Product List */}
            <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
              {loading ? (
                <div className="text-center py-6 text-xs text-slate-400">جاري تحميل المنتجات...</div>
              ) : filteredProducts.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">لا توجد منتجات مطابقة للبحث</div>
              ) : (
                filteredProducts.map((p) => {
                  const inQueue = printQueue.find(i => i.product.id === p.id);
                  return (
                    <div
                      key={p.id}
                      className="p-2.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/60 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-800 truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>{p.unit_price} ج.م</span>
                          <span>• المخزن: {p.stock_quantity || 0}</span>
                          {p.barcode ? (
                            <span className="text-emerald-700 font-mono text-[10px] bg-emerald-50 px-1 rounded">
                              {p.barcode}
                            </span>
                          ) : (
                            <span className="text-amber-700 text-[10px] bg-amber-50 px-1 rounded">بدون باركود</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {inQueue ? (
                          <span className="px-2.5 py-1 bg-indigo-100 text-indigo-800 font-black rounded-lg text-[11px]">
                            {inQueue.count} بالقائمة
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => addToQueue(p, 1)}
                          className="px-2.5 py-1 bg-white hover:bg-indigo-600 hover:text-white text-indigo-700 border border-indigo-200 rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer"
                        >
                          + إضافة
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Settings & Live Preview (7 cols) */}
        <div className="lg:col-span-7 space-y-6">

          {/* Configuration Card */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <Sliders className="w-4 h-4 text-indigo-600" />
              <span>إعدادات وتخصيص ملصق الباركود</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نوع وحجم الورق / الملصق:
                </label>
                <select
                  value={selectedPresetId}
                  onChange={(e) => setSelectedPresetId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <optgroup label="طابعات الرول الحراري (Thermal Barcode Printers)">
                    {LABEL_PRESETS.filter(p => p.type === 'roll' || p.type === 'custom_roll').map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="طابعات A4 العادية (طباعة ملصق بحجمه الفعلي)">
                    {LABEL_PRESETS.filter(p => p.type === 'a4_single').map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="ورق ملصقات A4 مقسم جاهز (A4 Sticker Sheets)">
                    {LABEL_PRESETS.filter(p => p.type === 'sheet').map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اتجاه طباعة الملصق:
                </label>
                <select
                  value={printOrientation}
                  onChange={(e) => setPrintOrientation(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-indigo-700 outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="preset">أبعاد الملصق الأصلية (تلقائي)</option>
                  <option value="portrait">طولي / رأسي (Portrait)</option>
                  <option value="landscape">عرضي / أفقي (Landscape)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم المتجر / الشركة على الملصق:
                </label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="اسم المحل أو المتجر"
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>
            </div>

            {/* Custom Dimensions Inputs (when roll_custom is selected) */}
            {selectedPresetId === 'roll_custom' && (
              <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-indigo-900 mb-1">عرض الملصق (بالمليمتر):</label>
                  <input
                    type="number"
                    min="15"
                    max="150"
                    value={customWidth}
                    onChange={(e) => setCustomWidth(e.target.value)}
                    className="w-full p-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold outline-none"
                    placeholder="مثال: 38"
                  />
                </div>
                <div>
                  <label className="block font-bold text-indigo-900 mb-1">ارتفاع الملصق (بالمليمتر):</label>
                  <input
                    type="number"
                    min="10"
                    max="150"
                    value={customHeight}
                    onChange={(e) => setCustomHeight(e.target.value)}
                    className="w-full p-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold outline-none"
                    placeholder="مثال: 25"
                  />
                </div>
              </div>
            )}

            {/* Checkboxes: Elements to show on sticker */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                العناصر الظاهرة داخل الملصق:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showStoreName}
                    onChange={(e) => setShowStoreName(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>اسم المتجر</span>
                </label>

                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showProductName}
                    onChange={(e) => setShowProductName(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>اسم الصنف</span>
                </label>

                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>سعر البيع</span>
                </label>

                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showProductCode}
                    onChange={(e) => setShowProductCode(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>كود الصنف</span>
                </label>

                <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showBarcodeText}
                    onChange={(e) => setShowBarcodeText(e.target.checked)}
                    className="rounded text-indigo-600 cursor-pointer"
                  />
                  <span>أرقام الباركود</span>
                </label>
              </div>
            </div>
          </div>

          {/* Interactive Live Preview & Print Container */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-indigo-600" />
                <h3 className="font-bold text-slate-800 text-sm">معاينة مباشرة لشكل الملصقات</h3>
                <span className="text-[11px] text-indigo-700 font-bold bg-indigo-50 px-2.5 py-0.5 rounded-lg border border-indigo-100">
                  {activeDimensions.widthMm} × {activeDimensions.heightMm} مم
                </span>
              </div>

              {totalLabelsToPrint > 0 && (
                <button
                  onClick={handlePrint}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-black shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الآن ({totalLabelsToPrint})</span>
                </button>
              )}
            </div>

            {totalLabelsToPrint === 0 ? (
              <div className="p-12 text-center text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200 text-xs">
                حدد أصنافاً من القائمة على اليمين لتظهر معاينة الملصقات هنا فوراً.
              </div>
            ) : (
              <div className="bg-slate-100/70 p-4 rounded-2xl max-h-[520px] overflow-y-auto border border-slate-200/60">
                {/* Print Canvas: this element prints on paper */}
                <div 
                  id="barcode-print-canvas"
                  className={
                    currentPreset.type === 'sheet'
                      ? 'grid gap-2 justify-center'
                      : currentPreset.type === 'a4_single'
                        ? 'flex flex-wrap gap-3 justify-start'
                        : 'flex flex-col items-center gap-3'
                  }
                  style={
                    currentPreset.type === 'sheet'
                      ? { gridTemplateColumns: `repeat(${currentPreset.cols}, minmax(0, 1fr))` }
                      : {}
                  }
                >
                  {flattenedStickers.map((stk) => {
                    return (
                      <div
                        key={stk.uid}
                        className={`barcode-sticker-item bg-white text-black p-2 border rounded-md shadow-xs flex flex-col items-center justify-between text-center overflow-hidden ${
                          currentPreset.type === 'a4_single' ? 'border-dashed border-slate-400' : 'border-slate-300'
                        }`}
                        style={{
                          width: `${activeDimensions.widthMm}mm`,
                          minHeight: `${activeDimensions.heightMm}mm`,
                          maxHeight: `${activeDimensions.heightMm}mm`,
                          boxSizing: 'border-box'
                        }}
                      >
                        {/* Store Name */}
                        {showStoreName && storeName && (
                          <div className="text-[9px] font-black tracking-tight text-slate-700 line-clamp-1 w-full border-b border-slate-100 pb-0.5">
                            {storeName}
                          </div>
                        )}

                        {/* Product Name */}
                        {showProductName && (
                          <div className="text-[10px] font-bold text-slate-900 line-clamp-1 w-full my-0.5">
                            {stk.product.name}
                          </div>
                        )}

                        {/* Barcode SVG */}
                        <div className="w-full flex items-center justify-center my-auto overflow-hidden">
                          <svg 
                            ref={(el) => { svgRefs.current[stk.uid] = el; }} 
                            className="max-w-full"
                          ></svg>
                        </div>

                        {/* Bottom Row: Code & Price */}
                        <div className="flex items-center justify-between w-full text-[9px] font-black mt-0.5 border-t border-slate-100 pt-0.5">
                          {showProductCode && (
                            <span className="font-mono text-slate-600 text-[8px] truncate">
                              #{stk.product.code}
                            </span>
                          )}
                          {showPrice && (
                            <span className="text-black font-extrabold mr-auto">
                              {stk.product.unit_price} {currencySymbol}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}
