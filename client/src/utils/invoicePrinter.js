import JsBarcode from 'jsbarcode';
import { escapeHtml } from './htmlSanitizer';
import { getPaymentMethodLabel, parsePaymentBreakdown } from './paymentFormat';

/**
 * Generates an inline SVG string for the invoice barcode (Code128).
 */
export function generateInvoiceBarcodeSvg(invoiceNumber) {
  if (!invoiceNumber) return '';
  try {
    const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svgNode, String(invoiceNumber).trim(), {
      format: 'CODE128',
      width: 1.6,
      height: 38,
      displayValue: true,
      fontSize: 12,
      font: 'monospace',
      margin: 4,
      background: 'transparent',
      lineColor: '#000000'
    });
    return svgNode.outerHTML;
  } catch (e) {
    console.error('Failed to generate invoice barcode:', e);
    return `<div style="font-family:monospace; font-size:12px; font-weight:bold; padding:4px;">*${escapeHtml(invoiceNumber)}*</div>`;
  }
}

/**
 * Main Unified Invoice Printing Function
 * Supports 'thermal_80', 'thermal_57', and 'a4' print profiles.
 */
export function printInvoiceDocument({
  invoice,
  storeSettings = null,
  printerType = null,
  showBarcode = true,
  autoPrint = true,
  includeStoreHeader = null
}) {
  if (!invoice) return;

  // Retrieve cached store settings if not passed
  let settings = storeSettings;
  if (!settings && typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('store_settings');
      if (cached) settings = JSON.parse(cached);
    } catch (e) {}
  }
  settings = settings || {};

  const profile = printerType || settings.default_invoice_printer || 'thermal_80';

  // Two shapes: with the head office block (default) or without it. The settings switch picks
  // the default, and an explicit argument wins (the per-invoice button in the invoice list).
  const withStoreHeader = includeStoreHeader === null || includeStoreHeader === undefined
    ? settings.print_store_header !== '0'
    : Boolean(includeStoreHeader);
  const shouldShowBarcode = showBarcode && (settings.print_show_barcode !== '0' && settings.print_show_barcode !== false);
  const footerText = settings.print_receipt_footer || 'شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً';

  const barcodeSvg = shouldShowBarcode ? generateInvoiceBarcodeSvg(invoice.invoice_number) : '';

  const items = invoice.items || [];
  const customerName = invoice.customer_name || invoice.business_name || 'عميل نقدي';
  const customerPhone = invoice.customer_phone || '';
  const dateStr = invoice.created_at
    ? new Date(invoice.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
    : new Date().toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });

  const printWindow = window.open('', '_blank', 'width=800,height=900');
  if (!printWindow) {
    alert('يرجى السماح بالنوافذ المنبثقة (Popups) لإتمام طباعة الفاتورة');
    return;
  }

  // Define layout styles based on printer profile
  let pageCss = '';
  let containerClass = '';

  if (profile === 'thermal_57') {
    pageCss = `
      @page { size: 58mm auto; margin: 0; }
      body { width: 48mm; max-width: 48mm; font-size: 8.5px; margin: 0 auto; padding: 2mm 0.5mm; line-height: 1.25; }
      .barcode-box svg { max-width: 42mm; height: 26px; }
      .store-title { font-size: 11px; font-weight: 800; }
      .store-phone { font-size: 8px; }
      .inv-meta { font-size: 8px; margin: 4px 0; }
      .meta-row { margin-bottom: 2px; }
      th { font-size: 8px; padding: 2px 1px; }
      td { font-size: 8px; padding: 2px 1px; word-break: break-word; }
      .serials-text { font-size: 7px; }
      .total-row { font-size: 8px; margin-bottom: 2px; }
      .grand-total { font-size: 10.5px; font-weight: 800; }
      .footer-box { font-size: 7.5px; margin-top: 8px; }
    `;
    containerClass = 'thermal-57';
  } else if (profile === 'a4') {
    pageCss = `
      @page { size: A4 portrait; margin: 10mm; }
      body { width: 100%; font-size: 12px; margin: 0; padding: 0; color: #1e293b; line-height: 1.4; }
      .invoice-wrapper { max-width: 190mm; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; }
      .barcode-box svg { max-width: 65mm; height: 36px; }
      .store-title { font-size: 20px; font-weight: 800; color: #0f172a; }
      .store-phone { font-size: 11px; }
      .inv-meta { font-size: 11px; margin: 6px 0; }
      table th { background: #f1f5f9; color: #334155; font-size: 11px; padding: 6px 4px; }
      td { font-size: 11px; padding: 6px 4px; word-break: break-word; }
      .serials-text { font-size: 9.5px; color: #475569; }
      .total-row { font-size: 11px; margin-bottom: 3px; }
      .grand-total { font-size: 14px; font-weight: 800; }
      .footer-box { font-size: 10px; margin-top: 14px; }
    `;
    containerClass = 'a4-doc';
  } else {
    // Default: thermal_80 (Reduced font size slightly so all invoice components fit cleanly)
    pageCss = `
      @page { size: 80mm auto; margin: 0; }
      body { width: 72mm; max-width: 72mm; font-size: 10px; margin: 0 auto; padding: 2.5mm 1.5mm; line-height: 1.3; }
      .barcode-box svg { max-width: 58mm; height: 30px; }
      .store-title { font-size: 13.5px; font-weight: 800; }
      .store-phone { font-size: 9.5px; }
      .inv-meta { font-size: 9.5px; margin: 5px 0; }
      .meta-row { margin-bottom: 2px; }
      th { font-size: 9.5px; padding: 3px 1.5px; }
      td { font-size: 9.5px; padding: 3px 1.5px; word-break: break-word; }
      .serials-text { font-size: 8px; }
      .total-row { font-size: 9.5px; margin-bottom: 2px; }
      .grand-total { font-size: 12px; font-weight: 800; }
      .footer-box { font-size: 8.5px; margin-top: 10px; }
    `;
    containerClass = 'thermal-80';
  }

  const itemsHtml = items.map((it, idx) => {
    const pName = escapeHtml(it.product_name || it.name || `صنف #${it.product_id || idx + 1}`);
    const qty = Number(it.quantity || 1);
    const price = Number(it.unit_price || it.price || 0).toLocaleString('ar-EG');
    const total = Number(it.total_price || (qty * (it.unit_price || 0))).toLocaleString('ar-EG');

    let serialsLine = '';
    const serialList = Array.isArray(it.serial_numbers) 
      ? it.serial_numbers 
      : (typeof it.serial_numbers === 'string' ? JSON.parse(it.serial_numbers || '[]') : []);
    if (serialList && serialList.length > 0) {
      serialsLine = `<div class="serials-text">سيريال: ${serialList.map(s => escapeHtml(s)).join(' | ')}</div>`;
    }

    let bundleLine = '';
    if (it.is_bundle) {
      let comps = [];
      try {
        if (typeof it.bundle_data === 'string') comps = JSON.parse(it.bundle_data);
        else if (Array.isArray(it.bundle_data)) comps = it.bundle_data;
      } catch (e) {}

      if (comps.length > 0) {
        bundleLine = `<div style="font-size: 8px; color: #6b21a8; margin-top: 1px;">
          <strong>[سلة]:</strong> ${comps.map(c => `${escapeHtml(c.name || 'صنف')} × ${Number(c.quantity || 1)}`).join(' • ')}
        </div>`;
      } else {
        bundleLine = `<div style="font-size: 8px; color: #6b21a8; margin-top: 1px;">[سلة منتجات]</div>`;
      }
    }

    let discountLine = '';
    if (Number(it.discount_amount || 0) > 0) {
      discountLine = `<div style="font-size: 8px; color: #b91c1c;">(خصم صنف: -${Number(it.discount_amount).toLocaleString('ar-EG')} ج.م)</div>`;
    }

    return `
      <tr>
        <td style="text-align: right; padding: 3px 1.5px; word-break: break-word;">
          <div>${pName}</div>
          ${bundleLine}
          ${discountLine}
          ${serialsLine}
        </td>
        <td style="text-align: center; padding: 3px 1.5px;">${qty}</td>
        <td style="text-align: center; padding: 3px 1.5px;">${price}</td>
        <td style="text-align: left; padding: 3px 1.5px; font-weight: bold;">${total}</td>
      </tr>
    `;
  }).join('');

  const safeInvNum = escapeHtml(invoice.invoice_number);
  const safeStoreName = escapeHtml(settings.name || 'المقر الرئيسي / المخزن العام');
  const safeStorePhone = escapeHtml(settings.phone || '');
  const safeStoreAddress = escapeHtml(settings.address || '');
  const safeCustName = escapeHtml(customerName);
  const safeCustPhone = escapeHtml(customerPhone);
  const safeRepName = escapeHtml(invoice.rep_name || '');
  const safeFooter = escapeHtml(footerText);
  const safeNotes = escapeHtml(invoice.notes || '');
  const safeDeviceModel = escapeHtml(invoice.device_model || '');
  const safeSerialNumber = escapeHtml(invoice.serial_number || '');
  const safeMaintenanceNotes = escapeHtml(invoice.maintenance_notes || invoice.technician_notes || '');
  const hasCustomerSignature = typeof invoice.customer_signature === 'string' && invoice.customer_signature.startsWith('data:image/');

  const html = `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>فاتورة - ${safeInvNum}</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
          direction: rtl;
          text-align: right;
          color: #000;
          background: #fff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        ${pageCss}
        .header-box { text-align: center; margin-bottom: 6px; border-bottom: 1px dashed #666; padding-bottom: 6px; }
        .store-phone { margin-top: 2px; color: #333; }
        .meta-row { display: flex; justify-content: space-between; }
        .barcode-box { text-align: center; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; margin: 6px 0; }
        th { border-bottom: 1.5px solid #000; font-weight: bold; }
        td { border-bottom: 0.5px solid #ddd; vertical-align: top; }
        .serials-text { color: #475569; font-family: monospace; }
        .totals-box { margin-top: 6px; border-top: 1.5px solid #000; padding-top: 4px; }
        .total-row { display: flex; justify-content: space-between; }
        .grand-total { border-top: 1px dashed #000; padding-top: 4px; margin-top: 4px; }
        .footer-box { text-align: center; padding-top: 6px; border-top: 1px dashed #666; color: #444; }
        .barcode-box svg, .barcode-box img, .barcode-box canvas { display: block; margin: 0 auto; width: 100%; height: auto; max-height: 60px; }
        img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; }
          .invoice-wrapper { border: none !important; border-radius: 0 !important; padding: 0 !important; }
          table { page-break-inside: auto; }
          tr { page-break-inside: avoid; }
        }
      </style>
    </head>
    <body class="${containerClass}">
      <div class="invoice-wrapper">
        ${withStoreHeader ? `
          <div class="header-box">
            <div class="store-title">${safeStoreName}</div>
            ${safeStorePhone ? `<div class="store-phone">هاتف: ${safeStorePhone}</div>` : ''}
            ${safeStoreAddress ? `<div class="store-phone">${safeStoreAddress}</div>` : ''}
          </div>
        ` : `
          <div class="header-box">
            <div class="store-title">فاتورة</div>
          </div>
        `}

        ${shouldShowBarcode && barcodeSvg ? `
          <div class="barcode-box">
            ${barcodeSvg}
          </div>
        ` : ''}

        <div class="inv-meta">
          <div class="meta-row">
            <span><strong>رقم الفاتورة:</strong> ${safeInvNum}</span>
            <span><strong>التاريخ:</strong> ${escapeHtml(dateStr)}</span>
          </div>
          <div class="meta-row">
            <span><strong>العميل:</strong> ${safeCustName}</span>
            ${safeCustPhone ? `<span><strong>الهاتف:</strong> ${safeCustPhone}</span>` : ''}
          </div>
          ${safeRepName ? `
            <div class="meta-row">
              <span><strong>المسؤول / المندوب:</strong> ${safeRepName}</span>
              <span><strong>نوع البيع:</strong> ${invoice.sale_type === 'wholesale' ? 'جملة' : 'قطاعي'}</span>
            </div>
          ` : ''}
          ${(safeDeviceModel || safeSerialNumber) ? `
            <div class="meta-row" style="margin-top: 2px;">
              ${safeDeviceModel ? `<span><strong>الجهاز:</strong> ${safeDeviceModel}</span>` : ''}
              ${safeSerialNumber ? `<span dir="ltr"><strong>S/N:</strong> ${safeSerialNumber}</span>` : ''}
            </div>
          ` : ''}
        </div>

        <table>
          <thead>
            <tr>
              <th style="text-align: right;">الصنف</th>
              <th style="text-align: center; width: 14%;">الكمية</th>
              <th style="text-align: center; width: 22%;">السعر</th>
              <th style="text-align: left; width: 24%;">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>

        <div class="totals-box">
          <div class="total-row">
            <span>المجموع الفرعي:</span>
            <span>${Number(invoice.subtotal || invoice.total_amount || 0).toLocaleString('ar-EG')} ج.م</span>
          </div>

          ${Number(invoice.discount_amount || 0) > 0 ? `
            <div class="total-row" style="color: #b91c1c;">
              <span>الخصم المطبق:</span>
              <span>-${Number(invoice.discount_amount).toLocaleString('ar-EG')} ج.م</span>
            </div>
          ` : ''}

          ${Number(invoice.service_fee || 0) > 0 ? `
            <div class="total-row">
              <span>رسوم الصيانة / الخدمة:</span>
              <span>+${Number(invoice.service_fee).toLocaleString('ar-EG')} ج.م</span>
            </div>
          ` : ''}

          <div class="total-row grand-total">
            <span>الصافي المطلوب:</span>
            <span>${Number(invoice.total_amount || 0).toLocaleString('ar-EG')} ج.م</span>
          </div>

          ${(() => {
            const splitLegs = invoice.payment_method === 'split' ? parsePaymentBreakdown(invoice.payment_breakdown) : [];
            const methodTitle = getPaymentMethodLabel(invoice.payment_method);
            const paidVal = Number(invoice.paid_amount !== undefined ? invoice.paid_amount : (invoice.total_amount || 0)).toLocaleString('ar-EG');
            const rowsHtml = splitLegs.length > 0
              ? splitLegs.map(leg => `
                  <div class="total-row" style="font-size: 9px; color: #334155; padding-right: 8px;">
                    <span>• ${escapeHtml(getPaymentMethodLabel(leg.method))}:</span>
                    <span>${Number(leg.amount).toLocaleString('ar-EG')} ج.م</span>
                  </div>
                `).join('')
              : '';
            return `
              <div class="total-row" style="margin-top: 4px;">
                <span>المدفوع (${escapeHtml(methodTitle)}):</span>
                <span>${paidVal} ج.م</span>
              </div>
              ${rowsHtml}
            `;
          })()}

          ${Number(invoice.remaining_amount || 0) > 0 ? `
            <div class="total-row" style="font-weight: bold; color: #c2410c;">
              <span>المتبقي (آجل):</span>
              <span>${Number(invoice.remaining_amount).toLocaleString('ar-EG')} ج.م</span>
            </div>
          ` : ''}
        </div>

        ${safeMaintenanceNotes ? `
          <div style="font-size: 9.5px; margin-top: 6px; padding: 4px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 4px; color: #1e1b4b;">
            <strong>تقرير الصيانة / الفني:</strong> ${safeMaintenanceNotes}
          </div>
        ` : ''}

        ${safeNotes ? `
          <div style="font-size: 10px; margin-top: 6px; padding: 4px; background: #f8fafc; border-radius: 4px;">
            <strong>ملاحظات:</strong> ${safeNotes}
          </div>
        ` : ''}

        ${hasCustomerSignature ? `
          <div style="margin-top: 8px; padding-top: 6px; border-top: 1px dashed #cbd5e1; text-align: center;">
            <div style="font-size: 9.5px; font-weight: bold; color: #334155; margin-bottom: 3px;">توقيع العميل على الاستلام:</div>
            <img src="${escapeHtml(invoice.customer_signature)}" alt="توقيع العميل" style="max-width: 150px; max-height: 64px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px; background: #fff;" />
          </div>
        ` : ''}

        <div class="footer-box">
          <div>${safeFooter}</div>
          <div style="font-size: 8.5px; color: #888; margin-top: 3px;">نظام إدارة المبيعات والمخزون والمناديب الذكي</div>
        </div>
      </div>

      ${autoPrint ? `
        <script>
          (function () {
            function whenReady() {
              var images = Array.prototype.slice.call(document.images || []);
              var pending = images.map(function (img) {
                if (img.complete) return Promise.resolve();
                return new Promise(function (resolve) { img.onload = img.onerror = resolve; });
              });
              var fonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
              return Promise.all([fonts].concat(pending));
            }
            window.addEventListener('load', function () {
              whenReady().then(function () {
                setTimeout(function () { window.focus(); window.print(); }, 150);
              });
            });
            window.addEventListener('afterprint', function () {
              setTimeout(function () { window.close(); }, 400);
            });
          })();
        </script>
      ` : ''}
    </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export default printInvoiceDocument;
