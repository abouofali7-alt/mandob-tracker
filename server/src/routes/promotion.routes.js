const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');

const requirePromotions = requireAdminOrPermission('promotions');

// GET /api/promotions - List all customer promotions with stats and filtering
router.get('/', verifyToken, requirePromotions, async (req, res) => {
  try {
    const { search = '', target_type = 'all_types', is_active = 'all', customer_id } = req.query;

    let query = `
      SELECT p.*,
             c.name as customer_name,
             c.business_name,
             c.phone as customer_phone,
             u.name as creator_name
      FROM customer_promotions p
      LEFT JOIN customers c ON p.customer_id = c.id
      LEFT JOIN users u ON p.created_by_user_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (target_type !== 'all_types') {
      query += ' AND p.target_type = ?';
      params.push(target_type);
    }

    if (is_active !== 'all') {
      query += ' AND p.is_active = ?';
      params.push(is_active === '1' || is_active === 'true' ? 1 : 0);
    }

    if (customer_id) {
      query += " AND (p.target_type = 'all' OR p.customer_id = ?)";
      params.push(customer_id);
    }

    if (search && search.trim()) {
      query += ' AND (p.title LIKE ? OR p.promo_code LIKE ? OR c.name LIKE ? OR c.business_name LIKE ?)';
      const s = `%${search.trim()}%`;
      params.push(s, s, s, s);
    }

    query += ' ORDER BY p.id DESC';

    const promotions = await db.allAsync(query, params);
    const mapped = (promotions || []).map(p => ({
      ...p,
      name: p.title,
      notes: p.description,
      code: p.promo_code,
      min_subtotal: p.min_invoice_total,
      max_usage_limit: p.usage_limit
    }));

    // Compute stats
    const statsRow = await db.getAsync(`
      SELECT 
        COUNT(*) as total_promotions,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as active_promotions,
        SUM(CASE WHEN target_type = 'all' THEN 1 ELSE 0 END) as general_promotions,
        SUM(CASE WHEN target_type = 'specific' THEN 1 ELSE 0 END) as specific_promotions,
        COALESCE(SUM(used_count), 0) as total_used_count
      FROM customer_promotions
    `);

    res.json({
      success: true,
      promotions: mapped,
      stats: {
        total_promotions: statsRow?.total_promotions || 0,
        active_promotions: statsRow?.active_promotions || 0,
        general_promotions: statsRow?.general_promotions || 0,
        specific_promotions: statsRow?.specific_promotions || 0,
        total_used_count: statsRow?.total_used_count || 0
      }
    });
  } catch (err) {
    console.error('Error fetching promotions:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب العروض والخصومات' });
  }
});

// GET /api/promotions/available - Get eligible promotions for POS / Invoicing based on customer & cart total
router.get('/available', verifyToken, async (req, res) => {
  try {
    const { customer_id, total_amount, subtotal, promo_code, code } = req.query;
    const total = Number(total_amount ?? subtotal ?? 0);
    const effectiveCode = (promo_code || code || '').trim();
    const today = new Date().toISOString().slice(0, 10);

    let query = `
      SELECT p.*,
             c.name as customer_name,
             c.business_name
      FROM customer_promotions p
      LEFT JOIN customers c ON p.customer_id = c.id
      WHERE p.is_active = 1
        AND (p.start_date IS NULL OR p.start_date <= ?)
        AND (p.end_date IS NULL OR p.end_date >= ?)
        AND (p.usage_limit IS NULL OR p.used_count < p.usage_limit)
        AND (p.min_invoice_total <= ?)
    `;
    const params = [today, today, total];

    if (effectiveCode) {
      query += ' AND UPPER(p.promo_code) = UPPER(?)';
      params.push(effectiveCode);
    } else {
      // If no promo code specified, show all general and customer-specific promotions
      if (customer_id) {
        query += " AND (p.target_type = 'all' OR (p.target_type = 'specific' AND p.customer_id = ?))";
        params.push(Number(customer_id));
      } else {
        query += " AND p.target_type = 'all'";
      }
    }

    query += ' ORDER BY p.discount_value DESC';

    const eligible = await db.allAsync(query, params);

    // Calculate effective discount amount for each eligible promotion
    const enriched = (eligible || []).map(p => {
      let discountVal = 0;
      if (p.discount_type === 'percentage') {
        discountVal = Math.round(((total * Number(p.discount_value)) / 100) * 100) / 100;
        if (p.max_discount_amount && p.max_discount_amount > 0) {
          discountVal = Math.min(discountVal, Number(p.max_discount_amount));
        }
      } else {
        discountVal = Math.min(total, Number(p.discount_value) || 0);
      }

      return {
        ...p,
        name: p.title,
        notes: p.description,
        code: p.promo_code,
        min_subtotal: p.min_invoice_total,
        calculated_discount: discountVal,
        computed_discount_amount: discountVal
      };
    });

    res.json({
      success: true,
      promotions: enriched
    });
  } catch (err) {
    console.error('Error fetching available promotions:', err);
    res.status(500).json({ success: false, message: 'خطأ في فحص العروض المؤهلة' });
  }
});

// GET /api/promotions/:id - Get single promotion detail
router.get('/:id', verifyToken, requirePromotions, async (req, res) => {
  try {
    const promotion = await db.getAsync(`
      SELECT p.*,
             c.name as customer_name,
             c.business_name,
             u.name as creator_name
      FROM customer_promotions p
      LEFT JOIN customers c ON p.customer_id = c.id
      LEFT JOIN users u ON p.created_by_user_id = u.id
      WHERE p.id = ?
    `, [req.params.id]);

    if (!promotion) {
      return res.status(404).json({ success: false, message: 'العرض الترويجي غير موجود' });
    }

    res.json({ success: true, promotion });
  } catch (err) {
    console.error('Error fetching promotion:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات العرض' });
  }
});

// POST /api/promotions - Create new promotion campaign
router.post('/', verifyToken, requirePromotions, async (req, res) => {
  try {
    const {
      title,
      name,
      description = '',
      notes = '',
      target_type = 'all', // 'all' | 'specific'
      customer_id = null,
      discount_type = 'percentage', // 'percentage' | 'fixed'
      discount_value,
      min_invoice_total,
      min_subtotal,
      max_discount_amount = null,
      promo_code,
      code,
      start_date = null,
      end_date = null,
      usage_limit,
      max_usage_limit,
      is_active = 1
    } = req.body;

    const promoTitle = (title || name || '').trim();
    const promoDesc = (description || notes || '').trim();
    const promoCodeClean = (promo_code || code || '').trim().toUpperCase() || null;
    const minTotal = Number(min_invoice_total ?? min_subtotal ?? 0);
    const maxDiscount = max_discount_amount ? Number(max_discount_amount) : null;
    const maxLimit = usage_limit ?? max_usage_limit ? Number(usage_limit ?? max_usage_limit) : null;

    if (!promoTitle) {
      return res.status(400).json({ success: false, message: 'عنوان أو اسم العرض حقل مطلوب' });
    }

    if (discount_value === undefined || discount_value === null || Number(discount_value) <= 0) {
      return res.status(400).json({ success: false, message: 'قيمة الخصم يجب أن تكون أكبر من الصفر' });
    }

    if (target_type === 'specific' && !customer_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد العميل المستهدف لهذا العرض' });
    }

    // Check unique promo_code if provided
    if (promoCodeClean) {
      const existing = await db.getAsync('SELECT id FROM customer_promotions WHERE UPPER(promo_code) = ?', [promoCodeClean]);
      if (existing) {
        return res.status(400).json({ success: false, message: 'كود الخصم مسجل بالفعل لعرض ترويجي آخر' });
      }
    }

    const result = await db.runAsync(`
      INSERT INTO customer_promotions (
        title, description, target_type, customer_id, discount_type, discount_value,
        min_invoice_total, max_discount_amount, promo_code, start_date, end_date,
        usage_limit, is_active, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      promoTitle,
      promoDesc,
      target_type,
      target_type === 'specific' ? Number(customer_id) : null,
      discount_type,
      Number(discount_value),
      minTotal,
      maxDiscount,
      promoCodeClean,
      start_date || null,
      end_date || null,
      maxLimit,
      is_active ? 1 : 0,
      req.user?.id || null
    ]);

    const created = await db.getAsync('SELECT * FROM customer_promotions WHERE id = ?', [result.lastID]);

    res.status(201).json({
      success: true,
      message: 'تم إنشاء العرض الترويجي والخصم بنجاح',
      promotion_id: result.lastID,
      id: result.lastID,
      promotion: created
    });
  } catch (err) {
    console.error('Error creating promotion:', err);
    res.status(500).json({ success: false, message: 'فشل في إنشاء العرض الترويجي' });
  }
});

// PUT /api/promotions/:id - Update promotion campaign
router.put('/:id', verifyToken, requirePromotions, async (req, res) => {
  try {
    const promoId = req.params.id;
    const existing = await db.getAsync('SELECT * FROM customer_promotions WHERE id = ?', [promoId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العرض الترويجي غير موجود' });
    }

    const {
      title,
      description = '',
      target_type = 'all',
      customer_id = null,
      discount_type = 'percentage',
      discount_value,
      min_invoice_total = 0,
      max_discount_amount = null,
      promo_code = null,
      start_date = null,
      end_date = null,
      usage_limit = null,
      is_active = 1
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'عنوان العرض أو الخصم حقل مطلوب' });
    }

    if (discount_value === undefined || discount_value === null || Number(discount_value) <= 0) {
      return res.status(400).json({ success: false, message: 'قيمة الخصم يجب أن تكون أكبر من الصفر' });
    }

    if (target_type === 'specific' && !customer_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد العميل المستهدف لهذا العرض' });
    }

    if (promo_code && promo_code.trim()) {
      const codeClean = promo_code.trim().toUpperCase();
      const duplicate = await db.getAsync(
        'SELECT id FROM customer_promotions WHERE UPPER(promo_code) = ? AND id != ?',
        [codeClean, promoId]
      );
      if (duplicate) {
        return res.status(400).json({ success: false, message: 'كود الخصم مسجل بالفعل لعرض ترويجي آخر' });
      }
    }

    await db.runAsync(`
      UPDATE customer_promotions
      SET title = ?,
          description = ?,
          target_type = ?,
          customer_id = ?,
          discount_type = ?,
          discount_value = ?,
          min_invoice_total = ?,
          max_discount_amount = ?,
          promo_code = ?,
          start_date = ?,
          end_date = ?,
          usage_limit = ?,
          is_active = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      title.trim(),
      description ? description.trim() : '',
      target_type,
      target_type === 'specific' ? Number(customer_id) : null,
      discount_type,
      Number(discount_value),
      Number(min_invoice_total) || 0,
      max_discount_amount ? Number(max_discount_amount) : null,
      promo_code ? promo_code.trim().toUpperCase() : null,
      start_date || null,
      end_date || null,
      usage_limit ? Number(usage_limit) : null,
      is_active ? 1 : 0,
      promoId
    ]);

    const updated = await db.getAsync('SELECT * FROM customer_promotions WHERE id = ?', [promoId]);

    res.json({
      success: true,
      message: 'تم تحديث العرض الترويجي بنجاح',
      promotion: updated
    });
  } catch (err) {
    console.error('Error updating promotion:', err);
    res.status(500).json({ success: false, message: 'فشل في تحديث العرض الترويجي' });
  }
});

// PATCH /api/promotions/:id/toggle - Toggle promotion active state
router.patch('/:id/toggle', verifyToken, requirePromotions, async (req, res) => {
  try {
    const promoId = req.params.id;
    const existing = await db.getAsync('SELECT id, is_active FROM customer_promotions WHERE id = ?', [promoId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العرض غير موجود' });
    }

    const nextState = existing.is_active ? 0 : 1;
    await db.runAsync('UPDATE customer_promotions SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nextState, promoId]);

    res.json({
      success: true,
      is_active: nextState,
      message: nextState ? 'تم تفعيل العرض بنجاح' : 'تم تعطيل العرض مؤقتاً'
    });
  } catch (err) {
    console.error('Error toggling promotion:', err);
    res.status(500).json({ success: false, message: 'خطأ في تغيير حالة العرض' });
  }
});

// DELETE /api/promotions/:id - Delete promotion
router.delete('/:id', verifyToken, requirePromotions, async (req, res) => {
  try {
    const promoId = req.params.id;
    const existing = await db.getAsync('SELECT id, title FROM customer_promotions WHERE id = ?', [promoId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العرض الترويجي غير موجود' });
    }

    await db.runAsync('DELETE FROM customer_promotions WHERE id = ?', [promoId]);

    res.json({
      success: true,
      message: `تم حذف العرض "${existing.title}" بنجاح`
    });
  } catch (err) {
    console.error('Error deleting promotion:', err);
    res.status(500).json({ success: false, message: 'فشل في حذف العرض الترويجي' });
  }
});

module.exports = router;
