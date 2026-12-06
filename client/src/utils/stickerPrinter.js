import QRCode from 'qrcode';
import { escapeHtml, sanitizeImageSrc } from './htmlSanitizer';

export const generateDeviceScanUrl = (serial, orderId, invoiceNum) => {
  const target = (serial && String(serial).trim())
    ? String(serial).trim()
    : (invoiceNum || (orderId ? `WO-${orderId}` : 'DEVICE'));

  if (typeof window !== 'undefined') {
    return `${window.location.origin}/?scan=${encodeURIComponent(target)}`;
  }
  return `/?scan=${encodeURIComponent(target)}`;
};

/**
 * Builds a complete, self-contained UTF-8 payload containing all order, device,
 * customer, services, spare parts, and total details to be encoded inside the QR code itself.
 */
export const buildFullStickerQrPayload = ({
  serialNumber = '',
  deviceModel = '',
  customerName = '',
  customerPhone = '',
  repName = '',
  orderNumber = '',
  invoiceNumber = '',
  services = [],
  items = [],
  maintenanceNotes = '',
  serviceFee = 0,
  totalAmount = null,
  date = ''
} = {}) => {
  const lines = [];
  if (orderNumber) lines.push(`رقم الأمر: #أمر-${orderNumber}`);
  if (invoiceNumber) lines.push(`رقم الفاتورة: ${String(invoiceNumber).trim()}`);
  lines.push(`التاريخ: ${date || new Date().toLocaleDateString('ar-EG')}`);
  if (customerName) lines.push(`العميل: ${String(customerName).trim()}`);
  if (customerPhone) lines.push(`الهاتف: ${String(customerPhone).trim()}`);
  if (repName) lines.push(`المندوب/الفني: ${String(repName).trim()}`);
  if (deviceModel) lines.push(`الجهاز: ${String(deviceModel).trim()}`);
  if (serialNumber && String(serialNumber).trim()) {
    lines.push(`السيريال: ${String(serialNumber).trim()}`);
  }

  if (Array.isArray(services) && services.length > 0) {
    const srvText = services
      .map(s => `${s.name || s.product_name || 'خدمة'} (${Number(s.total_price ?? s.unit_price ?? 0)} ج.م)`)
      .join(' | ');
    lines.push(`الخدمات: ${srvText}`);
  }

  if (Array.isArray(items) && items.length > 0) {
    const itemsText = items
      .map(it => `${it.product_name || it.name || 'صنف'} ×${Number(it.quantity ?? it.quantity_sold ?? 1)}${it.serial_numbers?.length ? ` [${it.serial_numbers.join(',')}]` : ''}`)
      .join(' | ');
    lines.push(`الأصناف/القطع: ${itemsText}`);
  }

  if (Number(serviceFee || 0) > 0) {
    lines.push(`سعر الصيانة: ${Number(serviceFee).toFixed(2)} ج.م`);
  }
  if (totalAmount !== null && totalAmount !== undefined && Number.isFinite(Number(totalAmount))) {
    lines.push(`الإجمالي: ${Number(totalAmount).toFixed(2)} ج.م`);
  }
  if (maintenanceNotes && String(maintenanceNotes).trim()) {
    lines.push(`التقرير/الملاحظات: ${String(maintenanceNotes).trim()}`);
  }

  return lines.join('\n');
};

/**
 * Print ONLY the QR code (with all full details embedded inside the QR payload)
 * without any surrounding text headers, labels, or customer details.
 */
export const printDeviceSticker = async ({
  serialNumber = '',
  deviceModel = '',
  customerName = '',
  customerPhone = '',
  repName = '',
  orderNumber = '',
  invoiceNumber = '',
  services = [],
  items = [],
  maintenanceNotes = '',
  serviceFee = 0,
  totalAmount = null,
  date = '',
  qrText = '',
  qrDataUrl = null
} = {}) => {
  const payloadText = (qrText && String(qrText).trim()) || buildFullStickerQrPayload({
    serialNumber,
    deviceModel,
    customerName,
    customerPhone,
    repName,
    orderNumber,
    invoiceNumber,
    services,
    items,
    maintenanceNotes,
    serviceFee,
    totalAmount,
    date
  });

  let finalQrUrl = qrDataUrl;
  if (!finalQrUrl || payloadText) {
    try {
      finalQrUrl = await QRCode.toDataURL(payloadText, {
        width: 280,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' }
      });
    } catch (e) {
      console.error('QR generation error in sticker print:', e);
    }
  }

  const printWindow = window.open('', '_blank', 'width=400,height=400');
  if (!printWindow) {
    alert('يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة ملصق الـ QR');
    return;
  }

  const safeQrSrc = sanitizeImageSrc(finalQrUrl);
  const titleRef = escapeHtml((serialNumber && String(serialNumber).trim()) || invoiceNumber || (orderNumber ? `#${orderNumber}` : 'QR'));

  const html = `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>QR - ${titleRef}</title>
      <style>
        @page {
          size: 50mm 50mm;
          margin: 0;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          width: 100%;
          height: 100%;
          min-height: 100vh;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        img.qr-only {
          width: 42mm;
          height: 42mm;
          max-width: 90vw;
          max-height: 90vh;
          object-fit: contain;
          image-rendering: pixelated;
          display: block;
        }
      </style>
    </head>
    <body>
      ${safeQrSrc ? `<img class="qr-only" src="${safeQrSrc}" alt="QR Code" />` : ''}
      <script>
        window.onload = function() {
          window.print();
        };
      </script>
    </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
};
