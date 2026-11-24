export const ORDER_STATUSES = [
  "DRAFT",
  "AVAILABLE",
  "ASSIGNED",
  "PICKING_UP",
  "PICKED_UP",
  "ON_THE_WAY",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses that consume a captain's active-order capacity. */
export const ACTIVE_ORDER_STATUSES = [
  "ASSIGNED",
  "PICKING_UP",
  "PICKED_UP",
  "ON_THE_WAY",
] as const satisfies readonly OrderStatus[];

export type ActiveOrderStatus = (typeof ACTIVE_ORDER_STATUSES)[number];

/** Orders still listed for the captain, including one already handed to the customer. */
export const CAPTAIN_ORDER_STATUSES = [
  ...ACTIVE_ORDER_STATUSES,
  "DELIVERED",
] as const satisfies readonly OrderStatus[];

/** The only forward step a captain may take. Completion is a separate check. */
export const NEXT_ORDER_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  ON_THE_WAY: "DELIVERED",
};
