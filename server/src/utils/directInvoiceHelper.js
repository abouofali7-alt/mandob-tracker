const { db } = require('../config/db');
const { checkAndTriggerCustomerMilestone } = require('./milestoneHelper');
const { computeProductLineCommission } = require('./productCommission');
const { resolveSideVehicleId, getVehicleProductQty, adjustVehicleProductStock, computeVehicleStockShortages } = require('./vehicleStock');

/**
 * Computes and records employee commission for a direct/POS invoice.
 */
async function calculateAndRecordEmployeeCommission({
  userId,
  invoiceId,
  invoiceNumber,
  customerName,
  items,
  totalAmount,
  serviceFee = 0,
  isServiceOrder = false
}) {
  try {
    if (!userId) return;
    const user = await db.getAsync('SELECT id, employee_id, name, username FROM users WHERE id = ?', [userId]);
    if (!user || !user.employee_id) return;

    const employee = await db.getAsync("SELECT * FROM employees WHERE id = ? AND status = 'active'", [user.employee_id]);
    if (!employee) return;

    const salaryType = employee.salary_type;
    if (salaryType === 'fixed') return;

    const commTarget = employee.commission_target || 'all_sales';
    const calcBase = employee.commission_calculation_base || 'sales';

    if (commTarget === 'item_commissions' || commTarget === 'item_commissions_and_work_orders') {
      if (items && items.length > 0) {
        let totalItemComm = 0;
        const detailsList = [];
        for (const it of items) {
          const p = await db.getAsync(
            'SELECT id, name, unit_price, purchase_price, commission_type, commission_value, commission_base FROM products WHERE id = ?',
            [it.product_id]
          );
          if (p && p.commission_value > 0 && p.commission_type !== 'none') {
            const qty = Number(it.quantity) || 1;
            const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
            const { amount: lineComm, detailText } = computeProductLineCommission({
              product: p,
              quantity: qty,
              sellPrice
            });
            if (lineComm > 0) {
              detailsList.push(detailText);
              totalItemComm += lineComm;
            }
          }
        }

        if (totalItemComm > 0) {
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            totalAmount || 0,
            0,
            totalItemComm,
            `عمولة أصناف محددة على فاتورة ${invoiceNumber}: [${detailsList.join('، ')}]`
          ]);
        }
      }
    } else if (commTarget === 'all_sales' || commTarget === 'both') {
      const salesPct = Number(employee.sales_commission_percentage) || 0;
      if (salesPct > 0) {
        if (calcBase === 'profit') {
          let totalMerchandiseProfit = 0;
          if (items && items.length > 0) {
            for (const it of items) {
              const p = await db.getAsync('SELECT unit_price, purchase_price FROM products WHERE id = ?', [it.product_id]);
              const costPrice = Number(p?.purchase_price) || 0;
              const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p?.unit_price || 0));
              const unitProfit = Math.max(0, sellPrice - costPrice);
              totalMerchandiseProfit += (unitProfit * (Number(it.quantity) || 1));
            }
          }

          if (totalMerchandiseProfit > 0) {
            const commEarned = Math.round(((totalMerchandiseProfit * salesPct) / 100) * 100) / 100;
            await db.runAsync(`
              INSERT INTO employee_commissions (
                employee_id, user_id, transaction_type, reference_id, reference_number,
                customer_name, transaction_amount, commission_rate, commission_amount, notes
              ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
            `, [
              employee.id,
              user.id,
              invoiceId,
              invoiceNumber,
              customerName || '',
              totalMerchandiseProfit,
              salesPct,
              commEarned,
              `عمولة أرباح مبيعات عامة (${salesPct}%) على فاتورة ${invoiceNumber} (صافي ربح: ${totalMerchandiseProfit} ج.م)`
            ]);
          }
        } else {
          if (totalAmount > 0) {
            const merchandiseTotal = Math.max(0, totalAmount - (serviceFee || 0));
            if (merchandiseTotal > 0) {
              const commEarned = Math.round(((merchandiseTotal * salesPct) / 100) * 100) / 100;
              await db.runAsync(`
                INSERT INTO employee_commissions (
                  employee_id, user_id, transaction_type, reference_id, reference_number,
                  customer_name, transaction_amount, commission_rate, commission_amount, notes
                ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
              `, [
                employee.id,
                user.id,
                invoiceId,
                invoiceNumber,
                customerName || '',
                merchandiseTotal,
                salesPct,
                commEarned,
                `عمولة مبيعات عامة (${salesPct}%) على فاتورة ${invoiceNumber} (مبيعات: ${merchandiseTotal} ج.م)`
              ]);
            }
          }
        }
      }
    } else if (commTarget === 'department_sales' || commTarget === 'department_sales_and_work_orders') {
      const salesPct = Number(employee.sales_commission_percentage) || 0;
      const targetDept = (employee.target_department || '').trim();
      if (salesPct > 0 && targetDept && items && items.length > 0) {
        let eligibleAmount = 0;
        for (const it of items) {
          const p = await db.getAsync('SELECT department, category, subcategory, unit_price, purchase_price FROM products WHERE id = ?', [it.product_id]);
          if (p) {
            const matches =
              (p.department && p.department.trim() === targetDept) ||
              (p.category && p.category.trim() === targetDept) ||
              (p.subcategory && p.subcategory.trim() === targetDept);
            if (matches) {
              if (calcBase === 'profit') {
                const costPrice = Number(p.purchase_price) || 0;
                const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
                const unitProfit = Math.max(0, sellPrice - costPrice);
                eligibleAmount += (unitProfit * (Number(it.quantity) || 1));
              } else {
                eligibleAmount += (Number(it.quantity) * Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0)));
              }
            }
          }
        }

        if (eligibleAmount > 0) {
          const commEarned = Math.round(((eligibleAmount * salesPct) / 100) * 100) / 100;
          const baseLabel = calcBase === 'profit' ? 'أرباح' : 'مبيعات';
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            eligibleAmount,
            salesPct,
            commEarned,
            `عمولة ${baseLabel} لقسم [${targetDept}] (${salesPct}%) على فاتورة ${invoiceNumber} (${baseLabel}: ${eligibleAmount} ج.م)`
          ]);
        }
      }
    }

    if (commTarget === 'work_orders' || commTarget === 'both' || commTarget === 'department_sales_and_work_orders' || commTarget === 'item_commissions_and_work_orders') {
      const fee = Number(serviceFee) || 0;
      if (isServiceOrder || fee > 0) {
        const commType = employee.work_order_commission_type || 'percentage';
        const commVal = Number(employee.work_order_commission_value) || 0;
        let commEarned = 0;
        let rateLabel = '';

        if (commType === 'percentage') {
          commEarned = (fee * commVal) / 100;
          rateLabel = `${commVal}%`;
        } else if (commType === 'fixed_amount') {
          commEarned = commVal;
          rateLabel = `${commVal} ج.م ثابت`;
        } else if (commType === 'item_commissions') {
          if (items && items.length > 0) {
            for (const it of items) {
              const p = await db.getAsync(
                'SELECT id, name, unit_price, purchase_price, item_type, commission_type, commission_value, commission_base FROM products WHERE id = ?',
                [it.product_id]
              );
              if (p && p.item_type === 'service' && p.commission_value > 0 && p.commission_type !== 'none') {
                const qty = Number(it.quantity) || 1;
                const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
                const { amount: lineComm } = computeProductLineCommission({ product: p, quantity: qty, sellPrice });
                commEarned += lineComm;
              }
            }
          }
          rateLabel = 'حسب عمولة خدمات الصيانة';
        } else {
          commEarned = commVal;
          rateLabel = `${commVal} ج.م`;
        }

        if (commEarned > 0) {
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'work_order', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            fee,
            commVal,
            commEarned,
            `عمولة أمر شغل وخدمة صيانة (${rateLabel}) على فاتورة ${invoiceNumber}`
          ]);
        }
      }
    }
  } catch (err) {
    console.error('Error calculating employee commission:', err);
  }
}

function normalizeSplitChannel(method) {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'cash' || m.includes('نقد')) return 'cash';
  if (m === 'vodafone_cash' || m === 'wallet' || m.includes('فودافون') || m.includes('محفظ')) return 'vodafone_cash';
  if (m === 'instapay' || m.includes('انستا')) return 'instapay';
  if (m === 'bank' || m === 'card' || m === 'check' || m.includes('بنك')) return 'bank';
  return null;
}

function validateAndNormalizeSplitPayments({ paymentMethod, paymentBreakdown, netTotal }) {
  if (paymentMethod !== 'split') {
    return { error: null, splits: null };
  }
  const roundedTotal = Math.round((Number(netTotal) || 0) * 100) / 100;
  if (roundedTotal <= 0) {
    return { error: 'لا يمكن استخدام الدفع المتعدد لفاتورة قيمتها صفر.', splits: null };
  }

  let rawList = paymentBreakdown;
  if (typeof rawList === 'string') {
    try { rawList = JSON.parse(rawList); } catch (_) { rawList = []; }
  }
  if (!Array.isArray(rawList) && rawList && typeof rawList === 'object') {
    rawList = Object.entries(rawList).map(([method, amount]) => ({ method, amount }));
  }
  if (!Array.isArray(rawList)) {
    return { error: 'بيانات تقسيم الدفع المتعدد غير صالحة.', splits: null };
  }

  const merged = new Map();
  for (const entry of rawList) {
    if (!entry) continue;
    const ch = normalizeSplitChannel(entry.method || entry.payment_method);
    const amt = Number(entry.amount);
    if (!Number.isFinite(amt) || amt < 0) {
      return { error: 'مبالغ الدفع المتعدد يجب أن تكون أرقاماً صالحة غير سالبة.', splits: null };
    }
    if (amt === 0) continue;
    if (!ch) {
      return { error: `وسيلة الدفع (${entry.method || entry.payment_method}) غير مدعومة في الدفع المتعدد.`, splits: null };
    }
    const cleanAmt = Math.round(amt * 100) / 100;
    merged.set(ch, Math.round(((merged.get(ch) || 0) + cleanAmt) * 100) / 100);
  }

  const splits = [...merged.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([method, amount]) => ({ method, amount }));

  if (splits.length < 2) {
    return { error: 'في الدفع المتعدد يجب توزيع المبلغ على وسيلتين دفع على الأقل (مثل نقدي + محفظة أو إنستاباي).', splits: null };
  }

  const sum = Math.round(splits.reduce((acc, s) => acc + s.amount, 0) * 100) / 100;
  const diff = Math.round((roundedTotal - sum) * 100) / 100;
  if (Math.abs(diff) > 0.01) {
    return {
      error: `مجموع المبالغ في الدفع المتعدد (${sum.toFixed(2)} ج.م) يجب أن يساوي إجمالي الفاتورة بالكامل (${roundedTotal.toFixed(2)} ج.م).`,
      splits: null
    };
  }

  if (diff !== 0) {
    let maxIdx = 0;
    for (let i = 1; i < splits.length; i++) {
      if (splits[i].amount > splits[maxIdx].amount) maxIdx = i;
    }
    splits[maxIdx].amount = Math.round((splits[maxIdx].amount + diff) * 100) / 100;
  }

  return { error: null, splits };
}

/**
 * Runs read-only validation and builds all normalized invoice payloads before DB insertion.
 */
async function validateAndPrepareDirectInvoice({ reqUser, headers = {}, body = {}, enforceCatalogPricing = false }) {
  const {
    customer_id,
    items,
    sale_type = 'retail',
    discount_amount = 0,
    discount_notes = '',
    payment_method = 'cash',
    payment_status = 'paid',
    payment_breakdown = null,
    paid_amount,
    due_date,
    notes = '',
    service_fee = 0,
    device_model = '',
    serial_number = '',
    customer_location_id,
    customer_location_name,
    customer_location_address,
    confirmed_reserved_stock = false,
    action_token,
    invoice_mode = 'regular',
    stock_source = 'main',
    vehicle_id = null,
    discount_request_id = null,
    issuer_user_id = null,
    defer_until_work_order = false,
    defer_stock_check = false
  } = body;

  if (!items || !items.length) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى إضافة أصناف إلى الفاتورة' } }
    };
  }

  const isAdminCaller = reqUser && reqUser.role === 'admin';
  const effectiveIssuerId = (isAdminCaller && issuer_user_id) ? Number(issuer_user_id) : reqUser.id;

  // 1. Resolve or create customer
  let targetCustomerId = customer_id ? Number(customer_id) : null;
  let customerRecord = null;

  if (targetCustomerId) {
    customerRecord = await db.getAsync('SELECT * FROM customers WHERE id = ?', [targetCustomerId]);
  }

  if (!customerRecord) {
    let walkIn = await db.getAsync("SELECT * FROM customers WHERE name = 'عميل نقدي عام'");
    if (!walkIn) {
      const insertRes = await db.runAsync(
        "INSERT INTO customers (name, business_name, phone, address, balance) VALUES ('عميل نقدي عام', 'مبيعات نقدية مباشرة', '01000000000', 'المعرض / المحل', 0)"
      );
      walkIn = await db.getAsync('SELECT * FROM customers WHERE id = ?', [insertRes.lastID]);
    }
    customerRecord = walkIn;
    targetCustomerId = walkIn.id;
  }

  // 2. Resolve Stock Source (Main Warehouse vs Side Vehicle for Work Orders) & Validate items
  const isWorkOrderMode = invoice_mode === 'work_order';
  const requestedStockSource = (isWorkOrderMode && stock_source === 'vehicle') ? 'vehicle' : 'main';
  const isDeferredVehiclePrep = Boolean(isWorkOrderMode && requestedStockSource === 'vehicle' && (defer_until_work_order === true || defer_stock_check === true));
  let resolvedVehId = null;
  let resolvedVehName = '';

  if (requestedStockSource === 'vehicle') {
    if (!vehicle_id) {
      return {
        earlyResponse: { status: 400, body: { success: false, message: 'يرجى تحديد العربية المراد خصم الكمية منها لأمر الشغل' } }
      };
    }
    resolvedVehId = await resolveSideVehicleId(vehicle_id, db);
    const vehRow = await db.getAsync('SELECT id, name, plate_number FROM side_warehouses WHERE id = ?', [resolvedVehId]);
    resolvedVehName = vehRow ? `${vehRow.name}${vehRow.plate_number ? ` (${vehRow.plate_number})` : ''}` : '';
  }

  const safeServiceFeeDirect = Number(service_fee || 0);
  if (!Number.isFinite(safeServiceFeeDirect) || safeServiceFeeDirect < 0) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'قيمة رسوم الخدمة غير صالحة (يجب أن تكون 0 أو أكبر)' } }
    };
  }
  let grossSubtotal = safeServiceFeeDirect;
  let directItemsDiscountSum = 0;
  const consumedActionRequestIds = [];
  const validatedItems = [];

  for (const item of items) {
    const pId = Number(item.product_id);
    const qty = Number(item.quantity);

    if (!Number.isInteger(qty) || qty <= 0) {
      return {
        earlyResponse: { status: 400, body: { success: false, message: 'كمية الصنف يجب أن تكون عدداً صحيحاً أكبر من الصفر' } }
      };
    }

    const product = await db.getAsync(
      'SELECT id, name, code, unit_price, wholesale_price, stock_quantity, item_type, has_serial, department, category, subcategory, installation_fee, installation_rep_commission FROM products WHERE id = ?',
      [pId]
    );
    if (!product) {
      return {
        earlyResponse: { status: 400, body: { success: false, message: `المنتج رقم ${pId} غير موجود` } }
      };
    }

    // Enforce cashier sales department restriction if non-admin
    if (reqUser && reqUser.role !== 'admin') {
      const userRow = await db.getAsync('SELECT sales_department FROM users WHERE id = ?', [reqUser.id]);
      if (userRow?.sales_department) {
        const reqDept = userRow.sales_department.trim();
        const matches =
          (product.department && product.department.trim() === reqDept) ||
          (product.category && product.category.trim() === reqDept) ||
          (product.subcategory && product.subcategory.trim() === reqDept);
        if (!matches) {
          return {
            earlyResponse: {
              status: 400,
              body: {
                success: false,
                message: `عفواً، حساب الكاشير محدد للبيع من قسم [${reqDept}] فقط، والصنف (${product.name}) غير مصرح لك ببيعه.`
              }
            }
          };
        }
      }
    }

    // Check stock availability
    if (product.item_type !== 'service' && product.item_type !== 'bundle') {
      if (requestedStockSource === 'vehicle') {
        const vehQty = await getVehicleProductQty(resolvedVehId, pId, db);
        if (vehQty < qty) {
          const mainQty = Number(product.stock_quantity || 0);
          if (!isDeferredVehiclePrep || (vehQty + mainQty < qty)) {
            return {
              earlyResponse: {
                status: 400,
                body: {
                  success: false,
                  message: isDeferredVehiclePrep
                    ? `إجمالي الكمية المتاحة من (${product.name}) في العربية (${vehQty}) والمقر الرئيسي (${mainQty}) غير كافٍ للمطلوب (${qty})`
                    : `الكمية المتاحة من (${product.name}) في العربية (${resolvedVehName || 'المحددة'}) هي ${vehQty} فقط، والمطلوب ${qty}`
                }
              }
            };
          }
        }
      } else if (product.stock_quantity < qty) {
        return {
          earlyResponse: {
            status: 400,
            body: {
              success: false,
              message: `الكمية المتاحة من (${product.name}) بالمخزن الرئيسي هي ${product.stock_quantity} فقط، والمطلوب ${qty}`
            }
          }
        };
      }
    }

    // Check reserved stock in customer offers for Main Warehouse
    if (requestedStockSource === 'main' && product.item_type !== 'service' && product.item_type !== 'bundle') {
      const reservedRow = await db.getAsync(`
        SELECT COALESCE(SUM(oi.quantity), 0) as total_reserved,
               COUNT(DISTINCT o.id) as offers_count,
               GROUP_CONCAT(DISTINCT o.offer_number) as offer_numbers
        FROM customer_offer_items oi
        JOIN customer_offers o ON oi.offer_id = o.id
        WHERE oi.product_id = ? AND o.status = 'reserved'
      `, [pId]);

      const totalReserved = Number(reservedRow?.total_reserved) || 0;
      const remainingAfterSale = Number(product.stock_quantity) - qty;

      if (totalReserved > 0 && remainingAfterSale <= totalReserved) {
        const effectiveActionToken = headers['x-action-token'] || action_token;
        let authorizedByToken = false;
        if (effectiveActionToken && typeof effectiveActionToken === 'string') {
          const tokenRecord = await db.getAsync(
            `SELECT * FROM manager_action_requests 
             WHERE token = ? AND user_id = ? AND action_type = 'sell_reserved_stock'
               AND status = 'approved' AND consumed_at IS NULL AND resource_id = ?
               AND datetime(resolved_at, '+30 minutes') >= datetime('now')`,
            [effectiveActionToken.trim(), effectiveIssuerId, String(pId)]
          );
          if (tokenRecord) {
            authorizedByToken = true;
            consumedActionRequestIds.push(tokenRecord.id);
          }
        }

        if (!authorizedByToken) {
          if (reqUser && reqUser.role === 'admin') {
            if (!confirmed_reserved_stock) {
              return {
                earlyResponse: {
                  status: 200,
                  body: {
                    success: false,
                    requires_admin_confirmation: true,
                    reserved_warning: true,
                    message: `⚠️ تحذير للمدير: بيع كمية (${qty}) من الصنف "${product.name}" سيجعل الرصيد المتبقي بالمخزن (${remainingAfterSale}) مخصصاً بالكامل للكمية المحجوزة في عروض الأسعار (إجمالي المحجوز: ${totalReserved} قطعة في العروض: ${reservedRow.offer_numbers || ''}). هل تود المتابعة وتأكيد البيع على مسؤوليتك؟`,
                    product_id: product.id,
                    product_name: product.name,
                    stock_quantity: product.stock_quantity,
                    sale_qty: qty,
                    remaining_after_sale: remainingAfterSale,
                    total_reserved: totalReserved,
                    offer_numbers: reservedRow.offer_numbers
                  }
                }
              };
            }
          } else {
            return {
              earlyResponse: {
                status: 403,
                body: {
                  success: false,
                  reserved_stock_blocked: true,
                  message: `لا يمكن إتمام البيع: الرصيد المتبقي من الصنف "${product.name}" محجوز لعروض أسعار سارية (محجوز: ${totalReserved} قطعة). يجب أخذ إذن وموافقة المدير العام أولاً للمتابعة.`,
                  product_id: product.id,
                  product_name: product.name,
                  stock_quantity: product.stock_quantity,
                  sale_qty: qty,
                  total_reserved: totalReserved,
                  offers_count: reservedRow.offers_count,
                  offer_numbers: reservedRow.offer_numbers
                }
              }
            };
          }
        }
      }
    }

    const installFeeToDeduct = (product.item_type === 'bundle' && !isWorkOrderMode)
      ? Math.max(0, Number(product.installation_fee || 0))
      : 0;
    const rawWholesale = (product.wholesale_price && product.wholesale_price > 0)
      ? Number(product.wholesale_price)
      : Number(product.unit_price);
    const baseCatalogRetail = Math.max(0, Math.round((Number(product.unit_price) - installFeeToDeduct) * 100) / 100);
    const baseCatalogWholesale = Math.max(0, Math.round((rawWholesale - installFeeToDeduct) * 100) / 100);

    const clientUnitPrice = Number(item.unit_price);
    // Security: a deferred work-order invoice drafted by a non-admin is re-priced from the
    // catalog at commit time, so a client-supplied price must never be trusted there.
    const allowClientUnitPrice = isAdminCaller && !enforceCatalogPricing;
    const effectiveUnitPrice = sale_type === 'wholesale'
      ? baseCatalogWholesale
      : (allowClientUnitPrice && item.unit_price !== undefined && item.unit_price !== null && Number.isFinite(clientUnitPrice) && clientUnitPrice >= 0
          ? (product.item_type === 'bundle' && !isWorkOrderMode && installFeeToDeduct > 0
              ? Math.min(clientUnitPrice, baseCatalogRetail)
              : clientUnitPrice)
          : baseCatalogRetail);

    const rawItemPrice = qty * effectiveUnitPrice;
    const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
    let dAmount = 0;
    let dPercent = 0;
    if (dType === 'percent') {
      dPercent = Math.max(0, Math.min(100, Number(item.discount_percent || item.discount || 0) || 0));
      dAmount = Math.round(((rawItemPrice * dPercent) / 100) * 100) / 100;
    } else {
      dAmount = Math.max(0, Number(item.discount_amount !== undefined ? item.discount_amount : (item.discount || 0)) || 0);
      dPercent = rawItemPrice > 0 ? Math.round(((dAmount / rawItemPrice) * 100) * 100) / 100 : 0;
    }
    dAmount = Math.min(rawItemPrice, Math.max(0, dAmount));
    directItemsDiscountSum += dAmount;
    const itemTotal = Math.max(0, rawItemPrice - dAmount);
    grossSubtotal += itemTotal;

    const isBundle = product.item_type === 'bundle';
    let bundleComponents = [];

    if (isBundle) {
      bundleComponents = await db.allAsync(`
        SELECT bi.product_id, bi.quantity as bundle_qty, p.name, p.code, p.has_serial, p.stock_quantity, p.item_type
        FROM product_bundle_items bi
        JOIN products p ON bi.product_id = p.id
        WHERE bi.bundle_id = ?
      `, [pId]);

      for (const comp of bundleComponents) {
        const bQty = Number(comp.bundle_qty);
        if (!Number.isFinite(bQty) || bQty <= 0) {
          return {
            earlyResponse: {
              status: 400,
              body: {
                success: false,
                message: `خطأ في تكوين السلة (${product.name}): كمية المكون (${comp.name}) غير صالحة`
              }
            }
          };
        }
        const reqCompQty = bQty * qty;

        if (comp.item_type !== 'service') {
          if (requestedStockSource === 'vehicle') {
            const compVehQty = await getVehicleProductQty(resolvedVehId, comp.product_id, db);
            if (compVehQty < reqCompQty) {
              const compMainQty = Number(comp.stock_quantity || 0);
              if (!isDeferredVehiclePrep || (compVehQty + compMainQty < reqCompQty)) {
                return {
                  earlyResponse: {
                    status: 400,
                    body: {
                      success: false,
                      message: isDeferredVehiclePrep
                        ? `إجمالي الكمية المتاحة من الصنف (${comp.name}) داخل سلة (${product.name}) بالعربية (${compVehQty}) والمقر (${compMainQty}) غير كافٍ للمطلوب (${reqCompQty})`
                        : `الكمية المتاحة من الصنف (${comp.name}) الموجود داخل سلة (${product.name}) في العربية (${resolvedVehName || 'المحددة'}) غير كافية (المتاح بالعربية: ${compVehQty}، والمطلوب: ${reqCompQty})`
                    }
                  }
                };
              }
            }
          } else if (comp.stock_quantity < reqCompQty) {
            return {
              earlyResponse: {
                status: 400,
                body: {
                  success: false,
                  message: `الكمية المتاحة من الصنف (${comp.name}) الموجود داخل سلة (${product.name}) بالمخزن الرئيسي غير كافية (المتاح: ${comp.stock_quantity}، والمطلوب: ${reqCompQty})`
                }
              }
            };
          }
        }

        if (Boolean(comp.has_serial)) {
          const rawCompSerials = (item.component_serials && item.component_serials[comp.product_id])
            || (item.bundle_serials && item.bundle_serials[comp.product_id])
            || (item.bundle_components && item.bundle_components.find(c => c.product_id === comp.product_id)?.serial_numbers)
            || [];
          const cleanCompSerials = (Array.isArray(rawCompSerials) ? rawCompSerials : [rawCompSerials])
            .map(s => String(s).trim())
            .filter(Boolean);

          if (!isDeferredVehiclePrep && cleanCompSerials.length !== reqCompQty) {
            return {
              earlyResponse: {
                status: 400,
                body: {
                  success: false,
                  message: `الصنف (${comp.name}) الموجود داخل سلة (${product.name}) مفعل به نظام السيريال، ويجب تحديد ${reqCompQty} سريالات بدقة (المحدد: ${cleanCompSerials.length})`
                }
              }
            };
          }
          if (isDeferredVehiclePrep && cleanCompSerials.length > reqCompQty) {
            return {
              earlyResponse: {
                status: 400,
                body: {
                  success: false,
                  message: `عدد السيريالات المحددة للصنف (${comp.name}) داخل سلة (${product.name}) يتجاوز الكمية المطلوبة (${reqCompQty})`
                }
              }
            };
          }

          const cSet = new Set();
          for (const sn of cleanCompSerials) {
            if (cSet.has(sn)) {
              return {
                earlyResponse: {
                  status: 400,
                  body: { success: false, message: `السيريال (${sn}) مكرر في سلة (${product.name}) للصنف (${comp.name})` }
                }
              };
            }
            cSet.add(sn);

            const sRec = await db.getAsync(
              'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
              [comp.product_id, sn]
            );
            if (!sRec) {
              return {
                earlyResponse: {
                  status: 400,
                  body: { success: false, message: `السيريال (${sn}) غير مسجل بالنظام للصنف (${comp.name}) بسلة (${product.name})` }
                }
              };
            }
            if (sRec.status !== 'in_stock') {
              return {
                earlyResponse: {
                  status: 400,
                  body: { success: false, message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) غير متاح للبيع (حالته: ${sRec.status})` }
                }
              };
            }
            if (requestedStockSource === 'vehicle') {
              if (sRec.warehouse !== 'side') {
                return {
                  earlyResponse: {
                    status: 400,
                    body: { success: false, message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) موجود في المقر الرئيسي وليس في العربية المحددة (${resolvedVehName || ''})` }
                  }
                };
              }
              if (sRec.side_warehouse_id && Number(sRec.side_warehouse_id) !== Number(resolvedVehId)) {
                return {
                  earlyResponse: {
                    status: 400,
                    body: { success: false, message: `السيريال (${sn}) للصنف (${comp.name}) موجود في عربية أخرى غير العربية المحددة (${resolvedVehName || ''})` }
                  }
                };
              }
            } else if (sRec.warehouse === 'side') {
              return {
                earlyResponse: {
                  status: 400,
                  body: { success: false, message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) موجود بالمخزن الجانبي/العربية، يرجى اختيار الخصم من العربية أو نقله للمقر أولاً` }
                }
              };
            }
          }
          comp.selected_serials = cleanCompSerials;
        }
      }
    }

    const rawSerials = Array.isArray(item.serial_numbers)
      ? item.serial_numbers
      : (item.serials_text ? item.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : []);
    const cleanSerials = rawSerials.map(s => String(s).trim()).filter(Boolean);

    if (!isBundle && Boolean(product.has_serial) && !isDeferredVehiclePrep && cleanSerials.length !== qty) {
      return {
        earlyResponse: {
          status: 400,
          body: {
            success: false,
            message: `الصنف (${product.name}) مفعل به نظام السيريال، ويجب تحديد ${qty} سيريال بدقة للبيع (المحدد: ${cleanSerials.length})`
          }
        }
      };
    }
    if (!isBundle && Boolean(product.has_serial) && isDeferredVehiclePrep && cleanSerials.length > qty) {
      return {
        earlyResponse: {
          status: 400,
          body: {
            success: false,
            message: `عدد السيريالات المحددة للصنف (${product.name}) يتجاوز الكمية المطلوبة (${qty})`
          }
        }
      };
    }

    if (!isBundle && cleanSerials.length > 0) {
      const serialSet = new Set();
      for (const sn of cleanSerials) {
        if (serialSet.has(sn)) {
          return {
            earlyResponse: {
              status: 400,
              body: { success: false, message: `السيريال (${sn}) مكرر في الفاتورة للصنف (${product.name})` }
            }
          };
        }
        serialSet.add(sn);

        const serialRecord = await db.getAsync(
          'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
          [pId, sn]
        );

        if (!serialRecord) {
          return {
            earlyResponse: {
              status: 400,
              body: { success: false, message: `السيريال (${sn}) لا يخص هذا الصنف (${product.name}) أو غير مسجل بالنظام` }
            }
          };
        }

        if (serialRecord.status !== 'in_stock') {
          return {
            earlyResponse: {
              status: 400,
              body: { success: false, message: `السيريال (${sn}) للصنف (${product.name}) غير متاح للبيع (حالته: ${serialRecord.status === 'sold' ? 'مباع مسبقاً' : serialRecord.status})` }
            }
          };
        }

        if (requestedStockSource === 'vehicle') {
          if (serialRecord.warehouse !== 'side') {
            return {
              earlyResponse: {
                status: 400,
                body: { success: false, message: `السيريال (${sn}) للصنف (${product.name}) موجود في المقر الرئيسي وليس في العربية المحددة (${resolvedVehName || ''})` }
              }
            };
          }
          if (serialRecord.side_warehouse_id && Number(serialRecord.side_warehouse_id) !== Number(resolvedVehId)) {
            return {
              earlyResponse: {
                status: 400,
                body: { success: false, message: `السيريال (${sn}) للصنف (${product.name}) مسجل في عربية أخرى غير العربية المحددة (${resolvedVehName || ''})` }
              }
            };
          }
        } else if (serialRecord.warehouse === 'side') {
          return {
            earlyResponse: {
              status: 400,
              body: { success: false, message: `السيريال (${sn}) موجود في المخزن الجانبي/العربية، برجاء اختيار الخصم من العربية أو تحويله للمقر الرئيسي أولاً` }
            }
          };
        }
      }
    }

    validatedItems.push({
      product_id: pId,
      product_name: product.name,
      product_code: product.code,
      quantity: qty,
      unit_price: effectiveUnitPrice,
      total_price: itemTotal,
      item_type: product.item_type,
      installation_fee: isWorkOrderMode ? Number(product.installation_fee || 0) : 0,
      installation_rep_commission: isWorkOrderMode ? Number(product.installation_rep_commission || 0) : 0,
      serial_numbers: cleanSerials,
      discount_type: dType,
      discount_percent: dPercent,
      discount_amount: dAmount,
      is_bundle: isBundle ? 1 : 0,
      bundle_components: isBundle ? bundleComponents : null
    });
  }

  if (validatedItems.length === 0 && safeServiceFeeDirect <= 0) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى تحديد كميات صالحة للمنتجات المباعة' } }
    };
  }

  // 3. Discount calculation & Non-Admin Approval Validation
  const requestedDiscount = Math.max(0, Number(discount_amount) || 0);
  const totalRequestedDirectDiscount = requestedDiscount + directItemsDiscountSum;
  let consumeDirectDiscountId = null;

  const requiresDiscountApproval = reqUser.role !== 'admin'
    || enforceCatalogPricing
    || Boolean(issuer_user_id && discount_request_id);

  if (totalRequestedDirectDiscount > 0 && requiresDiscountApproval) {
    if (!discount_request_id) {
      return {
        earlyResponse: {
          status: 403,
          body: {
            success: false,
            require_discount_approval: true,
            message: 'يتطلب تطبيق الخصم على الفاتورة موافقة مسبقة من المدير العام.'
          }
        }
      };
    }

    const discReq = await db.getAsync(
      `SELECT * FROM discount_requests
       WHERE id = ? AND rep_id = ? AND status IN ('approved', 'modified')
         AND (customer_id IS NULL OR customer_id = ?)`,
      [discount_request_id, effectiveIssuerId, targetCustomerId]
    );

    if (!discReq) {
      return {
        earlyResponse: {
          status: 403,
          body: {
            success: false,
            require_discount_approval: true,
            message: 'طلب الخصم غير موجود أو غير مخصص لهذا العميل أو تم استخدامه مسبقاً.'
          }
        }
      };
    }

    const maxAllowed = Number(discReq.approved_discount !== null ? discReq.approved_discount : discReq.requested_discount);
    if (totalRequestedDirectDiscount > maxAllowed + 0.01) {
      return {
        earlyResponse: {
          status: 403,
          body: {
            success: false,
            message: `قيمة الخصم المدخلة (${totalRequestedDirectDiscount} ج.م) تتجاوز القيمة المعتمدة من المدير (${maxAllowed} ج.م)`
          }
        }
      };
    }
    consumeDirectDiscountId = discReq.id;
  }

  const appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
  const netTotal = Math.max(0, grossSubtotal - appliedDiscount);

  // 4. Payment calculations
  const normalizedPaymentMethod = String(payment_method || 'cash').trim() || 'cash';
  const splitCheck = validateAndNormalizeSplitPayments({
    paymentMethod: normalizedPaymentMethod,
    paymentBreakdown: payment_breakdown,
    netTotal
  });
  if (splitCheck.error) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: splitCheck.error } }
    };
  }

  let finalPaymentStatus = payment_status || 'paid';
  let paidAmt = netTotal;
  let remainingAmt = 0;

  if (normalizedPaymentMethod === 'split') {
    finalPaymentStatus = 'paid';
    paidAmt = netTotal;
    remainingAmt = 0;
  } else if (finalPaymentStatus === 'credit') {
    paidAmt = 0;
    remainingAmt = netTotal;
  } else if (finalPaymentStatus === 'partial') {
    paidAmt = Math.max(0, Math.min(netTotal, Number(paid_amount) || 0));
    remainingAmt = Math.max(0, netTotal - paidAmt);
  } else {
    paidAmt = netTotal;
    remainingAmt = 0;
  }

  // 5. Generate unique invoice number: INV-POS-YYYYMMDD-RANDOM
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const invoiceNumber = `INV-POS-${dateStr}-${rand}`;

  // Resolve customer location
  let directLocId = customer_location_id ? Number(customer_location_id) : null;
  let directLocName = customer_location_name || null;
  let directLocAddress = customer_location_address || null;

  if (directLocId) {
    const loc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [directLocId]);
    if (loc) {
      directLocName = directLocName || loc.name;
      directLocAddress = directLocAddress || loc.address;
    }
  } else if (targetCustomerId) {
    const defLoc = await db.getAsync('SELECT * FROM customer_locations WHERE customer_id = ? AND is_default = 1', [targetCustomerId]);
    if (defLoc) {
      directLocId = defLoc.id;
      directLocName = defLoc.name;
      directLocAddress = defLoc.address;
    } else if (customerRecord) {
      directLocName = 'المقر الرئيسي';
      directLocAddress = customerRecord.address || '';
    }
  }

  const workOrderRequestStatus = isWorkOrderMode ? (isAdminCaller ? 'ready' : 'pending_approval') : null;

  let vehicleShortages = [];
  if (isWorkOrderMode && requestedStockSource === 'vehicle' && resolvedVehId) {
    const shRes = await computeVehicleStockShortages({
      vehicleId: resolvedVehId,
      pendingInvoicePayload: { items },
      executor: db
    });
    vehicleShortages = shRes.shortages || [];
  }

  return {
    prepared: {
      effectiveIssuerId,
      targetCustomerId,
      customerRecord,
      isWorkOrderMode,
      isAdminIssuer: isAdminCaller,
      workOrderRequestStatus,
      requestedStockSource,
      resolvedVehId,
      resolvedVehName,
      vehicleShortages,
      hasVehicleShortage: vehicleShortages.length > 0,
      safeServiceFeeDirect,
      grossSubtotal,
      appliedDiscount,
      netTotal,
      discountNotes: discount_notes || '',
      finalPaymentStatus,
      paidAmt,
      remainingAmt,
      paymentMethod: normalizedPaymentMethod,
      paymentBreakdown: splitCheck.splits,
      dueDate: due_date || null,
      notes: notes || '',
      deviceModel: device_model || '',
      serialNumber: serial_number || '',
      saleType: sale_type === 'wholesale' ? 'wholesale' : 'retail',
      directLocId,
      directLocName,
      directLocAddress,
      invoiceNumber,
      validatedItems,
      consumeDirectDiscountId,
      consumedActionRequestIds
    }
  };
}

/**
 * Inserts the validated direct invoice inside an existing DB transaction (`tx`),
 * atomically deducting stock from Main Warehouse OR Side Vehicle and marking serials sold.
 */
async function commitDirectInvoiceInTx({ tx, prepared }) {
  const {
    effectiveIssuerId,
    targetCustomerId,
    customerRecord,
    isWorkOrderMode,
    workOrderRequestStatus,
    requestedStockSource,
    resolvedVehId,
    resolvedVehName,
    safeServiceFeeDirect,
    grossSubtotal,
    appliedDiscount,
    netTotal,
    discountNotes,
    finalPaymentStatus,
    paidAmt,
    remainingAmt,
    paymentMethod,
    paymentBreakdown,
    dueDate,
    notes,
    deviceModel,
    serialNumber,
    saleType,
    directLocId,
    directLocName,
    directLocAddress,
    invoiceNumber,
    validatedItems,
    consumeDirectDiscountId,
    consumedActionRequestIds
  } = prepared;

  const defaultTrip = await tx.getAsync('SELECT id FROM trips WHERE id = 0');
  if (!defaultTrip) {
    await tx.runAsync("INSERT OR IGNORE INTO trips (id, rep_id, status, notes) VALUES (0, ?, 'completed', 'مبيعات الكاشير المباشرة')", [effectiveIssuerId]);
  }

  if (consumeDirectDiscountId) {
    const dRes = await tx.runAsync(
      "UPDATE discount_requests SET status = 'used' WHERE id = ? AND status IN ('approved', 'modified')",
      [consumeDirectDiscountId]
    );
    if ((dRes?.changes || 0) !== 1) {
      throw new Error('تم استخدام طلب الخصم المعتمد مسبقاً');
    }
  }

  for (const actId of [...new Set(consumedActionRequestIds)]) {
    const aRes = await tx.runAsync(
      `UPDATE manager_action_requests SET status = 'used', consumed_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'approved' AND consumed_at IS NULL`,
      [actId]
    );
    if ((aRes?.changes || 0) !== 1) {
      throw new Error('إذن بيع الرصيد المحجوز تم استخدامه مسبقاً');
    }
  }

  const serializedBreakdown = Array.isArray(paymentBreakdown) && paymentBreakdown.length > 0
    ? JSON.stringify(paymentBreakdown)
    : null;

  const invoiceResult = await tx.runAsync(
    `INSERT INTO invoices 
     (invoice_number, trip_id, rep_id, customer_id, total_amount, subtotal, discount_amount, discount_notes, payment_status, paid_amount, remaining_amount, payment_method, payment_breakdown, due_date, notes, service_fee, device_model, serial_number, is_direct_sale, sale_type, customer_location_id, customer_location_name, customer_location_address, invoice_mode, work_order_request_status, stock_source, vehicle_id, vehicle_name)
     VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      invoiceNumber,
      effectiveIssuerId,
      targetCustomerId,
      netTotal,
      grossSubtotal,
      appliedDiscount,
      discountNotes,
      finalPaymentStatus,
      paidAmt,
      remainingAmt,
      paymentMethod,
      serializedBreakdown,
      dueDate,
      notes,
      safeServiceFeeDirect,
      deviceModel,
      serialNumber,
      saleType,
      directLocId,
      directLocName,
      directLocAddress,
      isWorkOrderMode ? 'work_order' : 'regular',
      workOrderRequestStatus,
      requestedStockSource,
      resolvedVehId,
      resolvedVehName
    ]
  );

  const newInvoiceId = invoiceResult.lastID;

  if (Array.isArray(paymentBreakdown) && paymentBreakdown.length > 0) {
    for (const leg of paymentBreakdown) {
      await tx.runAsync(
        `INSERT INTO invoice_payments (invoice_id, payment_method, amount) VALUES (?, ?, ?)`,
        [newInvoiceId, leg.method, leg.amount]
      );
    }
  }

  for (const vItem of validatedItems) {
    if (vItem.is_bundle && vItem.bundle_components && vItem.bundle_components.length > 0) {
      for (const comp of vItem.bundle_components) {
        const reqCompQty = (Number(comp.bundle_qty) || 1) * vItem.quantity;
        if (comp.item_type !== 'service') {
          if (requestedStockSource === 'vehicle') {
            await adjustVehicleProductStock(resolvedVehId, comp.product_id, -reqCompQty, tx);
          } else {
            const uRes = await tx.runAsync(
              `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?`,
              [reqCompQty, comp.product_id, reqCompQty]
            );
            if (uRes.changes === 0) {
              throw new Error(`عفواً، الكمية المتاحة من الصنف "${comp.name}" داخل سلة "${vItem.product_name}" تم بيعها بواسطة كاشير آخر.`);
            }
          }
        }

        if (comp.selected_serials && comp.selected_serials.length > 0) {
          for (const sNum of comp.selected_serials) {
            const sRes = requestedStockSource === 'vehicle'
              ? await tx.runAsync(
                  `UPDATE product_serials 
                   SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
                  [newInvoiceId, `تم البيع ضمن سلة (${vItem.product_name}) من العربية (${resolvedVehName}) بفاتورة ${invoiceNumber}`, sNum.trim(), comp.product_id, resolvedVehId]
                )
              : await tx.runAsync(
                  `UPDATE product_serials 
                   SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
                  [newInvoiceId, `تم البيع ضمن سلة (${vItem.product_name}) بفاتورة ${invoiceNumber}`, sNum.trim(), comp.product_id]
                );
            if (sRes.changes === 0) {
              throw new Error(`عفواً، السيريال (${sNum}) للصنف "${comp.name}" داخل السلة تم بيعه للتو.`);
            }
          }
        }
      }
    } else if (vItem.item_type !== 'service') {
      if (requestedStockSource === 'vehicle') {
        await adjustVehicleProductStock(resolvedVehId, vItem.product_id, -vItem.quantity, tx);
      } else {
        const updateRes = await tx.runAsync(
          `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?`,
          [vItem.quantity, vItem.product_id, vItem.quantity]
        );
        if (updateRes.changes === 0) {
          throw new Error(`عفواً، الكمية المتاحة من الصنف "${vItem.product_name}" تم بيعها بواسطة كاشير آخر للتو ولم تعد كافية لإتمام هذه الفاتورة.`);
        }
      }
    }

    const serialsStr = (vItem.serial_numbers && vItem.serial_numbers.length > 0)
      ? JSON.stringify(vItem.serial_numbers)
      : null;
    const bundleDataStr = (vItem.is_bundle && vItem.bundle_components)
      ? JSON.stringify(vItem.bundle_components)
      : null;

    await tx.runAsync(
      `INSERT INTO invoice_items 
       (invoice_id, product_id, quantity, unit_price, total_price, serial_numbers, discount_type, discount_percent, discount_amount, is_bundle, bundle_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newInvoiceId,
        vItem.product_id,
        vItem.quantity,
        vItem.unit_price,
        vItem.total_price,
        serialsStr,
        vItem.discount_type || 'fixed',
        vItem.discount_percent || 0,
        vItem.discount_amount || 0,
        vItem.is_bundle || 0,
        bundleDataStr
      ]
    );

    if (!vItem.is_bundle && vItem.serial_numbers && vItem.serial_numbers.length > 0) {
      for (const sNum of vItem.serial_numbers) {
        const serialRes = requestedStockSource === 'vehicle'
          ? await tx.runAsync(
              `UPDATE product_serials 
               SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
               WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
              [newInvoiceId, `تم البيع من العربية (${resolvedVehName}) بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id, resolvedVehId]
            )
          : await tx.runAsync(
              `UPDATE product_serials 
               SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
               WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
              [newInvoiceId, `تم البيع بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id]
            );
        if (serialRes.changes === 0) {
          throw new Error(`عفواً، السيريال (${sNum}) للصنف "${vItem.product_name}" تم بيعه بواسطة مستخدم آخر للتو.`);
        }
      }
    }
  }

  if (remainingAmt > 0) {
    await tx.runAsync(
      'UPDATE customers SET balance = balance + ? WHERE id = ?',
      [remainingAmt, targetCustomerId]
    );
  }

  const rep = await tx.getAsync('SELECT name, phone FROM users WHERE id = ?', [effectiveIssuerId]);
  const completeInvoice = {
    id: newInvoiceId,
    invoice_number: invoiceNumber,
    trip_id: 0,
    is_direct_sale: 1,
    sale_type: saleType,
    invoice_mode: isWorkOrderMode ? 'work_order' : 'regular',
    work_order_request_status: workOrderRequestStatus,
    stock_source: requestedStockSource,
    vehicle_id: resolvedVehId,
    vehicle_name: resolvedVehName,
    rep_id: effectiveIssuerId,
    rep_name: rep?.name || 'الكاشير / الإدارة',
    customer_id: targetCustomerId,
    customer_name: customerRecord.name,
    business_name: customerRecord.business_name,
    customer_phone: customerRecord.phone,
    customer_address: customerRecord.address,
    subtotal: grossSubtotal,
    discount_amount: appliedDiscount,
    total_amount: netTotal,
    paid_amount: paidAmt,
    remaining_amount: remainingAmt,
    payment_method: paymentMethod,
    payment_breakdown: Array.isArray(paymentBreakdown) ? paymentBreakdown : [],
    payment_status: finalPaymentStatus,
    service_fee: safeServiceFeeDirect,
    device_model: deviceModel,
    serial_number: serialNumber,
    customer_location_id: directLocId,
    customer_location_name: directLocName,
    customer_location_address: directLocAddress,
    due_date: dueDate,
    notes,
    created_at: new Date().toISOString(),
    items: validatedItems
  };

  return { invoiceId: newInvoiceId, completeInvoice, rep };
}

async function finalizeDirectInvoicePostCommit({ invoiceId, prepared, completeInvoice, io }) {
  await calculateAndRecordEmployeeCommission({
    userId: prepared.effectiveIssuerId,
    invoiceId,
    invoiceNumber: prepared.invoiceNumber,
    customerName: prepared.customerRecord?.name || prepared.customerRecord?.business_name,
    items: prepared.validatedItems,
    totalAmount: prepared.netTotal,
    serviceFee: prepared.safeServiceFeeDirect,
    isServiceOrder: prepared.safeServiceFeeDirect > 0
  });

  if (io) {
    io.to('role:admin').to('perm:all-invoices').to('perm:sales').to(`user:${prepared.effectiveIssuerId}`).emit('new-invoice', completeInvoice);
  }

  await checkAndTriggerCustomerMilestone(prepared.targetCustomerId, io);
}

async function resolveMissingVehicleSerialsForTrip(trip, parsedPayload) {
  if (!parsedPayload || parsedPayload.stock_source !== 'vehicle' || !parsedPayload.vehicle_id) {
    return parsedPayload;
  }
  const vehicleId = Number(parsedPayload.vehicle_id);
  const approvedRequests = await db.allAsync(
    `SELECT product_id, serial_numbers
     FROM stock_requests
     WHERE trip_id = ? AND status = 'approved' AND COALESCE(serial_numbers, '') != ''
     ORDER BY id ASC`,
    [trip.id]
  );

  const preferredByProd = new Map();
  for (const sr of approvedRequests || []) {
    const pid = Number(sr.product_id);
    let sns = [];
    try {
      sns = typeof sr.serial_numbers === 'string' ? JSON.parse(sr.serial_numbers) : sr.serial_numbers;
    } catch (_) {
      sns = [];
    }
    if (!Array.isArray(sns)) continue;
    const list = preferredByProd.get(pid) || [];
    for (const s of sns) {
      const clean = String(s || '').trim();
      if (clean && !list.includes(clean)) list.push(clean);
    }
    preferredByProd.set(pid, list);
  }

  const usedGlobal = new Set();
  for (const it of parsedPayload.items || []) {
    if (Array.isArray(it.serial_numbers)) {
      it.serial_numbers.forEach(s => usedGlobal.add(String(s).trim()));
    }
    if (it.component_serials && typeof it.component_serials === 'object') {
      Object.values(it.component_serials).forEach(arr => {
        if (Array.isArray(arr)) arr.forEach(s => usedGlobal.add(String(s).trim()));
      });
    }
  }

  const pickSerialsForProduct = async (productId, existingSerials, requiredQty) => {
    const result = (Array.isArray(existingSerials) ? existingSerials : [])
      .map(s => String(s || '').trim())
      .filter(Boolean);
    if (result.length >= requiredQty) return result.slice(0, requiredQty);

    const vehicleRows = await db.allAsync(
      `SELECT serial_number FROM product_serials
       WHERE product_id = ? AND status = 'in_stock' AND warehouse = 'side'
         AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)
       ORDER BY id ASC`,
      [productId, vehicleId]
    );
    const inVehSet = new Set((vehicleRows || []).map(r => String(r.serial_number).trim()));

    const preferred = preferredByProd.get(Number(productId)) || [];
    for (const sn of preferred) {
      if (result.length >= requiredQty) break;
      if (inVehSet.has(sn) && !usedGlobal.has(sn) && !result.includes(sn)) {
        result.push(sn);
        usedGlobal.add(sn);
      }
    }
    for (const r of vehicleRows || []) {
      if (result.length >= requiredQty) break;
      const sn = String(r.serial_number).trim();
      if (!usedGlobal.has(sn) && !result.includes(sn)) {
        result.push(sn);
        usedGlobal.add(sn);
      }
    }
    return result;
  };

  const enrichedItems = [];
  for (const item of parsedPayload.items || []) {
    const pId = Number(item.product_id);
    const qty = Number(item.quantity) || 1;
    const prod = await db.getAsync('SELECT id, item_type, has_serial FROM products WHERE id = ?', [pId]);
    if (!prod) {
      enrichedItems.push(item);
      continue;
    }
    if (prod.item_type === 'bundle') {
      const comps = await db.allAsync(
        `SELECT bi.product_id, bi.quantity as bundle_qty, p.has_serial
         FROM product_bundle_items bi
         JOIN products p ON bi.product_id = p.id
         WHERE bi.bundle_id = ?`,
        [pId]
      );
      const nextCompSerials = { ...(item.component_serials || {}) };
      for (const comp of comps || []) {
        if (!comp.has_serial) continue;
        const reqCompQty = (Number(comp.bundle_qty) || 1) * qty;
        const curArr = nextCompSerials[comp.product_id] || (item.bundle_serials && item.bundle_serials[comp.product_id]) || [];
        nextCompSerials[comp.product_id] = await pickSerialsForProduct(comp.product_id, curArr, reqCompQty);
      }
      enrichedItems.push({ ...item, component_serials: nextCompSerials });
    } else if (prod.has_serial) {
      const nextSerials = await pickSerialsForProduct(pId, item.serial_numbers, qty);
      enrichedItems.push({ ...item, serial_numbers: nextSerials });
    } else {
      enrichedItems.push(item);
    }
  }

  return { ...parsedPayload, items: enrichedItems };
}

async function preparePendingTripInvoice(trip, fallbackUser) {
  if (!trip || !trip.pending_invoice_payload || trip.linked_invoice_id) {
    return null;
  }
  let parsedPayload = null;
  try {
    parsedPayload = typeof trip.pending_invoice_payload === 'string'
      ? JSON.parse(trip.pending_invoice_payload)
      : trip.pending_invoice_payload;
  } catch (e) {
    return null;
  }
  if (!parsedPayload || !Array.isArray(parsedPayload.items) || parsedPayload.items.length === 0) {
    return null;
  }

  parsedPayload = await resolveMissingVehicleSerialsForTrip(trip, parsedPayload);

  // The stored issuer role is written server-side when the work order is dispatched,
  // so the client cannot claim that a rep-drafted invoice was drafted by an admin.
  const issuerIsAdmin = String(parsedPayload.issuer_role || '').trim().toLowerCase() === 'admin';

  const effectiveActor = {
    id: Number(parsedPayload.issuer_user_id || fallbackUser?.id || trip.rep_id || 1),
    role: 'admin'
  };

  const res = await validateAndPrepareDirectInvoice({
    reqUser: effectiveActor,
    headers: {},
    enforceCatalogPricing: !issuerIsAdmin,
    body: {
      ...parsedPayload,
      confirmed_reserved_stock: true,
      defer_until_work_order: false,
      defer_stock_check: false
    }
  });

  if (res.earlyResponse) {
    const err = new Error(res.earlyResponse.body?.message || 'تعذر اعتماد الفاتورة المعلقة لأمر الشغل');
    err.status = res.earlyResponse.status || 400;
    throw err;
  }

  return res.prepared;
}

async function commitPendingTripInvoiceInTx({ tx, tripId, prepared }) {
  if (!prepared) return null;

  const claim = await tx.runAsync(
    `UPDATE trips
     SET pending_invoice_payload = ''
     WHERE id = ? AND COALESCE(pending_invoice_payload, '') != '' AND linked_invoice_id IS NULL`,
    [tripId]
  );
  if (!claim || claim.changes !== 1) {
    return null;
  }

  const invRes = await commitDirectInvoiceInTx({ tx, prepared });
  await tx.runAsync(
    `UPDATE invoices SET linked_work_order_id = ?, work_order_request_status = 'converted' WHERE id = ?`,
    [tripId, invRes.invoiceId]
  );
  await tx.runAsync(
    `UPDATE trips SET linked_invoice_id = ?, linked_invoice_number = ? WHERE id = ?`,
    [invRes.invoiceId, invRes.completeInvoice.invoice_number, tripId]
  );

  return invRes;
}

module.exports = {
  calculateAndRecordEmployeeCommission,
  validateAndPrepareDirectInvoice,
  commitDirectInvoiceInTx,
  finalizeDirectInvoicePostCommit,
  preparePendingTripInvoice,
  commitPendingTripInvoiceInTx
};
