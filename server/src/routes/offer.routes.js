const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const { checkAndTriggerCustomerMilestone } = require('../utils/milestoneHelper');

const requireOffersAccess = requireAdminOrPermission('customer-offers', 'sales');

// Helper: Generate Offer Number OFF-YYYYMM-XXXX
async function generateOfferNumber() {
  const now = new Date();
  const yearMonth = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `OFF-${yearMonth}-`;

  const lastOffer = await db.getAsync(
    "SELECT offer_number FROM customer_offers WHERE offer_number LIKE ? ORDER BY id DESC LIMIT 1",
    [`${prefix}%`]
  );

  let seq = 1;
  if (lastOffer && lastOffer.offer_number) {
    const parts = lastOffer.offer_number.split('-');
    if (parts.length >= 3) {
      const parsed = parseInt(parts[2], 10);
      if (!isNaN(parsed)) seq = parsed + 1;
    }
  }

  return `${prefix}${String(seq).padStart(4, '0')}`;
}

// GET /api/offers/reserved-summary - Summary of all products currently reserved across active offers
router.get('/reserved-summary', verifyToken, async (req, res) => {
  try {
    const reservedItems = await db.allAsync(`
      SELECT 
        p.id as product_id,
        p.name as product_name,
        p.code as product_code,
        p.stock_quantity as current_stock,
        p.unit_price,
        COALESCE(SUM(oi.quantity), 0) as total_reserved_quantity,
        COUNT(DISTINCT o.id) as active_reserved_offers_count
      FROM customer_offer_items oi
      JOIN customer_offers o ON oi.offer_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE o.status = 'reserved'
      GROUP BY p.id
      ORDER BY total_reserved_quantity DESC
    `);

    const enriched = [];
    for (const item of (reservedItems || [])) {
      const stock = Number(item.current_stock) || 0;
      const reserved = Number(item.total_reserved_quantity) || 0;
      const free = Math.max(0, stock - reserved);
      const isCritical = stock <= reserved;

      const linkedOffers = await db.allAsync(`
        SELECT o.id, o.offer_number, c.name as customer_name, oi.quantity
        FROM customer_offer_items oi
        JOIN customer_offers o ON oi.offer_id = o.id
        JOIN customers c ON o.customer_id = c.id
        WHERE oi.product_id = ? AND o.status = 'reserved'
      `, [item.product_id]);

      enriched.push({
        ...item,
        current_stock: stock,
        free_stock: free,
        available_unreserved_stock: free,
        is_critical: isCritical,
        offers: linkedOffers || []
      });
    }

    const totalReservedOffersCount = await db.getAsync(`
      SELECT COUNT(DISTINCT id) as cnt FROM customer_offers WHERE status = 'reserved'
    `);

    res.json({
      success: true,
      items: enriched,
      products: enriched,
      summary: {
        total_reserved_items: enriched.length,
        critical_products_count: enriched.filter(i => i.is_critical).length,
        reserved_offers_count: totalReservedOffersCount?.cnt || 0
      },
      critical_count: enriched.filter(i => i.is_critical).length
    });
  } catch (err) {
    console.error('Error fetching reserved inventory summary:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تقرير المخزون المحجوز' });
  }
});

// GET /api/offers - List all customer offers with stats and filters
router.get('/', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const { search = '', status = 'all', customer_id } = req.query;

    let query = `
      SELECT o.*, 
             c.name as customer_name, c.business_name, c.phone as customer_phone,
             u.name as creator_name,
             res_u.name as reserved_by_name,
             inv.invoice_number as converted_invoice_number,
             (SELECT COUNT(*) FROM customer_offer_items WHERE offer_id = o.id) as items_count
      FROM customer_offers o
      JOIN customers c ON o.customer_id = c.id
      LEFT JOIN users u ON o.created_by_user_id = u.id
      LEFT JOIN users res_u ON o.reserved_by_user_id = res_u.id
      LEFT JOIN invoices inv ON o.converted_invoice_id = inv.id
      WHERE 1=1
    `;
    const params = [];

    if (status && status !== 'all') {
      query += ` AND o.status = ?`;
      params.push(status);
    }

    if (customer_id) {
      query += ` AND o.customer_id = ?`;
      params.push(Number(customer_id));
    }

    if (search && search.trim()) {
      const q = `%${search.trim().toLowerCase()}%`;
      query += ` AND (
        LOWER(o.offer_number) LIKE ? OR
        LOWER(o.title) LIKE ? OR
        LOWER(c.name) LIKE ? OR
        LOWER(c.business_name) LIKE ? OR
        c.phone LIKE ?
      )`;
      params.push(q, q, q, q, q);
    }

    query += ` ORDER BY o.id DESC`;

    const offers = await db.allAsync(query, params);

    // Calculate Summary Stats
    const statsQuery = `
      SELECT 
        COUNT(*) as total_offers,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_offers,
        SUM(CASE WHEN status = 'reserved' THEN 1 ELSE 0 END) as reserved_offers,
        SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted_offers,
        SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted_offers,
        SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) as expired_offers,
        COALESCE(SUM(total_amount), 0) as total_value,
        COALESCE(SUM(deposit_amount), 0) as total_deposits
      FROM customer_offers
    `;
    const stats = await db.getAsync(statsQuery);

    res.json({
      success: true,
      offers: offers || [],
      stats: {
        total_offers: stats?.total_offers || 0,
        pending_offers: stats?.pending_offers || 0,
        reserved_offers: stats?.reserved_offers || 0,
        accepted_offers: stats?.accepted_offers || 0,
        converted_offers: stats?.converted_offers || 0,
        expired_offers: stats?.expired_offers || 0,
        total_value: stats?.total_value || 0,
        total_deposits: stats?.total_deposits || 0
      }
    });
  } catch (err) {
    console.error('Error fetching customer offers:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب عروض العملاء' });
  }
});

// GET /api/offers/:id - Get single offer with items
router.get('/:id', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const offerId = req.params.id;
    const offer = await db.getAsync(`
      SELECT o.*, 
             c.name as customer_name, c.business_name, c.phone as customer_phone, c.address as customer_address,
             u.name as creator_name,
             res_u.name as reserved_by_name,
             inv.invoice_number as converted_invoice_number
      FROM customer_offers o
      JOIN customers c ON o.customer_id = c.id
      LEFT JOIN users u ON o.created_by_user_id = u.id
      LEFT JOIN users res_u ON o.reserved_by_user_id = res_u.id
      LEFT JOIN invoices inv ON o.converted_invoice_id = inv.id
      WHERE o.id = ?
    `, [offerId]);

    if (!offer) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }

    const items = await db.allAsync(`
      SELECT oi.*, 
             p.name as product_name, p.code as product_code, p.barcode as product_barcode,
             p.unit as product_unit, p.stock_quantity as current_stock, p.unit_price as regular_price
      FROM customer_offer_items oi
      JOIN products p ON oi.product_id = p.id
      WHERE oi.offer_id = ?
      ORDER BY oi.id ASC
    `, [offerId]);

    res.json({
      success: true,
      offer: {
        ...offer,
        items: items || []
      }
    });
  } catch (err) {
    console.error('Error fetching offer detail:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تفاصيل العرض' });
  }
});

// POST /api/offers - Create new customer offer (Stage 1: Initial creation, NO stock deduction)
router.post('/', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const {
      customer_id,
      title,
      expiry_date,
      terms_conditions,
      notes,
      items
    } = req.body;

    if (!customer_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد العميل المستهدف' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'يرجى إضافة صنف واحد على الأقل في العرض' });
    }

    const customer = await db.getAsync('SELECT id, name FROM customers WHERE id = ?', [customer_id]);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'العميل المحدد غير موجود' });
    }

    // Calculate totals
    let subtotal = 0;
    let totalDiscount = 0;
    let grandTotal = 0;

    const validatedItems = [];
    for (const item of items) {
      const prod = await db.getAsync('SELECT id, name, code, unit_price FROM products WHERE id = ?', [item.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${item.product_id} غير موجود` });
      }

      const rawQty = Number(item.quantity);
      if (!Number.isInteger(rawQty) || rawQty < 1) {
        return res.status(400).json({ success: false, message: `الكمية للصنف (${prod.name}) يجب أن تكون عدداً صحيحاً موجباً` });
      }
      const qty = rawQty;
      const requestedOriginal = Number(item.original_price != null ? item.original_price : prod.unit_price);
      const originalPrice = req.user?.role === 'admin' && Number.isFinite(requestedOriginal) && requestedOriginal >= 0
        ? requestedOriginal
        : Number(prod.unit_price || 0);
      const offerPrice = Number(item.offer_price != null ? item.offer_price : originalPrice);
      if (!Number.isFinite(offerPrice) || offerPrice < 0) {
        return res.status(400).json({ success: false, message: `سعر العرض للصنف (${prod.name}) غير صالح` });
      }
      const discountPercent = originalPrice > 0 ? Math.max(0, ((originalPrice - offerPrice) / originalPrice) * 100) : 0;
      const itemTotal = offerPrice * qty;

      subtotal += (originalPrice * qty);
      totalDiscount += Math.max(0, (originalPrice - offerPrice) * qty);
      grandTotal += itemTotal;

      validatedItems.push({
        product_id: prod.id,
        quantity: qty,
        original_price: originalPrice,
        offer_price: offerPrice,
        discount_percent: Math.round(discountPercent * 10) / 10,
        total_price: itemTotal,
        notes: item.notes ? String(item.notes).trim() : ''
      });
    }

    const offerNumber = await generateOfferNumber();

    const offerId = await db.runInTransaction(async (tx) => {
      const insertResult = await tx.runAsync(`
        INSERT INTO customer_offers (
          offer_number, customer_id, title, status, issue_date, expiry_date,
          subtotal, discount_amount, total_amount, deposit_amount, terms_conditions, notes, created_by_user_id
        ) VALUES (?, ?, ?, 'pending', DATE('now'), ?, ?, ?, ?, 0, ?, ?, ?)
      `, [
        offerNumber,
        customer_id,
        title ? title.trim() : `عرض أسعار - ${customer.name}`,
        expiry_date || null,
        subtotal,
        totalDiscount,
        grandTotal,
        terms_conditions || 'الأسعار سارية حتى تاريخ انتهاء العرض. الدفع عند الاستلام. التسليم خلال 48 ساعة.',
        notes ? notes.trim() : '',
        req.user.id
      ]);

      const newOfferId = insertResult.lastID;

      for (const item of validatedItems) {
        await tx.runAsync(`
          INSERT INTO customer_offer_items (
            offer_id, product_id, quantity, original_price, offer_price, discount_percent, total_price, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          newOfferId,
          item.product_id,
          item.quantity,
          item.original_price,
          item.offer_price,
          item.discount_percent,
          item.total_price,
          item.notes
        ]);
      }

      return newOfferId;
    });

    res.status(201).json({
      success: true,
      message: `تم إنشاء عرض السعر بنجاح (${offerNumber}) دون خصم أي كمية من المخزون`,
      offer_id: offerId,
      offer_number: offerNumber
    });
  } catch (err) {
    console.error('Error creating customer offer:', err);
    res.status(500).json({ success: false, message: 'فشل في حفظ عرض السعر' });
  }
});

// POST /api/offers/:id/reserve - Stage 2: Reserve the Offer and record Deposit (العربون)
router.post('/:id/reserve', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const offerId = req.params.id;
    const {
      deposit_amount,
      deposit_payment_method = 'cash',
      notes = ''
    } = req.body;

    const offer = await db.getAsync(`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone
      FROM customer_offers o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.id = ?
    `, [offerId]);

    if (!offer) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }

    if (offer.status === 'converted') {
      return res.status(400).json({ success: false, message: 'لا يمكن حجز عرض تم تحويله بالفعل لفاتورة مبيعات' });
    }

    const depositNum = Number(deposit_amount);
    if (isNaN(depositNum) || depositNum < 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال مبلغ عربون صحيح' });
    }

    if (depositNum > offer.total_amount) {
      return res.status(400).json({
        success: false,
        message: `مبلغ العربون (${depositNum} ج.م) لا يمكن أن يتجاوز إجمالي العرض (${offer.total_amount} ج.م)`
      });
    }

    // Check items stock status to provide informative warnings if stock is tight
    const items = await db.allAsync(`
      SELECT oi.*, p.name as product_name, p.stock_quantity
      FROM customer_offer_items oi
      JOIN products p ON oi.product_id = p.id
      WHERE oi.offer_id = ?
    `, [offerId]);

    const warnings = [];
    for (const item of items) {
      if (item.stock_quantity < item.quantity) {
        warnings.push(`تنبيه: الصنف "${item.product_name}" رصيده المتاح حالياً بالمخزن (${item.stock_quantity}) أقل من الكمية المحجوزة (${item.quantity})`);
      }
    }

    await db.runAsync(`
      UPDATE customer_offers
      SET status = 'reserved',
          deposit_amount = ?,
          deposit_payment_method = ?,
          deposit_date = CURRENT_TIMESTAMP,
          reserved_at = CURRENT_TIMESTAMP,
          reserved_by_user_id = ?,
          notes = CASE 
            WHEN ? != '' THEN COALESCE(notes || ' | ', '') || ? 
            ELSE notes 
          END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      depositNum,
      deposit_payment_method,
      req.user.id,
      notes ? `حجز بعربون ${depositNum} ج.م: ${notes}` : '',
      notes ? `حجز بعربون ${depositNum} ج.م: ${notes}` : '',
      offerId
    ]);

    // Emit live WebSocket notification for Admins & Offer staff
    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:customer-offers').emit('offer-reserved', {
        offer_id: offer.id,
        offer_number: offer.offer_number,
        customer_name: offer.customer_name,
        deposit_amount: depositNum,
        total_amount: offer.total_amount,
        items_count: items.length
      });
    }

    const updatedOffer = await db.getAsync('SELECT * FROM customer_offers WHERE id = ?', [offerId]);

    res.json({
      success: true,
      message: `تم حجز عرض السعر (${offer.offer_number}) بنجاح وتسجيل عربون بقيمة ${depositNum} ج.م. البضاعة تظل بالمخزن وكميتها مسجلة كمحجوزة في النظام.`,
      deposit_amount: depositNum,
      offer: updatedOffer,
      warnings: warnings.length > 0 ? warnings : undefined
    });
  } catch (err) {
    console.error('Error reserving offer:', err);
    res.status(500).json({ success: false, message: 'فشل في حجز عرض السعر' });
  }
});

// POST /api/offers/:id/convert-to-invoice - Stage 3: Complete payment & issue final invoice with stock deduction!
router.post('/:id/convert-to-invoice', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const offerId = req.params.id;
    const {
      payment_method = 'cash',
      payment_status = 'paid', // 'paid' | 'partial' | 'credit'
      paid_amount, // additional amount paid during conversion
      due_date
    } = req.body;

    const offer = await db.getAsync('SELECT * FROM customer_offers WHERE id = ?', [offerId]);
    if (!offer) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }

    if (!['draft', 'pending', 'reserved', 'accepted'].includes(offer.status)) {
      return res.status(400).json({
        success: false,
        message: 'تم تحويل هذا العرض مسبقاً أو حالته لا تسمح بالتحويل',
        converted_invoice_id: offer.converted_invoice_id
      });
    }

    const items = await db.allAsync(
      'SELECT * FROM customer_offer_items WHERE offer_id = ?',
      [offerId]
    );

    if (!items || items.length === 0) {
      return res.status(400).json({ success: false, message: 'لا توجد أصناف في هذا العرض لتحويلها' });
    }

    // Check inventory stock
    const stockWarnings = [];
    for (const item of items) {
      const prod = await db.getAsync('SELECT name, stock_quantity, item_type FROM products WHERE id = ?', [item.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `الصنف رقم ${item.product_id} غير موجود` });
      }
      if (prod.item_type !== 'service' && prod.stock_quantity < item.quantity) {
        stockWarnings.push(`الصنف "${prod.name}" رصيده المتاح (${prod.stock_quantity}) أقل من الكمية المطلوبة بالعرض (${item.quantity})`);
      }
    }

    if (stockWarnings.length > 0) {
      return res.status(400).json({
        success: false,
        message: stockWarnings[0],
        warnings: stockWarnings
      });
    }

    // Generate Invoice Number INV-OFF-YYYYMMDD-XXXX
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `INV-OFF-${dateStr}-${randSuffix}`;

    const totalAmount = Math.max(0, Number(offer.total_amount) || 0);
    const depositAmount = Math.max(0, Math.min(totalAmount, Number(offer.deposit_amount) || 0));
    const remainingBalance = Math.max(0, totalAmount - depositAmount);

    let additionalPaid = 0;
    if (payment_status === 'paid') {
      additionalPaid = remainingBalance;
    } else if (payment_status === 'partial') {
      const requestedPaid = Number(paid_amount);
      if (!Number.isFinite(requestedPaid) || requestedPaid < 0) {
        return res.status(400).json({ success: false, message: 'المبلغ المدفوع غير صالح' });
      }
      additionalPaid = Math.max(0, Math.min(remainingBalance, requestedPaid));
    } else {
      additionalPaid = 0;
    }

    const effectiveTotalPaid = depositAmount + additionalPaid;
    const effectiveRemaining = Math.max(0, totalAmount - effectiveTotalPaid);

    let finalPaymentStatus = 'paid';
    if (effectiveRemaining <= 0) {
      finalPaymentStatus = 'paid';
    } else if (effectiveTotalPaid > 0) {
      finalPaymentStatus = 'partial';
    } else {
      finalPaymentStatus = 'credit';
    }

    const invoiceId = await db.runInTransaction(async (tx) => {
      // Claim offer atomically so concurrent requests cannot convert twice
      const claimOffer = await tx.runAsync(`
        UPDATE customer_offers
        SET status = 'converted',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status IN ('draft', 'pending', 'reserved', 'accepted')
      `, [offerId]);

      if (!claimOffer || claimOffer.changes !== 1) {
        const err = new Error('تم تحويل هذا العرض مسبقاً إلى فاتورة بالفعل');
        err.status = 409;
        throw err;
      }

      const invResult = await tx.runAsync(`
        INSERT INTO invoices (
          invoice_number, trip_id, rep_id, customer_id, total_amount, payment_status,
          paid_amount, remaining_amount, payment_method, due_date, subtotal, discount_amount,
          notes, created_at
        ) VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `, [
        invoiceNumber,
        req.user.id,
        offer.customer_id,
        totalAmount,
        finalPaymentStatus,
        effectiveTotalPaid,
        effectiveRemaining,
        payment_method,
        due_date || null,
        offer.subtotal,
        offer.discount_amount,
        `فاتورة نهائية لعرض السعر رقم ${offer.offer_number} (إجمالي: ${totalAmount} ج.م | سداد عربون حجز مسبق: ${depositAmount} ج.م | سداد بالفوترة: ${additionalPaid} ج.م)`
      ]);

      const newInvoiceId = invResult.lastID;

      for (const item of items) {
        await tx.runAsync(`
          INSERT INTO invoice_items (
            invoice_id, product_id, quantity, unit_price, total_price
          ) VALUES (?, ?, ?, ?, ?)
        `, [
          newInvoiceId,
          item.product_id,
          item.quantity,
          item.offer_price,
          item.total_price
        ]);

        // Atomic stock deduction guarding against negative inventory
        const stockUpd = await tx.runAsync(`
          UPDATE products 
          SET stock_quantity = stock_quantity - ? 
          WHERE id = ? AND (item_type = 'service' OR stock_quantity >= ?)
        `, [item.quantity, item.product_id, item.quantity]);
        if (!stockUpd || stockUpd.changes !== 1) {
          const err = new Error(`الكمية المتوفرة بالمخزن غير كافية للصنف رقم ${item.product_id}`);
          err.status = 400;
          throw err;
        }
      }

      if (effectiveRemaining > 0) {
        await tx.runAsync(
          'UPDATE customers SET balance = balance + ? WHERE id = ?',
          [effectiveRemaining, offer.customer_id]
        );
      }

      await tx.runAsync(`
        UPDATE customer_offers
        SET converted_invoice_id = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [newInvoiceId, offerId]);

      return newInvoiceId;
    });

    // Check if customer hit their target invoices milestone
    const io = req.app.get('io');
    await checkAndTriggerCustomerMilestone(offer.customer_id, io);

    res.json({
      success: true,
      message: `تم تحويل عرض السعر إلى فاتورة بيع نهائية بنجاح برقم (${invoiceNumber})، وتم خصم المنتجات من المخزن وتحرير الحجز.`,
      invoice_id: invoiceId,
      invoice_number: invoiceNumber,
      total_amount: totalAmount,
      deposit_amount: depositAmount,
      additional_paid: additionalPaid,
      remaining_balance: effectiveRemaining,
      warnings: stockWarnings.length > 0 ? stockWarnings : undefined
    });
  } catch (err) {
    console.error('Error converting offer to invoice:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'فشل في تحويل العرض إلى فاتورة' });
  }
});

// PUT /api/offers/:id - Update existing customer offer
router.put('/:id', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const offerId = req.params.id;
    const existing = await db.getAsync('SELECT * FROM customer_offers WHERE id = ?', [offerId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }

    if (existing.status === 'converted') {
      return res.status(400).json({ success: false, message: 'لا يمكن تعديل عرض تم تحويله بالفعل إلى فاتورة بيع' });
    }

    const {
      customer_id,
      title,
      status,
      expiry_date,
      terms_conditions,
      notes,
      items
    } = req.body;

    let subtotal = 0;
    let totalDiscount = 0;
    let grandTotal = 0;

    const allowedUpdateStatuses = ['draft', 'pending', 'reserved', 'accepted', 'rejected', 'expired'];
    if (status !== undefined && status !== null && !allowedUpdateStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة العرض غير صالحة' });
    }

    const validatedItems = [];
    if (items && Array.isArray(items) && items.length > 0) {
      for (const item of items) {
        const prod = await db.getAsync('SELECT id, name, unit_price FROM products WHERE id = ?', [item.product_id]);
        if (!prod) {
          return res.status(400).json({ success: false, message: `المنتج رقم ${item.product_id} غير موجود` });
        }

        const rawQty = Number(item.quantity);
        if (!Number.isInteger(rawQty) || rawQty < 1) {
          return res.status(400).json({ success: false, message: `الكمية للصنف (${prod.name}) يجب أن تكون عدداً صحيحاً موجباً` });
        }
        const qty = rawQty;
        const requestedOriginal = Number(item.original_price != null ? item.original_price : prod.unit_price);
        const originalPrice = req.user?.role === 'admin' && Number.isFinite(requestedOriginal) && requestedOriginal >= 0
          ? requestedOriginal
          : Number(prod.unit_price || 0);
        const offerPrice = Number(item.offer_price != null ? item.offer_price : originalPrice);
        if (!Number.isFinite(offerPrice) || offerPrice < 0) {
          return res.status(400).json({ success: false, message: `سعر العرض للصنف (${prod.name}) غير صالح` });
        }
        const discountPercent = originalPrice > 0 ? Math.max(0, ((originalPrice - offerPrice) / originalPrice) * 100) : 0;
        const itemTotal = offerPrice * qty;

        subtotal += (originalPrice * qty);
        totalDiscount += Math.max(0, (originalPrice - offerPrice) * qty);
        grandTotal += itemTotal;

        validatedItems.push({
          product_id: prod.id,
          quantity: qty,
          original_price: originalPrice,
          offer_price: offerPrice,
          discount_percent: Math.round(discountPercent * 10) / 10,
          total_price: itemTotal,
          notes: item.notes ? String(item.notes).trim() : ''
        });
      }
    }

    await db.runInTransaction(async (tx) => {
      const upd = await tx.runAsync(`
        UPDATE customer_offers
        SET customer_id = ?,
            title = ?,
            status = COALESCE(?, status),
            expiry_date = ?,
            subtotal = ?,
            discount_amount = ?,
            total_amount = ?,
            terms_conditions = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status != 'converted'
      `, [
        customer_id || existing.customer_id,
        title !== undefined ? title : existing.title,
        status || existing.status,
        expiry_date !== undefined ? expiry_date : existing.expiry_date,
        validatedItems.length > 0 ? subtotal : existing.subtotal,
        validatedItems.length > 0 ? totalDiscount : existing.discount_amount,
        validatedItems.length > 0 ? grandTotal : existing.total_amount,
        terms_conditions !== undefined ? terms_conditions : existing.terms_conditions,
        notes !== undefined ? notes : existing.notes,
        offerId
      ]);
      if (!upd || upd.changes !== 1) {
        const err = new Error('لا يمكن تعديل عرض تم تحويله بالفعل إلى فاتورة بيع');
        err.status = 400;
        throw err;
      }

      if (validatedItems.length > 0) {
        await tx.runAsync('DELETE FROM customer_offer_items WHERE offer_id = ?', [offerId]);
        for (const item of validatedItems) {
          await tx.runAsync(`
            INSERT INTO customer_offer_items (
              offer_id, product_id, quantity, original_price, offer_price, discount_percent, total_price, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            offerId,
            item.product_id,
            item.quantity,
            item.original_price,
            item.offer_price,
            item.discount_percent,
            item.total_price,
            item.notes
          ]);
        }
      }
    });

    res.json({ success: true, message: 'تم تحديث عرض السعر بنجاح' });
  } catch (err) {
    console.error('Error updating customer offer:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'فشل في تحديث عرض السعر' });
  }
});

// PATCH /api/offers/:id/status - Quick status update
router.patch('/:id/status', verifyToken, requireOffersAccess, async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ['draft', 'pending', 'reserved', 'accepted', 'rejected', 'expired'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة العرض غير صالحة' });
    }

    const existing = await db.getAsync('SELECT status FROM customer_offers WHERE id = ?', [req.params.id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }
    if (existing.status === 'converted') {
      return res.status(400).json({ success: false, message: 'لا يمكن تغيير حالة عرض تم تحويله إلى فاتورة بالفعل' });
    }

    await db.runAsync(
      'UPDATE customer_offers SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, req.params.id]
    );

    res.json({ success: true, message: 'تم تحديث حالة العرض بنجاح' });
  } catch (err) {
    console.error('Error changing offer status:', err);
    res.status(500).json({ success: false, message: 'فشل في تغيير حالة العرض' });
  }
});

// DELETE /api/offers/:id - Delete offer
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const offerId = req.params.id;
    const existing = await db.getAsync('SELECT * FROM customer_offers WHERE id = ?', [offerId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'عرض السعر غير موجود' });
    }

    if (existing.status === 'converted') {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف عرض تم تحويله لفاتورة مبيعات' });
    }

    await db.runAsync('DELETE FROM customer_offer_items WHERE offer_id = ?', [offerId]);
    await db.runAsync('DELETE FROM customer_offers WHERE id = ?', [offerId]);

    res.json({ success: true, message: 'تم حذف عرض السعر بنجاح' });
  } catch (err) {
    console.error('Error deleting customer offer:', err);
    res.status(500).json({ success: false, message: 'فشل في حذف عرض السعر' });
  }
});

module.exports = router;
