# Delivery Bro — Master

اسم عمل مؤقت. أداة تشغيل داخلية لإدارة التوصيل بالدراجات. العربية الافتراضية RTL، والإنجليزية LTR. هذه النسخة مراجعة، وليست المخرج الخام لأداة ui-ux-pro-max. سبب المراجعة في `docs/ui-ux-pro-max-analysis.md`.

عند بناء صفحة: اقرأ هذا الملف، ثم `pages/<page>.md` إن وُجد. قواعد الصفحة تتقدم على هذا الملف.

## الأسلوب

Minimalism. أسطح محايدة، والفعل الرئيسي برتقالي الشعار `#C2410C`. الأحمر والأصفر مساعدان وليسا مساويين له. بلا أزرق مهيمن، وبلا تدرجات ثقيلة، وبلا زجاجية، وبلا إيموجي كأيقونات. Phosphor بخط واحد. الأيقونة بجانب نص مرئي زخرفية. الهوية في `docs/decisions/004-logo-identity.md`.

## الرموز

```css
:root {
  --color-primary: #c2410c;
  --color-on-primary: #ffffff;
  --color-secondary: #d71920;
  --color-accent: #ffc928;
  --color-background: #f8fafc;
  --color-foreground: #171717;
  --color-card: #ffffff;
  --color-muted: #f8fafc;
  --color-muted-foreground: #64748b;
  --color-border: #e5e7eb;
  --color-destructive: #d71920;
  --color-on-destructive: #ffffff;
  --color-ring: #c2410c;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --radius-control: 4px;
  --radius-card: 8px;
  --font-sans: "Noto Sans Arabic", sans-serif;
  --duration-fast: 150ms;
  --duration-ui: 200ms;
}
```

الوضع الداكن رموز مستقلة كما في `docs/design-system.md`. النص العادي 4.5:1 في الوضعين. التركيز حلقة 2px بإزاحة 2px.

## الحركة

150–200ms للون والعتامة. تقليل الحركة يعرض الحالة النهائية فورًا. لا كشف عند التمرير ولا GSAP في لوحة التشغيل.

## النماذج والقوائم

ملخص أخطاء في الأعلى يأخذ التركيز بعد فشل الإرسال، وخطأ تحت كل حقل. القوائم الطويلة على الهاتف FlatList. أهداف اللمس 48dp. الويب: مكون خادم افتراضيًا، والعميل على الجزء التفاعلي فقط.

## ممنوع

تسجيل عام، بيانات وهمية في شاشات الإنتاج، أزرار بلا فعل، اعتبار إجمالي العميل إيرادًا، وبث تفاصيل العميل في غرفة الطلبات المتاحة.
