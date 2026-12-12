const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');

const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { exportDatabase, wipeOperationalData } = require('../utils/databaseReset');

// GET /api/system/backup - full JSON export of every table
router.get('/backup', verifyToken, requireAdmin, async (req, res) => {
  try {
    const backup = await exportDatabase(db);
    const counts = Object.keys(backup.tables).length;
    res.json({ success: true, tables: counts, backup });
  } catch (err) {
    console.error('Error exporting database:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر إنشاء النسخة الاحتياطية') });
  }
});

// POST /api/system/reset-database - wipe operational data, keep master data
router.post('/reset-database', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { password, confirmation } = req.body || {};

    if (String(confirmation || '').trim().toUpperCase() !== 'RESET') {
      return res.status(400).json({
        success: false,
        message: 'اكتب كلمة RESET في خانة التأكيد لتنفيذ التصفير'
      });
    }

    if (!password || String(password).length === 0) {
      return res.status(400).json({ success: false, message: 'كلمة مرور حسابك مطلوبة لتأكيد العملية' });
    }

    const user = await db.getAsync('SELECT id, username, password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!user || !user.password_hash) {
      return res.status(403).json({ success: false, message: 'تعذر التحقق من الحساب' });
    }

    const matches = await bcrypt.compare(String(password), user.password_hash);
    if (!matches) {
      return res.status(403).json({ success: false, message: 'كلمة المرور غير صحيحة — لم يتم تنفيذ أي مسح' });
    }

    // Always take the backup first; the client downloads it automatically.
    const backup = await exportDatabase(db);

    try {
      const fs = require('fs');
      const path = require('path');
      const dir = path.join(__dirname, '..', '..', 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.writeFileSync(path.join(dir, `reset-${stamp}.json`), JSON.stringify(backup));
    } catch (_) {
      // the container filesystem may be read-only; the response still carries the backup
    }

    const result = await wipeOperationalData(db);

    const io = req.app.get('io');
    if (io) {
      io.emit('system-reset-completed', { by: user.username, at: new Date().toISOString() });
    }

    const cleared = Object.values(result.deleted).reduce((sum, value) => sum + Number(value || 0), 0);

    res.json({
      success: true,
      message: `تم تصفير بيانات التشغيل: حُذف ${cleared} سجلاً من ${Object.keys(result.deleted).length} جدولاً. الأساسيات (المستخدمون، المنتجات، العملاء، الموظفون، الإعدادات) محفوظة.`,
      deleted: result.deleted,
      skipped_tables: result.skipped,
      side_effects: result.side_effects,
      backup
    });
  } catch (err) {
    console.error('Error resetting database:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر تصفير قاعدة البيانات') });
  }
});

module.exports = router;
