const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/purchase-returns/lookup-serial/:serial (Lookup supplier & cost by serial)
router.get('/lookup-serial/:serial', verifyToken, async (req, res) => {
  const serial = req.params.serial ? req.params.serial.trim() : '';
  if (!serial) {
    return res.status(400).json({ success: false, message: 'يرجى إدخال رقم السيريال' });
  }

  try {
    const serialRecord = await db.getAsync(`
      SELECT ps.*, 
             p.name as product_name, 
             p.code as product_code, 
             p.unit, 
             p.purchase_price as current_purchase_price,
             pur.id as pur_id, 
             pur.purchase_number, 
             pur.created_at as purchase_date, 
             pur.supplier_id,
             s.name as supplier_name, 
             s.company_name as supplier_company, 
             s.phone as supplier_phone,
             s.balance as supplier_balance
      FROM product_serials ps
      JOIN products p ON ps.product_id = p.id
      LEFT JOIN purchases pur ON ps.purchase_id = pur.id
      LEFT JOIN suppliers s ON pur.supplier_id = s.id
      WHERE ps.serial_number = ?
    `, [serial]);

    if (!serialRecord) {
      return res.status(404).json({
        success: false,
        message: `السيريال (${serial}) غير مسجل في النظام!`
      });
    }

    if (serialRecord.status === 'sold') {
      return res.status(400).json({
        success: false,
        message: `السيريال (${serial}) مباع حالياً لعميل! يجب إجراء مرتجع بيع أولاً قبل إرجاعه للمورد.`
      });
    }

    if (serialRecord.status === 'returned_to_supplier') {
      return res.status(400).json({
        success: false,
        message: `السيريال (${serial}) تم إرجاعه للمورد مسبقاً!`
      });
    }

    // Determine original purchase cost
    let unitCost = serialRecord.current_purchase_price || 0;
    if (serialRecord.pur_id) {
      const purItem = await db.getAsync(`
        SELECT unit_cost FROM purchase_items 
        WHERE purchase_id = ? AND product_id = ?
        LIMIT 1
      `, [serialRecord.pur_id, serialRecord.product_id]);

      if (purItem && purItem.unit_cost > 0) {
        unitCost = purItem.unit_cost;
      }
    }

    const serialObj = {
      serial_number: serial,
      product_id: serialRecord.product_id,
      product_name: serialRecord.product_name,
      product_code: serialRecord.product_code,
      unit: serialRecord.unit,
      unit_cost: unitCost,
      warehouse: serialRecord.warehouse || 'main',
      purchase_id: serialRecord.pur_id || null,
      purchase_number: serialRecord.purchase_number || 'فاتورة توريد عامة',
      purchase_date: serialRecord.purchase_date || serialRecord.created_at,
      supplier_id: serialRecord.supplier_id || null,
      supplier_name: serialRecord.supplier_name || 'مورد غير مسجل',
      supplier_company: serialRecord.supplier_company || '',
      supplier_phone: serialRecord.supplier_phone || '',
      supplier_balance: serialRecord.supplier_balance || 0
    };

    res.json({
      success: true,
      found: true,
      serial: serialObj,
      ...serialObj
    });

  } catch (err) {
    console.error('Error looking up purchase return serial:', err);
    res.status(500).json({ success: false, message: 'خطأ في الاستعلام عن السيريال: ' + err.message });
  }
});

// GET /api/purchase-returns (List all purchase returns)
router.get('/', verifyToken, async (req, res) => {
  try {
    const { supplier_id, from_date, to_date } = req.query;
    let query = `
      SELECT pr.*, 
             s.name as supplier_name, 
             s.company_name as supplier_company, 
             s.phone as supplier_phone,
             (SELECT COUNT(*) FROM purchase_return_items WHERE purchase_return_id = pr.id) as items_count,
             (SELECT SUM(quantity) FROM purchase_return_items WHERE purchase_return_id = pr.id) as total_units
      FROM purchase_returns pr
      LEFT JOIN suppliers s ON pr.supplier_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (supplier_id && supplier_id !== 'all') {
      query += ' AND pr.supplier_id = ?';
      params.push(supplier_id);
    }
    if (from_date) {
      query += ' AND date(pr.created_at) >= date(?)';
      params.push(from_date);
    }
    if (to_date) {
      query += ' AND date(pr.created_at) <= date(?)';
      params.push(to_date);
    }

    query += ' ORDER BY pr.id DESC';
    const returns = await db.allAsync(query, params);
    res.json({ success: true, returns });
  } catch (err) {
    console.error('Error fetching purchase returns:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب فواتير مرتجعات المشتريات' });
  }
});

// GET /api/purchase-returns/:id (Get full purchase return details)
router.get('/:id', verifyToken, async (req, res) => {
  const returnId = req.params.id;
  try {
    const returnRecord = await db.getAsync(`
      SELECT pr.*, 
             s.name as supplier_name, 
             s.company_name as supplier_company, 
             s.phone as supplier_phone,
             s.address as supplier_address
      FROM purchase_returns pr
      LEFT JOIN suppliers s ON pr.supplier_id = s.id
      WHERE pr.id = ?
    `, [returnId]);

    if (!returnRecord) {
      return res.status(404).json({ success: false, message: 'فاتورة مرتجع المشتريات غير موجودة' });
    }

    const items = await db.allAsync(`
      SELECT pri.*, p.name as product_name, p.code as product_code, p.unit
      FROM purchase_return_items pri
      JOIN products p ON pri.product_id = p.id
      WHERE pri.purchase_return_id = ?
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
    console.error('Error getting purchase return details:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تفاصيل مرتجع المشتريات' });
  }
});

// POST /api/purchase-returns (Create a new purchase return)
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  const { supplier_id, purchase_id, refund_method = 'cash', notes = '', items } = req.body;

  if (!supplier_id) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد المورد' });
  }

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد الأصناف المرتجعة للمورد' });
  }

  try {
    const supplier = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [supplier_id]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود بالنظام' });
    }

    let totalRefundAmount = 0;
    const validatedItems = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const pId = Number(it.product_id);
      const qty = Number(it.quantity);
      const cost = Number(it.unit_cost) || 0;
      const wh = it.warehouse === 'side' ? 'side' : 'main';

      if (qty <= 0) continue;

      const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [pId]);
      if (!product) {
        return res.status(400).json({ success: false, message: `الصنف رقم ${pId} غير موجود` });
      }

      // Check current stock in warehouse
      const availableStock = wh === 'side' 
        ? Number(product.side_stock_quantity || 0) 
        : Number(product.stock_quantity || 0);

      if (availableStock < qty) {
        return res.status(400).json({
          success: false,
          message: `الرصيد المتاح من الصنف (${product.name}) في ${wh === 'side' ? 'المخزن الجانبي' : 'المقر الرئيسي'} هو (${availableStock}) ولا يكفي لإرجاع (${qty})!`
        });
      }

      const rawSerials = Array.isArray(it.serial_numbers)
        ? it.serial_numbers
        : (it.serials_text ? it.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : []);
      const cleanSerials = rawSerials.map(s => String(s).trim()).filter(Boolean);

      if (Boolean(product.has_serial) && cleanSerials.length !== qty) {
        return res.status(400).json({
          success: false,
          message: `الصنف (${product.name}) مفعل به تتبع السيريال، ويجب تحديد ${qty} سيريال بدقة (المحدد: ${cleanSerials.length})`
        });
      }

      // Validate each serial
      if (cleanSerials.length > 0) {
        for (const sn of cleanSerials) {
          const serialRow = await db.getAsync(`
            SELECT ps.*, pur.supplier_id as original_supp_id
            FROM product_serials ps
            LEFT JOIN purchases pur ON ps.purchase_id = pur.id
            WHERE ps.product_id = ? AND ps.serial_number = ?
          `, [pId, sn]);

          if (!serialRow) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) لا يخص الصنف (${product.name}) أو غير موجود بالنظام!`
            });
          }

          if (serialRow.status !== 'in_stock') {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) للصنف (${product.name}) غير متاح في المخزن (حالته: ${serialRow.status === 'sold' ? 'مباع' : serialRow.status})!`
            });
          }

          // Optional warning/check if serial belongs to a different supplier
          if (serialRow.original_supp_id && Number(serialRow.original_supp_id) !== Number(supplier_id)) {
            const originalSupp = await db.getAsync('SELECT name FROM suppliers WHERE id = ?', [serialRow.original_supp_id]);
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) تم توريده من المورد (${originalSupp?.name || 'مورد آخر'}) ولا يمكن إرجاعه للمورد (${supplier.name})!`
            });
          }
        }
      }

      const itemTotal = qty * cost;
      totalRefundAmount += itemTotal;

      validatedItems.push({
        product_id: pId,
        product_name: product.name,
        quantity: qty,
        unit_cost: cost,
        total_refund: itemTotal,
        warehouse: wh,
        serial_numbers: cleanSerials
      });
    }

    if (validatedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال أصناف صالحة للمرتجع' });
    }

    // Generate Return Number: PRTN-YYYYMMDD-RANDOM
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const returnNumber = `PRTN-${dateStr}-${rand}`;

    // 1. Insert Purchase Return
    const prRes = await db.runAsync(`
      INSERT INTO purchase_returns 
      (return_number, supplier_id, purchase_id, total_refund_amount, refund_method, notes, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
      returnNumber, 
      supplier_id, 
      purchase_id ? Number(purchase_id) : null, 
      totalRefundAmount, 
      refund_method, 
      notes || '', 
      req.user?.id || 1
    ]);

    const purchaseReturnId = prRes.lastID;

    // 2. Insert items, deduct warehouse stock & update serial status
    for (const vItem of validatedItems) {
      const serialsJson = JSON.stringify(vItem.serial_numbers || []);
      await db.runAsync(`
        INSERT INTO purchase_return_items 
        (purchase_return_id, product_id, quantity, unit_cost, total_refund, warehouse, serial_numbers)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [
        purchaseReturnId, 
        vItem.product_id, 
        vItem.quantity, 
        vItem.unit_cost, 
        vItem.total_refund, 
        vItem.warehouse, 
        serialsJson
      ]);

      // Deduct stock from respective warehouse
      if (vItem.warehouse === 'side') {
        await db.runAsync(
          'UPDATE products SET side_stock_quantity = MAX(0, side_stock_quantity - ?) WHERE id = ?',
          [vItem.quantity, vItem.product_id]
        );
      } else {
        await db.runAsync(
          'UPDATE products SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?',
          [vItem.quantity, vItem.product_id]
        );
      }

      // Mark serials as returned_to_supplier
      if (vItem.serial_numbers && vItem.serial_numbers.length > 0) {
        for (const sn of vItem.serial_numbers) {
          await db.runAsync(`
            UPDATE product_serials 
            SET status = 'returned_to_supplier', 
                notes = COALESCE(notes || ' ', '') || ?
            WHERE product_id = ? AND serial_number = ?
          `, [`مرتجع للمورد بفاتورة ${returnNumber}`, vItem.product_id, sn.trim()]);
        }
      }
    }

    // 3. Adjust supplier balance if balance deduction
    if (refund_method === 'balance_deduction') {
      await db.runAsync(
        'UPDATE suppliers SET balance = balance - ? WHERE id = ?',
        [totalRefundAmount, supplier_id]
      );
    } else if (refund_method === 'cash') {
      // Record cash refund receipt in supplier_payments
      try {
        await db.runAsync(`
          INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, notes)
          VALUES (?, ?, ?, 'cash', ?)
        `, [supplier_id, purchase_id || null, -totalRefundAmount, `استرداد نقدي لمرتجع مشتريات ${returnNumber}`]);
      } catch (pErr) {}
    }

    const completeReturn = {
      id: purchaseReturnId,
      return_number: returnNumber,
      supplier_id: supplier_id,
      supplier_name: supplier.name,
      supplier_company: supplier.company_name,
      total_refund_amount: totalRefundAmount,
      refund_method,
      notes,
      created_at: new Date().toISOString(),
      items: validatedItems
    };

    res.status(201).json({
      success: true,
      message: 'تم تسجيل مرتجع المشتريات وتحديث المخزون ورصيد المورد بنجاح',
      purchaseReturn: completeReturn
    });

  } catch (err) {
    console.error('Error creating purchase return:', err);
    res.status(500).json({ success: false, message: 'خطأ أثناء حفظ مرتجع المشتريات: ' + err.message });
  }
});

module.exports = router;
