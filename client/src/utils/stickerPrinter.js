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
 * Print a clean, compact thermal sticker label (60mm x 40mm) containing ONLY
 * the QR code, device model, serial number, customer name and order/invoice info.
 * This opens in an isolated popup window so NO screen elements or tables are printed.
 */
export const printDeviceSticker = async ({
  serialNumber = '',
  deviceModel = '',
  customerName = '',
  customerPhone = '',
  orderNumber = '',
  invoiceNumber = '',
  date = '',
  qrDataUrl = null
}) => {
  const safeSerial = serialNumber ? String(serialNumber).trim() : '';
  const scanUrl = generateDeviceScanUrl(safeSerial, orderNumber, invoiceNumber);

  let finalQrUrl = qrDataUrl;
  if (!finalQrUrl) {
    try {
      finalQrUrl = await QRCode.toDataURL(scanUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' }
      });
    } catch (e) {
      console.error('QR generation error in sticker print:', e);
    }
  }

  const printWindow = window.open('', '_blank', 'width=450,height=550');
  if (!printWindow) {
    alert('يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة ملصق الاستيكر');
    return;
  }

  const formattedDate = escapeHtml(date || new Date().toLocaleDateString('ar-EG'));
  const docRef = escapeHtml(orderNumber ? `#أمر-${orderNumber}` : (invoiceNumber || ''));
  const safeEscSerial = escapeHtml(safeSerial);
  const safeDeviceModel = escapeHtml(deviceModel || 'جهاز صيانة');
  const safeCustomerName = escapeHtml(customerName || 'عميل مسجل');
  const safeCustomerPhone = escapeHtml(customerPhone || '');
  const safeQrSrc = sanitizeImageSrc(finalQrUrl);

  const html = `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>استيكر جهاز - ${safeEscSerial || escapeHtml(invoiceNumber) || escapeHtml(orderNumber) || 'جهاز'}</title>
      <style>
        @page {
          size: 60mm 40mm;
          margin: 0;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          width: 60mm;
          height: 40mm;
          margin: 0 auto;
          background: #ffffff;
          color: #000000;
          font-family: 'Segoe UI', Tahoma, -apple-system, BlinkMacSystemFont, sans-serif;
          direction: rtl;
          text-align: right;
          overflow: hidden;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .sticker-card {
          width: 58mm;
          height: 38mm;
          margin: 1mm auto;
          padding: 1.5mm 2mm;
          border: 1px dashed #000000;
          border-radius: 2mm;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 0.8px solid #000000;
          padding-bottom: 0.8mm;
          font-size: 7.5pt;
          font-weight: 900;
        }
        .body {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1.5mm;
          flex: 1;
          padding: 1mm 0;
        }
        .info {
          flex: 1;
          font-size: 6.5pt;
          line-height: 1.25;
          overflow: hidden;
        }
        .model {
          font-size: 7.5pt;
          font-weight: 900;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 32mm;
        }
        .sn {
          font-family: monospace;
          font-weight: 900;
          font-size: 7.5pt;
          color: #000000;
          margin-top: 0.5mm;
        }
        .cust {
          font-size: 6.5pt;
          color: #222222;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 32mm;
          margin-top: 0.5mm;
        }
        .qr-wrap {
          width: 22mm;
          height: 22mm;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .qr-wrap img {
          width: 21mm;
          height: 21mm;
          object-fit: contain;
          image-rendering: pixelated;
        }
        .footer {
          border-top: 0.8px solid #000000;
          padding-top: 0.6mm;
          text-align: center;
          font-size: 5.5pt;
          font-weight: bold;
          line-height: 1.1;
        }
      </style>
    </head>
    <body>
      <div class="sticker-card">
        <div class="header">
          <span>مركز الصيانة والدعم الفني</span>
          <span style="font-family: monospace;">${docRef}</span>
        </div>
        <div class="body">
          <div class="info">
            <div class="model">${safeDeviceModel}</div>
            <div class="sn">S/N: ${safeEscSerial || 'بدون سيريال'}</div>
            <div class="cust">العميل: ${safeCustomerName}</div>
            ${safeCustomerPhone ? `<div class="cust" style="direction: ltr; text-align: right; font-family: monospace;">${safeCustomerPhone}</div>` : ''}
            <div class="cust" style="font-size: 5.5pt; color: #555555;">تاريخ: ${formattedDate}</div>
          </div>
          <div class="qr-wrap">
            ${safeQrSrc ? `<img src="${safeQrSrc}" alt="QR" />` : '<div style="font-size:6pt;">QR</div>'}
          </div>
        </div>
        <div class="footer">
          امسح الـ QR بكاميرا الهاتف لعرض سجل صيانة وقطع غيار الجهاز 📱
        </div>
      </div>
      <script>
        window.onload = function() {
          window.print();
        };
      </script>
    </body>
    </html>
  `;

  printWindow.document.write(html);
  printWindow.document.close();
};
