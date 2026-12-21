"use client";

import { ROLE_NAMES, type AuthUser } from "@delivery/shared";
import {
  AddressBook,
  ClipboardText,
  House,
  List,
  Gear,
  MapTrifold,
  Package,
  SignOut,
  Storefront,
  UserCircle,
  Users,
  Wallet,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

export function WorkspaceShell({
  user,
  children,
  wide = false,
}: {
  user: AuthUser;
  children: ReactNode;
  wide?: boolean;
}) {
  const path = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const pageTitle =
    path === "/"
      ? { title: "لوحة التحكم", subtitle: "نظرة عامة على العمليات والإيرادات" }
      : path.startsWith("/orders")
        ? { title: "الطلبات", subtitle: "متابعة الطلبات وإسنادها" }
        : path.startsWith("/map")
          ? { title: "توزع الكباتن", subtitle: "خريطة مباشرة لمواقع الكباتن" }
            : path.startsWith("/customers")
            ? { title: "الزبائن", subtitle: "الحسابات والعناوين والطلبات" }
            : path.startsWith("/stores")
              ? { title: "المحلات والمتاجر", subtitle: "العناوين والأنواع وأرقام الهاتف" }
            : path.startsWith("/staff") || path.startsWith("/captains")
              ? { title: "الموظفون", subtitle: "الحسابات والعهدة والحدود" }
              : path.startsWith("/equipment")
                ? { title: "المعدات", subtitle: "عهد المعدات وإرجاعها" }
                : path.startsWith("/finance")
                  ? { title: "المالية", subtitle: "العمولات والغرامات والتسويات" }
                  : path.startsWith("/settings")
                    ? { title: "الإعدادات", subtitle: "أجور التوصيل وعمولة الشركة" }
                    : path.startsWith("/profile")
                      ? { title: "ملفي", subtitle: "الاسم ورقم الهاتف وكلمة المرور" }
                      : { title: "لوحة التحكم", subtitle: "" };
  const roles = user.roles.map((role) => ROLE_NAMES[role]).join("، ");
  const links = [
    { href: "/", label: "الرئيسية", icon: House },
    ...(user.permissions.includes("orders.read.all")
      ? [{ href: "/orders", label: "الطلبات", icon: ClipboardText }]
      : []),
    ...(user.permissions.includes("dispatch.read")
      ? [{ href: "/map", label: "الخريطة", icon: MapTrifold }]
      : []),
    ...(user.permissions.includes("customers.read")
      ? [{ href: "/customers", label: "الزبائن", icon: AddressBook }]
      : []),
    ...(user.permissions.includes("stores.read")
      ? [{ href: "/stores", label: "المحلات والمتاجر", icon: Storefront }]
      : []),
    ...(user.permissions.includes("staff.read") ||
    user.permissions.includes("captains.read")
      ? [{ href: "/staff", label: "الموظفون", icon: Users }]
      : []),
    ...(user.permissions.includes("equipment.read")
      ? [{ href: "/equipment", label: "المعدات", icon: Package }]
      : []),
    ...(user.permissions.includes("settlements.read.all")
      ? [
          {
            href: "/finance",
            label: "المالية",
            icon: Wallet,
          },
        ]
      : []),
    ...(user.permissions.includes("settings.read")
      ? [{ href: "/settings", label: "الإعدادات", icon: Gear }]
      : []),
  ];

  return (
    <div className="shell">
      <aside className={menuOpen ? "sidebar sidebar-open" : "sidebar"}>
        <div className="brand-lockup">
          <img src="/logo.jpeg" alt="" width={72} height={48} />
          <div>
            <p className="brand">DELIVERY BRO</p>
            <p className="meta">لوحة التشغيل</p>
          </div>
        </div>
        <nav className="side-nav" aria-label="التنقل">
          {links.map((link) => {
            const Icon = link.icon;
            const current =
              link.href === "/"
                ? path === "/"
                : path === link.href || path.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                className="nav-link"
                href={link.href}
                aria-current={current ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                <Icon size={20} aria-hidden="true" />
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="side-foot">
          <Link
            className="nav-link side-action"
            href="/profile"
            onClick={() => setMenuOpen(false)}
          >
            <UserCircle size={20} aria-hidden="true" />
            ملفي
          </Link>
          <p className="session-name">{user.displayName}</p>
          <p className="meta">{roles}</p>
          <form method="post" action="/api/session/logout">
            <button className="nav-link side-action" type="submit">
              <SignOut size={20} aria-hidden="true" />
              تسجيل الخروج
            </button>
          </form>
        </div>
      </aside>
      {menuOpen ? (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="إغلاق القائمة"
          onClick={() => setMenuOpen(false)}
        />
      ) : null}
      <div className="workspace">
        <header className="workspace-bar">
          <button
            className="icon-button"
            type="button"
            aria-label="فتح القائمة"
            onClick={() => setMenuOpen(true)}
          >
            <List size={20} aria-hidden="true" />
          </button>
          <div className="workspace-title">
            <h1>{pageTitle.title}</h1>
            {pageTitle.subtitle ? <p>{pageTitle.subtitle}</p> : null}
          </div>
          <Link
            className="workspace-account"
            href="/profile"
            aria-current={path.startsWith("/profile") ? "page" : undefined}
            onClick={() => setMenuOpen(false)}
          >
            <span className="workspace-account-name">{user.displayName}</span>
            <span className="workspace-account-role">{roles}</span>
          </Link>
        </header>
        <main className={wide ? "main main-wide" : "main"}>{children}</main>
      </div>
    </div>
  );
}
