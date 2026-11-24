# ملفات الكباتن والعمولة

المرحلة 5 تضبط ملف الكابتن وحدّه وتوفره وإيقافه. العمولة نسبة واحدة في إعدادات الشركة وتُطبَّق على كل الكباتن. الطلبات نفسها ليست في هذه المرحلة. فحص الاستلام يُحسب هنا ويُستدعى داخل معاملة الاستلام في المرحلة 6.

## الملف

- `GET /captains` يتطلب `captains.read`. المتحكم يقرأ ولا يعدّل.
- `GET /captains/me` و`POST /captains/me/availability` يتطلبان `captains.read.own`. التوفر يتبدل فقط إذا كانت حالة الحساب `ACTIVE`.
- `PATCH /captains/{id}` يتطلب `captains.manage` ويعدّل التوفر والملاحظة. جعل الموقوف متاحًا يُرفض.
- حد الطلبات يُحدَّد عند إضافة الكابتن، والافتراضي 3، ومن 1 إلى 100.
- `PATCH /captains/{id}/limit` يتطلب `captains.limits.manage` لتعديل الحد لاحقًا.
- `POST /captains/{id}/suspend` يضبط `SUSPENDED`، يغلق التوفر، ويلغي الجلسات. `claimBlock` يصبح `suspended`، لذلك لا يُقبل الاستلام.
- `POST /captains/{id}/resume` يعيد `ACTIVE` ويبقي التوفر مغلقًا.
- العدد النشط هو طلبات الحالات من `ASSIGNED` حتى `DELIVERED`. بلوغ الحد يعطي `at_capacity`.

## العمولة

- `GET /settings` يتطلب `settings.read`. `PATCH /settings` يتطلب `settings.manage`.
- المدير يدخل النسبة بالمئة، من 0 إلى 100. التخزين كسر من 0 إلى 1.
- النسبة واحدة لكل الكباتن، وتُحسب من أجرة التوصيل فقط.
- تغييرها لا يعيد حساب الطلبات التي التُقطت سابقًا.

أحداث التدقيق: `captains.profile.updated` و`captains.limit.updated` و`captains.availability.updated` و`captains.suspended` و`captains.resumed` و`settings.commission.updated`.
