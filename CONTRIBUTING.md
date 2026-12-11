# دليل المساهمة والتشغيل

هذا الملف يوثّق دورة العمل التي بُني عليها المشروع. اقرأه قبل أي تعديل.

---

## 1. الفروع

| الفرع | الغرض | يُنشر؟ |
|---|---|---|
| `dev` | كل التطوير اليومي | ❌ لا |
| `main` | الإنتاج | ✅ ريندر يبني منه تلقائياً |

**قاعدة صارمة:** ممنوع الدفع مباشرة إلى `main`. كل تغيير يبدأ من `dev`.

---

## 2. دورة التعديل

```bash
git checkout dev
git pull origin dev

# ... عدّل ...

cd server && npm test          # 19 اختباراً
cd ../client && npm run lint   # 0 أخطاء مطلوبة
cd ../client && npm run build  # لازم ينجح

git add <files>
git commit -m "نوع(نطاق): وصف مختصر"
git push origin dev
```

أنواع الكوميت المستخدمة: `feat` · `fix` · `perf` · `build` · `test` · `chore` · `docs`.

---

## 3. النشر

```bash
git checkout main
git merge --ff-only dev     # ينجح فقط لو main لم يتغيّر
git push origin main        # ريندر يبني وينشر
git checkout dev
git push origin dev         # لا تنسَ دفع dev ليبقى متطابقاً
```

بعد النشر تحقّق من:

- `https://mandob-tracker.onrender.com/api/health` → `status: "ok"`
- `https://mandob-tracker.onrender.com/api/system-status` → `isTurso: true`
- صفحة الدخول تعمل، والبيانات ظاهرة.

> في ريندر: **Settings → Build & Deploy → Auto-Deploy = Yes** حتى لا تحتاج زر يدوي.
> بديل: **Deploy Hook** من نفس الصفحة (لا تشاركه).

---

## 4. قاعدة البيانات

- الإنتاج على **Turso**؛ التطوير على SQLite محلي (`server/data.db`).
- الهجرات مكتوبة داخل `server/src/config/db.js` وتُشغَّل تلقائياً عند تغيّر `SCHEMA_VERSION`.
- **قبل أي نشر يغيّر المخطط:** خُذ نسخة احتياطية

```bash
cd server
TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/dump-turso.js
```

- لتغيير المخطط: أضف الجداول/الأعمدة في `db.js` وارفع `SCHEMA_VERSION`.
- كل هجرة يجب أن تكون **إضافية** (إضافة جدول/عمود/فهرس) ولا تحذف بيانات.

---

## 5. الأمان

- لا أسرار في الكود. أي مفتاح يُقرأ من البيئة فقط.
- `server/.env` و`server/data.db` مستثنيان من Git ومن صورة Docker.
- كل مسار جديد يحتاج `verifyToken` + صلاحية مناسبة.
- أي مسار مالي (فاتورة/دفعة) يأخذ `idempotent()` لمنع التكرار.
- رسائل الأخطاء: استخدم `safeErrorMessage(err, 'رسالة عربية')` ولا تُرجع `err.message` في 500.

---

## 6. الاختبارات

```bash
cd server
npm test
```

| الملف | يغطي |
|---|---|
| `security-helpers.test.js` | الرسائل الآمنة، فحص المدخلات |
| `invoice-pricing.test.js` | تسعير الفواتير المؤجلة والخصومات |
| `cash-drawer.test.js` | ازدواج الصندوق وإصلاح الحركات |
| `api-smoke.test.js` | الدخول، الحدود، سجل الجهاز، التسوية، استعادة كلمة المرور، تكرار الفواتير |

أضف اختباراً مع كل إصلاح. الاختبارات تعمل على قاعدة مؤقتة ولا تلمس بياناتك.

---

## 7. عند حدوث عطل في الإنتاج

1. **Deploys → أحدث نشر → Logs** — اقرأ آخر 20 سطراً.
2. `SECURITY FATAL: JWT_SECRET` → المتغيّر غير مضبوط في Environment.
3. `Headers.set ... invalid header value` → توكن Turso فيه فواصل أسطر (الكود الحالي ينظّفها، لكن تحقق من القيمة).
4. الموقع لا يستجيب → الخطة المجانية تنيم الخدمة بعد ~15 دقيقة؛ أول طلب يستغرق 30–50 ثانية.
5. لو فشل النشر، ريندر يبقي النسخة القديمة تعمل — الموقع لا يسقط بالكامل.
