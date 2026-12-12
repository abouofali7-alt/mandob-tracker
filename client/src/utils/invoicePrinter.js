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

const PROFILES = {
  thermal_80: { kind: 'thermal', pageSize: '80mm auto', bodyWidth: '72mm', title: 'حراري 80 مم' },
  thermal_57: { kind: 'thermal', pageSize: '58mm auto', bodyWidth: '48mm', title: 'حراري 57 مم' },
  a4: { kind: 'a4', pageSize: 'A4 portrait', bodyWidth: '100%', title: 'A4' }
};

function money(value) {
  return Number(value || 0).toLocaleString('ar-EG');
}

function parseSerials(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((s) => String(s).trim()).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseBundle(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Everything both layouts need, resolved once.
 */
function buildContext(invoice, settings, options) {
  const items = Array.isArray(invoice.items) ? invoice.items : [];

  const subtotal = Number(
    invoice.subtotal !== undefined && invoice.subtotal !== null
      ? invoice.subtotal
      : items.reduce((sum, it) => sum + Number(it.total_price || 0), 0)
  );
  const discount = Number(invoice.discount_amount || 0);
  const serviceFee = Number(invoice.service_fee || 0);
  const total = Number(
    invoice.total_amount !== undefined && invoice.total_amount !== null ? invoice.total_amount : subtotal - discount + serviceFee
  );
  const paid = Number(invoice.paid_amount !== undefined && invoice.paid_amount !== null ? invoice.paid_amount : total);
  const remaining = Number(
    invoice.remaining_amount !== undefined && invoice.remaining_amount !== null
      ? invoice.remaining_amount
      : Math.max(0, total - paid)
  );

  const splitLegs = invoice.payment_method === 'split' ? parsePaymentBreakdown(invoice.payment_breakdown) : [];

  return {
    invoiceNumber: escapeHtml(String(invoice.invoice_number || invoice.doc_number || '-')),
    dateStr: escapeHtml(
      invoice.created_at
        ? new Date(invoice.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
        : new Date().toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
    ),
    customerName: escapeHtml(invoice.customer_name || invoice.business_name || 'عميل نقدي'),
    customerPhone: escapeHtml(invoice.customer_phone || ''),
    customerAddress: escapeHtml(invoice.customer_address || invoice.customer_location_address || ''),
    repName: escapeHtml(invoice.rep_name || ''),
    saleType: invoice.sale_type === 'wholesale' ? 'جملة' : 'قطاعي',
    paymentLabel: escapeHtml(getPaymentMethodLabel(invoice.payment_method)),
    deviceModel: escapeHtml(invoice.device_model || ''),
    serialNumber: escapeHtml(invoice.serial_number || ''),
    maintenanceNotes: escapeHtml(invoice.maintenance_notes || invoice.technician_notes || ''),
    notes: escapeHtml(invoice.notes || ''),
    footer: escapeHtml(settings.print_receipt_footer || 'شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً'),
    storeName: escapeHtml(settings.store_name || 'المقر الرئيسي'),
    storePhone: escapeHtml(settings.store_phone || ''),
    storeAddress: escapeHtml(settings.store_address || ''),
    barcodeSvg: options.showBarcode ? generateInvoiceBarcodeSvg(invoice.invoice_number) : '',
    withStoreHeader: options.withStoreHeader,
    signature:
      typeof invoice.customer_signature === 'string' && invoice.customer_signature.startsWith('data:image/')
        ? invoice.customer_signature
        : '',
    items,
    totals: { subtotal, discount, serviceFee, total, paid, remaining },
    splitLegs
  };
}

function itemExtras(item, cssClass) {
  const serials = parseSerials(item.serial_numbers);
  const bundle = parseBundle(item.bundle_data);
  let html = '';

  if (item.is_bundle || bundle.length > 0) {
    const parts = bundle.map((c) => `${escapeHtml(c.name || c.product_name || 'صنف')} × ${Number(c.quantity || 1)}`).join(' • ');
    html += `<div class="${cssClass} bundle">[سلة] ${parts || 'منتجات مجمعة'}</div>`;
  }
  if (serials.length > 0) {
    html += `<div class="${cssClass} serials">سيريال: ${serials.map((s) => escapeHtml(s)).join(' | ')}</div>`;
  }
  if (Number(item.discount_amount || 0) > 0) {
    html += `<div class="${cssClass} item-discount">خصم الصنف: -${money(item.discount_amount)} ج.م</div>`;
  }
  return html;
}

/* ------------------------------------------------------------------ */
/* Thermal receipt layout (80mm / 57mm)                                */
/* ------------------------------------------------------------------ */

function thermalDocument(ctx, profile) {
  const compact = profile === 'thermal_57';

  const itemsRows = ctx.items
    .map((item) => {
      const qty = Number(item.quantity || 1);
      const price = money(item.unit_price || item.price || 0);
      const lineTotal = money(item.total_price || qty * Number(item.unit_price || 0));
      return `
        <tr>
          <td class="col-name">
            ${escapeHtml(item.product_name || item.name || 'صنف')}
            ${itemExtras(item, 'mini')}
          </td>
          <td class="col-qty">${qty}</td>
          <td class="col-price">${price}</td>
          <td class="col-total">${lineTotal}</td>
        </tr>`;
    })
    .join('');

  const splitRows = ctx.splitLegs
    .map(
      (leg) => `<div class="row small"><span>• ${escapeHtml(getPaymentMethodLabel(leg.method))}</span><span>${money(leg.amount)} ج.م</span></div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>فاتورة ${ctx.invoiceNumber}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: ${PROFILES[profile].pageSize}; margin: 0; }
  body {
    width: ${PROFILES[profile].bodyWidth};
    max-width: ${PROFILES[profile].bodyWidth};
    margin: 0 auto;
    padding: 2.5mm 1.5mm;
    font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
    direction: rtl; text-align: right; color: #000; background: #fff;
    font-size: ${compact ? '8.5px' : '10px'};
    line-height: 1.35;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .head { text-align: center; border-bottom: 1px dashed #000; padding-bottom: 4px; margin-bottom: 4px; }
  .store { font-weight: 800; font-size: ${compact ? '11px' : '13.5px'}; }
  .sub { font-size: ${compact ? '7.5px' : '9px'}; color: #333; margin-top: 1px; }
  .inv-title { text-align: center; font-weight: 800; font-size: ${compact ? '9px' : '10.5px'}; margin: 3px 0; }
  .barcode { text-align: center; margin: 3px 0; }
  .barcode svg, .barcode img { display: block; margin: 0 auto; width: 100%; height: auto; max-height: 46px; }
  .meta { font-size: ${compact ? '7.5px' : '9px'}; margin: 3px 0; }
  .meta .row { display: flex; justify-content: space-between; gap: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 3px 0; }
  th { font-size: ${compact ? '7.5px' : '9px'}; border-bottom: 1px solid #000; padding: 2px 1px; }
  td { font-size: ${compact ? '7.5px' : '9px'}; border-bottom: 0.5px dotted #999; padding: 2px 1px; vertical-align: top; }
  .col-name { text-align: right; word-break: break-word; }
  .col-qty { text-align: center; width: 10%; }
  .col-price { text-align: center; width: 22%; }
  .col-total { text-align: left; width: 24%; font-weight: 700; }
  .mini { font-size: ${compact ? '6.5px' : '8px'}; color: #444; font-family: monospace; }
  .bundle { color: #6b21a8; }
  .item-discount { color: #b91c1c; }
  .totals { border-top: 1px dashed #000; margin-top: 4px; padding-top: 3px; }
  .row { display: flex; justify-content: space-between; gap: 6px; font-size: ${compact ? '8px' : '9.5px'}; }
  .row.small { font-size: ${compact ? '7px' : '8.5px'}; color: #444; padding-right: 6px; }
  .grand { border-top: 1px solid #000; margin-top: 3px; padding-top: 3px; font-weight: 800; font-size: ${compact ? '10px' : '12px'}; }
  .remaining { color: #c2410c; font-weight: 700; }
  .note { margin-top: 4px; padding: 3px; border: 1px solid #000; font-size: ${compact ? '7px' : '8.5px'}; }
  .sign { margin-top: 6px; text-align: center; font-size: ${compact ? '7px' : '8.5px'}; }
  .sign img { max-width: 120px; max-height: 50px; object-fit: contain; margin-top: 2px; }
  .foot { margin-top: 6px; border-top: 1px dashed #000; padding-top: 4px; text-align: center; font-size: ${compact ? '7px' : '8.5px'}; color: #333; }
</style>
</head>
<body>
  <div class="head">
    ${ctx.withStoreHeader
      ? `<div class="store">${ctx.storeName}</div>
         ${ctx.storePhone ? `<div class="sub">هاتف: ${ctx.storePhone}</div>` : ''}
         ${ctx.storeAddress ? `<div class="sub">${ctx.storeAddress}</div>` : ''}`
      : `<div class="store">فاتورة</div>`}
  </div>

  <div class="inv-title">فاتورة مبيعات — ${ctx.invoiceNumber}</div>

  ${ctx.barcodeSvg ? `<div class="barcode">${ctx.barcodeSvg}</div>` : ''}

  <div class="meta">
    <div class="row"><span>التاريخ:</span><span>${ctx.dateStr}</span></div>
    <div class="row"><span>العميل:</span><span>${ctx.customerName}</span></div>
    ${ctx.customerPhone ? `<div class="row"><span>الهاتف:</span><span>${ctx.customerPhone}</span></div>` : ''}
    ${ctx.repName ? `<div class="row"><span>المندوب:</span><span>${ctx.repName}</span></div>` : ''}
  </div>

  <table>
    <thead>
      <tr><th class="col-name">الصنف</th><th class="col-qty">كمية</th><th class="col-price">سعر</th><th class="col-total">إجمالي</th></tr>
    </thead>
    <tbody>${itemsRows}</tbody>
  </table>

  <div class="totals">
    <div class="row"><span>المجموع:</span><span>${money(ctx.totals.subtotal)} ج.م</span></div>
    ${ctx.totals.discount > 0 ? `<div class="row"><span>الخصم:</span><span>-${money(ctx.totals.discount)} ج.م</span></div>` : ''}
    ${ctx.totals.serviceFee > 0 ? `<div class="row"><span>رسوم الخدمة:</span><span>+${money(ctx.totals.serviceFee)} ج.م</span></div>` : ''}
    <div class="row grand"><span>الصافي:</span><span>${money(ctx.totals.total)} ج.م</span></div>
    <div class="row"><span>المدفوع (${ctx.paymentLabel}):</span><span>${money(ctx.totals.paid)} ج.م</span></div>
    ${splitRows}
    ${ctx.totals.remaining > 0 ? `<div class="row remaining"><span>المتبقي:</span><span>${money(ctx.totals.remaining)} ج.م</span></div>` : ''}
  </div>

  ${ctx.maintenanceNotes ? `<div class="note"><strong>الصيانة:</strong> ${ctx.maintenanceNotes}</div>` : ''}
  ${ctx.notes ? `<div class="note"><strong>ملاحظات:</strong> ${ctx.notes}</div>` : ''}

  ${ctx.signature ? `<div class="sign">توقيع العميل على الاستلام:<br/><img src="${ctx.signature}" alt="توقيع" /></div>` : ''}

  <div class="foot">
    <div>${ctx.footer}</div>
    <div style="margin-top:2px;">${ctx.storePhone || ''}</div>
  </div>

  ${ctx.autoPrint ? autoPrintScript() : ''}
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* A4 document layout                                                  */
/* ------------------------------------------------------------------ */

function a4Document(ctx) {
  const itemsRows = ctx.items
    .map((item, index) => {
      const qty = Number(item.quantity || 1);
      const price = money(item.unit_price || item.price || 0);
      const lineTotal = money(item.total_price || qty * Number(item.unit_price || 0));
      return `
        <tr>
          <td class="idx">${index + 1}</td>
          <td class="name">
            <div class="pname">${escapeHtml(item.product_name || item.name || 'صنف')}</div>
            ${itemExtras(item, 'accent')}
          </td>
          <td class="num">${qty}</td>
          <td class="num">${price}</td>
          <td class="num strong">${lineTotal}</td>
        </tr>`;
    })
    .join('');

  const splitRows = ctx.splitLegs
    .map(
      (leg) => `<tr><td class="k">— ${escapeHtml(getPaymentMethodLabel(leg.method))}</td><td class="v">${money(leg.amount)} ج.م</td></tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>فاتورة ${ctx.invoiceNumber}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: ${PROFILES.a4.pageSize}; margin: 12mm; }
  body {
    font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
    direction: rtl; text-align: right; color: #0f172a; background: #fff;
    font-size: 11.5px; line-height: 1.5;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { width: 100%; }

  /* Letterhead */
  .letterhead { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 10px; border-bottom: 3px solid #1e293b; }
  .brand { display: flex; gap: 10px; align-items: flex-start; }
  .brand-mark { width: 46px; height: 46px; border-radius: 10px; background: #1e293b; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 18px; }
  .brand-text .name { font-size: 19px; font-weight: 800; letter-spacing: -0.2px; }
  .brand-text .line { font-size: 10.5px; color: #475569; margin-top: 1px; }
  .doc-meta { text-align: left; min-width: 190px; }
  .doc-title { font-size: 15px; font-weight: 800; color: #1e293b; }
  .doc-sub { font-size: 10.5px; color: #475569; }
  .meta-box { margin-top: 6px; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; }
  .meta-box div { display: flex; justify-content: space-between; padding: 3px 7px; font-size: 10.5px; }
  .meta-box div + div { border-top: 1px solid #e2e8f0; }
  .meta-box .k { color: #64748b; }
  .meta-box .v { font-weight: 700; }
  .barcode svg, .barcode img { display: block; width: 100%; max-width: 58mm; height: auto; max-height: 42px; margin: 6px 0 0 auto; }

  /* Party boxes */
  .parties { display: flex; gap: 10px; margin-top: 12px; }
  .party { flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; }
  .party .title { font-size: 10px; font-weight: 800; color: #1e293b; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; margin-bottom: 4px; }
  .party .row { display: flex; gap: 6px; font-size: 10.5px; padding: 1px 0; }
  .party .row .k { color: #64748b; min-width: 62px; }
  .party .row .v { font-weight: 600; }

  /* Items */
  table.items { width: 100%; border-collapse: collapse; margin-top: 14px; }
  table.items thead th { background: #1e293b; color: #fff; font-size: 10.5px; font-weight: 700; padding: 6px 6px; text-align: center; }
  table.items thead th.name-col { text-align: right; }
  table.items tbody td { border-bottom: 1px solid #e2e8f0; padding: 6px 6px; font-size: 11px; vertical-align: top; }
  table.items tbody tr:nth-child(even) td { background: #f8fafc; }
  td.idx { width: 26px; text-align: center; color: #64748b; }
  td.name { text-align: right; }
  td.num { text-align: center; white-space: nowrap; }
  td.strong { font-weight: 800; }
  .pname { font-weight: 700; }
  .accent { font-size: 9.5px; color: #475569; }
  .accent.serials { font-family: monospace; }
  .accent.bundle { color: #6b21a8; }
  .accent.item-discount { color: #b91c1c; }

  /* Totals + notes side by side */
  .bottom { display: flex; gap: 12px; margin-top: 14px; align-items: flex-start; }
  .notes { flex: 1; min-width: 0; }
  .note-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 9px; margin-bottom: 8px; font-size: 10.5px; }
  .note-box .t { font-weight: 800; color: #1e293b; margin-bottom: 2px; }
  .totals { width: 240px; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; }
  .totals table { width: 100%; border-collapse: collapse; }
  .totals td { padding: 5px 9px; font-size: 11px; border-bottom: 1px solid #e2e8f0; }
  .totals td.k { color: #475569; }
  .totals td.v { text-align: left; font-weight: 700; white-space: nowrap; }
  .totals tr.grand td { background: #1e293b; color: #fff; font-size: 12.5px; font-weight: 800; border-bottom: none; }
  .totals tr.remaining td { color: #b91c1c; font-weight: 800; }

  /* Signatures */
  .signatures { display: flex; gap: 14px; margin-top: 22px; }
  .sig { flex: 1; text-align: center; }
  .sig .line { border-top: 1px dotted #94a3b8; margin-top: 34px; padding-top: 4px; font-size: 10px; color: #475569; }
  .sig img { max-width: 150px; max-height: 60px; object-fit: contain; }

  .footer { margin-top: 16px; border-top: 1px solid #e2e8f0; padding-top: 8px; display: flex; justify-content: space-between; font-size: 9.5px; color: #64748b; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="letterhead">
      <div class="brand">
        <div class="brand-mark">${escapeHtml((ctx.storeName || 'م').slice(0, 1))}</div>
        <div class="brand-text">
          <div class="name">${ctx.withStoreHeader ? ctx.storeName : 'فاتورة'}</div>
          ${ctx.withStoreHeader && ctx.storeAddress ? `<div class="line">${ctx.storeAddress}</div>` : ''}
          ${ctx.withStoreHeader && ctx.storePhone ? `<div class="line">هاتف: ${ctx.storePhone}</div>` : ''}
          ${!ctx.withStoreHeader ? `<div class="line">مستند بيع</div>` : ''}
        </div>
      </div>
      <div class="doc-meta">
        <div class="doc-title">فاتورة مبيعات</div>
        <div class="doc-sub">${ctx.saleType === 'جملة' ? 'بيع جملة' : 'بيع قطاعي'}</div>
        <div class="meta-box">
          <div><span class="k">رقم الفاتورة</span><span class="v">${ctx.invoiceNumber}</span></div>
          <div><span class="k">التاريخ</span><span class="v">${ctx.dateStr}</span></div>
        </div>
        ${ctx.barcodeSvg ? `<div class="barcode">${ctx.barcodeSvg}</div>` : ''}
      </div>
    </div>

    <div class="parties">
      <div class="party">
        <div class="title">بيانات العميل</div>
        <div class="row"><span class="k">الاسم</span><span class="v">${ctx.customerName}</span></div>
        ${ctx.customerPhone ? `<div class="row"><span class="k">الهاتف</span><span class="v">${ctx.customerPhone}</span></div>` : ''}
        ${ctx.customerAddress ? `<div class="row"><span class="k">العنوان</span><span class="v">${ctx.customerAddress}</span></div>` : ''}
      </div>
      <div class="party">
        <div class="title">بيانات البيع</div>
        <div class="row"><span class="k">المندوب</span><span class="v">${ctx.repName || '—'}</span></div>
        <div class="row"><span class="k">الدفع</span><span class="v">${ctx.paymentLabel}</span></div>
        ${ctx.deviceModel ? `<div class="row"><span class="k">الجهاز</span><span class="v">${ctx.deviceModel}</span></div>` : ''}
        ${ctx.serialNumber ? `<div class="row"><span class="k">S/N</span><span class="v" dir="ltr">${ctx.serialNumber}</span></div>` : ''}
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th>#</th>
          <th class="name-col">الصنف</th>
          <th>الكمية</th>
          <th>سعر الوحدة</th>
          <th>الإجمالي</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>

    <div class="bottom">
      <div class="notes">
        ${ctx.maintenanceNotes ? `<div class="note-box"><div class="t">تقرير الصيانة</div>${ctx.maintenanceNotes}</div>` : ''}
        ${ctx.notes ? `<div class="note-box"><div class="t">ملاحظات</div>${ctx.notes}</div>` : ''}
      </div>
      <div class="totals">
        <table>
          <tr><td class="k">المجموع الفرعي</td><td class="v">${money(ctx.totals.subtotal)} ج.م</td></tr>
          ${ctx.totals.discount > 0 ? `<tr><td class="k">الخصم</td><td class="v">-${money(ctx.totals.discount)} ج.م</td></tr>` : ''}
          ${ctx.totals.serviceFee > 0 ? `<tr><td class="k">رسوم الخدمة</td><td class="v">+${money(ctx.totals.serviceFee)} ج.م</td></tr>` : ''}
          <tr class="grand"><td>الصافي</td><td class="v">${money(ctx.totals.total)} ج.م</td></tr>
          <tr><td class="k">المدفوع (${ctx.paymentLabel})</td><td class="v">${money(ctx.totals.paid)} ج.م</td></tr>
          ${splitRows}
          ${ctx.totals.remaining > 0 ? `<tr class="remaining"><td>المتبقي</td><td class="v">${money(ctx.totals.remaining)} ج.م</td></tr>` : ''}
        </table>
      </div>
    </div>

    <div class="signatures">
      <div class="sig">
        ${ctx.signature ? `<img src="${ctx.signature}" alt="توقيع العميل" />` : ''}
        <div class="line">توقيع العميل على الاستلام</div>
      </div>
      <div class="sig"><div class="line">توقيع البائع / المندوب</div></div>
      <div class="sig"><div class="line">اعتماد الإدارة</div></div>
    </div>

    <div class="footer">
      <div>${ctx.footer}</div>
      <div>${ctx.withStoreHeader && ctx.storePhone ? `هاتف: ${ctx.storePhone}` : ''}</div>
    </div>
  </div>

  ${ctx.autoPrint ? autoPrintScript() : ''}
</body>
</html>`;
}

function autoPrintScript() {
  return `<script>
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
  </script>`;
}

/**
 * Prints an invoice using the layout that matches the selected printer:
 *  - thermal_80 / thermal_57 -> compact receipt
 *  - a4 -> full page document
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

  let settings = storeSettings;
  if (!settings && typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('store_settings');
      if (cached) settings = JSON.parse(cached);
    } catch {
      settings = null;
    }
  }
  settings = settings || {};

  const requested = printerType || settings.default_invoice_printer || 'thermal_80';
  const profile = PROFILES[requested] ? requested : 'thermal_80';
  const kind = PROFILES[profile].kind;

  const withStoreHeader =
    includeStoreHeader === null || includeStoreHeader === undefined
      ? settings.print_store_header !== '0'
      : Boolean(includeStoreHeader);

  const shouldShowBarcode = showBarcode && settings.print_show_barcode !== '0' && settings.print_show_barcode !== false;

  const ctx = buildContext(invoice, settings, { showBarcode: shouldShowBarcode, withStoreHeader });
  ctx.autoPrint = autoPrint;

  const html = kind === 'a4' ? a4Document(ctx) : thermalDocument(ctx, profile);

  const printWindow = window.open('', '_blank', kind === 'a4' ? 'width=900,height=1000' : 'width=420,height=800');
  if (!printWindow) {
    alert('يرجى السماح بالنوافذ المنبثقة (Popups) لإتمام الطباعة');
    return;
  }

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export default printInvoiceDocument;
