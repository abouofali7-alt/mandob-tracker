const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/warehouse/side - Get side warehouse products & stats
router.get('/side', verifyToken, async (req, res) => {
  try {
    const products = await db.allAsync(`
      SELECT p.*,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND warehouse = 'side') as side_serials_count,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)) as main_serials_count
      FROM products p
      WHERE p.item_type = 'product'
      ORDER BY p.side_stock_quantity DESC, p.name ASC
    `);

    // Summary KPIs
    let totalItems = 0;
    let totalPieces = 0;
    let totalCostValue = 0;
    let totalSalesValue = 0;
    let lowStockAlertsCount = 0;

    for (const p of products) {
      const sideQty = Number(p.side_stock_quantity) || 0;
      const mainQty = Number(p.stock_quantity) || 0;
      const minStock = Number(p.min_stock) || 5;

      if (sideQty > 0) {
        totalItems++;
        totalPieces += sideQty;
        totalCostValue += sideQty * (Number(p.purchase_price) || 0);
        totalSalesValue += sideQty * (Number(p.unit_price) || 0);
      }

      if (mainQty <= minStock && sideQty > 0) {
        lowStockAlertsCount++;
      }
    }

    res.json({
      success: true,
      products,
      kpis: {
        totalItems,
        totalPieces,
        totalCostValue,
        totalSalesValue,
        lowStockAlertsCount
      }
    });
  } catch (err) {
    console.error('Error fetching side warehouse data:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المخزن الجانبي' });
  }
});

// GET /api/warehouse/low-stock-alerts - Get products low in main branch but available in side warehouse
router.get('/low-stock-alerts', verifyToken, async (req, res) => {
  try {
    const alerts = await db.allAsync(`
      SELECT p.*,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND warehouse = 'side') as side_serials_count
      FROM products p
      WHERE p.item_type = 'product' 
        AND p.stock_quantity <= COALESCE(p.min_stock, 5)
        AND p.side_stock_quantity > 0
      ORDER BY (p.stock_quantity - COALESCE(p.min_stock, 5)) ASC
    `);

    const formatted = alerts.map(p => ({
      ...p,
      suggested_transfer: Math.min(
        p.side_stock_quantity,
        Math.max(1, (p.min_stock * 2) - p.stock_quantity)
      )
    }));

    res.json({ success: true, alerts: formatted });
  } catch (err) {
    console.error('Error fetching low stock alerts:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تنبيهات المخزون' });
  }
});

// POST /api/warehouse/transfer - Transfer stock between warehouses (Admin only)
router.post('/transfer', verifyToken, requireAdmin, async (req, res) => {
  const { product_id, from_warehouse, to_warehouse, quantity, notes, serial_numbers } = req.body;

  if (!product_id || !from_warehouse || !to_warehouse || !quantity || Number(quantity) <= 0) {
    return res.status(400).json({ success: false, message: 'يرجى استكمال جميع بيانات التحويل المطلوبة وتحديد كمية أكبر من صفر' });
  }

  if (from_warehouse === to_warehouse) {
    return res.status(400).json({ success: false, message: 'يجب أن يكون المخزن المحول منه مختلفاً عن المخزن المحول إليه' });
  }

  const qty = Number(quantity);

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    // Check available quantity in source warehouse
    const currentSourceQty = from_warehouse === 'main' ? Number(product.stock_quantity) : Number(product.side_stock_quantity);
    if (currentSourceQty < qty) {
      const sourceName = from_warehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي';
      return res.status(400).json({ 
        success: false, 
        message: `الرصيد المتاح في ${sourceName} (${currentSourceQty} قطعة) غير كافٍ لتحويل (${qty} قطعة)` 
      });
    }

    // Generate Transfer Number
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const transferNumber = `TRF-${dateStr}-${randNum}`;

    // Update product quantities
    if (from_warehouse === 'main' && to_warehouse === 'side') {
      await db.runAsync(`
        UPDATE products 
        SET stock_quantity = stock_quantity - ?,
            side_stock_quantity = side_stock_quantity + ?
        WHERE id = ?
      `, [qty, qty, product_id]);
    } else if (from_warehouse === 'side' && to_warehouse === 'main') {
      await db.runAsync(`
        UPDATE products 
        SET side_stock_quantity = side_stock_quantity - ?,
            stock_quantity = stock_quantity + ?
        WHERE id = ?
      `, [qty, qty, product_id]);
    }

    // Transfer Serials if serials specified or product has serials
    if (product.has_serial) {
      if (serial_numbers && Array.isArray(serial_numbers) && serial_numbers.length > 0) {
        for (const s of serial_numbers) {
          await db.runAsync(`
            UPDATE product_serials 
            SET warehouse = ? 
            WHERE product_id = ? AND serial_number = ? AND status = 'in_stock'
          `, [to_warehouse, product_id, s.trim()]);
        }
      } else {
        const sourceCond = from_warehouse === 'main' ? "(warehouse = 'main' OR warehouse IS NULL)" : "warehouse = 'side'";
        const availableSerials = await db.allAsync(`
          SELECT id, serial_number FROM product_serials 
          WHERE product_id = ? AND status = 'in_stock' AND ${sourceCond}
          LIMIT ?
        `, [product_id, qty]);

        for (const s of availableSerials) {
          await db.runAsync(`
            UPDATE product_serials 
            SET warehouse = ? 
            WHERE id = ?
          `, [to_warehouse, s.id]);
        }
      }
    }

    // Insert Transfer Log
    await db.runAsync(`
      INSERT INTO inventory_transfers 
      (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, notes, user_id)
      VALUES (?, ?, ?, ?, ?, 'transfer', ?, ?)
    `, [transferNumber, product_id, from_warehouse, to_warehouse, qty, notes || '', req.user?.id || 1]);

    const updatedProduct = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);

    res.json({
      success: true,
      message: `تم تحويل ${qty} قطعة من ${from_warehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'} إلى ${to_warehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'} بنجاح`,
      transfer_number: transferNumber,
      product: updatedProduct
    });
  } catch (err) {
    console.error('Error executing transfer:', err);
    res.status(500).json({ success: false, message: 'خطأ في تنفيذ عملية التحويل' });
  }
});

// POST /api/warehouse/adjust - Adjust stock directly in specified warehouse (Admin only)
router.post('/adjust', verifyToken, requireAdmin, async (req, res) => {
  const { product_id, warehouse = 'main', adjustment, reason } = req.body;

  if (!product_id || adjustment === undefined || Number(adjustment) === 0) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد المنتج ومقدار التعديل' });
  }

  const adj = Number(adjustment);
  const targetWarehouse = warehouse === 'side' ? 'side' : 'main';

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const currentQty = targetWarehouse === 'main' ? Number(product.stock_quantity) : Number(product.side_stock_quantity);
    const newQty = currentQty + adj;

    if (newQty < 0) {
      return res.status(400).json({ 
        success: false, 
        message: `الكمية الناتجة (${newQty}) لا يمكن أن تكون بالسالب. الرصيد المتاح: ${currentQty}` 
      });
    }

    if (targetWarehouse === 'main') {
      await db.runAsync('UPDATE products SET stock_quantity = ? WHERE id = ?', [newQty, product_id]);
    } else {
      await db.runAsync('UPDATE products SET side_stock_quantity = ? WHERE id = ?', [newQty, product_id]);
    }

    // Log adjustment in transfers
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const adjNumber = `ADJ-${dateStr}-${randNum}`;

    await db.runAsync(`
      INSERT INTO inventory_transfers 
      (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, notes, user_id)
      VALUES (?, ?, ?, ?, ?, 'adjustment', ?, ?)
    `, [
      adjNumber, 
      product_id, 
      adj < 0 ? targetWarehouse : 'adjustment', 
      adj > 0 ? targetWarehouse : 'adjustment', 
      Math.abs(adj), 
      reason || 'تسوية يدوية للرصيد', 
      req.user?.id || 1
    ]);

    const updatedProduct = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    res.json({
      success: true,
      message: `تم تسوية رصيد ${targetWarehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'} بنجاح ليصبح ${newQty}`,
      product: updatedProduct
    });
  } catch (err) {
    console.error('Error adjusting stock:', err);
    res.status(500).json({ success: false, message: 'خطأ في تسوية الرصيد' });
  }
});

// GET /api/warehouse/transfers - Get transfer movement logs
router.get('/transfers', verifyToken, async (req, res) => {
  try {
    const transfers = await db.allAsync(`
      SELECT t.*, p.name as product_name, p.code as product_code, p.unit, u.name as user_name
      FROM inventory_transfers t
      JOIN products p ON t.product_id = p.id
      LEFT JOIN users u ON t.user_id = u.id
      ORDER BY t.id DESC
      LIMIT 200
    `);

    res.json({ success: true, transfers });
  } catch (err) {
    console.error('Error fetching transfers:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل التحويلات' });
  }
});

// POST /api/warehouse/audits - Perform & Commit Inventory Audit & Settlement (Admin only)
router.post('/audits', verifyToken, requireAdmin, async (req, res) => {
  const { warehouse = 'all', items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'يجب إدراج الأصناف المراد جردها وتسويتها' });
  }

  try {
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const auditNumber = `AUD-${dateStr}-${randNum}`;

    let totalDiscrepancy = 0;
    let auditItemsData = [];

    // Process each item and compute difference
    for (const it of items) {
      const prod = await db.getAsync('SELECT * FROM products WHERE id = ?', [it.product_id]);
      if (!prod) continue;

      const targetWh = it.warehouse === 'side' ? 'side' : 'main';
      const systemStock = targetWh === 'main' ? Number(prod.stock_quantity) : Number(prod.side_stock_quantity);
      const actualStock = Number(it.actual_stock);
      const difference = actualStock - systemStock;

      totalDiscrepancy += Math.abs(difference);

      auditItemsData.push({
        product_id: it.product_id,
        warehouse: targetWh,
        system_stock: systemStock,
        actual_stock: actualStock,
        difference: difference,
        notes: it.notes || ''
      });
    }

    // Insert Audit Header
    const auditResult = await db.runAsync(`
      INSERT INTO inventory_audits (audit_number, warehouse, total_items, total_discrepancy, status, notes, audited_by_user_id)
      VALUES (?, ?, ?, ?, 'completed', ?, ?)
    `, [auditNumber, warehouse, auditItemsData.length, totalDiscrepancy, notes || 'محضر جرد وتسوية مخازن', req.user?.id || 1]);

    const auditId = auditResult.lastID;

    // Insert items & commit stock adjustments
    for (const it of auditItemsData) {
      await db.runAsync(`
        INSERT INTO inventory_audit_items (audit_id, product_id, warehouse, system_stock, actual_stock, difference, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [auditId, it.product_id, it.warehouse, it.system_stock, it.actual_stock, it.difference, it.notes]);

      // Apply settlement if discrepancy exists
      if (it.difference !== 0) {
        if (it.warehouse === 'main') {
          await db.runAsync('UPDATE products SET stock_quantity = ? WHERE id = ?', [it.actual_stock, it.product_id]);
        } else {
          await db.runAsync('UPDATE products SET side_stock_quantity = ? WHERE id = ?', [it.actual_stock, it.product_id]);
        }

        // Log in inventory transfers as settlement
        await db.runAsync(`
          INSERT INTO inventory_transfers (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, notes, user_id)
          VALUES (?, ?, ?, ?, ?, 'settlement', ?, ?)
        `, [
          `${auditNumber}-${it.product_id}`,
          it.product_id,
          it.difference < 0 ? it.warehouse : 'audit',
          it.difference > 0 ? it.warehouse : 'audit',
          Math.abs(it.difference),
          `تسوية جرد محضر رقم ${auditNumber}: ${it.difference > 0 ? 'زيادة' : 'عجز'} ${Math.abs(it.difference)} قطعة`,
          req.user?.id || 1
        ]);
      }
    }

    res.json({
      success: true,
      message: `تم اعتماد وتسوية محضر الجرد رقم ${auditNumber} بنجاح لعدد ${auditItemsData.length} صنف`,
      audit_id: auditId,
      audit_number: auditNumber,
      total_items: auditItemsData.length,
      total_discrepancy: totalDiscrepancy
    });
  } catch (err) {
    console.error('Error committing inventory audit:', err);
    res.status(500).json({ success: false, message: 'خطأ في اعتماد وتسوية الجرد' });
  }
});

// GET /api/warehouse/audits - Get list of past inventory audits
router.get('/audits', verifyToken, async (req, res) => {
  try {
    const audits = await db.allAsync(`
      SELECT a.*, u.name as auditor_name
      FROM inventory_audits a
      LEFT JOIN users u ON a.audited_by_user_id = u.id
      ORDER BY a.id DESC
      LIMIT 100
    `);

    res.json({ success: true, audits });
  } catch (err) {
    console.error('Error fetching audits:', err);
    res.status(500).json({ success: false, message: 'خطأ في استرجاع محاضر الجرد' });
  }
});

// GET /api/warehouse/audits/:id - Get details of specific inventory audit
router.get('/audits/:id', verifyToken, async (req, res) => {
  try {
    const audit = await db.getAsync(`
      SELECT a.*, u.name as auditor_name
      FROM inventory_audits a
      LEFT JOIN users u ON a.audited_by_user_id = u.id
      WHERE a.id = ?
    `, [req.params.id]);

    if (!audit) {
      return res.status(404).json({ success: false, message: 'محضر الجرد غير موجود' });
    }

    const items = await db.allAsync(`
      SELECT ai.*, p.name as product_name, p.code as product_code, p.unit, p.unit_price, p.purchase_price
      FROM inventory_audit_items ai
      JOIN products p ON ai.product_id = p.id
      WHERE ai.audit_id = ?
    `, [req.params.id]);

    res.json({ success: true, audit, items });
  } catch (err) {
    console.error('Error fetching audit details:', err);
    res.status(500).json({ success: false, message: 'خطأ في استرجاع تفاصيل محضر الجرد' });
  }
});


// POST /api/warehouse/request-stock - Submit request for stock transfer (requires Storekeeper approval)
router.post('/request-stock', verifyToken, async (req, res) => {
  const { product_id, from_warehouse = 'side', to_warehouse = 'main', quantity, notes } = req.body;

  if (!product_id || !quantity || Number(quantity) <= 0) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد المنتج والكمية المطلوبة أكبر من الصفر' });
  }

  if (from_warehouse === to_warehouse) {
    return res.status(400).json({ success: false, message: 'يجب أن يكون المخزن المحول منه مختلفاً عن المخزن المستلم' });
  }

  const qty = Number(quantity);

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const currentSourceQty = from_warehouse === 'main' ? Number(product.stock_quantity) : Number(product.side_stock_quantity);
    if (currentSourceQty < qty) {
      const sourceName = from_warehouse === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي (المستودع)';
      return res.status(400).json({
        success: false,
        message: `الرصيد المتاح في ${sourceName} (${currentSourceQty} قطعة) غير كافٍ لصرف الطلب (${qty} قطعة)`
      });
    }

    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const requestNumber = `SRQ-${dateStr}-${randNum}`;

    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);

    const result = await db.runAsync(`
      INSERT INTO stock_requests 
      (request_number, product_id, from_warehouse, to_warehouse, quantity, notes, requested_by_user_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `, [requestNumber, product_id, from_warehouse, to_warehouse, qty, notes || '', req.user.id]);

    const requestId = result.lastID;

    const payload = {
      id: requestId,
      request_number: requestNumber,
      product_id,
      product_name: product.name,
      product_code: product.code,
      unit: product.unit,
      from_warehouse,
      to_warehouse,
      quantity: qty,
      notes: notes || '',
      requested_by_user_id: req.user.id,
      requester_name: user?.name || req.user.username,
      status: 'pending',
      created_at: new Date().toISOString()
    };

    // Emit live socket event to Storekeepers / Admins
    const io = req.app.get('io');
    if (io) {
      io.emit('new-stock-request', payload);
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب صرف الكمية بنجاح، بانتظار موافقة وصرف أمين المخازن',
      request: payload
    });
  } catch (err) {
    console.error('Error submitting stock request:', err);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب صرف المخزون' });
  }
});

// GET /api/warehouse/stock-requests - Fetch stock transfer requests
router.get('/stock-requests', verifyToken, async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT sr.*, 
        p.name as product_name, p.code as product_code, p.unit, p.stock_quantity, p.side_stock_quantity, p.has_serial,
        u1.name as requester_name,
        u2.name as storekeeper_name
      FROM stock_requests sr
      JOIN products p ON sr.product_id = p.id
      LEFT JOIN users u1 ON sr.requested_by_user_id = u1.id
      LEFT JOIN users u2 ON sr.storekeeper_id = u2.id
      WHERE 1=1
    `;
    const params = [];
    if (status && status !== 'all') {
      query += ' AND sr.status = ?';
      params.push(status);
    }
    query += ' ORDER BY sr.id DESC';

    const requests = await db.allAsync(query, params);
    res.json({ success: true, requests });
  } catch (err) {
    console.error('Error fetching stock requests:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب طلبات المخزون' });
  }
});

// POST /api/warehouse/stock-requests/:id/respond - Storekeeper approves or rejects the stock request
router.post('/stock-requests/:id/respond', verifyToken, async (req, res) => {
  const { id } = req.params;
  const { action, notes, serial_numbers } = req.body; // 'approve' | 'reject'

  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ success: false, message: 'إجراء غير صالح (يجب أن يكون approve أو reject)' });
  }

  try {
    const request = await db.getAsync('SELECT * FROM stock_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الصرف غير موجود' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم اتخاذ قرار مسبق بشأن هذا الطلب' });
    }

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [request.product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    if (action === 'approve') {
      const qty = Number(request.quantity);
      const currentSourceQty = request.from_warehouse === 'main' ? Number(product.stock_quantity) : Number(product.side_stock_quantity);
      if (currentSourceQty < qty) {
        return res.status(400).json({
          success: false,
          message: `الرصيد المتاح بالمخزن (${currentSourceQty} قطعة) أقل من الكمية المطلوبة (${qty} قطعة)`
        });
      }

      // Update product stocks
      if (request.from_warehouse === 'main' && request.to_warehouse === 'side') {
        await db.runAsync(`
          UPDATE products 
          SET stock_quantity = stock_quantity - ?, side_stock_quantity = side_stock_quantity + ?
          WHERE id = ?
        `, [qty, qty, request.product_id]);
      } else if (request.from_warehouse === 'side' && request.to_warehouse === 'main') {
        await db.runAsync(`
          UPDATE products 
          SET side_stock_quantity = side_stock_quantity - ?, stock_quantity = stock_quantity + ?
          WHERE id = ?
        `, [qty, qty, request.product_id]);
      }

      // Reallocate Serials
      if (product.has_serial) {
        if (serial_numbers && Array.isArray(serial_numbers) && serial_numbers.length > 0) {
          for (const s of serial_numbers) {
            await db.runAsync(`
              UPDATE product_serials 
              SET warehouse = ? 
              WHERE product_id = ? AND serial_number = ? AND status = 'in_stock'
            `, [request.to_warehouse, request.product_id, s.trim()]);
          }
        } else {
          const sourceCond = request.from_warehouse === 'main' ? "(warehouse = 'main' OR warehouse IS NULL)" : "warehouse = 'side'";
          const availableSerials = await db.allAsync(`
            SELECT id, serial_number FROM product_serials 
            WHERE product_id = ? AND status = 'in_stock' AND ${sourceCond}
            LIMIT ?
          `, [request.product_id, qty]);

          for (const s of availableSerials) {
            await db.runAsync(`
              UPDATE product_serials 
              SET warehouse = ? 
              WHERE id = ?
            `, [request.to_warehouse, s.id]);
          }
        }
      }

      // Record in inventory transfers
      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randNum = Math.floor(1000 + Math.random() * 9000);
      const transferNumber = `TRF-${dateStr}-${randNum}`;

      await db.runAsync(`
        INSERT INTO inventory_transfers 
        (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, notes, user_id)
        VALUES (?, ?, ?, ?, ?, 'stock_request_approved', ?, ?)
      `, [transferNumber, request.product_id, request.from_warehouse, request.to_warehouse, qty, `بناءً على طلب صرف رقم ${request.request_number} - ${notes || ''}`, req.user.id]);

      await db.runAsync(`
        UPDATE stock_requests 
        SET status = 'approved', storekeeper_id = ?, storekeeper_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [req.user.id, notes || '', id]);
    } else {
      // Reject
      await db.runAsync(`
        UPDATE stock_requests 
        SET status = 'rejected', storekeeper_id = ?, storekeeper_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [req.user.id, notes || '', id]);
    }

    const updated = await db.getAsync('SELECT * FROM stock_requests WHERE id = ?', [id]);

    const io = req.app.get('io');
    if (io) {
      io.emit(`stock-request-resolved-${id}`, {
        id: Number(id),
        status: action === 'approve' ? 'approved' : 'rejected',
        product_id: request.product_id,
        quantity: request.quantity,
        storekeeper_notes: notes || ''
      });
      io.emit('stock-request-updated', updated);
    }

    res.json({
      success: true,
      message: action === 'approve' ? 'تمت موافقة أمين المخزن وصرف الكمية ونقلها بنجاح' : 'تم رفض طلب الصرف',
      status: action === 'approve' ? 'approved' : 'rejected'
    });
  } catch (err) {
    console.error('Error responding to stock request:', err);
    res.status(500).json({ success: false, message: 'خطأ في معالجة طلب الصرف' });
  }
});

module.exports = router;
