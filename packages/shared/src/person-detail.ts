import type { CaptainProfileView } from "./captains.js";
import type { EquipmentHeldView } from "./equipment.js";
import type { OrderStatus } from "./order-status.js";
import type { StaffAccount } from "./staff.js";

export type CaptainOrderStats = {
  completedCount: number;
  activeCount: number;
  cancelledCount: number;
  totalCustomerAmount: string;
  totalItemsSubtotal: string;
  totalDeliveryFees: string;
  companyCommission: string;
  captainEarningsDue: string;
  currencyCode: string;
};

/** Monthly work totals for a captain (includes settled orders). */
export type CaptainWorkReport = {
  year: number;
  month: number;
  completedCount: number;
  cancelledCount: number;
  totalCustomerAmount: string;
  totalItemsSubtotal: string;
  totalDeliveryFees: string;
  companyCommission: string;
  captainEarnings: string;
  currencyCode: string;
};

export type StandingCustodyView = {
  balance: string;
  currencyCode: string;
  businessDate: string | null;
};

export type CaptainDetailView = {
  profile: CaptainProfileView;
  custody: StandingCustodyView;
  equipment: EquipmentHeldView[];
  stats: CaptainOrderStats;
};

export type StaffDetailView = {
  account: StaffAccount;
  equipment: EquipmentHeldView[];
  captainId: string | null;
  custody: StandingCustodyView | null;
  stats: CaptainOrderStats | null;
};

export type StaffOrderView = {
  id: string;
  code: string;
  status: OrderStatus;
  createdAt: string;
  deliveryFee: string | null;
  waitFee: string | null;
  commissionAmount: string | null;
  customerTotal: string | null;
  commissionSettled: boolean;
};
