import { normalizePhone } from "@delivery/shared";

export type InvoiceShareItem = {
  description: string;
  lineAmount: string;
};

export type InvoiceShareInput = {
  code: string;
  customerName: string | null;
  customerPhone: string;
  items: InvoiceShareItem[];
  purchasesTotal: string;
  waitFee?: string | null;
  waitMinutes?: number;
  deliveryFee: string | null;
  customerTotal: string | null;
};

const COLORS = {
  primary: "#c2410c",
  secondary: "#d71920",
  accent: "#ffc928",
  ink: "#171717",
  muted: "#64748b",
  line: "#fed7aa",
  soft: "#fff7ed",
  softAmber: "#fffbeb",
  white: "#ffffff",
};

function formatAmount(value: string | null | undefined): string {
  if (!value || value.trim().length === 0) {
    return "—";
  }
  return `${value} ل.س`;
}

export function whatsappPhone(phone: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) {
    return null;
  }
  if (digits.startsWith("963")) {
    return digits;
  }
  if (digits.startsWith("0")) {
    return `963${digits.slice(1)}`;
  }
  if (digits.length === 9) {
    return `963${digits}`;
  }
  return digits;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("تعذر تحميل شعار الشركة"));
    image.src = src;
  });
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [""];
  }
  const lines: string[] = [];
  let current = words[0]!;
  for (let index = 1; index < words.length; index += 1) {
    const word = words[index]!;
    const trial = `${current} ${word}`;
    if (context.measureText(trial).width <= maxWidth) {
      current = trial;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function renderInvoiceImage(
  input: InvoiceShareInput,
): Promise<Blob> {
  const logo = await loadImage("/logo.jpeg");
  const scale = 2;
  const width = 720;
  const pad = 28;
  const cardX = pad;
  const cardW = width - pad * 2;
  const contentX = cardX + 24;
  const contentW = cardW - 48;
  const font =
    "Tahoma, 'Segoe UI', Arial, 'Noto Naskh Arabic', 'Segoe UI Historic', sans-serif";

  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) {
    throw new Error("تعذر إنشاء لوحة الرسم");
  }
  measure.font = `15px ${font}`;
  measure.direction = "rtl";

  const itemLines = input.items.map((item) => {
    const descLines = wrapText(measure, item.description, contentW - 170);
    return {
      item,
      descLines,
      rowHeight: Math.max(44, descLines.length * 22 + 18),
    };
  });
  const tableBodyHeight =
    itemLines.length === 0
      ? 52
      : itemLines.reduce((sum, row) => sum + row.rowHeight, 0);
  const showWait = Boolean(
    (input.waitMinutes && input.waitMinutes > 0) ||
      (input.waitFee && input.waitFee !== "0"),
  );
  const summaryH = showWait ? 196 : 148;
  const height =
    pad +
    20 +
    96 +
    78 +
    40 +
    tableBodyHeight +
    24 +
    summaryH +
    96 +
    pad;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("تعذر إنشاء لوحة الرسم");
  }
  context.scale(scale, scale);
  context.direction = "rtl";
  context.textBaseline = "middle";

  const gradient = context.createLinearGradient(0, 0, 0, 160);
  gradient.addColorStop(0, COLORS.soft);
  gradient.addColorStop(1, COLORS.white);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  let y = pad;
  roundRect(context, cardX, y, cardW, height - pad * 2, 20);
  context.fillStyle = COLORS.white;
  context.fill();
  context.strokeStyle = COLORS.line;
  context.lineWidth = 1.5;
  context.stroke();

  const headerH = 96;
  const headerGrad = context.createLinearGradient(
    cardX,
    y,
    cardX + cardW,
    y + headerH,
  );
  headerGrad.addColorStop(0, COLORS.primary);
  headerGrad.addColorStop(1, COLORS.secondary);
  context.save();
  roundRect(context, cardX, y, cardW, headerH + 20, 20);
  context.clip();
  context.fillStyle = headerGrad;
  context.fillRect(cardX, y, cardW, headerH);
  context.restore();

  const logoBoxX = cardX + cardW - 24 - 72;
  roundRect(context, logoBoxX, y + 24, 72, 48, 10);
  context.fillStyle = COLORS.white;
  context.fill();
  context.drawImage(logo, logoBoxX + 4, y + 28, 64, 40);

  context.fillStyle = COLORS.white;
  context.font = `800 22px ${font}`;
  context.textAlign = "right";
  context.fillText("DELIVERY BRO", logoBoxX - 14, y + 40);
  context.font = `13px ${font}`;
  context.fillText("فاتورة طلب توصيل", logoBoxX - 14, y + 64);

  context.textAlign = "left";
  context.font = `12px ${font}`;
  context.fillText("رقم الطلب", cardX + 24, y + 38);
  context.font = `800 20px ${font}`;
  context.direction = "ltr";
  context.fillText(input.code, cardX + 24, y + 64);
  context.direction = "rtl";

  y += headerH + 22;
  const name = input.customerName?.trim() || "الزبون";
  context.fillStyle = COLORS.muted;
  context.font = `12px ${font}`;
  context.textAlign = "right";
  context.fillText("الزبون", contentX + contentW, y);
  context.fillStyle = COLORS.ink;
  context.font = `700 16px ${font}`;
  context.fillText(name, contentX + contentW, y + 24);

  context.fillStyle = COLORS.muted;
  context.font = `12px ${font}`;
  context.textAlign = "left";
  context.fillText("الهاتف", contentX, y);
  context.fillStyle = COLORS.ink;
  context.font = `700 16px ${font}`;
  context.direction = "ltr";
  context.fillText(input.customerPhone, contentX, y + 24);
  context.direction = "rtl";

  y += 58;
  const tableTop = y;
  const colHash = 44;
  const colAmount = 130;
  const colDesc = contentW - colHash - colAmount;

  roundRect(context, contentX, tableTop, contentW, 40 + tableBodyHeight, 14);
  context.fillStyle = COLORS.softAmber;
  context.fill();
  context.strokeStyle = "#fde68a";
  context.stroke();

  context.fillStyle = COLORS.accent;
  context.fillRect(contentX, tableTop, contentW, 40);

  context.fillStyle = COLORS.ink;
  context.font = `700 13px ${font}`;
  context.textAlign = "center";
  context.fillText("#", contentX + contentW - colHash / 2, tableTop + 20);
  context.textAlign = "right";
  context.fillText(
    "البيان",
    contentX + contentW - colHash - 12,
    tableTop + 20,
  );
  context.textAlign = "left";
  context.fillText("المبلغ", contentX + 12, tableTop + 20);

  let rowY = tableTop + 40;
  if (itemLines.length === 0) {
    context.fillStyle = COLORS.muted;
    context.font = `14px ${font}`;
    context.textAlign = "center";
    context.fillText("لا توجد بنود", contentX + contentW / 2, rowY + 26);
  } else {
    itemLines.forEach((row, index) => {
      if (index % 2 === 1) {
        context.fillStyle = "rgba(255,255,255,0.55)";
        context.fillRect(contentX, rowY, contentW, row.rowHeight);
      }
      context.strokeStyle = "#f1f5f9";
      context.beginPath();
      context.moveTo(contentX + 8, rowY + row.rowHeight);
      context.lineTo(contentX + contentW - 8, rowY + row.rowHeight);
      context.stroke();

      context.fillStyle = COLORS.muted;
      context.font = `14px ${font}`;
      context.textAlign = "center";
      context.direction = "ltr";
      context.fillText(
        String(index + 1),
        contentX + contentW - colHash / 2,
        rowY + row.rowHeight / 2,
      );
      context.direction = "rtl";

      context.fillStyle = COLORS.ink;
      context.textAlign = "right";
      row.descLines.forEach((line, lineIndex) => {
        context.fillText(
          line,
          contentX + contentW - colHash - 12,
          rowY + 16 + lineIndex * 22,
        );
      });

      context.textAlign = "left";
      context.font = `700 14px ${font}`;
      context.direction = "ltr";
      context.fillText(
        formatAmount(row.item.lineAmount),
        contentX + 12,
        rowY + row.rowHeight / 2,
      );
      context.direction = "rtl";
      rowY += row.rowHeight;
    });
  }

  y = tableTop + 40 + tableBodyHeight + 24;
  roundRect(context, contentX, y, contentW, summaryH, 14);
  context.fillStyle = COLORS.white;
  context.fill();
  context.strokeStyle = COLORS.line;
  context.stroke();

  const summaryRows: { label: string; value: string; total?: boolean }[] = [
    { label: "مجموع المشتريات", value: formatAmount(input.purchasesTotal) },
    ...(showWait
      ? [
          {
            label:
              input.waitMinutes && input.waitMinutes > 0
                ? `انتظار (${input.waitMinutes} د)`
                : "انتظار",
            value: formatAmount(
              input.waitFee && input.waitFee !== "0" ? input.waitFee : "0",
            ),
          },
        ]
      : []),
    { label: "أجرة التوصيل", value: formatAmount(input.deliveryFee) },
    {
      label: "الإجمالي",
      value: formatAmount(input.customerTotal),
      total: true,
    },
  ];

  let summaryY = y;
  summaryRows.forEach((row, index) => {
    const rowH = row.total ? 52 : 48;
    if (row.total) {
      context.fillStyle = COLORS.primary;
      context.fillRect(contentX, summaryY, contentW, rowH);
      context.fillStyle = COLORS.white;
      context.font = `800 16px ${font}`;
    } else {
      context.fillStyle = index === 0 ? COLORS.soft : COLORS.white;
      context.fillRect(contentX, summaryY, contentW, rowH);
      if (index < summaryRows.length - 1) {
        context.strokeStyle = COLORS.line;
        context.beginPath();
        context.moveTo(contentX, summaryY + rowH);
        context.lineTo(contentX + contentW, summaryY + rowH);
        context.stroke();
      }
      context.fillStyle = COLORS.ink;
      context.font = `700 15px ${font}`;
    }
    context.textAlign = "right";
    context.fillText(row.label, contentX + contentW - 16, summaryY + rowH / 2);
    context.textAlign = "left";
    context.direction = "ltr";
    context.fillText(row.value, contentX + 16, summaryY + rowH / 2);
    context.direction = "rtl";
    summaryY += rowH;
  });

  y += summaryH + 8;
  const footerY = y;
  const footerH = height - pad - footerY - 8;
  context.fillStyle = COLORS.soft;
  context.fillRect(cardX + 1, footerY, cardW - 2, footerH);
  context.fillStyle = COLORS.primary;
  context.font = `700 16px ${font}`;
  context.textAlign = "center";
  context.fillText("شكراً لثقتكم بنا", width / 2, footerY + footerH / 2 - 10);
  context.fillStyle = COLORS.muted;
  context.font = `13px ${font}`;
  context.fillText(
    "DELIVERY BRO · نتمنى لكم يوماً سعيداً",
    width / 2,
    footerY + footerH / 2 + 14,
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (!result) {
        reject(new Error("تعذر حفظ صورة الفاتورة"));
        return;
      }
      resolve(result);
    }, "image/png");
  });
  return blob;
}

export async function sendInvoiceViaWhatsApp(
  input: InvoiceShareInput,
): Promise<string> {
  const phone = whatsappPhone(input.customerPhone);
  if (!phone) {
    throw new Error("رقم هاتف الزبون غير صالح لواتساب");
  }

  const blob = await renderInvoiceImage(input);
  const safeCode = input.code.replace(/[^A-Za-z0-9_-]/g, "") || "order";
  const filename = `invoice-${safeCode}.png`;
  const file = new File([blob], filename, { type: "image/png" });

  const canShareFiles =
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] });

  if (canShareFiles) {
    try {
      // The greeting text makes WhatsApp keep the words and drop the image.
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "أُلغيت المشاركة";
      }
      throw error;
    }
    return "تم فتح المشاركة بصورة الفاتورة. اختر واتساب ثم محادثة الزبون";
  }

  downloadBlob(blob, filename);
  throw new Error(
    "هذا المتصفح لا يرسل الصورة إلى واتساب. تم تنزيل الفاتورة، أرفق الملف داخل محادثة الزبون",
  );
}
