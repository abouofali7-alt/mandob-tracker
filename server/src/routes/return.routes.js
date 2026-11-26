const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken } = require('../middleware/auth');

// POST /api/returns (Create a new return)
router.post('/', verifyToken, async (req, res) => {
  const { customer_id, invoice_id, refund_method = 'cash', notes = '', items } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد الأصناف المرتجعة' });
  }

  try {
    let targetCustomerId = customer_id ? Number(customer_id) : null;
    let customerRecord = null;
    if (targetCustomerId) {
      customerRecord = await db.getAsync('SELECT * FROM customers WHERE id = ?', [targetCustomerId]);
    }

    if (!customerRecord) {
      // Find or create walk-in customer
      let walkIn = await db.getAsync("SELECT * FROM customers WHERE name = 'عميل نقدي عام'");
      if (!walkIn) {
        const ins = await db.runAsync(
          "INSERT INTO customers (name, business_name, phone, address, balance) VALUES ('عميل نقدي عام', 'مبيعات نقدية مباشرة', '01000000000', 'المعرض / المحل', 0)"
        );
        walkIn = await db.getAsync('SELECT * FROM customers WHERE id = ?', [ins.lastID]);
      }
      customerRecord = walkIn;
      targetCustomerId = walkIn.id;
    }

    // Validate items and compute refund amount
    let totalRefundAmount = 0;
    const validatedItems = [];

    for (const item of items) {
      const pId = Number(item.product_id);
      const qty = Number(item.quantity);
      const price = Number(item.unit_price) || 0;

      if (qty <= 0) continue;

      const product = await db.getAsync('SELECT id, name, unit_price, stock_quantity, item_type, has_serial FROM products WHERE id = ?', [pId]);
      if (!product) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${pId} غير موجود` });
      }

      const itemRefund = qty * price;
      totalRefundAmount += itemRefund;

      const rawSerials = Array.isArray(item.serial_numbers) 
        ? item.serial_numbers 
        : (item.serials_text ? item.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : []);
      const cleanSerials = rawSerials.map(s => String(s).trim()).filter(Boolean);

      // Verify serial rules
      if (Boolean(product.has_serial) && cleanSerials.length !== qty) {
        return res.status(400).json({
          success: false,
          message: `الصنف (${product.name}) مفعل به نظام السيريال، ويجب إدخال ${qty} سيريال للمرتجع (المدخل: ${cleanSerials.length})`
        });
      }

      if (cleanSerials.length > 0) {
        const serialSet = new Set();
        for (const sn of cleanSerials) {
          if (serialSet.has(sn)) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) مكرر في طلب المرتجع للصنف (${product.name})`
            });
          }
          serialSet.add(sn);

          const serialRecord = await db.getAsync(
            'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
            [pId, sn]
          );

          if (!serialRecord) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) لا يخص هذا الصنف (${product.name}) أو لم يدخل النظام مسبقاً، يحظر إرجاعه!`
            });
          }

          if (serialRecord.status !== 'sold') {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) للصنف (${product.name}) لم يتم بيعه أو تم إرجاعه بالفعل (حالته الحالية: ${serialRecord.status === 'in_stock' ? 'موجود بالمخزن' : serialRecord.status})، يحظر إرجاعه!`
            });
          }
        }
      }

      validatedItems.push({
        product_id: pId,
        product_name: product.name,
        quantity: qty,
        unit_price: price,
        total_refund: itemRefund,
        item_type: product.item_type,
        serial_numbers: cleanSerials
      });
    }

    if (validatedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد أصناف صالحة للمرتجع' });
    }

    // Generate Return Number: RET-YYYYMMDD-RANDOM
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const returnNumber = `RET-${dateStr}-${rand}`;

    // 1. Insert Return Record
    const returnRes = await db.runAsync(
      `INSERT INTO returns 
       (return_number, customer_id, invoice_id, total_refund_amount, refund_method, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        returnNumber,
        targetCustomerId,
        invoice_id ? Number(invoice_id) : null,
        totalRefundAmount,
        refund_method,
        notes || ''
      ]
    );

    const returnId = returnRes.lastID;

    // 2. Insert items, update stock & serials
    for (const vItem of validatedItems) {
      const serialsJson = JSON.stringify(vItem.serial_numbers || []);
      await db.runAsync(
        `INSERT INTO return_items 
         (return_id, product_id, quantity, unit_price, total_refund, serial_numbers)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [returnId, vItem.product_id, vItem.quantity, vItem.unit_price, vItem.total_refund, serialsJson]
      );

      // Increase stock in warehouse
      if (vItem.item_type !== 'service') {
        await db.runAsync(
          'UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?',
          [vItem.quantity, vItem.product_id]
        );
      }

      // Restore serials back to 'in_stock' in main warehouse
      if (vItem.serial_numbers && vItem.serial_numbers.length > 0) {
        for (const sn of vItem.serial_numbers) {
          const serialTrimmed = sn.trim();
          if (!serialTrimmed) continue;

          await db.runAsync(
            `UPDATE product_serials 
             SET status = 'in_stock', warehouse = 'main', sold_invoice_id = NULL, notes = ?
             WHERE product_id = ? AND serial_number = ?`,
            [`مرتجع بفاتورة ${returnNumber}`, vItem.product_id, serialTrimmed]
          );
        }
      }
    }

    // 3. Handle refund balance adjustment
    if (refund_method === 'credit_deduction' && targetCustomerId) {
      await db.runAsync(
        'UPDATE customers SET balance = balance - ? WHERE id = ?',
        [totalRefundAmount, targetCustomerId]
      );
    }

    // 4. Fetch full return details
    const completeReturn = {
      id: returnId,
      return_number: returnNumber,
      customer_id: targetCustomerId,
      customer_name: customerRecord.name,
      business_name: customerRecord.business_name,
      total_refund_amount: totalRefundAmount,
      refund_method,
      notes,
      created_at: new Date().toISOString(),
      items: validatedItems
    };

    const io = req.app.get('io');
    if (io) {
      io.emit('new-return', completeReturn);
    }

    res.status(201).json({
      success: true,
      message: 'تم تسجيل فاتورة المرتجع وتحديث المخزون بنجاح',
      returnInvoice: completeReturn
    });

  } catch (err) {
    console.error('Error creating return:', err);
    res.status(500).json({ success: false, message: 'خطأ أثناء إنشاء فاتورة المرتجع: ' + err.message });
  }
});

// GET /api/returns (List all returns)
router.get('/', verifyToken, async (req, res) => {
  try {
    const returns = await db.allAsync(`
      SELECT r.*, 
             c.name as customer_name, 
             c.business_name, 
             c.phone as customer_phone,
             (SELECT COUNT(*) FROM return_items WHERE return_id = r.id) as items_count,
             (SELECT SUM(quantity) FROM return_items WHERE return_id = r.id) as total_units
      FROM returns r
      LEFT JOIN customers c ON r.customer_id = c.id
      ORDER BY r.id DESC
    `);

    res.json({ success: true, returns });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب فواتير المرتجعات' });
  }
});

// GET /api/returns/:id (Get full return details)
router.get('/:id', verifyToken, async (req, res) => {
  const returnId = req.params.id;
  try {
    const returnRecord = await db.getAsync(`
      SELECT r.*, c.name as customer_name, c.business_name, c.phone as customer_phone, c.address as customer_address
      FROM returns r
      LEFT JOIN customers c ON r.customer_id = c.id
      WHERE r.id = ?
    `, [returnId]);

    if (!returnRecord) {
      return res.status(404).json({ success: false, message: 'فاتورة المرتجع غير موجودة' });
    }

    const items = await db.allAsync(`
      SELECT ri.*, p.name as product_name, p.code as product_code, p.unit
      FROM return_items ri
      JOIN products p ON ri.product_id = p.id
      WHERE ri.return_id = ?
    `, [returnId]);

    const formattedItems = items.map(it => {
      let serials = [];
      try {
        serials = JSON.parse(it.serial_numbers || '[]');
      } catch (e) {
        serials = it.serial_numbers ? it.serial_numbers.split(',').map(s => s.trim()) : [];
      }
      return {
        ...it,
        serial_numbers: serials
      };
    });

    res.json({
      success: true,
      returnInvoice: {
        ...returnRecord,
        items: formattedItems
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تفاصيل المرتجع' });
  }
});

// GET /api/returns/lookup-serial/:serial (Lookup sold invoice by serial)
router.get('/lookup-serial/:serial', verifyToken, async (req, res) => {
  const serial = req.params.serial ? req.params.serial.trim() : '';
  if (!serial) {
    return res.status(400).json({ success: false, message: 'يرجى إدخال رقم السيريال' });
  }

  try {
    // 1. Look up serial record
    const serialRecord = await db.getAsync(`
      SELECT ps.*, 
             p.name as product_name, 
             p.code as product_code, 
             p.unit, 
             p.unit_price as default_unit_price
      FROM product_serials ps
      JOIN products p ON ps.product_id = p.id
      WHERE ps.serial_number = ?
    `, [serial]);

    if (!serialRecord) {
      // Fallback: check if serial exists in invoice_items
      const itemWithSerial = await db.getAsync(`
        SELECT ii.*, inv.id as inv_id, inv.invoice_number, inv.created_at as inv_date, inv.customer_id,
               c.name as customer_name, c.business_name, c.phone as customer_phone,
               p.name as product_name, p.code as product_code, p.unit
        FROM invoice_items ii
        JOIN invoices inv ON ii.invoice_id = inv.id
        LEFT JOIN customers c ON inv.customer_id = c.id
        JOIN products p ON ii.product_id = p.id
        WHERE ii.serial_numbers LIKE ?
        ORDER BY ii.id DESC LIMIT 1
      `, [`%${serial}%`]);

      if (itemWithSerial) {
        return res.json({
          success: true,
          serial: serial,
          product_id: itemWithSerial.product_id,
          product_name: itemWithSerial.product_name,
          product_code: itemWithSerial.product_code,
          unit: itemWithSerial.unit,
          unit_price: itemWithSerial.unit_price,
          invoice_id: itemWithSerial.inv_id,
          invoice_number: itemWithSerial.invoice_number,
          invoice_date: itemWithSerial.inv_date,
          customer_id: itemWithSerial.customer_id,
          customer_name: itemWithSerial.customer_name || 'عميل نقدي عام',
          customer_business: itemWithSerial.business_name || '',
          customer_phone: itemWithSerial.customer_phone || ''
        });
      }

      return res.status(404).json({
        success: false,
        message: `السيريال (${serial}) غير مسجل في النظام!`
      });
    }

    if (serialRecord.status === 'in_stock') {
      return res.status(400).json({
        success: false,
        message: `السيريال (${serial}) للصنف (${serialRecord.product_name}) موجود حالياً بالمخزن ولم يتم بيعه بعد!`
      });
    }

    if (serialRecord.status === 'returned_to_supplier') {
      return res.status(400).json({
        success: false,
        message: `السيريال (${serial}) تم إرجاعه للمورد مسبقاً، ولا يمكن عمل مرتجع بيع له!`
      });
    }

    // 2. Fetch invoice info
    let invoiceInfo = null;
    let soldPrice = serialRecord.default_unit_price;

    if (serialRecord.sold_invoice_id) {
      invoiceInfo = await db.getAsync(`
        SELECT inv.*, c.name as customer_name, c.business_name, c.phone as customer_phone
        FROM invoices inv
        LEFT JOIN customers c ON inv.customer_id = c.id
        WHERE inv.id = ?
      `, [serialRecord.sold_invoice_id]);

      const itemRow = await db.getAsync(`
        SELECT unit_price FROM invoice_items 
        WHERE invoice_id = ? AND product_id = ?
        LIMIT 1
      `, [serialRecord.sold_invoice_id, serialRecord.product_id]);

      if (itemRow) {
        soldPrice = itemRow.unit_price;
      }
    } else {
      // Try to find invoice from invoice_items by serial text
      const itemRow = await db.getAsync(`
        SELECT ii.*, inv.id as inv_id, inv.invoice_number, inv.created_at as inv_date, inv.customer_id,
               c.name as customer_name, c.business_name, c.phone as customer_phone
        FROM invoice_items ii
        JOIN invoices inv ON ii.invoice_id = inv.id
        LEFT JOIN customers c ON inv.customer_id = c.id
        WHERE ii.product_id = ? AND ii.serial_numbers LIKE ?
        ORDER BY ii.id DESC LIMIT 1
      `, [serialRecord.product_id, `%${serial}%`]);

      if (itemRow) {
        invoiceInfo = {
          id: itemRow.inv_id,
          invoice_number: itemRow.invoice_number,
          created_at: itemRow.inv_date,
          customer_id: itemRow.customer_id,
          customer_name: itemRow.customer_name,
          business_name: itemRow.business_name,
          customer_phone: itemRow.customer_phone
        };
        soldPrice = itemRow.unit_price;
      }
    }

    const serialObj = {
      serial_number: serial,
      product_id: serialRecord.product_id,
      product_name: serialRecord.product_name,
      product_code: serialRecord.product_code,
      unit: serialRecord.unit,
      sold_price: soldPrice,
      unit_price: soldPrice,
      invoice_id: invoiceInfo?.id || null,
      invoice_number: invoiceInfo?.invoice_number || 'فاتورة مباشرة سابقة',
      invoice_date: invoiceInfo?.created_at || serialRecord.created_at,
      customer_id: invoiceInfo?.customer_id || null,
      customer_name: invoiceInfo?.customer_name || 'عميل نقدي عام',
      customer_business: invoiceInfo?.business_name || '',
      business_name: invoiceInfo?.business_name || '',
      customer_phone: invoiceInfo?.customer_phone || ''
    };

    res.json({
      success: true,
      found: true,
      serial: serialObj,
      ...serialObj
    });

  } catch (err) {
    console.error('Error looking up return serial:', err);
    res.status(500).json({ success: false, message: 'خطأ في الاستعلام عن السيريال' });
  }
});

module.exports = router;
