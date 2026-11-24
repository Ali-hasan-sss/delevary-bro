"use client";

import { useState, type FormEvent } from "react";

export function PasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setDone(false);
    if (!currentPassword || newPassword.length < 10) {
      setError("أدخل كلمة المرور الحالية وجديدة من 10 أحرف على الأقل");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/session/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (response.status === 204) {
        setCurrentPassword("");
        setNewPassword("");
        setDone(true);
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        body.error &&
        typeof body.error === "object" &&
        "message" in body.error &&
        typeof body.error.message === "string"
          ? body.error.message
          : "تعذر تغيير كلمة المرور";
      setError(message);
    } catch {
      setError("تعذر الاتصال بالخادم");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <label className="field">
        كلمة المرور الحالية
        <input
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
      </label>
      <label className="field">
        كلمة المرور الجديدة
        <input
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
      </label>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {done ? <p className="meta">تم تغيير كلمة المرور</p> : null}
      <button className="button-primary" type="submit" disabled={pending}>
        {pending ? "جارٍ الحفظ" : "حفظ كلمة المرور"}
      </button>
    </form>
  );
}
