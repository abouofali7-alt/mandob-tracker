require('dotenv').config();
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { createClient } = require('@libsql/client');

async function syncLocalToTurso() {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const tursoToken = process.env.TURSO_AUTH_TOKEN;

  if (!tursoUrl) {
    console.error('❌ يرجى تعيين متغير البيئة TURSO_DATABASE_URL أولاً!');
    process.exit(1);
  }

  console.log('====================================================');
  console.log('🚀 بدء مزامنة قاعدة البيانات المحلية إلى Turso Cloud');
  console.log(`🌐 الوجهة: ${tursoUrl}`);
  console.log('====================================================');

  const localDbPath = path.join(__dirname, '..', 'data.db');
  const localDb = new sqlite3.Database(localDbPath);

  const localAll = (sql, params = []) => new Promise((resolve, reject) => {
    localDb.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });

  const turso = createClient({
    url: tursoUrl,
    authToken: tursoToken
  });

  // 1. Get all table names in local DB
  const tables = await localAll("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");

  console.log(`📋 تم العثور على ${tables.length} جدول في قاعدة البيانات المحلية.`);

  for (const { name: table } of tables) {
    try {
      const rows = await localAll(`SELECT * FROM "${table}"`);
      if (rows.length === 0) continue;

      console.log(`⏳ جاري نقل جدول: ${table} (${rows.length} سجل)...`);

      for (const row of rows) {
        const keys = Object.keys(row);
        const placeholders = keys.map(() => '?').join(', ');
        const cols = keys.map(k => `"${k}"`).join(', ');
        const values = keys.map(k => row[k] === undefined ? null : row[k]);

        await turso.execute({
          sql: `INSERT OR REPLACE INTO "${table}" (${cols}) VALUES (${placeholders})`,
          args: values
        });
      }
      console.log(`✅ تم نقل جدول: ${table} بنجاح.`);
    } catch (err) {
      console.warn(`⚠️ تنبيه أثناء نقل جدول ${table}: ${err.message}`);
    }
  }

  console.log('====================================================');
  console.log('🎉 اكتملت المزامنة بنجاح! بياناتك الآن محفوظة سحابياً على Turso للأبد.');
  console.log('====================================================');
}

syncLocalToTurso().catch(err => {
  console.error('❌ خطأ في المزامنة:', err);
  process.exit(1);
});
