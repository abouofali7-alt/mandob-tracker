const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken } = require('../middleware/auth');

// POST /api/invoices (Rep creates an invoice)
router.post('/', verifyToken, async (req, res) => {
  const { customer_id, items, payment_status, notes, lat, lng } = req.body;
  // items: [{ product_id, quantity }]

  if (!customer_id || !items || !items.length) {
    return res.status(400).json({ success: false, message: 'يرجى اختيار العميل والمنتجات المباعة' });
  }

  try {
    // 1. Get active trip for this rep
    const trip = await db.getAsync(
      `SELECT id FROM trips WHERE rep_id = ? AND status = 'in_progress'`,
      [req.user.id]
    );

    if (!trip) {
      return res.status(400).json({ 
        success: false, 
        message: 'لا يمكنك إصدار فاتورة بدون وجود رحلة وعهدة نشطة جارية' 
      });
    }

    // 2. Validate custody & fetch official fixed prices (PRICES ARE READ-ONLY & BACKEND CONTROLLED!)
    let totalAmount = 0;
    const validatedItems = [];

    for (const item of items) {
      const pId = Number(item.product_id);
      const qty = Number(item.quantity);

      if (qty <= 0) continue;

      // Check official product price from database (PREVENTS ANY PRICE TAMPERING!)
      const product = await db.getAsync('SELECT id, name, unit_price FROM products WHERE id = ?', [pId]);
      if (!product) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${pId} غير صالح` });
      }

      // Check custody remaining for this rep in this trip
      const custodyItem = await db.getAsync(
        'SELECT quantity_given, quantity_sold FROM trip_items WHERE trip_id = ? AND product_id = ?',
        [trip.id, pId]
      );

      if (!custodyItem) {
        return res.status(400).json({ success: false, message: `المنتج (${product.name}) غير موجود في عهدتك المسلمة` });
      }

      const remainingInCustody = custodyItem.quantity_given - custodyItem.quantity_sold;
      if (qty > remainingInCustody) {
        return res.status(400).json({
          success: false,
          message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتبقي معك في العهدة هو ${remainingInCustody} فقط`
        });
      }

      const itemTotal = qty * product.unit_price;
      totalAmount += itemTotal;

      validatedItems.push({
        product_id: pId,
        product_name: product.name,
        quantity: qty,
        unit_price: product.unit_price,
        total_price: itemTotal
      });
    }

    if (validatedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد كميات صالحة للمنتجات' });
    }

    // 3. Generate unique invoice number: INV-TIMESTAMP-RANDOM
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `INV-${dateStr}-${rand}`;

    // 4. Create Invoice
    const invoiceResult = await db.runAsync(
      `INSERT INTO invoices 
       (invoice_number, trip_id, rep_id, customer_id, total_amount, payment_status, lat_at_sale, lng_at_sale, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceNumber,
        trip.id,
        req.user.id,
        customer_id,
        totalAmount,
        payment_status || 'paid',
        lat ? Number(lat) : null,
        lng ? Number(lng) : null,
        notes || ''
      ]
    );

    const invoiceId = invoiceResult.lastID;

    // 5. Create Invoice Items & update custody (quantity_sold)
    for (const vItem of validatedItems) {
      await db.runAsync(
        `INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price, total_price)
         VALUES (?, ?, ?, ?, ?)`,
        [invoiceId, vItem.product_id, vItem.quantity, vItem.unit_price, vItem.total_price]
      );

      // Deduct from rep's active custody
      await db.runAsync(
        `UPDATE trip_items 
         SET quantity_sold = quantity_sold + ? 
         WHERE trip_id = ? AND product_id = ?`,
        [vItem.quantity, trip.id, vItem.product_id]
      );
    }

    // 6. Update trip total sales
    await db.runAsync(
      `UPDATE trips SET total_sales_amount = total_sales_amount + ? WHERE id = ?`,
      [totalAmount, trip.id]
    );

    // 7. Update assigned trip customer status to 'delivered'
    await db.runAsync(
      `UPDATE trip_customers 
       SET status = 'delivered', invoice_id = ?
       WHERE trip_id = ? AND customer_id = ?`,
      [invoiceId, trip.id, customer_id]
    );

    // 8. Fetch full invoice details for response & real-time socket emit to admin
    const customer = await db.getAsync('SELECT name, business_name, phone, address FROM customers WHERE id = ?', [customer_id]);
    const rep = await db.getAsync('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);

    const completeInvoice = {
      id: invoiceId,
      invoice_number: invoiceNumber,
      trip_id: trip.id,
      rep_id: req.user.id,
      rep_name: rep.name,
      customer_id,
      customer_name: customer.name,
      business_name: customer.business_name,
      customer_address: customer.address,
      total_amount: totalAmount,
      payment_status: payment_status || 'paid',
      lat_at_sale: lat,
      lng_at_sale: lng,
      created_at: new Date().toISOString(),
      items: validatedItems
    };

    // Emit live notification to Admin dashboard via WebSocket
    const io = req.app.get('io');
    if (io) {
      io.emit('new-invoice', completeInvoice);
    }

    res.status(201).json({
      success: true,
      message: 'تم إتمام الفاتورة وتحديث العهدة وإرسال البيانات للإدارة بنجاح',
      invoice: completeInvoice
    });

  } catch (err) {
    console.error('Invoice creation error:', err);
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الفاتورة' });
  }
});

// GET /api/invoices (List invoices with filter)
router.get('/', verifyToken, async (req, res) => {
  const { trip_id, rep_id, customer_id, limit } = req.query;

  try {
    let sql = `
      SELECT inv.*, c.name as customer_name, c.business_name, c.address as customer_address,
             u.name as rep_name, u.phone as rep_phone
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      JOIN users u ON u.id = inv.rep_id
      WHERE 1=1
    `;
    const params = [];

    // If rep, restrict to own invoices unless admin
    if (req.user.role === 'rep') {
      sql += ' AND inv.rep_id = ?';
      params.push(req.user.id);
    } else if (rep_id) {
      sql += ' AND inv.rep_id = ?';
      params.push(rep_id);
    }

    if (trip_id) {
      sql += ' AND inv.trip_id = ?';
      params.push(trip_id);
    }

    if (customer_id) {
      sql += ' AND inv.customer_id = ?';
      params.push(customer_id);
    }

    sql += ' ORDER BY inv.created_at DESC LIMIT ?';
    params.push(Number(limit) || 100);

    const invoices = await db.allAsync(sql, params);

    for (const inv of invoices) {
      inv.items = await db.allAsync(`
        SELECT ii.*, p.name as product_name, p.code as product_code, p.unit
        FROM invoice_items ii
        JOIN products p ON p.id = ii.product_id
        WHERE ii.invoice_id = ?
      `, [inv.id]);
    }

    res.json({ success: true, invoices });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب الفواتير' });
  }
});

module.exports = router;
