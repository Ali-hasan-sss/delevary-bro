export type CaptainCommissionDueView = {
  captainId: string;
  userId: string;
  displayName: string;
  phone: string | null;
  orderCount: number;
  /** Unsettled company commission from completed orders. */
  commissionDue: string;
  /** Unsettled admin fines. */
  finesDue: string;
  /** commissionDue + finesDue — amount collected on settle. */
  totalDue: string;
  deliveryFees: string;
  currencyCode: string;
};

export type CommissionSettlementView = {
  id: string;
  captainId: string;
  captainName: string;
  amount: string;
  commissionAmount: string;
  finesAmount: string;
  orderCount: number;
  fineCount: number;
  currencyCode: string;
  settledAt: string;
};

export type CaptainFineView = {
  id: string;
  captainId: string;
  captainName: string;
  amount: string;
  currencyCode: string;
  reason: string;
  createdByName: string;
  createdAt: string;
  settledAt: string | null;
  commissionSettlementId: string | null;
};
