export const SPLIT_PAYMENT_CHANNELS = [
  { key: 'cash', label: 'نقدي (كاش)', shortLabel: 'نقدي', icon: '💵' },
  { key: 'vodafone_cash', label: 'فودافون كاش / محفظة', shortLabel: 'محفظة', icon: '📱' },
  { key: 'instapay', label: 'إنستاباي / تحويل', shortLabel: 'إنستاباي', icon: '⚡' }
];

const METHOD_LABELS = {
  cash: 'نقداً (كاش)',
  instapay: 'إنستاباي',
  vodafone_cash: 'فودافون كاش / محفظة',
  wallet: 'محفظة إلكترونية',
  bank: 'تحويل بنكي',
  card: 'بطاقة دفع',
  check: 'شيك',
  credit: 'آجل (على الحساب)',
  partial: 'دفع جزئي',
  split: 'دفع متعدد'
};

export function getPaymentMethodLabel(method) {
  if (!method) return 'نقداً';
  const key = String(method).trim();
  return METHOD_LABELS[key] || key;
}

export function parsePaymentBreakdown(raw) {
  if (!raw) return [];
  let list = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch (_) {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map(item => ({
      method: String(item?.method || item?.payment_method || '').trim(),
      amount: Math.round((Number(item?.amount) || 0) * 100) / 100
    }))
    .filter(item => item.method && item.amount > 0);
}

export function formatPaymentMethodSummary(paymentMethod, paymentBreakdown) {
  if (paymentMethod === 'split') {
    const legs = parsePaymentBreakdown(paymentBreakdown);
    if (legs.length > 0) {
      const parts = legs.map(l => `${getPaymentMethodLabel(l.method)}: ${l.amount.toLocaleString('ar-EG')} ج.م`);
      return `دفع متعدد (${parts.join(' + ')})`;
    }
    return 'دفع متعدد';
  }
  return getPaymentMethodLabel(paymentMethod);
}
