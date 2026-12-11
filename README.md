# نظام متابعة المناديب والعهدة والمخازن

نظام تشغيل ميداني لشركات التوزيع: إدارة مخزن وعهدة، فواتير مناديب، تتبع لحظي، حضور وانصراف،
رواتب وعمولات، شركاء، وخزائن نقدية — بواجهة عربية كاملة تعمل على الموبايل.

---

## التشغيل السريع

```bash
# 1) الخادم (يخدم الـ API والواجهة المبنية معاً)
cd server
npm install
npm start            # http://localhost:5000

# 2) الواجهة أثناء التطوير (اختياري، مع Hot Reload)
cd client
npm install
npm run dev          # http://localhost:5173
```

> أول تشغيل ينشئ قاعدة البيانات ويشغّل الهجرات تلقائياً.

---

## التقنيات

| الطبقة | المستخدم |
|---|---|
| الخادم | Node.js 22 + Express 4 + Socket.IO |
| قاعدة البيانات | SQLite محلياً / Turso (LibSQL) في الإنتاج |
| الواجهة | React 19 + Vite 8 + Tailwind 4 |
| الخرائط | Mapbox GL + Turf |
| الاختبارات | Node test runner (بدون اعتماديات إضافية) |
| CI | GitHub Actions |

---

## متغيّرات البيئة

توضع في `server/.env` محلياً، وفي **Environment** على Render في الإنتاج.

| المتغيّر | إلزامي | الوصف |
|---|---|---|
| `JWT_SECRET` | ✅ في الإنتاج | مفتاح توقيع الجلسات (24 حرفاً على الأقل). السيرفر يرفض الإقلاع بدونه في production |
| `TURSO_DATABASE_URL` | للإنتاج | رابط قاعدة Turso. بدونه يعمل على SQLite محلي مؤقت |
| `TURSO_AUTH_TOKEN` | للإنتاج | توكن Turso (يمكن لصقه بفواصل أسطر، يُنظَّف تلقائياً) |
| `PORT` | — | افتراضي 5000 |
| `NODE_ENV` | — | `production` في الإنتاج |
| `JWT_EXPIRES_IN` | — | عمر جلسة الدخول قبل إعادة تسجيل الدخول (افتراضي `7d`). أمثلة: `12h`, `30d` |
| `TRUST_PROXY` | — | افتراضي `1` (خلف Nginx/Cloudflare). اضبطه `false` لو السيرفر مكشوف مباشرة |
| `LOGIN_MAX_ATTEMPTS` | — | محاولات الدخول المسموحة للحساب قبل الحجب المؤقت (افتراضي 20) |
| `LOGIN_IP_MAX_ATTEMPTS` | — | محاولات الدخول من نفس الجهاز (افتراضي 100) |
| `LOGIN_WINDOW_MINUTES` | — | مدة نافذة الحجب بالدقائق (افتراضي 15) |
| `ADMIN_INIT_PASSWORD` | — | كلمة مرور المدير عند إنشاء قاعدة فارغة |
| `USE_LOCAL_SQLITE` | ⚠️ | اضبطها `true` فقط للتطوير. **لا تضبطها في الإنتاج** — تُلغي Turso |

---

## الاختبارات

```bash
cd server
npm test             # 19 اختباراً: تسعير، صندوق، تسوية، مرتجع، دخول، صلاحيات، تكرار فواتير
```

الاختبارات تعمل على قاعدة مؤقتة في `%TEMP%` — **لا تلمس** `server/data.db`.

اختبار الواجهة:
```bash
cd client
npm run lint         # oxlint — 0 أخطاء
npm run build        # بناء إنتاجي
```

---

## الفروع والنشر

```
dev   →  التطوير اليومي (لا يُنشر)
main  →  الإنتاج (Render يبني منه)
```

الدورة الكاملة في [`CONTRIBUTING.md`](CONTRIBUTING.md).

| البيئة | الرابط |
|---|---|
| الإنتاج | https://mandob-tracker.onrender.com |
| فحص الحالة | https://mandob-tracker.onrender.com/api/health |
| قاعدة البيانات | Turso — `mandob-db-abouofali7` (eu-central-1) |

---

## بنية المشروع

```
server/
├── src/
│   ├── config/db.js          # المخطط + الهجرات + محوّل Turso
│   ├── middleware/           # auth, security (حدود + رؤوس), idempotency
│   ├── routes/               # 23 مجموعة مسارات
│   ├── utils/                # فواتير، صندوق، عهدة، رواتب، أمان
│   └── server.js             # Express + Socket.IO
├── scripts/dump-turso.js     # نسخة احتياطية JSON
└── tests/                    # 19 اختباراً آلياً
client/
├── src/pages/                # شاشات الإدارة والمناديب
├── src/components/           # مكوّنات مشتركة
├── src/services/api.js       # طبقة الـ API + كاش + Socket
└── public/sw.js              # Service Worker (PWA)
```

---

## الأمان — قبل أي استخدام حقيقي

1. **غيّر كلمة مرور `admin`** فوراً (الحساب الافتراضي `admin / admin123`).
2. اجعل مستودع GitHub **Private**.
3. لا تضع أي سر في الكود أو في صورة Docker — المتغيّرات فقط.
4. دوّر `JWT_SECRET` و`TURSO_AUTH_TOKEN` و`Deploy Hook` إن ظهر أي منها في محادثة أو لوج.

---

## المراقبة والنسخ الاحتياطي

- `GET /api/health` → `{ status: "ok" }` مع زمن استجابة قاعدة البيانات.
- نسخة احتياطية يومية آلية عبر GitHub Actions (`.github/workflows/backup.yml`)
  تحتاج سيكرتس `TURSO_DATABASE_URL` و`TURSO_AUTH_TOKEN`.
- نسخة يدوية: `cd server && node scripts/dump-turso.js`.
