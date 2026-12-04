/**
 * Computes employee/rep line commission for a product, respecting commission_type ('percent' | 'fixed' | 'none')
 * and commission_base ('sales' | 'profit').
 */
function computeProductLineCommission({ product, quantity = 1, sellPrice }) {
  if (!product) return { amount: 0, base: 'sales', baseLabel: 'من المبيعات', detailText: '' };

  const commType = product.commission_type || 'percent';
  const commVal = Number(product.commission_value) || 0;
  if (commType === 'none' || commVal <= 0) {
    return { amount: 0, base: 'sales', baseLabel: 'من المبيعات', detailText: '' };
  }

  const qty = Number(quantity) || 1;
  const base = product.commission_base === 'profit' ? 'profit' : 'sales';
  const baseLabel = base === 'profit' ? 'من المكسب' : 'من المبيعات';

  if (commType === 'percent') {
    const unitSell = Number(sellPrice !== undefined ? sellPrice : (product.unit_price || 0));
    const unitCost = Number(product.purchase_price || 0);
    const unitBasis = base === 'profit' ? Math.max(0, unitSell - unitCost) : Math.max(0, unitSell);
    const amount = Math.round(((unitBasis * commVal) / 100) * qty * 100) / 100;
    const detailText = `${product.name || ''} (${qty} × ${commVal}% ${baseLabel} = ${amount} ج.م)`;
    return { amount, base, baseLabel, detailText };
  }

  const amount = Math.round((commVal * qty) * 100) / 100;
  const detailText = `${product.name || ''} (${qty} × ${commVal} ج.م = ${amount} ج.م)`;
  return { amount, base, baseLabel, detailText };
}

module.exports = { computeProductLineCommission };
