export const AUTH_ERROR_CODES = [
  "invalid_credentials",
  "account_unavailable",
  "rate_limited",
  "session_expired",
  "password_rejected",
  "password_unchanged",
  "phone_taken",
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

const MESSAGES = {
  invalid_credentials: "رقم الهاتف أو كلمة المرور غير صحيحة",
  account_unavailable: "هذا الحساب غير متاح. راجع المدير",
  rate_limited: "محاولات كثيرة. انتظر ثم أعد المحاولة",
  session_expired: "انتهت الجلسة. سجّل الدخول من جديد",
  password_rejected: "كلمة المرور الحالية غير صحيحة",
  password_unchanged: "اختر كلمة مرور مختلفة عن الحالية",
  phone_taken: "رقم الهاتف مستخدم لحساب آخر",
} as const satisfies Record<AuthErrorCode, string>;

export class AuthError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode) {
    super(MESSAGES[code]);
    this.name = "AuthError";
    this.code = code;
  }
}

export function authStatus(code: AuthErrorCode): number {
  if (code === "account_unavailable") {
    return 403;
  }
  if (
    code === "password_rejected" ||
    code === "password_unchanged" ||
    code === "phone_taken"
  ) {
    return code === "phone_taken" ? 409 : 400;
  }
  if (code === "rate_limited") {
    return 429;
  }
  return 401;
}
