# منصة إدارة التوصيل بالدراجات

المرحلة الحالية: **المرحلة 7 — مصروف الطلب والتحصيل والعهدة**. التفاصيل في [docs/accounting-and-settlement.md](docs/accounting-and-settlement.md).

العملة المعتمدة: الليرة السورية بلا كسور، والتقريب للأعلى. يوم العمل بتوقيت دمشق من الساعة 8:00. التفاصيل في [docs/decisions/002-currency-business-day-custody.md](docs/decisions/002-currency-business-day-custody.md).

## المتطلبات

- Node.js 22 أو أحدث
- pnpm 10.10
- Docker لتشغيل PostgreSQL محليًا

## التشغيل المحلي

من جذر المستودع:

```powershell
copy .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev:api
```

في طرفية ثانية:

```powershell
pnpm dev:admin
```

تطبيق الموبايل:

```powershell
pnpm dev:mobile
```

| الخدمة       | العنوان                                             |
| ------------ | --------------------------------------------------- |
| API          | http://localhost:4000/health                        |
| Swagger      | http://localhost:4000/docs                          |
| لوحة الإدارة | http://localhost:3000                               |
| PostgreSQL   | localhost:5434، قاعدة `delivery`، مستخدم `delivery` |

بيانات قاعدة البيانات المحلية للتطوير فقط.

## الفحوصات

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm --filter @delivery/api build
pnpm --filter @delivery/admin build
```

## الهيكل

```text
apps/api       Express و Socket.IO
apps/admin     Next.js
apps/mobile    Expo
packages/shared  حساب العمولة ويوم العمل
packages/config  إعداد TypeScript الأساسي
```

المقبس يقبل اتصالًا بجلسة صالحة فقط. المخطط في [docs/schema.md](docs/schema.md)، والدخول في [docs/auth.md](docs/auth.md).

حسابات التطوير، إن وُجدت بعد البذر بـ `NODE_ENV=development`: `dev.admin` و`dev.controller` و`dev.captain`. كلمة المرور في وثيقة المخطط، وهي للتطوير المحلي فقط.

## الوثائق

| الوثيقة                                                                | المحتوى                |
| ---------------------------------------------------------------------- | ---------------------- |
| [docs/implementation-plan.md](docs/implementation-plan.md)             | المراحل ومعايير القبول |
| [docs/architecture.md](docs/architecture.md)                           | حدود الوحدات           |
| [docs/schema.md](docs/schema.md)                                       | المخطط والهجرة والبذر  |
| [docs/business-rules.md](docs/business-rules.md)                       | القواعد المالية        |
| [docs/permissions-matrix.md](docs/permissions-matrix.md)               | الصلاحيات              |
| [docs/order-lifecycle.md](docs/order-lifecycle.md)                     | حالات الطلب            |
| [docs/accounting-and-settlement.md](docs/accounting-and-settlement.md) | القيود والتسوية        |
| [docs/design-system.md](docs/design-system.md)                         | نظام التصميم           |
| [docs/auth.md](docs/auth.md)                                           | الدخول والجلسات        |
| [docs/open-questions.md](docs/open-questions.md)                       | ما بقي بلا حسم         |

المستودع ليس Git بعد، وملف CI في `.github/workflows/ci.yml` جاهز عند إنشاء المستودع.
