"use client";

import type { OwnProfile } from "@delivery/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PasswordForm } from "../password-form";

export function ProfileForm({ profile }: { profile: OwnProfile }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setDone(false);
    if (displayName.trim().length < 1) {
      setError("أدخل الاسم");
      return;
    }
    if (phone.trim().length < 8) {
      setError("أدخل رقم هاتف صالحًا");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/session/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          phone: phone.trim(),
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "تعذر حفظ الملف";
        setError(message);
        return;
      }
      setDone(true);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="profile-grid">
      <form className="card stack" onSubmit={onSubmit}>
        <h2>بيانات الحساب</h2>
        <p className="meta">
          اسم المستخدم <span className="num">{profile.username}</span>
        </p>
        <label className="field">
          الاسم
          <input
            value={displayName}
            autoComplete="name"
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </label>
        <label className="field">
          رقم الهاتف
          <input
            className="num"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </label>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        {done ? <p className="meta">تم حفظ الملف</p> : null}
        <button className="button-primary" type="submit" disabled={pending}>
          {pending ? "جارٍ الحفظ" : "حفظ البيانات"}
        </button>
      </form>
      <section className="card stack">
        <h2>كلمة المرور</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
