import type { OrderStatus } from "./order-status.js";

export type CustomerAddressView = {
  id: string;
  label: string | null;
  areaLabel: string | null;
  addressLine: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
};

export type CustomerPhoneView = {
  id: string;
  phone: string;
  label: string | null;
  isPrimary: boolean;
};

/** List board filters for controllers browsing customers. */
export const CUSTOMER_LIST_FILTERS = ["all", "top", "churned"] as const;
export type CustomerListFilter = (typeof CUSTOMER_LIST_FILTERS)[number];

/** Regulars with no order for a week or more. */
export const CUSTOMER_CHURNED_MIN_ORDERS = 10;
export const CUSTOMER_CHURNED_IDLE_DAYS = 7;

export type CustomerListItem = {
  id: string;
  name: string | null;
  /** Primary phone for display; empty if none. */
  phone: string;
  phones: string[];
  notes: string | null;
  addressCount: number;
  orderCount: number;
  lastOrderAt: string | null;
  createdAt: string;
};

export type CustomerDetail = {
  id: string;
  name: string | null;
  /** Primary phone for display. */
  phone: string;
  phones: CustomerPhoneView[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  addresses: CustomerAddressView[];
  orderCount: number;
};

/** Compact order row for a customer's history on the controller. */
export type CustomerOrderHistoryItem = {
  id: string;
  code: string;
  status: OrderStatus;
  purchaseSummary: string;
  areaLabel: string | null;
  deliveryFee: string | null;
  customerTotal: string | null;
  assignedCaptainName: string | null;
  createdAt: string;
};

/** Compact hit for phone/name suggestions while creating an order. */
export type CustomerSearchHit = {
  id: string;
  name: string | null;
  /** Matched phone for this suggestion row. */
  phone: string;
  phones: string[];
  initials: string;
  addressLabel: string | null;
  addressLine: string | null;
};
