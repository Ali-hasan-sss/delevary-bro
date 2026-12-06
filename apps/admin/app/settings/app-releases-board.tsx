"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../modal";

type Policy = {
  minVersion: string;
  androidUrl: string;
  iosUrl: string;
  latestAndroidVersion: string;
  latestAndroidNotes: string;
  latestIosVersion: string;
  latestIosNotes: string;
};

type Release = {
  id: string;
  platform: string;
  version: string;
  notes: string;
  fileSize: number;
  url: string;
  createdAt: string;
};

function messageOf(body: unknown, fallback: string): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("ar-SY", {
    timeZone: "Asia/Damascus",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function AppReleasesBoard({ canManage }: { canManage: boolean }) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [minVersion, setMinVersion] = useState("0.0.0");
  const [platform, setPlatform] = useState("android");
  const [version, setVersion] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [requireUpdate, setRequireUpdate] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  async function reload() {
    const response = await fetch("/api/settings/app-releases", {
      cache: "no-store",
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    if (!response?.ok || !body || typeof body !== "object") {
      setError(messageOf(body, "تعذر تحميل نسخ التطبيق"));
      return;
    }
    const nextReleases =
      "releases" in body && Array.isArray(body.releases)
        ? (body.releases as Release[])
        : [];
    const nextPolicy =
      "policy" in body && body.policy && typeof body.policy === "object"
        ? (body.policy as Policy)
        : null;
    setReleases(nextReleases);
    setPolicy(nextPolicy);
    if (nextPolicy?.minVersion) {
      setMinVersion(nextPolicy.minVersion);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  async function saveMin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) {
      return;
    }
    setPending(true);
    setError("");
    setNotice("");
    const response = await fetch("/api/settings/app-version", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ minVersion }),
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    setPending(false);
    if (!response?.ok) {
      setError(messageOf(body, "تعذر حفظ الحد الأدنى"));
      return;
    }
    setNotice(
      minVersion === "0.0.0"
        ? "أُلغي إلزام التحديث. النسخ الأقدم تستطيع العمل."
        : "النسخ الأقدم من هذا الرقم لن تستطيع استخدام التطبيق.",
    );
    await reload();
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !file) {
      setError("اختر ملف التطبيق أولًا");
      return;
    }
    setPending(true);
    setError("");
    setNotice("");
    const body = new FormData();
    body.set("platform", platform);
    body.set("version", version.trim());
    body.set("notes", notes.trim());
    body.set("requireUpdate", requireUpdate ? "true" : "false");
    body.set("file", file);
    const response = await fetch("/api/settings/app-releases", {
      method: "POST",
      body,
    }).catch(() => null);
    const payload: unknown = await response?.json().catch(() => null);
    setPending(false);
    if (!response?.ok) {
      setError(messageOf(payload, "تعذر رفع النسخة"));
      return;
    }
    setFile(null);
    setVersion("");
    setNotes("");
    setRequireUpdate(false);
    setNotice(
      requireUpdate
        ? "رُفعت النسخة وأصبح التحديث إليها إلزاميًا."
        : "رُفعت النسخة. سيظهر إشعار اختياري، وللإلزام ارفع الحد الأدنى.",
    );
    await reload();
  }

  async function forceRelease(release: Release) {
    setPending(true);
    setError("");
    setNotice("");
    const response = await fetch("/api/settings/app-version", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ minVersion: release.version }),
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    setPending(false);
    if (!response?.ok) {
      setError(messageOf(body, "تعذر جعل النسخة إلزامية"));
      return;
    }
    setNotice(`أصبحت النسخة ${release.version} إلزامية.`);
    await reload();
  }

  async function removeRelease() {
    if (!deleteId) {
      return;
    }
    setPending(true);
    setError("");
    const response = await fetch(`/api/settings/app-releases/${deleteId}`, {
      method: "DELETE",
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    setPending(false);
    if (!response?.ok) {
      setError(messageOf(body, "تعذر حذف النسخة"));
      return;
    }
    setDeleteId(null);
    setNotice("حُذفت النسخة وملفها.");
    await reload();
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2>نسخ التطبيق</h2>
      <p className="meta">
        ارفع ملف أندرويد أو آيفون. الموظفون يرون إشعارًا بالنسخة الأحدث، وإذا كان
        رقمهم أقل من الحد الأدنى يُمنع استخدام التطبيق حتى التحديث من داخله.
      </p>
      <p className="meta">
        الحد الحالي:{" "}
        <span className="num">{policy?.minVersion ?? "…"}</span>
        {policy?.latestAndroidVersion ? (
          <>
            {" "}
            · آخر أندرويد{" "}
            <span className="num">{policy.latestAndroidVersion}</span>
          </>
        ) : null}
      </p>
      {canManage ? (
        <>
          <form className="stack" onSubmit={saveMin}>
            <label className="field">
              الحد الأدنى المسموح
              <input
                className="num"
                dir="ltr"
                value={minVersion}
                disabled={pending}
                onChange={(event) => setMinVersion(event.target.value)}
                placeholder="0.1.3"
              />
            </label>
            <button className="button-primary" type="submit" disabled={pending}>
              حفظ الحد الأدنى
            </button>
          </form>
          <form className="stack" onSubmit={upload} style={{ marginTop: 16 }}>
            <label className="field">
              المنصة
              <select
                value={platform}
                disabled={pending}
                onChange={(event) => setPlatform(event.target.value)}
              >
                <option value="android">أندرويد</option>
                <option value="ios">آيفون</option>
              </select>
            </label>
            <label className="field">
              ملف التطبيق
              <input
                type="file"
                accept={platform === "android" ? ".apk" : ".ipa"}
                disabled={pending}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <label className="field">
              رقم الإصدار
              <input
                className="num"
                dir="ltr"
                value={version}
                disabled={pending}
                onChange={(event) => setVersion(event.target.value)}
                placeholder="0.1.3"
              />
            </label>
            <label className="field">
              ملاحظات
              <textarea
                value={notes}
                disabled={pending}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={requireUpdate}
                disabled={pending}
                onChange={(event) => setRequireUpdate(event.target.checked)}
              />
              إلزام الموظفين بالتحديث إلى هذه النسخة
            </label>
            <button className="button-primary" type="submit" disabled={pending}>
              {pending ? "جارٍ الرفع" : "رفع النسخة"}
            </button>
          </form>
        </>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p>{notice}</p> : null}
      <div className="table-scroll">
        <table className="staff-table">
          <thead>
            <tr>
              <th>الإصدار</th>
              <th>المنصة</th>
              <th>الحجم</th>
              <th>التاريخ</th>
              <th>ملاحظات</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {releases.length === 0 ? (
              <tr>
                <td colSpan={6}>لا توجد نسخ مرفوعة</td>
              </tr>
            ) : (
              releases.map((release) => (
                <tr key={release.id}>
                  <td>
                    <span className="num">{release.version}</span>
                  </td>
                  <td>{release.platform === "ios" ? "آيفون" : "أندرويد"}</td>
                  <td>
                    <span className="num">{formatSize(release.fileSize)}</span>
                  </td>
                  <td>
                    <span className="num">{formatWhen(release.createdAt)}</span>
                  </td>
                  <td>{release.notes || "—"}</td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <button
                          className="button-quiet"
                          type="button"
                          disabled={pending}
                          onClick={() => void forceRelease(release)}
                        >
                          إلزام
                        </button>
                        <button
                          className="button-danger"
                          type="button"
                          disabled={pending}
                          onClick={() => setDeleteId(release.id)}
                        >
                          حذف
                        </button>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {deleteId ? (
        <Modal title="حذف النسخة" onClose={() => setDeleteId(null)}>
          <p>حذف هذه النسخة وملفها من الخادم؟</p>
          <div className="modal-actions">
            <button
              className="button-quiet"
              type="button"
              onClick={() => setDeleteId(null)}
            >
              إلغاء
            </button>
            <button
              className="button-danger"
              type="button"
              disabled={pending}
              onClick={() => void removeRelease()}
            >
              {pending ? "جارٍ الحذف" : "حذف"}
            </button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
