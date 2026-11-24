# مصفوفة الصلاحيات

الفحص على الخادم في كل مسار HTTP وكل حدث Socket. إخفاء الزر ليس تفويضًا. المنع هو الافتراض. الأسماء أدناه تثبت مفاتيح البذر. ما زيد على أمثلة القواعد موسوم بـ «تحسين» حتى لا تُسقط قدرة مطلوبة ولا يُترك فعل بلا مفتاح.

## المفاتيح

| المفتاح                  | القدرة                                          |
| ------------------------ | ----------------------------------------------- |
| staff.read               | قراءة الموظفين                                  |
| staff.create             | إنشاء حساب موظف                                 |
| staff.update             | تعديل بيانات الموظف                             |
| staff.deactivate         | تعطيل الحساب                                    |
| roles.read               | قراءة الأدوار                                   |
| roles.manage             | تعديل الأدوار وربط الصلاحيات                    |
| orders.read.all          | قراءة كل الطلبات في النطاق                      |
| orders.read.own          | قراءة طلبات الكابتن نفسه                        |
| orders.create            | إنشاء طلب                                       |
| orders.update            | تعديل طلب لم تُقفل لقطته، أو بدء تعديل مالي مدقق |
| orders.cancel            | إلغاء حسب الانتقالات المسموحة                   |
| orders.claim             | ادعاء طلب متاح                                  |
| orders.status.update     | تقديم حالة طلب مسند للمستخدم                    |
| orders.expense.create    | تسجيل مصروف مشتريات الطلب                       |
| dispatch.read            | رؤية لوحة التوزيع                               |
| dispatch.assign          | إسناد يدوي                                      |
| dispatch.release         | إفلات الإسناد وإعادة الطلب للمتاح               |
| captains.read            | قراءة ملفات الكباتن                             |
| captains.read.own        | قراءة ملف الكابتن نفسه — تحسين                  |
| captains.manage          | تعديل ملف الكابتن وحالته                        |
| captains.limits.manage   | تعديل حد الطلبات النشطة                         |
| commission.read          | محفوظ. العمولة الحية تُقرأ من إعدادات الشركة     |
| commission.manage        | محفوظ. تعديل النسبة يتم عبر settings.manage      |
| custody.read.all         | قراءة عهد كل الكباتن                            |
| custody.read.own         | قراءة عهدة المستخدم نفسه                        |
| custody.issue            | إصدار سلفة                                      |
| custody.return           | تسجيل إرجاع النقد غير المستخدم                  |
| custody.reconcile        | مطابقة العهدة اليومية                           |
| collections.read.all     | قراءة كل التحصيلات                              |
| collections.read.own     | قراءة تحصيلات المستخدم                          |
| collections.submit       | تسجيل تحصيل العميل — تحسين                      |
| collections.verify       | التحقق من التحصيل                               |
| settlements.read.all     | قراءة كل التسويات                               |
| settlements.read.own     | قراءة تسوية المستخدم                            |
| settlements.create       | إنشاء تسوية                                     |
| settlements.approve      | اعتماد التسوية                                  |
| equipment.read           | قراءة المخزون — تحسين                           |
| equipment.read.own       | قراءة معدات المستخدم — تحسين                    |
| equipment.manage         | تعريف الأنواع والقطع                            |
| equipment.assign         | إسناد قطعة                                      |
| equipment.return         | إرجاع قطعة وتسجيل الحالة                        |
| business_expenses.manage | مصاريف تشغيل الشركة                             |
| reports.read.operational | تقارير التشغيل                                  |
| reports.read.financial   | التقارير المالية                                |
| settings.read            | قراءة إعدادات الشركة — تحسين                    |
| settings.manage          | تعديل إعدادات الشركة                            |
| audit.read               | قراءة سجل التدقيق                               |

## المنح الافتراضي عند البذر

المدير يملك كل المفاتيح.

المتحكم، بأقل صلاحية تكفي لإنشاء الطلبات ورؤية التشغيل:

- orders.read.all
- orders.create
- orders.update
- orders.cancel
- dispatch.read
- captains.read
- custody.read.all
- collections.read.all
- settlements.read.all
- equipment.read
- reports.read.operational
- settings.read

الإسناد اليدوي، وإفلات الطلب، وإصدار العهدة، والتحقق من التحصيل، وإنشاء التسوية، وإسناد المعدات تُمنح صراحة. القواعد تنص على أن الإسناد اليدوي ليس افتراضيًا. إعداد العمولة والأدوار والإعدادات العامة والمالية غير المقيدة ليست ضمن دور المتحكم.

الكابتن:

- captains.read.own
- orders.read.own
- orders.claim
- orders.status.update
- orders.expense.create
- custody.read.own
- custody.return
- collections.read.own
- collections.submit
- settlements.read.own
- equipment.read.own

## عزل البيانات

الكابتن يقرأ ويكتب سجلاته فقط: طلباته، عهدته، تحصيلاته، تسوياته، معداته. اختبار المرحلة 4 يثبت أن الكابتن أ لا يصل إلى سجلات الكابتن ب. المتحكم يرى البيانات التشغيلية التي تغطيها مفاتيحه، لا إدارة الأدوار ولا ضبط العمولة ولا مصاريف الشركة ما لم يُمنح المفتاح.
