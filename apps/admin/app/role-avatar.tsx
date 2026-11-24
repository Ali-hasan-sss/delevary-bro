"use client";

import type { RoleKey } from "@delivery/shared";
import { ROLE_NAMES } from "@delivery/shared";
import {
  Headset,
  Motorcycle,
  ShieldCheck,
  User,
} from "@phosphor-icons/react";

const ROLE_TONE: Record<
  RoleKey,
  { className: string; label: string }
> = {
  ADMIN: { className: "role-avatar role-avatar-admin", label: ROLE_NAMES.ADMIN },
  CONTROLLER: {
    className: "role-avatar role-avatar-controller",
    label: ROLE_NAMES.CONTROLLER,
  },
  CAPTAIN: {
    className: "role-avatar role-avatar-captain",
    label: ROLE_NAMES.CAPTAIN,
  },
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2);
  }
  return `${parts[0]!.slice(0, 1)}${parts[1]!.slice(0, 1)}`;
}

function RoleIcon({ role, size }: { role: RoleKey; size: number }) {
  if (role === "ADMIN") {
    return <ShieldCheck size={size} weight="duotone" aria-hidden="true" />;
  }
  if (role === "CONTROLLER") {
    return <Headset size={size} weight="duotone" aria-hidden="true" />;
  }
  if (role === "CAPTAIN") {
    return <Motorcycle size={size} weight="duotone" aria-hidden="true" />;
  }
  return <User size={size} weight="duotone" aria-hidden="true" />;
}

export function primaryRole(roles: readonly RoleKey[]): RoleKey {
  if (roles.includes("ADMIN")) {
    return "ADMIN";
  }
  if (roles.includes("CONTROLLER")) {
    return "CONTROLLER";
  }
  if (roles.includes("CAPTAIN")) {
    return "CAPTAIN";
  }
  return "CONTROLLER";
}

export function RoleAvatar({
  name,
  roles,
  size = "lg",
}: {
  name: string;
  roles: readonly RoleKey[];
  size?: "md" | "lg" | "xl";
}) {
  const role = primaryRole(roles);
  const tone = ROLE_TONE[role];
  const iconSize = size === "xl" ? 28 : size === "lg" ? 22 : 16;
  return (
    <div
      className={`${tone.className} role-avatar-${size}`}
      title={tone.label}
      aria-label={`${name} · ${tone.label}`}
    >
      <span className="role-avatar-initials">{initialsOf(name)}</span>
      <span className="role-avatar-badge" aria-hidden="true">
        <RoleIcon role={role} size={iconSize} />
      </span>
    </div>
  );
}
