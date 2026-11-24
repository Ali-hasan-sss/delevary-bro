"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { destinationFor, errorMessage, readUserBody } from "../../lib/auth-contract";

export function LoginForm() {
  const router = useRouter();
  const phoneId = useId();
  const passwordId = useId();
  const summaryRef = useRef<HTMLDivElement>(null);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const messages = [phoneError, passwordError, formError].filter(
    (message) => message.length > 0,
  );

  useEffect(() => {
    if (focusTick > 0) {
      summaryRef.current?.focus();
    }
  }, [focusTick]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextPhone = phone.trim().length === 0 ? "أدخل رقم الهاتف" : "";
    const nextPassword = password.length === 0 ? "أدخل كلمة المرور" : "";
    if (nextPhone || nextPassword) {
      setPhoneError(nextPhone);
      setPasswordError(nextPassword);
      setFormError("");
      setFocusTick((tick) => tick + 1);
      return;
    }
    setPending(true);
    setPhoneError("");
    setPasswordError("");
    setFormError("");
    try {
      const response = await fetch("/api/session/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setFormError(errorMessage(body));
        setPending(false);
        setFocusTick((tick) => tick + 1);
        return;
      }
      const user =
        body && typeof body === "object" && "user" in body
          ? readUserBody(body.user)
          : null;
      if (!user) {
        setFormError("تعذر قراءة الجلسة");
        setPending(false);
        setFocusTick((tick) => tick + 1);
        return;
      }
      router.push(destinationFor(user));
      router.refresh();
    } catch {
      setFormError("تعذر الاتصال بالخادم");
      setPending(false);
      setFocusTick((tick) => tick + 1);
    }
  }

  return (
    <form className="login-form" onSubmit={onSubmit} noValidate>
      <div
        ref={summaryRef}
        tabIndex={-1}
        role={messages.length > 0 ? "alert" : undefined}
        className={messages.length > 0 ? "form-error" : "sr-only"}
      >
        {messages.length > 0 ? (
          <ul>
            {messages.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : (
          <span>نموذج تسجيل الدخول</span>
        )}
      </div>
      <label className="field" htmlFor={phoneId}>
        <span>رقم الهاتف</span>
        <input
          id={phoneId}
          name="tel"
          autoComplete="tel"
          inputMode="tel"
          dir="ltr"
          value={phone}
          disabled={pending}
          aria-invalid={phoneError.length > 0}
          aria-describedby={
            phoneError.length > 0 ? `${phoneId}-error` : undefined
          }
          onChange={(event) => {
            setPhone(event.target.value);
            setPhoneError("");
          }}
        />
        {phoneError.length > 0 ? (
          <p id={`${phoneId}-error`} className="field-error">
            {phoneError}
          </p>
        ) : null}
      </label>
      <label className="field" htmlFor={passwordId}>
        <span>كلمة المرور</span>
        <span className="password-field">
          <input
            id={passwordId}
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            dir="ltr"
            value={password}
            disabled={pending}
            aria-invalid={passwordError.length > 0}
            aria-describedby={
              passwordError.length > 0 ? `${passwordId}-error` : undefined
            }
            onChange={(event) => {
              setPassword(event.target.value);
              setPasswordError("");
            }}
          />
          <button
            type="button"
            className="password-toggle"
            aria-pressed={visible}
            aria-label={visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
            onClick={() => setVisible((current) => !current)}
          >
            <EyeIcon slashed={!visible} />
          </button>
        </span>
        {passwordError.length > 0 ? (
          <p id={`${passwordId}-error`} className="field-error">
            {passwordError}
          </p>
        ) : null}
      </label>
      <button
        className="button-primary"
        type="submit"
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "جارٍ الدخول" : "تسجيل الدخول"}
      </button>
      <p className="login-note">الحسابات ينشئها المدير. لا يوجد تسجيل عام.</p>
    </form>
  );
}

function EyeIcon({ slashed }: { slashed: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle
        cx="12"
        cy="12"
        r="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {slashed ? (
        <path d="M4 20 20 4" stroke="currentColor" strokeWidth="1.8" />
      ) : null}
    </svg>
  );
}
