"use client";

import { Pulse, Users } from "@phosphor-icons/react";

export function DashIcon({ name }: { name: "pulse" | "users" }) {
  const Icon = name === "pulse" ? Pulse : Users;
  return <Icon size={22} aria-hidden="true" className="dash-icon" />;
}
