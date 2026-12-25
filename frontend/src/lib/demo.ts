/**
 * Browser-storage demo backend for the Netlify preview.
 *
 * It mirrors the FastAPI API surface and business rules so every screen works without a server.
 * Data lives in localStorage for this browser only. The real production backend is in /backend.
 */
import { ApiError } from "./apiError";
import {
  addDays,
  currentMonthKey,
  diffDays,
  isValidBarcode,
  monthKeyFromIso,
  roundMoney,
  todayIST,
} from "./dates";
import type {
  AlertsResponse,
  AppSettings,
  AuthResponse,
  Batch,
  BatchCreateInput,
  BatchStatus,
  DashboardSummary,
  Lang,
  MonthlyReport,
  Product,
  ProductLookupResult,
  ReturnActionInput,
  ReturnableGroup,
  ReturnCreateInput,
  ReturnStatus,
  Role,
  Supplier,
  SupplierInput,
  SupplierReturn,
  Urgency,
  User,
  UserCreateInput,
  UserUpdateInput,
  WasteInput,
  WasteLog,
  WasteType,
} from "../types";

const DB_KEY = "eg_demo_db_v1";

interface RawUser {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  password: string;
  created_at: string;
}

interface RawProduct {
  id: number;
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  created_at: string;
}

interface RawBatch {
  id: number;
  product_id: number;
  supplier_id: number;
  quantity_received: number;
  quantity_remaining: number;
  cost_price: number;
  expiry_date: string;
  return_rule: "AFTER_EXPIRY" | "BEFORE_EXPIRY";
  return_window_days: number;
  refund_percentage: number;
  return_deadline: string;
  created_by: number;
  created_at: string;
  updated_at: string;
}

interface RawReturn {
  id: number;
  supplier_id: number;
  status: ReturnStatus;
  expected_refund: number;
  actual_refund_amount: number | null;
  notes: string | null;
  created_by: number;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  sent_by: number | null;
  refunded_at: string | null;
  refunded_by: number | null;
  cancelled_at: string | null;
}

interface RawReturnItem {
  id: number;
  return_id: number;
  batch_id: number;
  quantity: number;
  unit_cost: number;
  refund_percentage: number;
  expected_refund: number;
}

interface RawAlert {
  id: number;
  user_id: number;
  batch_id: number;
  type: "expiry" | "return_deadline";
  severity: "yellow" | "red";
  due_date: string;
  dedupe_key: string;
  read_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawWaste {
  id: number;
  batch_id: number;
  waste_type: WasteType;
  quantity: number;
  unit_cost: number;
  loss_amount: number;
  note: string | null;
  logged_by: number;
  created_at: string;
}

interface DemoDB {
  users: RawUser[];
  suppliers: Supplier[];
  products: RawProduct[];
  batches: RawBatch[];
  returns: RawReturn[];
  return_items: RawReturnItem[];
  alerts: RawAlert[];
  waste_logs: RawWaste[];
  settings: { red_days: number; yellow_days: number; updated_at: string };
  counters: Record<string, number>;
}

let memoryDb: DemoDB | null = null;
let memoryToken: string | null = null;
let memoryLang: Lang | null = null;

export function demoLang(): Lang | null {
  return memoryLang;
}

function isoNow(): string {
  return new Date().toISOString();
}

function fail(code: string, status = 400): never {
  throw new ApiError(code, code, status);
}

function nextId(db: DemoDB, key: string): number {
  db.counters[key] = (db.counters[key] || 0) + 1;
  return db.counters[key];
}

/* ------------------------------------------------------------------ seed */

function buildSeed(): DemoDB {
  const now = isoNow();
  const today = todayIST();
  const db: DemoDB = {
    users: [],
    suppliers: [],
    products: [],
    batches: [],
    returns: [],
    return_items: [],
    alerts: [],
    waste_logs: [],
    settings: { red_days: 3, yellow_days: 7, updated_at: now },
    counters: {},
  };

  const owner: RawUser = {
    id: nextId(db, "user"),
    username: "owner",
    full_name: "Ananya Rao",
    role: "owner",
    is_active: true,
    password: "Owner@1234",
    created_at: now,
  };
  const staff: RawUser = {
    id: nextId(db, "user"),
    username: "staff",
    full_name: "Ravi Kumar",
    role: "staff",
    is_active: true,
    password: "Staff@1234",
    created_at: now,
  };
  db.users.push(owner, staff);

  const addSupplier = (
    name: string,
    phone: string,
    rule: "AFTER_EXPIRY" | "BEFORE_EXPIRY",
    window: number,
    refund: number,
    notes: string,
  ): Supplier => {
    const supplier: Supplier = {
      id: nextId(db, "supplier"),
      name,
      phone,
      return_rule: rule,
      return_window_days: window,
      refund_percentage: refund,
      is_active: true,
      notes,
      created_at: now,
      updated_at: now,
    };
    db.suppliers.push(supplier);
    return supplier;
  };

  const lakshmi = addSupplier("Sri Lakshmi Distributors", "9876543210", "AFTER_EXPIRY", 15, 50, "Weekly pickup on Fridays");
  const sunrise = addSupplier("Sunrise Foods", "9845012345", "BEFORE_EXPIRY", 20, 60, "Returns collected before expiry");
  const carewell = addSupplier("CareWell Distributors", "9900123456", "AFTER_EXPIRY", 10, 50, "Call one day before pickup");

  const addBatch = (
    name: string,
    brand: string,
    category: string,
    barcode: string,
    supplier: Supplier,
    quantity: number,
    cost: number,
    expiryOffset: number,
  ): RawBatch => {
    const product: RawProduct = {
      id: nextId(db, "product"),
      barcode,
      name,
      brand,
      category,
      image_url: null,
      created_at: now,
    };
    db.products.push(product);
    const expiry = addDays(today, expiryOffset);
    const deadline = computeDeadline(expiry, supplier.return_rule, supplier.return_window_days);
    const batch: RawBatch = {
      id: nextId(db, "batch"),
      product_id: product.id,
      supplier_id: supplier.id,
      quantity_received: quantity,
      quantity_remaining: quantity,
      cost_price: roundMoney(cost),
      expiry_date: expiry,
      return_rule: supplier.return_rule,
      return_window_days: supplier.return_window_days,
      refund_percentage: supplier.refund_percentage,
      return_deadline: deadline,
      created_by: owner.id,
      created_at: now,
      updated_at: now,
    };
    db.batches.push(batch);
    return batch;
  };

  addBatch("Amul Butter 500g", "Amul", "Dairy", "8901262010016", lakshmi, 12, 240, 2);
  const tea = addBatch("Tata Tea Gold 500g", "Tata", "Beverages", "8901030512345", lakshmi, 20, 220, 6);
  const oil = addBatch("Fortune Sunflower Oil 1L", "Fortune", "Cooking Oil", "8906004860011", sunrise, 30, 140, 45);
  addBatch("Colgate Strong Teeth 200g", "Colgate", "Oral Care", "8901314010010", sunrise, 15, 95, 22);
  const parle = addBatch("Parle-G 800g", "Parle", "Biscuits", "8901719100015", lakshmi, 25, 50, 60);
  addBatch("Britannia Good Day 200g", "Britannia", "Biscuits", "8901063010012", carewell, 8, 30, -1);
  const handwash = addBatch("Dettol Handwash 200ml", "Dettol", "Personal Care", "8901396310018", carewell, 10, 160, 180);

  // Sent return awaiting refund (reserved from stock).
  const sentExpected = expectedRefund(5, oil.cost_price, oil.refund_percentage);
  oil.quantity_remaining -= 5;
  const sentReturn: RawReturn = {
    id: nextId(db, "return"),
    supplier_id: sunrise.id,
    status: "sent",
    expected_refund: sentExpected,
    actual_refund_amount: null,
    notes: "Handed over to the Sunrise route agent.",
    created_by: staff.id,
    created_at: now,
    updated_at: now,
    sent_at: now,
    sent_by: staff.id,
    refunded_at: null,
    refunded_by: null,
    cancelled_at: null,
  };
  db.returns.push(sentReturn);
  db.return_items.push({
    id: nextId(db, "return_item"),
    return_id: sentReturn.id,
    batch_id: oil.id,
    quantity: 5,
    unit_cost: oil.cost_price,
    refund_percentage: oil.refund_percentage,
    expected_refund: sentExpected,
  });

  // Refunded return in the current month with a small deduction.
  const refundExpected = expectedRefund(3, handwash.cost_price, handwash.refund_percentage);
  handwash.quantity_remaining -= 3;
  const refundedReturn: RawReturn = {
    id: nextId(db, "return"),
    supplier_id: carewell.id,
    status: "refunded",
    expected_refund: refundExpected,
    actual_refund_amount: 220,
    notes: "Supplier deducted ₹20 for opened stock.",
    created_by: owner.id,
    created_at: now,
    updated_at: now,
    sent_at: now,
    sent_by: owner.id,
    refunded_at: now,
    refunded_by: owner.id,
    cancelled_at: null,
  };
  db.returns.push(refundedReturn);
  db.return_items.push({
    id: nextId(db, "return_item"),
    return_id: refundedReturn.id,
    batch_id: handwash.id,
    quantity: 3,
    unit_cost: handwash.cost_price,
    refund_percentage: handwash.refund_percentage,
    expected_refund: refundExpected,
  });

  // Waste entries in the current month.
  tea.quantity_remaining -= 2;
  db.waste_logs.push({
    id: nextId(db, "waste"),
    batch_id: tea.id,
    waste_type: "damaged",
    quantity: 2,
    unit_cost: tea.cost_price,
    loss_amount: roundMoney(2 * tea.cost_price),
    note: "Packets torn while unloading.",
    logged_by: staff.id,
    created_at: now,
  });
  parle.quantity_remaining -= 1;
  db.waste_logs.push({
    id: nextId(db, "waste"),
    batch_id: parle.id,
    waste_type: "surplus",
    quantity: 1,
    unit_cost: parle.cost_price,
    loss_amount: roundMoney(parle.cost_price),
    note: "Opened display pack.",
    logged_by: staff.id,
    created_at: now,
  });

  syncAlerts(db);
  saveDb(db);
  return db;
}

/* --------------------------------------------------------------- storage */

function loadDb(): DemoDB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDB;
      if (parsed && parsed.users && parsed.batches && parsed.settings) {
        memoryDb = parsed;
        return parsed;
      }
    }
  } catch {
    // corrupted storage -> fall through to memory/seed
    if (memoryDb) return memoryDb;
  }
  if (memoryDb) return memoryDb;
  return buildSeed();
}

function saveDb(db: DemoDB): void {
  memoryDb = db;
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // private mode: memory only for this tab
  }
}

export function resetDemo(): void {
  memoryDb = null;
  memoryToken = null;
  try {
    localStorage.removeItem(DB_KEY);
  } catch {
    // ignore
  }
  buildSeed();
}

/* ---------------------------------------------------------------- tokens */

function getToken(): string | null {
  try {
    return localStorage.getItem("eg_token");
  } catch {
    return memoryToken;
  }
}

function issueToken(userId: number): string {
  const token = `demo-token-${userId}`;
  memoryToken = token;
  return token;
}

function currentUser(db: DemoDB): RawUser {
  const token = getToken();
  const match = token?.match(/^demo-token-(\d+)$/);
  if (!match) fail("NOT_AUTHENTICATED", 401);
  const user = db.users.find((u) => u.id === Number(match[1]));
  if (!user) fail("SESSION_EXPIRED", 401);
  if (!user.is_active) fail("ACCOUNT_DISABLED", 401);
  return user;
}

function requireOwner(db: DemoDB): RawUser {
  const user = currentUser(db);
  if (user.role !== "owner") fail("FORBIDDEN", 403);
  return user;
}

function publicUser(user: RawUser): User {
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
  };
}

/* ------------------------------------------------------------- rules */

function computeDeadline(expiry: string, rule: string, windowDays: number): string {
  return rule === "AFTER_EXPIRY" ? addDays(expiry, windowDays) : addDays(expiry, -windowDays);
}

function expectedRefund(quantity: number, costPrice: number, refundPercentage: number): number {
  return roundMoney((quantity * costPrice * refundPercentage) / 100);
}

function classifyDays(days: number, redDays: number, yellowDays: number): Urgency {
  if (days <= redDays) return "red";
  if (days <= yellowDays) return "yellow";
  return "green";
}

function rank(status: Urgency): number {
  return status === "red" ? 2 : status === "yellow" ? 1 : 0;
}

function worst(statuses: Urgency[]): Urgency {
  return statuses.reduce<Urgency>((acc, next) => (rank(next) > rank(acc) ? next : acc), "green");
}

interface BatchState {
  days_to_expiry: number;
  days_to_return: number;
  expiry_state: "expired" | Urgency;
  return_state: "open" | "closed";
  return_urgency: Urgency | null;
  status: BatchStatus;
  is_returnable: boolean;
  expected_refund_remaining: number;
}

function batchState(batch: RawBatch, settings: { red_days: number; yellow_days: number }): BatchState {
  const today = todayIST();
  const daysToExpiry = diffDays(today, batch.expiry_date);
  const daysToReturn = diffDays(today, batch.return_deadline);
  const expiryUrgency = classifyDays(daysToExpiry, settings.red_days, settings.yellow_days);
  const expiryState = daysToExpiry < 0 ? "expired" : expiryUrgency;
  const returnOpen = daysToReturn >= 0;
  const returnUrgency = returnOpen ? classifyDays(daysToReturn, settings.red_days, settings.yellow_days) : null;
  if (batch.quantity_remaining <= 0) {
    return {
      days_to_expiry: daysToExpiry,
      days_to_return: daysToReturn,
      expiry_state: expiryState,
      return_state: returnOpen ? "open" : "closed",
      return_urgency: returnUrgency,
      status: "closed",
      is_returnable: false,
      expected_refund_remaining: 0,
    };
  }
  const statuses: Urgency[] = [expiryUrgency];
  if (returnUrgency) statuses.push(returnUrgency);
  return {
    days_to_expiry: daysToExpiry,
    days_to_return: daysToReturn,
    expiry_state: expiryState,
    return_state: returnOpen ? "open" : "closed",
    return_urgency: returnUrgency,
    status: worst(statuses),
    is_returnable: returnOpen,
    expected_refund_remaining: expectedRefund(batch.quantity_remaining, batch.cost_price, batch.refund_percentage),
  };
}

/* ---------------------------------------------------------- serializers */

function productOf(db: DemoDB, batch: RawBatch): RawProduct {
  const product = db.products.find((p) => p.id === batch.product_id);
  if (!product) fail("PRODUCT_NOT_FOUND", 404);
  return product;
}

function supplierOf(db: DemoDB, id: number): Supplier {
  const supplier = db.suppliers.find((s) => s.id === id);
  if (!supplier) fail("SUPPLIER_NOT_FOUND", 404);
  return supplier;
}

function userOf(db: DemoDB, id: number | null): RawUser | null {
  if (id === null) return null;
  return db.users.find((u) => u.id === id) || null;
}

function newProduct(product: RawProduct): Product {
  return {
    id: product.id,
    barcode: product.barcode,
    name: product.name,
    brand: product.brand,
    category: product.category,
    image_url: product.image_url,
  };
}

function serializeBatch(db: DemoDB, batch: RawBatch): Batch {
  const product = productOf(db, batch);
  const supplier = supplierOf(db, batch.supplier_id);
  const state = batchState(batch, db.settings);
  return {
    id: batch.id,
    code: code(batch.id),
    product: newProduct(product),
    supplier: { id: supplier.id, name: supplier.name, is_active: supplier.is_active },
    quantity_received: batch.quantity_received,
    quantity_remaining: batch.quantity_remaining,
    cost_price: batch.cost_price,
    expiry_date: batch.expiry_date,
    return_deadline: batch.return_deadline,
    return_rule: batch.return_rule,
    return_window_days: batch.return_window_days,
    refund_percentage: batch.refund_percentage,
    expected_refund_remaining: state.expected_refund_remaining,
    days_to_expiry: state.days_to_expiry,
    days_to_return: state.days_to_return,
    expiry_state: state.expiry_state,
    return_state: state.return_state,
    return_urgency: state.return_urgency,
    status: state.status,
    is_returnable: state.is_returnable,
    created_at: batch.created_at,
  };
}

function code(id: number): string {
  return `B-${String(id).padStart(4, "0")}`;
}

function returnCode(id: number): string {
  return `R-${String(id).padStart(4, "0")}`;
}

function serializeReturn(db: DemoDB, ret: RawReturn): SupplierReturn {
  const supplier = supplierOf(db, ret.supplier_id);
  const items = db.return_items
    .filter((item) => item.return_id === ret.id)
    .map((item) => {
      const batch = db.batches.find((b) => b.id === item.batch_id);
      const product = batch ? db.products.find((p) => p.id === batch.product_id) : null;
      return {
        id: item.id,
        batch_id: item.batch_id,
        batch_code: code(item.batch_id),
        product_name: product?.name || "Unknown product",
        brand: product?.brand || null,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        refund_percentage: item.refund_percentage,
        expected_refund: item.expected_refund,
      };
    });
  return {
    id: ret.id,
    code: returnCode(ret.id),
    supplier: { id: supplier.id, name: supplier.name },
    status: ret.status,
    expected_refund: ret.expected_refund,
    actual_refund_amount: ret.actual_refund_amount,
    notes: ret.notes,
    items,
    total_units: items.reduce((sum, item) => sum + item.quantity, 0),
    created_at: ret.created_at,
    created_by_name: userOf(db, ret.created_by)?.full_name || null,
    sent_at: ret.sent_at,
    sent_by_name: userOf(db, ret.sent_by)?.full_name || null,
    refunded_at: ret.refunded_at,
    refunded_by_name: userOf(db, ret.refunded_by)?.full_name || null,
    cancelled_at: ret.cancelled_at,
  };
}

function serializeAlert(db: DemoDB, alert: RawAlert) {
  const batch = db.batches.find((b) => b.id === alert.batch_id);
  const product = batch ? db.products.find((p) => p.id === batch.product_id) : null;
  const supplier = batch ? db.suppliers.find((s) => s.id === batch.supplier_id) : null;
  return {
    id: alert.id,
    type: alert.type,
    severity: alert.severity,
    due_date: alert.due_date,
    days_left: diffDays(todayIST(), alert.due_date),
    batch_id: alert.batch_id,
    batch_code: code(alert.batch_id),
    product_name: product?.name || "Unknown product",
    brand: product?.brand || null,
    supplier_name: supplier?.name || "",
    quantity_remaining: batch?.quantity_remaining || 0,
    read_at: alert.read_at,
    is_read: alert.read_at !== null,
    created_at: alert.created_at,
  };
}

function serializeWaste(db: DemoDB, log: RawWaste): WasteLog {
  const batch = db.batches.find((b) => b.id === log.batch_id);
  const product = batch ? db.products.find((p) => p.id === batch.product_id) : null;
  return {
    id: log.id,
    batch_id: log.batch_id,
    batch_code: code(log.batch_id),
    product_name: product?.name || "Unknown product",
    brand: product?.brand || null,
    waste_type: log.waste_type,
    quantity: log.quantity,
    unit_cost: log.unit_cost,
    loss_amount: log.loss_amount,
    note: log.note,
    created_at: log.created_at,
    logged_by_name: userOf(db, log.logged_by)?.full_name || null,
  };
}

/* --------------------------------------------------------------- alerts */

function syncAlerts(db: DemoDB, userIds?: number[]): { created: number; updated: number; removed: number; total: number } {
  const today = todayIST();
  const now = isoNow();
  const activeUsers = db.users.filter((u) => u.is_active && (!userIds || userIds.includes(u.id)));

  const desired = new Map<string, { batchId: number; type: "expiry" | "return_deadline"; severity: "yellow" | "red"; dueDate: string }>();
  for (const batch of db.batches) {
    if (batch.quantity_remaining <= 0) continue;
    const daysExpiry = diffDays(today, batch.expiry_date);
    if (daysExpiry <= db.settings.yellow_days) {
      const severity = daysExpiry <= db.settings.red_days ? "red" : "yellow";
      const key = `expiry:${batch.id}:${batch.expiry_date}`;
      desired.set(key, { batchId: batch.id, type: "expiry", severity, dueDate: batch.expiry_date });
    }
    const daysReturn = diffDays(today, batch.return_deadline);
    if (daysReturn >= 0 && daysReturn <= db.settings.yellow_days) {
      const severity = daysReturn <= db.settings.red_days ? "red" : "yellow";
      const key = `return_deadline:${batch.id}:${batch.return_deadline}`;
      desired.set(key, { batchId: batch.id, type: "return_deadline", severity, dueDate: batch.return_deadline });
    }
  }

  const activeIds = new Set(activeUsers.map((u) => u.id));
  let created = 0;
  let updated = 0;
  let removed = 0;

  const wanted = new Set<string>();
  for (const uid of activeIds) {
    for (const key of desired.keys()) wanted.add(`${uid}|${key}`);
  }

  db.alerts = db.alerts.filter((alert) => {
    if (!activeIds.has(alert.user_id)) return true;
    if (!wanted.has(`${alert.user_id}|${alert.dedupe_key}`)) {
      removed += 1;
      return false;
    }
    return true;
  });

  for (const uid of activeIds) {
    for (const [key, spec] of desired) {
      const existing = db.alerts.find((a) => a.user_id === uid && a.dedupe_key === key);
      if (!existing) {
        db.alerts.push({
          id: nextId(db, "alert"),
          user_id: uid,
          batch_id: spec.batchId,
          type: spec.type,
          severity: spec.severity,
          due_date: spec.dueDate,
          dedupe_key: key,
          read_at: null,
          created_at: now,
          updated_at: now,
        });
        created += 1;
      } else if (existing.severity !== spec.severity) {
        existing.severity = spec.severity;
        existing.read_at = null;
        existing.updated_at = now;
        updated += 1;
      }
    }
  }
  return { created, updated, removed, total: activeIds.size * desired.size };
}

/* --------------------------------------------------------------- helpers */

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function monthRange(month: string): { startMs: number; endMs: number; startDate: string; endDate: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) fail("INVALID_MONTH", 422);
  const year = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) fail("INVALID_MONTH", 422);
  const startMs = Date.parse(`${year}-${pad(m)}-01T00:00:00+05:30`);
  const nextYear = m === 12 ? year + 1 : year;
  const nextMonth = m === 12 ? 1 : m + 1;
  const endMs = Date.parse(`${nextYear}-${pad(nextMonth)}-01T00:00:00+05:30`);
  return {
    startMs,
    endMs,
    startDate: `${year}-${pad(m)}-01`,
    endDate: `${nextYear}-${pad(nextMonth)}-01`,
  };
}

function buildMonthlyReport(db: DemoDB, month: string): MonthlyReport {
  const { startMs, endMs, startDate, endDate } = monthRange(month);
  const refunded = db.returns
    .filter((ret) => {
      if (ret.status !== "refunded" || !ret.refunded_at) return false;
      const t = Date.parse(ret.refunded_at);
      return t >= startMs && t < endMs;
    })
    .sort((a, b) => Date.parse(b.refunded_at || "") - Date.parse(a.refunded_at || ""));
  const waste = db.waste_logs
    .filter((log) => {
      const t = Date.parse(log.created_at);
      return t >= startMs && t < endMs;
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  const expectedRefunded = roundMoney(refunded.reduce((sum, r) => sum + r.expected_refund, 0));
  const recovered = roundMoney(refunded.reduce((sum, r) => sum + (r.actual_refund_amount || 0), 0));
  const lost = roundMoney(waste.reduce((sum, w) => sum + w.loss_amount, 0));
  const wasteByType: Record<WasteType, number> = { expired: 0, damaged: 0, surplus: 0 };
  for (const log of waste) wasteByType[log.waste_type] = roundMoney(wasteByType[log.waste_type] + log.loss_amount);

  return {
    month,
    period_start: startDate,
    period_end: endDate,
    recovered,
    expected_refunded: expectedRefunded,
    variance: roundMoney(recovered - expectedRefunded),
    lost,
    net: roundMoney(recovered - lost),
    refunded_count: refunded.length,
    waste_count: waste.length,
    waste_by_type: wasteByType,
    refunded_returns: refunded.map((r) => serializeReturn(db, r)),
    waste_logs: waste.map((w) => serializeWaste(db, w)),
  };
}

function normalizeText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

/* ----------------------------------------------------------------- API */

export const demoApi = {
  async login(username: string, password: string): Promise<AuthResponse> {
    const db = loadDb();
    const normalized = username.trim().toLowerCase();
    const user = db.users.find((u) => u.username === normalized);
    if (!user || user.password !== password) fail("INVALID_CREDENTIALS", 401);
    if (!user.is_active) fail("ACCOUNT_DISABLED", 403);
    syncAlerts(db, [user.id]);
    saveDb(db);
    return {
      access_token: issueToken(user.id),
      token_type: "bearer",
      user: publicUser(user),
    };
  },

  async me(): Promise<{ user: User }> {
    const db = loadDb();
    return { user: publicUser(currentUser(db)) };
  },

  async changePassword(current_password: string, new_password: string): Promise<{ ok: boolean }> {
    const db = loadDb();
    const user = currentUser(db);
    if (user.password !== current_password) fail("WRONG_PASSWORD", 400);
    if (current_password === new_password) fail("SAME_PASSWORD", 400);
    if (new_password.length < 8) fail("VALIDATION_ERROR", 422);
    user.password = new_password;
    saveDb(db);
    return { ok: true };
  },

  async listSuppliers(includeInactive = false): Promise<Supplier[]> {
    const db = loadDb();
    const user = currentUser(db);
    const visible =
      user.role === "owner" && includeInactive ? db.suppliers : db.suppliers.filter((s) => s.is_active);
    return [...visible].sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ ...s }));
  },

  async createSupplier(payload: SupplierInput): Promise<Supplier> {
    const db = loadDb();
    requireOwner(db);
    const name = payload.name.trim();
    if (db.suppliers.some((s) => s.name.toLowerCase() === name.toLowerCase())) fail("SUPPLIER_NAME_EXISTS", 409);
    const now = isoNow();
    const supplier: Supplier = {
      id: nextId(db, "supplier"),
      name,
      phone: normalizeText(payload.phone),
      return_rule: payload.return_rule,
      return_window_days: payload.return_window_days,
      refund_percentage: roundMoney(payload.refund_percentage),
      is_active: true,
      notes: normalizeText(payload.notes),
      created_at: now,
      updated_at: now,
    };
    db.suppliers.push(supplier);
    saveDb(db);
    return { ...supplier };
  },

  async updateSupplier(id: number, payload: Partial<SupplierInput>): Promise<Supplier> {
    const db = loadDb();
    requireOwner(db);
    const supplier = supplierOf(db, id);
    if (payload.name !== undefined) {
      const name = payload.name.trim();
      if (db.suppliers.some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) {
        fail("SUPPLIER_NAME_EXISTS", 409);
      }
      supplier.name = name;
    }
    if (payload.phone !== undefined) supplier.phone = normalizeText(payload.phone);
    if (payload.return_rule !== undefined) supplier.return_rule = payload.return_rule;
    if (payload.return_window_days !== undefined) supplier.return_window_days = payload.return_window_days;
    if (payload.refund_percentage !== undefined) supplier.refund_percentage = roundMoney(payload.refund_percentage);
    if (payload.notes !== undefined) supplier.notes = normalizeText(payload.notes);
    if (payload.is_active !== undefined) supplier.is_active = payload.is_active;
    supplier.updated_at = isoNow();
    saveDb(db);
    return { ...supplier };
  },

  async listBatches(
    params: { status?: string; supplier_id?: number; q?: string; include_closed?: boolean } = {},
  ): Promise<Batch[]> {
    const db = loadDb();
    currentUser(db);
    let rows = db.batches.filter((b) => (params.status === "closed" ? b.quantity_remaining <= 0 : params.include_closed || params.status ? true : b.quantity_remaining > 0));
    if (params.supplier_id) rows = rows.filter((b) => b.supplier_id === params.supplier_id);
    rows = [...rows].sort((a, b) => (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : a.id - b.id));
    let serialized = rows.map((b) => serializeBatch(db, b));
    if (params.status) serialized = serialized.filter((b) => b.status === params.status);
    const query = (params.q || "").trim().toLowerCase();
    if (query) {
      serialized = serialized.filter((b) =>
        [b.product.name, b.product.brand, b.product.barcode, b.supplier.name, b.code]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query),
      );
    }
    return serialized;
  },

  async getBatch(id: number): Promise<Batch> {
    const db = loadDb();
    currentUser(db);
    const batch = db.batches.find((b) => b.id === id);
    if (!batch) fail("BATCH_NOT_FOUND", 404);
    return serializeBatch(db, batch);
  },

  async createBatch(payload: BatchCreateInput): Promise<Batch> {
    const db = loadDb();
    const user = currentUser(db);
    const supplier = db.suppliers.find((s) => s.id === payload.supplier_id);
    if (!supplier) fail("SUPPLIER_NOT_FOUND", 404);
    if (!supplier.is_active) fail("SUPPLIER_INACTIVE", 409);

    const data = payload.product;
    const name = data.name.trim();
    const barcode = normalizeText(data.barcode);
    let product: RawProduct | undefined;
    if (data.id) {
      product = db.products.find((p) => p.id === data.id);
      if (!product) fail("PRODUCT_NOT_FOUND", 404);
    } else if (barcode) {
      product = db.products.find((p) => p.barcode === barcode);
    } else {
      product = db.products.find((p) => p.name.toLowerCase() === name.toLowerCase() && !p.barcode);
    }
    const now = isoNow();
    if (product) {
      if (barcode && barcode !== product.barcode) {
        if (db.products.some((p) => p.barcode === barcode && p.id !== product!.id)) fail("BARCODE_IN_USE", 409);
        product.barcode = barcode;
      }
      product.name = name;
      product.brand = normalizeText(data.brand);
      product.category = normalizeText(data.category);
      product.image_url = normalizeText(data.image_url);
    } else {
      product = {
        id: nextId(db, "product"),
        barcode,
        name,
        brand: normalizeText(data.brand),
        category: normalizeText(data.category),
        image_url: normalizeText(data.image_url),
        created_at: now,
      };
      db.products.push(product);
    }

    const batch: RawBatch = {
      id: nextId(db, "batch"),
      product_id: product.id,
      supplier_id: supplier.id,
      quantity_received: payload.quantity,
      quantity_remaining: payload.quantity,
      cost_price: roundMoney(payload.cost_price),
      expiry_date: payload.expiry_date,
      return_rule: supplier.return_rule,
      return_window_days: supplier.return_window_days,
      refund_percentage: supplier.refund_percentage,
      return_deadline: computeDeadline(payload.expiry_date, supplier.return_rule, supplier.return_window_days),
      created_by: user.id,
      created_at: now,
      updated_at: now,
    };
    db.batches.push(batch);
    syncAlerts(db);
    saveDb(db);
    return serializeBatch(db, batch);
  },

  async lookupBarcode(barcode: string): Promise<ProductLookupResult> {
    const db = loadDb();
    currentUser(db);
    const cleaned = barcode.trim();
    if (!isValidBarcode(cleaned)) fail("INVALID_BARCODE", 422);
    const local = db.products.find((p) => p.barcode === cleaned);
    if (local) {
      return { found: true, source: "local", product: newProduct(local) };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleaned)}.json?fields=product_name,brands,categories,image_front_small_url`;
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      clearTimeout(timer);
      if (!response.ok) return { found: false, source: "none", product: null };
      const data = (await response.json()) as {
        status?: number;
        product?: {
          product_name?: string;
          brands?: string;
          categories?: string;
          image_front_small_url?: string;
        };
      };
      const name = normalizeText(data.product?.product_name);
      if (data.status !== 1 || !name) return { found: false, source: "none", product: null };
      const brand = normalizeText((data.product?.brands || "").split(",")[0]);
      const category = normalizeText((data.product?.categories || "").split(",")[0]);
      return {
        found: true,
        source: "openfoodfacts",
        product: {
          id: null,
          name,
          brand,
          category,
          barcode: cleaned,
          image_url: normalizeText(data.product?.image_front_small_url),
        },
      };
    } catch {
      return { found: false, source: "none", product: null };
    }
  },

  async listReturnable(): Promise<ReturnableGroup[]> {
    const db = loadDb();
    currentUser(db);
    const today = todayIST();
    const rows = db.batches
      .filter((b) => b.quantity_remaining > 0 && b.return_deadline >= today)
      .sort((a, b) => (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : a.id - b.id));
    const groups = new Map<number, ReturnableGroup>();
    for (const batch of rows) {
      const serialized = serializeBatch(db, batch);
      if (!serialized.is_returnable) continue;
      const supplier = supplierOf(db, batch.supplier_id);
      let group = groups.get(supplier.id);
      if (!group) {
        group = { supplier: { ...supplier }, batches: [], expected_refund_total: 0, total_units: 0 };
        groups.set(supplier.id, group);
      }
      group.batches.push(serialized);
      group.expected_refund_total = roundMoney(group.expected_refund_total + serialized.expected_refund_remaining);
      group.total_units += serialized.quantity_remaining;
    }
    return [...groups.values()].sort((a, b) => a.supplier.name.toLowerCase().localeCompare(b.supplier.name.toLowerCase()));
  },

  async listReturns(status?: string): Promise<SupplierReturn[]> {
    const db = loadDb();
    currentUser(db);
    return db.returns
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.id - a.id)
      .map((r) => serializeReturn(db, r));
  },

  async createReturn(payload: ReturnCreateInput): Promise<SupplierReturn> {
    const db = loadDb();
    const user = currentUser(db);
    const supplier = supplierOf(db, payload.supplier_id);
    if (new Set(payload.items.map((i) => i.batch_id)).size !== payload.items.length) fail("VALIDATION_ERROR", 422);
    const today = todayIST();
    const now = isoNow();
    const lines: { batch: RawBatch; quantity: number; expected: number }[] = [];
    let total = 0;
    for (const requested of [...payload.items].sort((a, b) => a.batch_id - b.batch_id)) {
      const batch = db.batches.find((b) => b.id === requested.batch_id);
      if (!batch) fail("BATCH_NOT_FOUND", 404);
      if (batch.supplier_id !== supplier.id) fail("BATCH_SUPPLIER_MISMATCH", 409);
      if (requested.quantity > batch.quantity_remaining) fail("INSUFFICIENT_QUANTITY", 409);
      if (batch.quantity_remaining <= 0 || batch.return_deadline < today) fail("BATCH_NOT_RETURNABLE", 409);
      const lineExpected = expectedRefund(requested.quantity, batch.cost_price, batch.refund_percentage);
      lines.push({ batch, quantity: requested.quantity, expected: lineExpected });
      total = roundMoney(total + lineExpected);
    }
    const ret: RawReturn = {
      id: nextId(db, "return"),
      supplier_id: supplier.id,
      status: "draft",
      expected_refund: total,
      actual_refund_amount: null,
      notes: normalizeText(payload.notes),
      created_by: user.id,
      created_at: now,
      updated_at: now,
      sent_at: null,
      sent_by: null,
      refunded_at: null,
      refunded_by: null,
      cancelled_at: null,
    };
    db.returns.push(ret);
    for (const line of lines) {
      line.batch.quantity_remaining -= line.quantity;
      db.return_items.push({
        id: nextId(db, "return_item"),
        return_id: ret.id,
        batch_id: line.batch.id,
        quantity: line.quantity,
        unit_cost: line.batch.cost_price,
        refund_percentage: line.batch.refund_percentage,
        expected_refund: line.expected,
      });
    }
    syncAlerts(db);
    saveDb(db);
    return serializeReturn(db, ret);
  },

  async updateReturn(id: number, payload: ReturnActionInput): Promise<SupplierReturn> {
    const db = loadDb();
    const user = currentUser(db);
    const ret = db.returns.find((r) => r.id === id);
    if (!ret) fail("RETURN_NOT_FOUND", 404);
    const now = isoNow();
    if (payload.action === "send") {
      if (ret.status !== "draft") fail("INVALID_RETURN_STATE", 409);
      ret.status = "sent";
      ret.sent_at = now;
      ret.sent_by = user.id;
      ret.updated_at = now;
      if (payload.notes !== undefined) ret.notes = normalizeText(payload.notes);
      saveDb(db);
      return serializeReturn(db, ret);
    }
    if (payload.action === "cancel") {
      if (ret.status !== "draft") fail("INVALID_RETURN_STATE", 409);
      for (const item of db.return_items.filter((i) => i.return_id === ret.id)) {
        const batch = db.batches.find((b) => b.id === item.batch_id);
        if (batch) batch.quantity_remaining += item.quantity;
      }
      ret.status = "cancelled";
      ret.cancelled_at = now;
      ret.updated_at = now;
      if (payload.notes !== undefined) ret.notes = normalizeText(payload.notes);
      syncAlerts(db);
      saveDb(db);
      return serializeReturn(db, ret);
    }
    // refund
    if (user.role !== "owner") fail("FORBIDDEN", 403);
    if (ret.status !== "sent") fail("INVALID_RETURN_STATE", 409);
    if (payload.actual_refund_amount === undefined || payload.actual_refund_amount === null) {
      fail("ACTUAL_AMOUNT_REQUIRED", 422);
    }
    ret.status = "refunded";
    ret.actual_refund_amount = roundMoney(payload.actual_refund_amount);
    ret.refunded_at = now;
    ret.refunded_by = user.id;
    ret.updated_at = now;
    if (payload.notes !== undefined) ret.notes = normalizeText(payload.notes);
    saveDb(db);
    return serializeReturn(db, ret);
  },

  async listWaste(month?: string): Promise<WasteLog[]> {
    const db = loadDb();
    currentUser(db);
    let logs = [...db.waste_logs];
    if (month) {
      monthRange(month);
      logs = logs.filter((log) => monthKeyFromIso(log.created_at) === month);
    }
    return logs
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)
      .slice(0, 500)
      .map((log) => serializeWaste(db, log));
  },

  async createWaste(payload: WasteInput): Promise<WasteLog> {
    const db = loadDb();
    const user = currentUser(db);
    const batch = db.batches.find((b) => b.id === payload.batch_id);
    if (!batch) fail("BATCH_NOT_FOUND", 404);
    if (payload.quantity > batch.quantity_remaining) fail("INSUFFICIENT_QUANTITY", 409);
    batch.quantity_remaining -= payload.quantity;
    batch.updated_at = isoNow();
    const log: RawWaste = {
      id: nextId(db, "waste"),
      batch_id: batch.id,
      waste_type: payload.waste_type,
      quantity: payload.quantity,
      unit_cost: batch.cost_price,
      loss_amount: roundMoney(payload.quantity * batch.cost_price),
      note: normalizeText(payload.note),
      logged_by: user.id,
      created_at: isoNow(),
    };
    db.waste_logs.push(log);
    syncAlerts(db);
    saveDb(db);
    return serializeWaste(db, log);
  },

  async listAlerts(unreadOnly = false): Promise<AlertsResponse> {
    const db = loadDb();
    const user = currentUser(db);
    const today = todayIST();
    const own = db.alerts.filter((a) => a.user_id === user.id);
    const unread = own.filter((a) => a.read_at === null).length;
    const filtered = unreadOnly ? own.filter((a) => a.read_at === null) : own;
    filtered.sort((a, b) => {
      const ar = a.read_at === null ? 0 : 1;
      const br = b.read_at === null ? 0 : 1;
      if (ar !== br) return ar - br;
      const as = a.severity === "red" ? 0 : 1;
      const bs = b.severity === "red" ? 0 : 1;
      if (as !== bs) return as - bs;
      const ad = diffDays(today, a.due_date);
      const bd = diffDays(today, b.due_date);
      if (ad !== bd) return ad - bd;
      return a.id - b.id;
    });
    return { alerts: filtered.map((a) => serializeAlert(db, a)), unread_count: unread };
  },

  async markAlertRead(id: number): Promise<{ ok: boolean; unread_count: number }> {
    const db = loadDb();
    const user = currentUser(db);
    const alert = db.alerts.find((a) => a.id === id && a.user_id === user.id);
    if (!alert) fail("ALERT_NOT_FOUND", 404);
    if (alert.read_at === null) {
      alert.read_at = isoNow();
      saveDb(db);
    }
    return { ok: true, unread_count: db.alerts.filter((a) => a.user_id === user.id && a.read_at === null).length };
  },

  async markAllAlertsRead(): Promise<{ ok: boolean; unread_count: number }> {
    const db = loadDb();
    const user = currentUser(db);
    const now = isoNow();
    for (const alert of db.alerts) {
      if (alert.user_id === user.id && alert.read_at === null) alert.read_at = now;
    }
    saveDb(db);
    return { ok: true, unread_count: 0 };
  },

  async runAlertCheck(): Promise<{ ok: boolean; created: number; updated: number; removed: number; total: number }> {
    const db = loadDb();
    requireOwner(db);
    const result = syncAlerts(db);
    saveDb(db);
    return { ok: true, ...result };
  },

  async getReport(month?: string): Promise<MonthlyReport> {
    const db = loadDb();
    requireOwner(db);
    return buildMonthlyReport(db, month || currentMonthKey());
  },

  async getDashboard(): Promise<DashboardSummary> {
    const db = loadDb();
    const user = currentUser(db);
    const today = todayIST();
    const active = db.batches.filter((b) => b.quantity_remaining > 0);
    const counts = { red: 0, yellow: 0, green: 0 };
    let expired = 0;
    let returnableBatches = 0;
    let returnableExpected = 0;
    for (const batch of active) {
      const state = batchState(batch, db.settings);
      counts[state.status as Urgency] += 1;
      if (state.expiry_state === "expired") expired += 1;
      if (state.is_returnable) {
        returnableBatches += 1;
        returnableExpected += state.expected_refund_remaining;
      }
    }
    const openReturns = db.returns.filter((r) => r.status === "draft" || r.status === "sent");
    const openExpected = openReturns.reduce((sum, r) => sum + r.expected_refund, 0);
    const summary: DashboardSummary = {
      red: counts.red,
      yellow: counts.yellow,
      green: counts.green,
      active_batches: active.length,
      expired_count: expired,
      returnable_batches: returnableBatches,
      open_returns: openReturns.length,
      expected_refund_total: roundMoney(returnableExpected + openExpected),
      unread_alerts: db.alerts.filter((a) => a.user_id === user.id && a.read_at === null).length,
      thresholds: { red_days: db.settings.red_days, yellow_days: db.settings.yellow_days },
    };
    if (user.role === "owner") {
      const report = buildMonthlyReport(db, currentMonthKey());
      summary.month = report.month;
      summary.month_recovered = report.recovered;
      summary.month_lost = report.lost;
      summary.month_net = report.net;
    }
    void today;
    return summary;
  },

  async getSettings(): Promise<AppSettings> {
    const db = loadDb();
    currentUser(db);
    return { red_days: db.settings.red_days, yellow_days: db.settings.yellow_days, updated_at: db.settings.updated_at };
  },

  async updateSettings(payload: { red_days: number; yellow_days: number }): Promise<AppSettings> {
    const db = loadDb();
    requireOwner(db);
    if (payload.red_days < 0 || payload.red_days > 59 || payload.yellow_days > 60 || payload.yellow_days <= payload.red_days) {
      fail("VALIDATION_ERROR", 422);
    }
    db.settings.red_days = payload.red_days;
    db.settings.yellow_days = payload.yellow_days;
    db.settings.updated_at = isoNow();
    syncAlerts(db);
    saveDb(db);
    return { red_days: db.settings.red_days, yellow_days: db.settings.yellow_days, updated_at: db.settings.updated_at };
  },

  async listUsers(): Promise<User[]> {
    const db = loadDb();
    requireOwner(db);
    return [...db.users].sort((a, b) => a.id - b.id).map(publicUser);
  },

  async createUser(payload: UserCreateInput): Promise<User> {
    const db = loadDb();
    requireOwner(db);
    const username = payload.username.trim().toLowerCase();
    if (!/^[a-zA-Z0-9._@-]{3,40}$/.test(payload.username.trim())) fail("VALIDATION_ERROR", 422);
    if (payload.full_name.trim().length < 2) fail("VALIDATION_ERROR", 422);
    if (payload.password.length < 8) fail("VALIDATION_ERROR", 422);
    if (db.users.some((u) => u.username === username)) fail("USERNAME_EXISTS", 409);
    const user: RawUser = {
      id: nextId(db, "user"),
      username,
      full_name: payload.full_name.trim(),
      role: payload.role,
      is_active: true,
      password: payload.password,
      created_at: isoNow(),
    };
    db.users.push(user);
    syncAlerts(db, [user.id]);
    saveDb(db);
    return publicUser(user);
  },

  async updateUser(id: number, payload: UserUpdateInput): Promise<User> {
    const db = loadDb();
    requireOwner(db);
    const user = db.users.find((u) => u.id === id);
    if (!user) fail("USER_NOT_FOUND", 404);
    const newRole = payload.role ?? user.role;
    const newActive = payload.is_active ?? user.is_active;
    if (user.role === "owner" && user.is_active && (newRole !== "owner" || !newActive)) {
      const otherOwners = db.users.filter((u) => u.id !== user.id && u.role === "owner" && u.is_active).length;
      if (otherOwners === 0) fail("LAST_OWNER", 409);
    }
    if (payload.full_name !== undefined) user.full_name = payload.full_name.trim();
    if (payload.role !== undefined) user.role = payload.role;
    if (payload.is_active !== undefined) user.is_active = payload.is_active;
    if (payload.new_password) {
      if (payload.new_password.length < 8) fail("VALIDATION_ERROR", 422);
      user.password = payload.new_password;
    }
    syncAlerts(db, [user.id]);
    saveDb(db);
    return publicUser(user);
  },

  // called by settings reset
  _reset(): void {
    resetDemo();
  },
};

// Silence unused import warning while keeping helper available for tests.
export const _demoInternals = { buildMonthlyReport, monthKeyFromIso };
