"use client";

import { useState, type FormEvent } from "react";

export function SettingsForm({
  commissionPercent,
  orderBaseFee,
  stopFee,
  waitBlockFee,
  canManage,
}: {
  commissionPercent: string;
  orderBaseFee: string;
  stopFee: string;
  waitBlockFee: string;
  canManage: boolean;
}) {
  const [percent, setPercent] = useState(commissionPercent);
  const [baseFee, setBaseFee] = useState(orderBaseFee);
  const [perStop, setPerStop] = useState(stopFee);
  const [waitFee, setWaitFee] = useState(waitBlockFee);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) {
      return;
    }
    setPending(true);
    setError("");
    setSaved("");
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        commissionPercent: percent,
        orderBaseFee: baseFee,
        stopFee: perStop,
        waitBlockFee: waitFee,
      }),
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    setPending(false);
    if (!response?.ok) {
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        body.error &&
        typeof body.error === "object" &&
        "message" in body.error &&
        typeof body.error.message === "string"
          ? body.error.message
          : "تعذر حفظ الإعدادات";
      setError(message);
      return;
    }
    if (
      body &&
      typeof body === "object" &&
      "settings" in body &&
      body.settings &&
      typeof body.settings === "object"
    ) {
      const settings = body.settings as Record<string, unknown>;
      if (typeof settings.commissionPercent === "string") {
        setPercent(settings.commissionPercent);
      }
      if (typeof settings.orderBaseFee === "string") {
        setBaseFee(settings.orderBaseFee);
      }
      if (typeof settings.stopFee === "string") {
        setPerStop(settings.stopFee);
      }
      if (typeof settings.waitBlockFee === "string") {
        setWaitFee(settings.waitBlockFee);
      }
    }
    setSaved("حُفظت إعدادات العمولة وأجرة التوصيل");
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الإعدادات</h1>
          <p className="lede">
            نسبة عمولة واحدة من أجرة التوصيل، والسعر الأساسي وسعر نقطة التوقف للطلبات
            الداخلية، وثمن كل 5 دقائق انتظار. تغييرها لا يغيّر اللقطات السابقة.
          </p>
        </div>
      </div>
      <section className="card">
        <form className="stack" onSubmit={onSubmit}>
          <label className="field">
            نسبة العمولة
            <input
              inputMode="decimal"
              dir="ltr"
              value={percent}
              disabled={!canManage || pending}
              onChange={(event) => setPercent(event.target.value)}
            />
          </label>
          <label className="field">
            السعر الأساسي للطلب الداخلي
            <input
              inputMode="numeric"
              dir="ltr"
              value={baseFee}
              disabled={!canManage || pending}
              onChange={(event) => setBaseFee(event.target.value)}
            />
          </label>
          <label className="field">
            سعر نقطة التوقف الإضافية
            <input
              inputMode="numeric"
              dir="ltr"
              value={perStop}
              disabled={!canManage || pending}
              onChange={(event) => setPerStop(event.target.value)}
            />
          </label>
          <label className="field">
            ثمن كل 5 دقائق انتظار
            <input
              inputMode="numeric"
              dir="ltr"
              value={waitFee}
              disabled={!canManage || pending}
              onChange={(event) => setWaitFee(event.target.value)}
            />
            <span className="meta">أول 5 دقائق مجانية. الافتراضي 10 ل.س.</span>
          </label>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          {saved ? <p>{saved}</p> : null}
          {canManage ? (
            <button className="button-primary" type="submit" disabled={pending}>
              {pending ? "جارٍ الحفظ" : "حفظ"}
            </button>
          ) : (
            <p className="meta">يمكنك قراءة الإعدادات فقط</p>
          )}
        </form>
      </section>
    </>
  );
}
