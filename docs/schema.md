# المخطط والهجرة والبذر

العملة `SYP` بلا كسور، ويوم العمل من 08:00 بتوقيت دمشق، ورصيد إقفال العهدة يفتتح اليوم التالي. التفاصيل في [decisions/002-currency-business-day-custody.md](decisions/002-currency-business-day-custody.md) و[decisions/003-schema-invariants.md](decisions/003-schema-invariants.md).

Prisma يصف الجداول والعلاقات. القيود الجزئية وتوازن القيد ومنع التعديل في [../prisma/sql/invariants.sql](../prisma/sql/invariants.sql)، وهي ملحقة بهجرة `20261114000000_init`.

## الكيانات

```mermaid
flowchart LR
  subgraph identity [الدخول]
    users[users]
    roles[roles]
    sessions[sessions]
  end
  subgraph dispatch [الطلبات]
    orders[orders]
    snapshots[order_financial_snapshots]
    assignments[order_assignments]
  end
  subgraph money [المال]
    custody[daily_custodies]
    movements[custody_movements]
    journal[journal_entries]
    expenses[business_expenses]
  end
  subgraph gear [المعدات]
    items[equipment_items]
    gearAssignments[equipment_assignments]
  end
  users --> orders
  users --> custody
  orders --> snapshots
  orders --> assignments
  custody --> movements
  movements --> journal
  expenses --> journal
  items --> gearAssignments
```

| المجموعة | الجداول | ما يحفظه الصف |
| --- | --- | --- |
| الدخول | users, roles, permissions, sessions, devices, password_reset_tokens | حساب ينشئه مدير، جلسة قابلة للإبطال، رمز إعادة تعيين واحد مفتوح |
| الكابتن | captain_profiles, commission_rules, company_settings | حد الطلبات، التوفر، قاعدة العمولة ونطاقها وتاريخ سريانها |
| الطلب | orders, order_items, order_financial_snapshots, order_assignments, order_status_changes | الحالة، اللقطة، وتاريخ الإسناد لا صفًا واحدًا يُستبدل |
| العهدة | daily_custodies, custody_movements, order_purchases | يوم عمل لكل كابتن، والحركات هي مصدر الرصيد |
| التحصيل والتسوية | customer_collections, cash_handovers, daily_settlements, settlement_adjustments | مبلغ التحصيل لا يُعاد كتابته، والتصحيح قيد لاحق |
| اليومية | accounts, journal_entries, journal_lines, business_expenses | قيد متوازن لكل عملة، ومصروف التشغيل يشير إلى قيده |
| المعدات | equipment_types, equipment_items, equipment_assignments, equipment_events | قطعة واحدة لها إسناد حالي واحد |
| التدقيق | audit_events | حدث لا يُعدَّل |

`opening_balance` وحالة اليوم حقلان ملخصان. إعادة البناء من الحركات هي المرجع.

## قواعد لا تُكسَر في قاعدة البيانات

- إسناد طلب واحد حالي: `released_at IS NULL`. الإكمال لا يُفلت الإسناد. الإلغاء أو الإرجاع إلى المتاح يملأ `released_at` ثم يسمح بإسناد جديد، حتى للكابتن نفسه.
- معدة واحدة بإسناد حالي: `returned_at IS NULL`.
- جلسة نشطة واحدة لكل جهاز، ورمز إعادة تعيين مفتوح واحد لكل مستخدم.
- مسودة بلا لقطة. أي حالة غير `DRAFT` و`CANCELLED` لها لقطة. `AVAILABLE` و`DRAFT` و`CANCELLED` بلا كابتن حالي.
- اللقطة تحقق: إجمالي العميل = المشتريات + الأجرة، وأجر الكابتن = الأجرة − العمولة، والعمولة لا تتجاوز الأجرة.
- `CARRY_FORWARD` بلا `journal_entry_id`. بقية حركات العهدة لها قيد مصدره `CUSTODY_MOVEMENT`.
- شراء بمبلغ صفر بلا حركة عهدة. شراء موجب يطابق حركة الشراء في الطلب والمبلغ والعملة.
- تحصيل مفتوح واحد لكل طلب. المبلغ والعملة لا يتغيران؛ التحقق والعكس يغيران الحالة فقط.
- مصروف التشغيل والتسوية والتسليم والتحصيل تُرفض عند الالتزام إذا لم يشر قيدها إليها.
- القيد الذي مجموع مدينه لا يساوي دائنه، أو بلا مبلغ، يُرفض عند الالتزام. سطور القيد والقيود واللقطات والحركات وأحداث الحالة والتدقيق لا تُحدَّث ولا تُحذف.

حالات الطلب التي تشغل سعة الكابتن معرّفة في `packages/shared` وهي `ASSIGNED` حتى `DELIVERED`. `COMPLETED` يبقي الإسناد الحالي ولا يشغل السعة. فحص العدد يتم في المرحلة 6 داخل المعاملة.

نسبة العمولة الحية في `company_settings.commission_rate`. الواجهة خانة واحدة في الإعدادات، والنسبة تسري على كل الكباتن. جدول `commission_rules` يبقى للقطة الطلب ولا يُدار من شاشة قواعد.

## البذر

البذر يضيف ما ينقص ولا يحذف منحًا زيدت لاحقًا، ولا يعيد كتابة إعداد الشركة أو نسبة القاعدة الأولية بعد أول إدخال.

في كل البيئات:

- مفاتيح الصلاحيات والأدوار الثلاثة ومنحها الافتراضية من `packages/shared`
- دليل الحسابات الثمانية
- إعداد الشركة: `Asia/Damascus`، بداية اليوم 08:00، `SYP` بمقياس 0
- قاعدة عمولة شركة 20% من 2026-01-01 بأولوية 0
- أنواع المعدات: حقيبة، زي، خوذة
- مستخدم `system` معطّل، وكلمة مروره ليست تجزئة دخول

في `NODE_ENV=development` فقط:

| المستخدم | الدور | ملاحظة |
| --- | --- | --- |
| dev.admin | ADMIN | الهاتف `0991000001`، كلمة المرور `DevOnly-ChangeMe-1` |
| dev.controller | CONTROLLER | الهاتف `0991000002`، نفس كلمة المرور |
| dev.captain | CAPTAIN | الهاتف `0991000003`، الحد 3، والتوفر مغلق |

قطعة `DEV-BAG-001` عينة تطوير وغير مسندة. لا طلبات ولا قيود مالية في البذر.

## الأوامر

من جذر المستودع، بعد `pnpm db:up`:

```powershell
pnpm db:validate
pnpm db:migrate
pnpm db:seed
pnpm test
```

`db:migrate` يطبق الهجرات. ليس `prisma db push`. إعادة تشغيل البذر على قاعدة مبذورة تنجح.

التحقق على قاعدة نظيفة تم بإنشاء `delivery_phase3` ثم `migrate deploy` والبذر مرتين واختبارات القيود. قاعدة التطوير `delivery` تُهاجَر بالعنوان في `.env`.

## هجرة لاحقة

`migrate dev` قد يقترح حذف الفهارس الجزئية والمشغّلات لأنها ليست في ملف Prisma. تُحذف هذه الأسطر من الهجرة المقترحة قبل تطبيقها. نص القيود يبقى في `prisma/sql/invariants.sql` وداخل الهجرة الأولى.
