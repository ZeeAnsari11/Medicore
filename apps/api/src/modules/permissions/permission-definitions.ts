/**
 * Single source of truth for module-wise access control.
 * Permission keys stay `module:action`. The UI matrix is driven by `GET /permissions/modules`.
 */

export interface ActionDef {
  key: string;
  label: string;
  /** Own checkbox in the role editor under this label: ticking the module's menu does not grant it. */
  menu?: string;
}

export interface ModuleDef {
  key: string;
  label: string;
  group: string;
  /** Sub-modules render indented under their parent; no module sets it since the menu mirrors the sidebar. */
  parent?: string;
  /** Valid keys that admins always hold, but not offered as a menu in the role editor. */
  hidden?: boolean;
  actions: ActionDef[];
}

const VIEW: ActionDef = { key: 'read', label: 'View' };
const CREATE: ActionDef = { key: 'create', label: 'Create' };
const EDIT: ActionDef = { key: 'update', label: 'Edit' };
const DELETE: ActionDef = { key: 'delete', label: 'Delete' };
const EXPORT: ActionDef = { key: 'export', label: 'Export' };

// Groups, labels and order mirror the sidebar (web nav-config) so the role editor reads like the app's own menu.
const OVERVIEW = 'Overview';
const OPERATIONS = 'Operations';
const CATALOG = 'Catalog & Masters';
const INSIGHTS = 'Reports & Insights';
const FINANCE = 'Finance & Accounting';
const ADMIN = 'Administration';

export const MODULE_DEFINITIONS: ModuleDef[] = [
  { key: 'dashboard', label: 'Overview', group: OVERVIEW, actions: [VIEW] },
  // The sidebar's "Dashboard" page.
  { key: 'acc_overview', label: 'Dashboard', group: OVERVIEW, actions: [VIEW] },
  {
    key: 'sales',
    label: 'Sales',
    group: OPERATIONS,
    actions: [
      VIEW,
      CREATE,
      { key: 'void', label: 'Void' },
      // Shows the Edit, Return items and Full Return buttons on an invoice, and lets the server accept them. Its own menu: ticking
      // Sales does not grant it, so an Order Booker never sees these admin actions unless it is ticked (tenant admins always have it).
      { key: 'edit_return', label: 'Edit / return invoices', menu: 'Edit / return invoices' },
      { key: 'record_payment', label: 'Record payment' },
      { key: 'discount', label: 'Discount' },
      // Shows the product's TP / CP / RP on the new sale screen. Its own menu: ticking Sales does not grant it.
      { key: 'view_prices', label: 'View TP / CP / RP', menu: 'Show TP / CP / RP on sale' },
      // Without view_all a user is an Order Booker: they only see and edit the sales they booked.
      { key: 'view_all', label: 'View all sales' },
      { key: 'book_for_others', label: 'Create sales for other Order Bookers' },
    ],
  },
  // Its own menu: a booker's orders still waiting in Process Orders, which they can open to add items or change lines.
  { key: 'pending_orders', label: 'Pending Orders', group: OPERATIONS, actions: [VIEW] },
  // Its own menu: ticking Sales must not hand out the right to confirm or reject pending orders.
  { key: 'process_orders', label: 'Process Orders', group: OPERATIONS, actions: [VIEW] },
  // Goods handed over before a sale is placed: the stock leaves at once, with no amount or ledger entry.
  { key: 'delivery_challan', label: 'Delivery Challan', group: OPERATIONS, actions: [VIEW, CREATE, { key: 'cancel', label: 'Cancel' }] },
  // Its own menu, not part of Sales: a ticked Sales menu must not skip processing. Orders placed by a user with
  // it become invoices straight away instead of waiting on the Process Orders screen.
  { key: 'skip_process_order', label: 'Skip process order', group: OPERATIONS, actions: [VIEW] },
  {
    key: 'purchases',
    label: 'Purchases',
    group: OPERATIONS,
    actions: [
      VIEW,
      CREATE,
      EDIT,
      { key: 'cancel', label: 'Cancel' },
      { key: 'return', label: 'Return' },
      { key: 'record_payment', label: 'Record payment' },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory',
    group: OPERATIONS,
    actions: [VIEW, { key: 'adjust', label: 'Adjust stock' }],
  },
  { key: 'acc_returns', label: 'Returns', group: OPERATIONS, actions: [VIEW, CREATE] },
  { key: 'cash_receipt', label: 'Cash Receipt', group: OPERATIONS, actions: [VIEW, CREATE, EDIT] },
  { key: 'cash_payment', label: 'Cash Payment (vendors)', group: OPERATIONS, actions: [VIEW, CREATE, EDIT] },
  {
    key: 'products',
    label: 'Products',
    group: CATALOG,
    actions: [VIEW, CREATE, EDIT, { key: 'edit_prices', label: 'Edit prices' }],
  },
  { key: 'manufacturers', label: 'Manufacturers', group: CATALOG, actions: [VIEW, CREATE, EDIT] },
  { key: 'vendors', label: 'Vendors', group: CATALOG, actions: [VIEW, CREATE, EDIT] },
  { key: 'customers', label: 'Customers', group: CATALOG, actions: [VIEW, CREATE, EDIT, DELETE] },
  { key: 'locations', label: 'Cities & Territories', group: CATALOG, actions: [VIEW, CREATE, EDIT] },
  // Gates the sales / inventory report sections on the Overview dashboard; the sidebar has no Reports page, so it is not offered as a menu.
  { key: 'reports', label: 'Reports', group: INSIGHTS, hidden: true, actions: [VIEW, EXPORT] },
  {
    key: 'ssr',
    label: 'SSR',
    group: INSIGHTS,
    actions: [VIEW, EXPORT, { key: 'view_cost', label: 'View cost/profit' }],
  },
  {
    key: 'claim_bonus',
    label: 'Claim Bonus',
    group: INSIGHTS,
    actions: [VIEW, EXPORT, { key: 'update', label: 'Mark as claimed' }, { key: 'view_cost', label: 'View CP/TP values' }],
  },
  {
    key: 'claim_discount',
    label: 'Claim Discount',
    group: INSIGHTS,
    actions: [VIEW, EXPORT, { key: 'update', label: 'Mark as claimed' }],
  },
  { key: 'acc_customer_ledger', label: 'Customer Ledger', group: FINANCE, actions: [VIEW, EXPORT] },
  { key: 'acc_vendor_ledger', label: 'Vendor Ledger', group: FINANCE, actions: [VIEW, EXPORT] },
  {
    key: 'acc_payments',
    label: 'Payments',
    group: FINANCE,
    actions: [VIEW, CREATE, { key: 'void', label: 'Void' }],
  },
  { key: 'acc_journal_entries', label: 'General Receipts', group: FINANCE, actions: [VIEW, CREATE, EDIT] },
  { key: 'acc_expenses', label: 'Expenses', group: FINANCE, actions: [VIEW, CREATE, EDIT] },
  // Main and sub expense categories; viewing the list itself needs only Expenses > View.
  { key: 'acc_expense_categories', label: 'Expense Categories', group: FINANCE, actions: [VIEW, CREATE, EDIT, DELETE] },
  { key: 'acc_general_ledger', label: 'Journal Ledger', group: FINANCE, actions: [VIEW, EXPORT] },
  { key: 'acc_loans', label: 'Loans', group: FINANCE, actions: [VIEW, CREATE, EDIT, EXPORT] },
  { key: 'acc_assets', label: 'Fixed Assets', group: FINANCE, actions: [VIEW, CREATE, EXPORT] },
  { key: 'acc_profit_loss', label: 'Profit & Loss', group: FINANCE, actions: [VIEW, EXPORT] },
  { key: 'acc_balance_sheet', label: 'Balance Sheet', group: FINANCE, actions: [VIEW, EXPORT] },
  { key: 'acc_cash_flow', label: 'Cash Flow', group: FINANCE, actions: [VIEW, EXPORT] },
  { key: 'branches', label: 'Branches', group: ADMIN, actions: [VIEW, CREATE, EDIT, DELETE] },
  { key: 'roles', label: 'Roles', group: ADMIN, actions: [VIEW, CREATE, EDIT, DELETE] },
  {
    key: 'users',
    label: 'Users',
    group: ADMIN,
    actions: [VIEW, CREATE, EDIT, { key: 'deactivate', label: 'Deactivate' }, DELETE],
  },
  { key: 'configurations', label: 'Configurations', group: ADMIN, actions: [VIEW, EDIT] },
  // A technical page (the list of permission names) that grants nothing by itself; admins reach it by URL.
  { key: 'permissions', label: 'Permission catalog', group: ADMIN, hidden: true, actions: [VIEW, CREATE, EDIT, DELETE] },
];

/** What `GET /permissions/modules` offers: the menus a role can be given. */
export const ROLE_EDITOR_MODULES: ModuleDef[] = MODULE_DEFINITIONS.filter((m) => !m.hidden);

/** Quick templates that pre-fill the matrix; editable afterwards. */
export const ROLE_TEMPLATES: Array<{ key: string; label: string; permissions: string[] }> = [
  {
    key: 'cashier',
    label: 'Cashier',
    permissions: [
      'dashboard:read',
      'customers:read',
      'customers:create',
      'locations:read',
      'locations:create',
      'products:read',
      'inventory:read',
      'sales:read',
      'sales:create',
      'sales:record_payment',
      'delivery_challan:read',
      'delivery_challan:create',
      'cash_receipt:read',
      'cash_receipt:create',
    ],
  },
  {
    key: 'order_booker',
    label: 'Order Booker',
    permissions: [
      'dashboard:read',
      'customers:read',
      'customers:create',
      'locations:read',
      'locations:create',
      'products:read',
      'inventory:read',
      'sales:read',
      'sales:create',
      'sales:record_payment',
      'pending_orders:read',
      'delivery_challan:read',
      'delivery_challan:create',
      'cash_receipt:read',
      'cash_receipt:create',
    ],
  },
  {
    key: 'store_keeper',
    label: 'Store keeper',
    permissions: [
      'dashboard:read',
      'products:read',
      'vendors:read',
      'manufacturers:read',
      'inventory:read',
      'inventory:adjust',
      'purchases:read',
      'purchases:create',
      'purchases:return',
    ],
  },
  {
    key: 'accountant',
    label: 'Accountant',
    permissions: [
      'dashboard:read',
      'reports:read',
      'reports:export',
      'ssr:read',
      'ssr:export',
      'ssr:view_cost',
      'claim_bonus:read',
      'claim_bonus:export',
      'claim_bonus:update',
      'claim_bonus:view_cost',
      'claim_discount:read',
      'claim_discount:export',
      'claim_discount:update',
      'sales:read',
      'sales:view_all',
      'process_orders:read',
      'purchases:read',
      ...MODULE_DEFINITIONS.filter((m) => m.key.startsWith('acc_')).flatMap((m) =>
        m.actions.map((a) => `${m.key}:${a.key}`),
      ),
    ],
  },
];

export const ALL_PERMISSION_KEYS: string[] = MODULE_DEFINITIONS.flatMap((m) =>
  m.actions.map((a) => `${m.key}:${a.key}`),
);
const ALL_KEY_SET = new Set(ALL_PERMISSION_KEYS);

export function isKnownKey(key: string): boolean {
  return ALL_KEY_SET.has(key);
}

/**
 * Any action ticked implies `read` (view) on the same module.
 * Without `read`, the other actions of that module are dropped.
 */
export function normalizePermissions(keys: Iterable<string>): string[] {
  const set = new Set(keys);
  const out = new Set<string>();
  for (const def of MODULE_DEFINITIONS) {
    const mine = def.actions.map((a) => `${def.key}:${a.key}`).filter((k) => set.has(k));
    if (mine.length > 0 && def.actions.some((a) => a.key === 'read')) {
      out.add(`${def.key}:read`);
    }
    mine.forEach((k) => out.add(k));
  }
  // Keep custom tenant-defined keys untouched.
  for (const k of set) {
    if (!ALL_KEY_SET.has(k) && !LEGACY_KEYS.has(k)) out.add(k);
  }
  return [...out];
}

/** Keys that predate the module matrix. Roles saved before it (permissionsVersion < 2) are expanded. */
const LEGACY_KEYS = new Set([
  'accounting:read',
  'accounting:create',
  'accounting:update',
  'accounting:post',
  'accounting:delete',
  'purchases:update',
  'purchases:delete',
  'sales:update',
  'sales:delete',
]);

const ACC_SUBS = MODULE_DEFINITIONS.filter((m) => m.key.startsWith('acc_'));

/**
 * Maps a pre-matrix role's keys onto the new vocabulary so nobody loses (or gains) access.
 * Pure and idempotent; applied at resolve time for roles with permissionsVersion < 2.
 */
export function expandLegacyPermissions(keys: string[]): string[] {
  const has = (k: string) => keys.includes(k);
  const out = new Set(keys.filter((k) => !LEGACY_KEYS.has(k)));

  if (keys.some((k) => k.endsWith(':read'))) out.add('dashboard:read');
  if (has('reports:read')) out.add('reports:export');

  if (has('products:update')) out.add('products:edit_prices');

  if (has('purchases:update')) {
    out.add('purchases:update');
    out.add('purchases:return');
    out.add('purchases:record_payment');
  }
  if (has('purchases:delete')) out.add('purchases:cancel');

  if (has('sales:update')) {
    out.add('sales:edit_return');
    out.add('sales:record_payment');
    out.add('sales:discount');
  }
  if (has('sales:delete')) out.add('sales:void');
  // Order Booker scoping arrived later: existing sales roles keep seeing every sale.
  if (has('sales:read')) {
    out.add('sales:view_all');
    out.add('sales:book_for_others');
  }

  if (has('accounting:read')) {
    for (const m of ACC_SUBS) {
      out.add(`${m.key}:read`);
      if (m.actions.some((a) => a.key === 'export')) out.add(`${m.key}:export`);
    }
  }
  if (has('accounting:create')) {
    out.add('acc_payments:create');
    out.add('acc_expenses:create');
    out.add('acc_expense_categories:create');
    out.add('acc_returns:create');
  }
  if (has('accounting:update')) {
    out.add('acc_expenses:update');
    out.add('acc_journal_entries:update');
    out.add('acc_loans:update');
    out.add('acc_expense_categories:update');
  }
  if (has('accounting:post')) out.add('acc_journal_entries:create');
  if (has('accounting:delete')) {
    out.add('acc_expense_categories:delete');
  }

  return normalizePermissions(out);
}
