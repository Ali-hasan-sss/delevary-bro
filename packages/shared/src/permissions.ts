export const PERMISSIONS = [
  { key: "staff.read", description: "Read staff accounts" },
  { key: "staff.create", description: "Create a staff account" },
  { key: "staff.update", description: "Update a staff account" },
  { key: "staff.deactivate", description: "Deactivate a staff account" },
  { key: "roles.read", description: "Read roles and permissions" },
  { key: "roles.manage", description: "Edit roles and their permissions" },
  { key: "orders.read.all", description: "Read orders in scope" },
  { key: "orders.read.own", description: "Read the captain's own orders" },
  { key: "orders.create", description: "Create an order" },
  {
    key: "orders.update",
    description: "Update an order or start an audited financial edit",
  },
  {
    key: "orders.cancel",
    description: "Cancel an order when the transition allows it",
  },
  { key: "orders.claim", description: "Claim an available order" },
  {
    key: "orders.status.update",
    description: "Advance an order assigned to the user",
  },
  {
    key: "orders.expense.create",
    description: "Record an order purchase expense",
  },
  { key: "dispatch.read", description: "View the live dispatch board" },
  { key: "dispatch.assign", description: "Manually assign an order" },
  {
    key: "dispatch.release",
    description: "Release an assignment back to the queue",
  },
  { key: "captains.read", description: "Read captain profiles" },
  {
    key: "captains.read.own",
    description: "Read the signed-in captain profile",
  },
  {
    key: "captains.manage",
    description: "Update a captain profile and account state",
  },
  {
    key: "captains.limits.manage",
    description: "Set a captain's active-order limit",
  },
  { key: "commission.read", description: "Read commission rules" },
  { key: "commission.manage", description: "Create and edit commission rules" },
  { key: "custody.read.all", description: "Read every captain's cash custody" },
  {
    key: "custody.read.own",
    description: "Read the captain's own cash custody",
  },
  { key: "custody.issue", description: "Issue a cash advance" },
  {
    key: "custody.return",
    description:
      "Return cash custody to the company on leave or termination",
  },
  { key: "custody.reconcile", description: "Reconcile standing cash custody" },
  {
    key: "collections.read.all",
    description: "Read every customer collection",
  },
  {
    key: "collections.read.own",
    description: "Read the captain's own collections",
  },
  { key: "collections.submit", description: "Record a customer collection" },
  { key: "collections.verify", description: "Verify a customer collection" },
  { key: "settlements.read.all", description: "Read every settlement" },
  {
    key: "settlements.read.own",
    description: "Read the captain's own settlement",
  },
  { key: "settlements.create", description: "Create a settlement" },
  { key: "settlements.approve", description: "Approve a settlement" },
  { key: "equipment.read", description: "Read equipment inventory" },
  {
    key: "equipment.read.own",
    description: "Read equipment assigned to the captain",
  },
  { key: "equipment.manage", description: "Define equipment types and items" },
  { key: "equipment.assign", description: "Assign an equipment item" },
  {
    key: "equipment.return",
    description: "Return an equipment item and record its condition",
  },
  {
    key: "business_expenses.manage",
    description: "Record company operating expenses",
  },
  { key: "reports.read.operational", description: "Read operational reports" },
  { key: "reports.read.financial", description: "Read financial reports" },
  { key: "settings.read", description: "Read company settings" },
  { key: "settings.manage", description: "Update company settings" },
  { key: "audit.read", description: "Read the audit log" },
  { key: "customers.read", description: "Read customers and addresses" },
  {
    key: "customers.manage",
    description: "Create, update, and delete customers and addresses",
  },
  { key: "stores.read", description: "Read shops and stores" },
  {
    key: "stores.manage",
    description: "Create, update, and delete shops and stores",
  },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

const ALL_PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map(
  (permission) => permission.key,
);

function grants<const T extends readonly PermissionKey[]>(keys: T): T {
  return keys;
}

export const ROLE_KEYS = ["ADMIN", "CONTROLLER", "CAPTAIN"] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_NAMES: Record<RoleKey, string> = {
  ADMIN: "مدير",
  CONTROLLER: "كونترول",
  CAPTAIN: "كابتن",
};

export const ROLE_GRANTS = {
  ADMIN: ALL_PERMISSION_KEYS,
  CONTROLLER: grants([
    "orders.read.all",
    "orders.create",
    "orders.update",
    "orders.cancel",
    "dispatch.read",
    "dispatch.assign",
    "captains.read",
    "custody.read.all",
    "custody.issue",
    "custody.return",
    "collections.read.all",
    "settlements.read.all",
    "equipment.read",
    "equipment.assign",
    "equipment.return",
    "reports.read.operational",
    "settings.read",
    "customers.read",
    "customers.manage",
    "stores.read",
    "stores.manage",
  ]),
  CAPTAIN: grants([
    "captains.read.own",
    "orders.read.own",
    "orders.claim",
    "orders.status.update",
    "orders.expense.create",
    "custody.read.own",
    "collections.read.own",
    "collections.submit",
    "settlements.read.own",
    "equipment.read.own",
  ]),
} as const satisfies Record<RoleKey, readonly PermissionKey[]>;
