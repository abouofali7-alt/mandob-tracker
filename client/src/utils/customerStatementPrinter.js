/**
 * Customer Account Statement Printer & PDF Generator
 * Handles professional A4 printing, PDF saving, and Excel/CSV exporting for customer ledger statements.
 */
import { escapeHtml, csvSafeCell } from './htmlSanitizer';

export function printCustomerStatementDocument({
  customer,
  transactions = [],
  summary = {},
  dateRange = {},
  storeSettings = null,
  autoPrint = true
}) {
  if (!customer) return;

  // Retrieve cached store settings if not passed
  let settings = storeSettings;
  if (!settings && typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('store_settings');
      if (cached) settings = JSON.parse(cached);
    } catch (e) {}
  }
  settings = settings || {};

  const storeName = settings.store_name || 'مؤسسة إدارة المبيعات والتوزيع';
  const storePhone = settings.phone || settings.store_phone || '';
  const storeAddress = settings.address || settings.store_address || '';
  const commercialRecord = settings.commercial_record || settings.tax_number || '';
  const logoUrl = settings.logo_url || '';

  const custName = customer.business_name
    ? `${customer.business_name} (${customer.name})`
    : (customer.name || 'عميل نقدي');
  
  const allPhones = [customer.phone, ...(Array.isArray(customer.additional_phones) ? customer.additional_phones : [])]
    .filter(Boolean)
    .join(' • ');

  const dateStr = new Date().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
  const periodStr = (dateRange?.startDate || dateRange?.endDate)
    ? `من ${dateRange.startDate || 'البداية'} إلى ${dateRange.endDate || 'تاريخ اليوم'}`
    : 'كشف حساب شامل لكافة الحركات التاريخية';

  const openingBalance = Number(summary.opening_balance || 0);
  const totalDebit = Number(summary.total_debit || 0);
  const totalCredit = Number(summary.total_credit || 0);
  const closingBalance = Number(summary.closing_balance !== undefined ? summary.closing_balance : (customer.balance || 0));

  const printWindow = window.open('', '_blank', 'width=900,height=1000');
  if (!printWindow) {
    alert('يرجى السماح بالنوافذ المنبثقة (Popups) في المتصفح لإتمام طباعة أو حفظ كشف الحساب بصيغة PDF');
    return;
  }

  const html = `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>كشف حساب عميل - ${custName}</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 10mm 12mm;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        body {
          font-family: 'Cairo', 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          background: #ffffff;
          color: #1e293b;
          font-size: 11px;
          line-height: 1.4;
          padding: 8px;
          direction: rtl;
        }
        .statement-wrapper {
          width: 100%;
          max-width: 190mm;
          margin: 0 auto;
        }

        /* Header */
        .header-table {
          width: 100%;
          border-bottom: 2px solid #0284c7;
          padding-bottom: 8px;
          margin-bottom: 10px;
        }
        .header-table td {
          vertical-align: middle;
        }
        .store-brand {
          font-size: 18px;
          font-weight: 800;
          color: #0f172a;
          margin-bottom: 2px;
        }
        .store-sub {
          font-size: 10px;
          color: #64748b;
        }
        .doc-title-box {
          text-align: center;
        }
        .doc-title {
          font-size: 17px;
          font-weight: 900;
          color: #0284c7;
          background: #f0f9ff;
          border: 1px solid #bae6fd;
          padding: 4px 16px;
          border-radius: 6px;
          display: inline-block;
          letter-spacing: -0.3px;
        }
        .doc-period {
          font-size: 9.5px;
          color: #475569;
          margin-top: 3px;
          font-weight: bold;
        }
        .header-meta {
          text-align: left;
          font-size: 9px;
          color: #64748b;
        }

        /* Customer Box */
        .info-grid {
          width: 100%;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          background: #f8fafc;
          margin-bottom: 12px;
          padding: 8px 12px;
        }
        .info-grid td {
          padding: 3px 6px;
          font-size: 10.5px;
        }
        .info-label {
          color: #64748b;
          font-weight: bold;
          width: 15%;
        }
        .info-val {
          color: #0f172a;
          font-weight: 700;
        }

        /* KPI Ribbon */
        .kpi-table {
          width: 100%;
          margin-bottom: 14px;
          border-collapse: separate;
          border-spacing: 6px 0;
        }
        .kpi-card {
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 6px 10px;
          text-align: center;
          background: #ffffff;
        }
        .kpi-card.opening { border-color: #94a3b8; background: #f8fafc; }
        .kpi-card.debit { border-color: #93c5fd; background: #eff6ff; }
        .kpi-card.credit { border-color: #86efac; background: #f0fdf4; }
        .kpi-card.balance { border-color: #fca5a5; background: #fef2f2; }

        .kpi-title {
          font-size: 9.5px;
          font-weight: bold;
          color: #475569;
          margin-bottom: 2px;
        }
        .kpi-amount {
          font-size: 13.5px;
          font-weight: 900;
        }
        .kpi-amount.debit { color: #1d4ed8; }
        .kpi-amount.credit { color: #15803d; }
        .kpi-amount.balance { color: #b91c1c; }

        /* Statement Ledger Table */
        .ledger-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 14px;
        }
        .ledger-table th {
          background: #1e293b;
          color: #ffffff;
          font-size: 9.5px;
          font-weight: 800;
          padding: 6px 5px;
          border: 1px solid #1e293b;
          text-align: center;
        }
        .ledger-table td {
          border: 1px solid #cbd5e1;
          padding: 5px 6px;
          font-size: 9.5px;
          vertical-align: middle;
        }
        .ledger-table tr:nth-child(even) td {
          background: #f8fafc;
        }
        .ledger-table tr {
          page-break-inside: avoid;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .text-left { text-align: left; }

        .tag-badge {
          display: inline-block;
          font-size: 8.5px;
          font-weight: bold;
          padding: 2px 6px;
          border-radius: 4px;
        }
        .badge-inv { background: #dbeafe; color: #1e40af; }
        .badge-pay { background: #dcfce7; color: #166534; }
        .badge-ret { background: #fee2e2; color: #991b1b; }

        .debit-val { color: #1d4ed8; font-weight: 800; }
        .credit-val { color: #15803d; font-weight: 800; }
        .balance-val { color: #b91c1c; font-weight: 900; }

        .totals-row td {
          background: #f1f5f9 !important;
          font-weight: 900;
          font-size: 10.5px;
          border-top: 2px solid #0f172a;
          border-bottom: 2px solid #0f172a;
        }

        /* Signatures */
        .signatures-table {
          width: 100%;
          margin-top: 24px;
          page-break-inside: avoid;
        }
        .signatures-table td {
          width: 33.3%;
          text-align: center;
          vertical-align: top;
          padding: 10px;
        }
        .sig-title {
          font-size: 10px;
          font-weight: bold;
          color: #334155;
          margin-bottom: 40px;
        }
        .sig-line {
          border-top: 1px dashed #94a3b8;
          font-size: 9px;
          color: #64748b;
          padding-top: 4px;
        }

        .footer-note {
          text-align: center;
          font-size: 8.5px;
          color: #94a3b8;
          margin-top: 14px;
          border-top: 1px solid #e2e8f0;
          padding-top: 6px;
        }

        /* Screen only action bar */
        @media screen {
          body {
            background: #e2e8f0;
            padding: 20px;
          }
          .statement-wrapper {
            background: #ffffff;
            box-shadow: 0 4px 15px rgba(0,0,0,0.1);
            padding: 24px;
            border-radius: 8px;
          }
          .screen-actions {
            max-width: 190mm;
            margin: 0 auto 15px auto;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: #ffffff;
            padding: 10px 16px;
            border-radius: 8px;
            box-shadow: 0 2px 6px rgba(0,0,0,0.06);
          }
          .print-btn {
            background: #0284c7;
            color: white;
            border: none;
            padding: 8px 18px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
          }
          .print-btn:hover {
            background: #0369a1;
          }
        }

        @media print {
          .screen-actions {
            display: none !important;
          }
          body {
            background: #ffffff;
            padding: 0;
          }
          .statement-wrapper {
            max-width: 100%;
            box-shadow: none;
            padding: 0;
          }
        }
      </style>
    </head>
    <body>
      <div class="screen-actions">
        <div style="font-weight: bold; font-size: 13px; color: #0f172a;">
          معاينة كشف الحساب قبل الطباعة / حفظ PDF
        </div>
        <div>
          <button class="print-btn" onclick="window.print()">🖨️ طباعة الآن / حفظ PDF</button>
        </div>
      </div>

      <div class="statement-wrapper">
        <!-- Header -->
        <table class="header-table">
          <tr>
            <td style="width: 35%;">
              <div class="store-brand">${escapeHtml(storeName)}</div>
              ${storePhone ? `<div class="store-sub">هاتف: ${escapeHtml(storePhone)}</div>` : ''}
              ${storeAddress ? `<div class="store-sub">العنوان: ${escapeHtml(storeAddress)}</div>` : ''}
              ${commercialRecord ? `<div class="store-sub">س.ت / ب.ض: ${escapeHtml(commercialRecord)}</div>` : ''}
            </td>
            <td style="width: 38%;" class="doc-title-box">
              <div class="doc-title">كشف حساب عميل تفصيلي</div>
              <div class="doc-period">${escapeHtml(periodStr)}</div>
            </td>
            <td style="width: 27%;" class="header-meta">
              <div><strong>تاريخ الإصدار:</strong> ${escapeHtml(dateStr)}</div>
              <div><strong>كود العميل:</strong> #${escapeHtml(customer.id)}</div>
              <div><strong>الحالة:</strong> ${customer.status === 'inactive' ? 'غير نشط' : 'نشط'}</div>
            </td>
          </tr>
        </table>

        <!-- Customer Info Box -->
        <table class="info-grid">
          <tr>
            <td class="info-label">اسم العميل / المحل:</td>
            <td class="info-val">${escapeHtml(custName)}</td>
            <td class="info-label">أرقام التواصل:</td>
            <td class="info-val" style="font-family: monospace;">${escapeHtml(allPhones) || 'غير مسجل'}</td>
          </tr>
          <tr>
            <td class="info-label">العنوان الجغرافي:</td>
            <td class="info-val">${escapeHtml(customer.address) || 'غير محدد'} ${customer.location_basket ? `(سلة: ${escapeHtml(customer.location_basket)})` : ''}</td>
            <td class="info-label">إجمالي الفواتير:</td>
            <td class="info-val">${Number(customer.invoices_count || 0)} فاتورة (بقيمة: ${Number(customer.total_invoices_amount || 0).toLocaleString('ar-EG')} ج.م)</td>
          </tr>
        </table>

        <!-- Financial KPI Ribbon -->
        <table class="kpi-table">
          <tr>
            <td class="kpi-card opening" style="width: 25%;">
              <div class="kpi-title">الرصيد السابق قبل الفترة</div>
              <div class="kpi-amount">${openingBalance.toLocaleString('ar-EG')} ج.م</div>
            </td>
            <td class="kpi-card debit" style="width: 25%;">
              <div class="kpi-title">إجمالي المبيعات (مدين +)</div>
              <div class="kpi-amount debit">${totalDebit.toLocaleString('ar-EG')} ج.م</div>
            </td>
            <td class="kpi-card credit" style="width: 25%;">
              <div class="kpi-title">إجمالي المسدد والمحصل (دائن -)</div>
              <div class="kpi-amount credit">${totalCredit.toLocaleString('ar-EG')} ج.م</div>
            </td>
            <td class="kpi-card balance" style="width: 25%;">
              <div class="kpi-title">صافي الرصيد المستحق (المتبقي)</div>
              <div class="kpi-amount balance">${closingBalance.toLocaleString('ar-EG')} ج.م</div>
            </td>
          </tr>
        </table>

        <!-- Statement Ledger Table -->
        <table class="ledger-table">
          <thead>
            <tr>
              <th style="width: 4%;">م</th>
              <th style="width: 12%;">التاريخ</th>
              <th style="width: 14%;">نوع الحركة</th>
              <th style="width: 13%;">رقم المرجع</th>
              <th style="width: 27%;">البيان والتفاصيل</th>
              <th style="width: 10%;">مدين (+)</th>
              <th style="width: 10%;">دائن (-)</th>
              <th style="width: 10%;">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            ${openingBalance !== 0 ? `
              <tr style="background: #f1f5f9; font-weight: bold;">
                <td class="text-center">-</td>
                <td class="text-center">${escapeHtml(dateRange?.startDate || '-')}</td>
                <td class="text-center"><span class="tag-badge" style="background:#e2e8f0; color:#334155;">رصيد سابق</span></td>
                <td class="text-center">-</td>
                <td>الرصيد الافتتاحي السابق حتى تاريخ بداية الفترة</td>
                <td class="text-center font-bold">${openingBalance > 0 ? openingBalance.toLocaleString('ar-EG') : '0.00'}</td>
                <td class="text-center font-bold">${openingBalance < 0 ? Math.abs(openingBalance).toLocaleString('ar-EG') : '0.00'}</td>
                <td class="text-center balance-val">${openingBalance.toLocaleString('ar-EG')}</td>
              </tr>
            ` : ''}

            ${transactions.length === 0 ? `
              <tr>
                <td colspan="8" class="text-center" style="padding: 20px; color: #94a3b8;">
                  لا توجد حركات مالية مسجلة لهذا العميل خلال هذه الفترة.
                </td>
              </tr>
            ` : transactions.map((tx, idx) => {
              const dateText = tx.date ? new Date(tx.date).toLocaleDateString('ar-EG') : '-';
              const badgeClass = tx.type === 'invoice' ? 'badge-inv' : (tx.type === 'payment' ? 'badge-pay' : 'badge-ret');
              const typeName = tx.type === 'invoice' ? 'فاتورة مبيعات' : (tx.type === 'payment' ? 'سند تحصيل' : 'مرتجع مبيعات');

              // Items summary string if available
              let itemsDesc = '';
              if (tx.items && tx.items.length > 0) {
                const preview = tx.items.map(it => `${escapeHtml(it.product_name || 'صنف')} (${Number(it.quantity)})`).slice(0, 3).join('، ');
                itemsDesc = `<div style="font-size: 8px; color: #64748b; margin-top: 2px;">الأصناف: ${preview}${tx.items.length > 3 ? '...' : ''}</div>`;
              }

              const descText = escapeHtml(
                tx.notes || (tx.type === 'invoice' ? `مبيعات للعميل بواسطة: ${tx.user_name || 'الإدارة'}` : `تحصيل دفعة نقدية بواسطة: ${tx.user_name || 'الإدارة'}`)
              );

              return `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="text-center font-mono">${escapeHtml(dateText)}</td>
                  <td class="text-center"><span class="tag-badge ${badgeClass}">${typeName}</span></td>
                  <td class="text-center font-mono font-bold">${escapeHtml(tx.ref || '-')}</td>
                  <td>
                    <div>${descText}</div>
                    ${itemsDesc}
                  </td>
                  <td class="text-center debit-val">${tx.debit > 0 ? Number(tx.debit).toLocaleString('ar-EG') : '-'}</td>
                  <td class="text-center credit-val">${tx.credit > 0 ? Number(tx.credit).toLocaleString('ar-EG') : '-'}</td>
                  <td class="text-center balance-val">${Number(tx.running_balance || 0).toLocaleString('ar-EG')}</td>
                </tr>
              `;
            }).join('')}

            <!-- Totals row -->
            <tr class="totals-row">
              <td colspan="5" class="text-left" style="padding-left: 10px;">الإجمالي العام للحركات والرصيد النهائي المستحق:</td>
              <td class="text-center debit-val">${totalDebit.toLocaleString('ar-EG')} ج.م</td>
              <td class="text-center credit-val">${totalCredit.toLocaleString('ar-EG')} ج.م</td>
              <td class="text-center balance-val">${closingBalance.toLocaleString('ar-EG')} ج.م</td>
            </tr>
          </tbody>
        </table>

        <!-- Signatures & Acceptance -->
        <table class="signatures-table">
          <tr>
            <td>
              <div class="sig-title">إعداد ومراجعة الحسابات</div>
              <div class="sig-line">الاسم والتوقيع</div>
            </td>
            <td>
              <div class="sig-title">اعتماد الإدارة والمدير المالي</div>
              <div class="sig-line">الختم والاعتماد</div>
            </td>
            <td>
              <div class="sig-title">توقيع المستلم / العميل بالمطابقة</div>
              <div class="sig-line">توقيع العميل / المفوض</div>
            </td>
          </tr>
        </table>

        <div class="footer-note">
          تم استخراج هذا الكشف آلياً بواسطة نظام إدارة ومتابعة المناديب والمبيعات • يُعتبر هذا الكشف صحيحاً ومطابقاً ما لم يرد اعتراض كتابي خلال 7 أيام من تاريخه.
        </div>
      </div>

      ${autoPrint ? `
        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 350);
          };
        </script>
      ` : ''}
    </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

/**
 * Export Customer Ledger to CSV / Excel
 */
export function exportCustomerLedgerToCsv({ customer, transactions = [], summary = {}, dateRange = {} }) {
  if (!customer) return;

  const openingBalance = Number(summary.opening_balance || 0);
  const totalDebit = Number(summary.total_debit || 0);
  const totalCredit = Number(summary.total_credit || 0);
  const closingBalance = Number(summary.closing_balance !== undefined ? summary.closing_balance : (customer.balance || 0));

  const rows = [];
  rows.push(['كشف حساب عميل تفصيلي']);
  rows.push(['اسم العميل / المحل:', customer.business_name ? `${customer.business_name} (${customer.name})` : customer.name]);
  rows.push(['الهاتف:', customer.phone || '']);
  rows.push(['العنوان:', customer.address || '']);
  rows.push(['الفترة:', (dateRange?.startDate || dateRange?.endDate) ? `من ${dateRange.startDate || 'البداية'} إلى ${dateRange.endDate || 'اليوم'}` : 'شامل كافة الحركات']);
  rows.push(['تاريخ الاستخراج:', new Date().toLocaleString('ar-EG')]);
  rows.push([]);
  rows.push(['م', 'التاريخ', 'نوع الحركة', 'رقم المرجع', 'البيان والتفاصيل', 'المسؤول / المندوب', 'مدين (+ مبيعات)', 'دائن (- مسدد)', 'الرصيد التراكمي']);

  if (openingBalance !== 0) {
    rows.push([
      '-',
      dateRange?.startDate || '-',
      'رصيد سابق',
      '-',
      'الرصيد الافتتاحي السابق حتى بداية الفترة',
      '-',
      openingBalance > 0 ? openingBalance : 0,
      openingBalance < 0 ? Math.abs(openingBalance) : 0,
      openingBalance
    ]);
  }

  transactions.forEach((tx, idx) => {
    const typeLabel = tx.type === 'invoice' ? 'فاتورة مبيعات' : (tx.type === 'payment' ? 'سند تحصيل' : 'مرتجع مبيعات');
    rows.push([
      idx + 1,
      tx.date ? new Date(tx.date).toLocaleDateString('ar-EG') : '',
      typeLabel,
      tx.ref || '',
      tx.notes || (tx.type === 'invoice' ? 'فاتورة مبيعات' : 'تحصيل نقدية'),
      tx.user_name || 'الإدارة',
      tx.debit || 0,
      tx.credit || 0,
      tx.running_balance || 0
    ]);
  });

  rows.push([]);
  rows.push(['الإجمالي العام', '', '', '', '', '', totalDebit, totalCredit, closingBalance]);

  // Convert to CSV with UTF-8 BOM + Formula Injection Defense
  const csvContent = '\uFEFF' + rows.map(r => r.map(csvSafeCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  const cleanName = (customer.business_name || customer.name || 'عميل').replace(/[\s/\\:*?"<>|]+/g, '_');
  link.setAttribute('download', `كشف_حساب_${cleanName}_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Export All Customers Data to CSV / Excel
 */
export function exportCustomersListToCsv(customers = []) {
  if (!customers || customers.length === 0) {
    alert('لا توجد بيانات عملاء لتصديرها');
    return;
  }

  const headers = [
    'كود العميل',
    'اسم المحل / المنشأة',
    'اسم المسؤول',
    'الهاتف الأساسي',
    'الهواتف الإضافية',
    'العنوان',
    'سلة الموقع الجغرافي',
    'خط العرض (Latitude)',
    'خط الطول (Longitude)',
    'حالة التعامل',
    'سبب الحالة / الملاحظة',
    'رصيد المديونية الآجل (ج.م)',
    'عدد فواتير المبيعات',
    'إجمالي قيمة المشتريات (ج.م)',
    'مستهدف عدد الفواتير',
    'مستهدف قيمة المشتريات (ج.م)',
    'استحقاق العروض والمكافآت',
    'أقسام المنتجات التي يشتريها',
    'عدد الفروع والمواقع المسجلة',
    'تفاصيل الفروع',
    'ملاحظات عامة',
    'تاريخ التسجيل'
  ];

  const rows = [headers];

  customers.forEach(c => {
    const additionalPhonesStr = Array.isArray(c.additional_phones) ? c.additional_phones.join(' - ') : (c.additional_phones || '');
    
    let categoriesStr = '';
    if (c.purchased_categories) {
      if (Array.isArray(c.purchased_categories)) {
        categoriesStr = c.purchased_categories.join(' - ');
      } else if (typeof c.purchased_categories === 'string') {
        categoriesStr = c.purchased_categories.split(',').map(s => s.trim()).filter(Boolean).join(' - ');
      }
    }

    let branchesStr = '';
    if (c.locations && Array.isArray(c.locations)) {
      branchesStr = c.locations.map(l => `${l.name || 'فرع'}: ${l.address || ''} (${l.phone || ''})`).join(' | ');
    }

    const offerStatus = c.is_offer_eligible ? 'مستحق للعرض ✨' : ((c.target_invoices_count > 0 || c.target_invoices_amount > 0) ? 'قيد المتابعة' : 'غير محدد');

    rows.push([
      c.id,
      c.business_name || '',
      c.name || '',
      c.phone || '',
      additionalPhonesStr,
      c.address || '',
      c.location_basket || '',
      c.latitude || '',
      c.longitude || '',
      (c.status || 'active') === 'active' ? 'نشط' : 'غير نشط',
      c.status_note || '',
      Number(c.balance || 0),
      c.invoices_count || 0,
      Number(c.total_invoices_amount || 0),
      c.target_invoices_count || 0,
      Number(c.target_invoices_amount || 0),
      offerStatus,
      categoriesStr,
      c.locations?.length || 1,
      branchesStr,
      c.notes || '',
      c.created_at ? new Date(c.created_at).toLocaleDateString('ar-EG') : ''
    ]);
  });

  const csvContent = '\uFEFF' + rows.map(r => r.map(csvSafeCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `داتا_العملاء_الشاملة_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default printCustomerStatementDocument;
