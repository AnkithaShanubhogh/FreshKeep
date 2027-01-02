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
  Donation,
  DonationActionInput,
  DonationCreateInput,
  DonationEvent,
  DonationSource,
  DonationStatus,
  DonationUnit,
  FoodType,
  Lang,
  MeResponse,
  MonthlyReport,
  Ngo,
  NgoAccountInput,
  NgoDonationActionInput,
  NgoGeocodeResult,
  NgoInput,
  NgoListParams,
  NgoProfileInput,
  Product,
  ProductLookupResult,
  RegisterInput,
  ReturnActionInput,
  ReturnableGroup,
  ReturnCreateInput,
  ReturnStatus,
  Role,
  SettingsUpdateInput,
  ShopProfile,
  StoreType,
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

const FOOD_TYPES: FoodType[] = ["packaged", "cooked", "bakery", "produce", "dairy", "other"];
const STORE_TYPES: StoreType[] = ["produce", "grocery", "restaurant"];
const DONATION_UNITS: DonationUnit[] = ["units", "packs", "meals", "kg"];
const DONATION_STATUSES: DonationStatus[] = ["requested", "scheduled", "completed", "declined", "cancelled"];
const PHONE_RE = /^\+?[0-9][0-9\s\-()]{6,24}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface RawUser {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  password: string;
  created_at: string;
  ngo_id?: number | null;
}

interface RawProduct {
  id: number;
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  is_food: boolean;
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

interface RawNgo {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string | null;
  address_line: string;
  area: string | null;
  city: string;
  district: string | null;
  state: string;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  accepted_food_types: FoodType[];
  pickup_hours: string | null;
  notes: string | null;
  is_active: boolean;
  accepting_donations: boolean;
  is_verified: boolean;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

interface RawDonationEvent {
  id: number;
  donation_id: number;
  action: string;
  actor_id: number | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

interface RawDonation {
  id: number;
  source: DonationSource;
  status: DonationStatus;
  batch_id: number | null;
  ngo_id: number;
  food_name: string;
  brand: string | null;
  food_type: FoodType;
  quantity: number;
  unit: DonationUnit;
  best_before_at: string;
  pickup_window_start: string;
  pickup_window_end: string;
  pickup_address: string;
  contact_name: string;
  contact_phone: string;
  notes: string | null;
  safety_confirmed: boolean;
  estimated_value: number | null;
  decline_reason: string | null;
  pickup_at: string | null;
  scheduled_at: string | null;
  scheduled_by: number | null;
  completed_at: string | null;
  completed_by: number | null;
  declined_at: string | null;
  declined_by: number | null;
  cancelled_at: string | null;
  cancelled_by: number | null;
  created_by: number;
  created_at: string;
  updated_at: string;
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
  ngos: RawNgo[];
  donations: RawDonation[];
  donation_events: RawDonationEvent[];
  settings: {
    red_days: number;
    yellow_days: number;
    business_name: string;
    store_type: StoreType;
    city: string | null;
    updated_at: string;
  };
  counters: Record<string, number>;
}

interface SeedNgo {
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address_line: string;
  area: string;
  city: string;
  district: string;
  pincode: string;
  latitude: number;
  longitude: number;
  accepted_food_types: FoodType[];
  pickup_hours: string;
  notes: string;
  is_verified: boolean;
}

// Sample NGOs around Udupi and Mangaluru districts. Contacts are fictional demo data.
const DEMO_NGOS: SeedNgo[] = [
  {
    name: "Annapoorna Meal Trust",
    contact_person: "Sneha Kamath",
    phone: "9000000001",
    email: "hello@annapoorna.example",
    address_line: "Near Kadiyali Bus Stand, Kadiyali",
    area: "Kadiyali",
    city: "Udupi",
    district: "Udupi",
    pincode: "576101",
    latitude: 13.3409,
    longitude: 74.7421,
    accepted_food_types: ["packaged", "cooked", "bakery", "produce", "dairy"],
    pickup_hours: "8:00 AM - 8:00 PM",
    notes: "Accepts surplus meals and near-expiry packaged food. Pickup van available on call.",
    is_verified: true,
  },
  {
    name: "Manipal Student Food Share",
    contact_person: "Rohan Shetty",
    phone: "9000000002",
    email: "care@manipalfoodshare.example",
    address_line: "Tiger Circle Road, Eshwar Nagar",
    area: "Manipal",
    city: "Udupi",
    district: "Udupi",
    pincode: "576104",
    latitude: 13.3525,
    longitude: 74.7856,
    accepted_food_types: ["packaged", "cooked", "bakery", "produce"],
    pickup_hours: "9:00 AM - 9:00 PM",
    notes: "Hostel and student kitchen surplus is collected every evening.",
    is_verified: true,
  },
  {
    name: "Kundapura Coastal Food Aid",
    contact_person: "Divya Poojary",
    phone: "9000000003",
    email: "team@coastalfoodaid.example",
    address_line: "Main Road, Near Gandhi Park",
    area: "Kundapura",
    city: "Kundapura",
    district: "Udupi",
    pincode: "576201",
    latitude: 13.6267,
    longitude: 74.6902,
    accepted_food_types: ["packaged", "cooked", "produce"],
    pickup_hours: "9:00 AM - 6:00 PM",
    notes: "Serves coastal fishing families. Call before 4 PM for same-day pickup.",
    is_verified: false,
  },
  {
    name: "Karkala Grama Seva Trust",
    contact_person: "Ganesh Hegde",
    phone: "9000000004",
    email: "gramaseva@karkala.example",
    address_line: "Car Street, Near Clock Tower",
    area: "Karkala",
    city: "Karkala",
    district: "Udupi",
    pincode: "574104",
    latitude: 13.2144,
    longitude: 74.9923,
    accepted_food_types: ["packaged", "produce", "dairy"],
    pickup_hours: "8:30 AM - 5:30 PM",
    notes: "Temple and ration distribution centre. Packaged and dairy items preferred.",
    is_verified: false,
  },
  {
    name: "Mangaluru Food Bank",
    contact_person: "Farhan Ahmed",
    phone: "9000000005",
    email: "connect@mangalurufoodbank.example",
    address_line: "Near City Bus Stand, Hampankatta",
    area: "Hampankatta",
    city: "Mangaluru",
    district: "Dakshina Kannada",
    pincode: "575001",
    latitude: 12.9141,
    longitude: 74.856,
    accepted_food_types: ["packaged", "cooked", "bakery", "produce", "dairy", "other"],
    pickup_hours: "7:00 AM - 10:00 PM",
    notes: "Large volunteer network with refrigerated pickup for cooked food.",
    is_verified: true,
  },
  {
    name: "Surathkal Share-a-Meal",
    contact_person: "Meera Nayak",
    phone: "9000000006",
    email: "shareameal@surathkal.example",
    address_line: "NITK Main Gate Road, Idya",
    area: "Surathkal",
    city: "Mangaluru",
    district: "Dakshina Kannada",
    pincode: "575014",
    latitude: 13.0068,
    longitude: 74.7943,
    accepted_food_types: ["packaged", "cooked", "bakery"],
    pickup_hours: "10:00 AM - 9:00 PM",
    notes: "Collects cooked meals and bakery surplus around Surathkal and Kulai.",
    is_verified: true,
  },
  {
    name: "Moodbidri Annadana Foundation",
    contact_person: "Prakash Jain",
    phone: "9000000007",
    email: "annadana@moodbidri.example",
    address_line: "Near Jain Math, Moodbidri Main Road",
    area: "Moodbidri",
    city: "Moodbidri",
    district: "Dakshina Kannada",
    pincode: "574227",
    latitude: 13.069,
    longitude: 74.995,
    accepted_food_types: ["packaged", "cooked", "dairy"],
    pickup_hours: "8:00 AM - 7:00 PM",
    notes: "Runs a daily community kitchen. No raw produce.",
    is_verified: false,
  },
  {
    name: "Puttur Helping Hands",
    contact_person: "Shruthi Rai",
    phone: "9000000008",
    email: "helpinghands@puttur.example",
    address_line: "Main Road, Near Private Bus Stand",
    area: "Puttur",
    city: "Puttur",
    district: "Dakshina Kannada",
    pincode: "574201",
    latitude: 12.759,
    longitude: 75.201,
    accepted_food_types: ["packaged", "produce", "bakery"],
    pickup_hours: "9:00 AM - 6:00 PM",
    notes: "Village outreach team. Packaged groceries and bakery items only.",
    is_verified: false,
  },
];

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

function addSeedNgos(db: DemoDB, ownerId: number, now: string): void {
  const created: RawNgo[] = DEMO_NGOS.map((item) => ({
    id: nextId(db, "ngo"),
    name: item.name,
    contact_person: item.contact_person,
    phone: item.phone,
    email: item.email,
    address_line: item.address_line,
    area: item.area,
    city: item.city,
    district: item.district,
    state: "Karnataka",
    pincode: item.pincode,
    latitude: item.latitude,
    longitude: item.longitude,
    accepted_food_types: [...item.accepted_food_types],
    pickup_hours: item.pickup_hours,
    notes: item.notes,
    is_active: true,
    accepting_donations: true,
    is_verified: item.is_verified,
    created_by: ownerId,
    created_at: now,
    updated_at: now,
  }));
  db.ngos.push(...created);
  if (created[0] && !db.users.some((u) => u.role === "ngo")) {
    db.users.push({
      id: nextId(db, "user"),
      username: "ngo",
      full_name: created[0].name,
      role: "ngo",
      is_active: true,
      password: "Ngo@1234",
      created_at: now,
      ngo_id: created[0].id,
    });
  }
}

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
    ngos: [],
    donations: [],
    donation_events: [],
    settings: {
      red_days: 3,
      yellow_days: 7,
      business_name: "Rao General Store",
      store_type: "grocery",
      city: "Udupi",
      updated_at: now,
    },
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
    ngo_id: null,
  };
  const staff: RawUser = {
    id: nextId(db, "user"),
    username: "staff",
    full_name: "Ravi Kumar",
    role: "staff",
    is_active: true,
    password: "Staff@1234",
    created_at: now,
    ngo_id: null,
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
    isFood = true,
  ): RawBatch => {
    const product: RawProduct = {
      id: nextId(db, "product"),
      barcode,
      name,
      brand,
      category,
      image_url: null,
      is_food: isFood,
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
  addBatch("Colgate Strong Teeth 200g", "Colgate", "Oral Care", "8901314010010", sunrise, 15, 95, 22, false);
  const parle = addBatch("Parle-G 800g", "Parle", "Biscuits", "8901719100015", lakshmi, 25, 50, 60);
  addBatch("Britannia Good Day 200g", "Britannia", "Biscuits", "8901063010012", carewell, 8, 30, -1);
  const handwash = addBatch("Dettol Handwash 200ml", "Dettol", "Personal Care", "8901396310018", carewell, 10, 160, 180, false);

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

  addSeedNgos(db, owner.id, now);
  syncAlerts(db);
  saveDb(db);
  return db;
}

/* --------------------------------------------------------------- storage */

const SEED_NON_FOOD_BARCODES = new Set(["8901314010010", "8901396310018"]);

/** Additive migration for demo databases saved before donations were introduced. */
function migrateDb(db: DemoDB): boolean {
  let changed = false;
  if (!db.counters) {
    db.counters = {};
    changed = true;
  }
  if (!Array.isArray(db.ngos)) {
    db.ngos = [];
    changed = true;
  }
  if (!Array.isArray(db.donations)) {
    db.donations = [];
    changed = true;
  }
  if (!Array.isArray(db.donation_events)) {
    db.donation_events = [];
    changed = true;
  }
  if (!db.settings.business_name) {
    db.settings.business_name = "Rao General Store";
    changed = true;
  }
  if (!STORE_TYPES.includes(db.settings.store_type)) {
    db.settings.store_type = "grocery";
    changed = true;
  }
  if (db.settings.city === undefined) {
    db.settings.city = "Udupi";
    changed = true;
  }
  for (const user of db.users) {
    if (user.ngo_id === undefined) {
      user.ngo_id = null;
      changed = true;
    }
  }
  for (const product of db.products) {
    if (typeof product.is_food !== "boolean") {
      product.is_food = !(
        SEED_NON_FOOD_BARCODES.has(product.barcode || "") ||
        product.name === "Colgate Strong Teeth 200g" ||
        product.name === "Dettol Handwash 200ml"
      );
      changed = true;
    }
  }
  if (db.ngos.length === 0) {
    const owner = db.users.find((u) => u.role === "owner") || db.users[0];
    if (owner) {
      addSeedNgos(db, owner.id, isoNow());
      changed = true;
    }
  } else if (!db.users.some((u) => u.role === "ngo")) {
    db.users.push({
      id: nextId(db, "user"),
      username: "ngo",
      full_name: db.ngos[0].name,
      role: "ngo",
      is_active: true,
      password: "Ngo@1234",
      created_at: isoNow(),
      ngo_id: db.ngos[0].id,
    });
    changed = true;
  }
  return changed;
}

function loadDb(): DemoDB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDB;
      if (parsed && parsed.users && parsed.batches && parsed.settings) {
        const changed = migrateDb(parsed);
        memoryDb = parsed;
        if (changed) saveDb(parsed);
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

function requireShop(db: DemoDB): RawUser {
  const user = currentUser(db);
  if (user.role === "ngo") fail("FORBIDDEN", 403);
  return user;
}

function requireNgoUser(db: DemoDB): { user: RawUser; ngo: RawNgo } {
  const user = currentUser(db);
  if (user.role !== "ngo" || user.ngo_id === null || user.ngo_id === undefined) fail("FORBIDDEN", 403);
  const ngo = db.ngos.find((n) => n.id === user.ngo_id);
  if (!ngo) fail("NGO_NOT_FOUND", 404);
  return { user, ngo };
}

function publicShop(db: DemoDB): ShopProfile {
  return {
    name: db.settings.business_name || "FreshKeep Store",
    store_type: STORE_TYPES.includes(db.settings.store_type) ? db.settings.store_type : "grocery",
    city: db.settings.city ?? null,
  };
}

function publicUser(db: DemoDB, user: RawUser): User {
  const ngo = user.ngo_id !== null && user.ngo_id !== undefined ? db.ngos.find((n) => n.id === user.ngo_id) : null;
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    ngo_id: user.ngo_id ?? null,
    ngo_name: ngo?.name ?? null,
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
    is_food: product.is_food !== false,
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

/* ------------------------------------------------------- NGOs & donations */

function donationCode(id: number): string {
  return `D-${String(id).padStart(4, "0")}`;
}

function ngoOf(db: DemoDB, id: number): RawNgo {
  const ngo = db.ngos.find((n) => n.id === id);
  if (!ngo) fail("NGO_NOT_FOUND", 404);
  return ngo;
}

function accountForNgo(db: DemoDB, ngoId: number): RawUser | null {
  return db.users.find((u) => u.ngo_id === ngoId) || null;
}

function accountSummary(user: RawUser): { user_id: number; username: string; is_active: boolean } {
  return { user_id: user.id, username: user.username, is_active: user.is_active };
}

function serializeNgo(db: DemoDB, ngo: RawNgo, distanceKm: number | null = null, includeAccount = false): Ngo {
  const account = includeAccount ? accountForNgo(db, ngo.id) : null;
  return {
    id: ngo.id,
    name: ngo.name,
    contact_person: ngo.contact_person,
    phone: ngo.phone,
    email: ngo.email,
    address_line: ngo.address_line,
    area: ngo.area,
    city: ngo.city,
    district: ngo.district,
    state: ngo.state,
    pincode: ngo.pincode,
    latitude: ngo.latitude,
    longitude: ngo.longitude,
    accepted_food_types: [...ngo.accepted_food_types],
    pickup_hours: ngo.pickup_hours,
    notes: ngo.notes,
    is_active: ngo.is_active,
    accepting_donations: ngo.accepting_donations,
    is_verified: ngo.is_verified,
    distance_km: distanceKm === null ? null : Math.round(distanceKm * 100) / 100,
    account: account ? accountSummary(account) : null,
    created_at: ngo.created_at,
    updated_at: ngo.updated_at,
  };
}

function serializeDonationEvent(event: RawDonationEvent): DonationEvent {
  return {
    id: event.id,
    action: event.action,
    actor_name: event.actor_name,
    note: event.note,
    created_at: event.created_at,
  };
}

function serializeDonation(db: DemoDB, donation: RawDonation): Donation {
  const ngo = ngoOf(db, donation.ngo_id);
  const events = db.donation_events
    .filter((e) => e.donation_id === donation.id)
    .sort((a, b) => a.id - b.id)
    .map(serializeDonationEvent);
  return {
    id: donation.id,
    code: donationCode(donation.id),
    source: donation.source,
    status: donation.status,
    batch_id: donation.batch_id,
    batch_code: donation.batch_id !== null ? code(donation.batch_id) : null,
    food_name: donation.food_name,
    brand: donation.brand,
    food_type: donation.food_type,
    quantity: donation.quantity,
    unit: donation.unit,
    best_before_at: donation.best_before_at,
    pickup_window_start: donation.pickup_window_start,
    pickup_window_end: donation.pickup_window_end,
    pickup_address: donation.pickup_address,
    contact_name: donation.contact_name,
    contact_phone: donation.contact_phone,
    notes: donation.notes,
    safety_confirmed: donation.safety_confirmed,
    estimated_value: donation.estimated_value,
    decline_reason: donation.decline_reason,
    ngo: {
      id: ngo.id,
      name: ngo.name,
      contact_person: ngo.contact_person,
      phone: ngo.phone,
      email: ngo.email,
      address_line: ngo.address_line,
      area: ngo.area,
      city: ngo.city,
      pincode: ngo.pincode,
      latitude: ngo.latitude,
      longitude: ngo.longitude,
      is_active: ngo.is_active,
      is_verified: ngo.is_verified,
    },
    pickup_at: donation.pickup_at,
    scheduled_at: donation.scheduled_at,
    scheduled_by_name: userOf(db, donation.scheduled_by)?.full_name || null,
    completed_at: donation.completed_at,
    completed_by_name: userOf(db, donation.completed_by)?.full_name || null,
    declined_at: donation.declined_at,
    declined_by_name: userOf(db, donation.declined_by)?.full_name || null,
    cancelled_at: donation.cancelled_at,
    cancelled_by_name: userOf(db, donation.cancelled_by)?.full_name || null,
    created_by_name: userOf(db, donation.created_by)?.full_name || null,
    created_at: donation.created_at,
    updated_at: donation.updated_at,
    events,
  };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lng2 - lng1);
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Last safe moment of a shop-timezone calendar day, as a UTC ISO string. */
function endOfDayUtc(date: string): string {
  return new Date(`${date}T23:59:59+05:30`).toISOString();
}

function batchDonationBlockReason(db: DemoDB, batch: RawBatch): string | null {
  const product = productOf(db, batch);
  if (product.is_food === false) return "NOT_FOOD";
  if (batch.quantity_remaining <= 0) return "NO_STOCK";
  const daysToExpiry = diffDays(todayIST(), batch.expiry_date);
  if (daysToExpiry < 0) return "EXPIRED_BATCH";
  if (daysToExpiry > db.settings.yellow_days) return "NOT_EXPIRING_SOON";
  return null;
}

function ensureNgoAvailable(db: DemoDB, ngoId: number, foodType: string): RawNgo {
  const ngo = db.ngos.find((n) => n.id === ngoId);
  if (!ngo) fail("NGO_NOT_FOUND", 404);
  if (!ngo.is_active) fail("NGO_INACTIVE", 409);
  if (!ngo.accepting_donations) fail("NGO_NOT_ACCEPTING", 409);
  if (!ngo.accepted_food_types.includes(foodType as FoodType)) fail("NGO_FOOD_TYPE_NOT_ACCEPTED", 409);
  return ngo;
}

function addDonationEvent(
  db: DemoDB,
  donation: RawDonation,
  action: string,
  actor: RawUser | null,
  note: string | null,
  now: string,
): void {
  db.donation_events.push({
    id: nextId(db, "donation_event"),
    donation_id: donation.id,
    action,
    actor_id: actor ? actor.id : null,
    actor_name: actor ? actor.full_name : null,
    note,
    created_at: now,
  });
}

function restoreBatchStock(db: DemoDB, donation: RawDonation): void {
  if (donation.source !== "batch" || donation.batch_id === null) return;
  const batch = db.batches.find((b) => b.id === donation.batch_id);
  if (!batch) return;
  batch.quantity_remaining = Math.min(batch.quantity_received, batch.quantity_remaining + donation.quantity);
  batch.updated_at = isoNow();
}

function requireIso(value: string | null | undefined): number {
  if (!value) fail("VALIDATION_ERROR", 422);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) fail("VALIDATION_ERROR", 422);
  return ms;
}

function validatePickupTime(donation: RawDonation, pickupAt: string | null | undefined, nowMs: number): void {
  const pickupMs = requireIso(pickupAt);
  if (pickupMs < nowMs) fail("PICKUP_TIME_IN_PAST", 422);
  if (pickupMs < Date.parse(donation.pickup_window_start) || pickupMs > Date.parse(donation.pickup_window_end)) {
    fail("PICKUP_OUTSIDE_WINDOW", 422);
  }
  if (pickupMs > Date.parse(donation.best_before_at)) fail("PICKUP_AFTER_BEST_BEFORE", 422);
}

function ensureUniqueNgoName(db: DemoDB, name: string, city: string, excludeId: number | null = null): void {
  const clash = db.ngos.some(
    (n) =>
      n.id !== excludeId &&
      n.name.toLowerCase() === name.toLowerCase() &&
      n.city.toLowerCase() === city.toLowerCase(),
  );
  if (clash) fail("NGO_NAME_EXISTS", 409);
}

function cleanNgoFields(payload: Partial<NgoInput>, partial: boolean): Partial<RawNgo> {
  const out: Partial<RawNgo> = {};
  const requiredStrings: { key: "name" | "contact_person" | "address_line" | "city" | "state"; min: number }[] = [
    { key: "name", min: 2 },
    { key: "contact_person", min: 2 },
    { key: "address_line", min: 3 },
    { key: "city", min: 2 },
    { key: "state", min: 2 },
  ];
  for (const { key, min } of requiredStrings) {
    const raw = payload[key];
    if (raw === undefined) {
      if (!partial) {
        if (key === "state") out.state = "Karnataka";
        else fail("VALIDATION_ERROR", 422);
      }
      continue;
    }
    if (typeof raw !== "string" || raw.trim().length < min) fail("VALIDATION_ERROR", 422);
    out[key] = raw.trim();
  }
  if (payload.phone !== undefined || !partial) {
    if (typeof payload.phone !== "string") fail("VALIDATION_ERROR", 422);
    const phone = payload.phone.trim();
    const digits = phone.replace(/\D/g, "");
    if (!PHONE_RE.test(phone) || digits.length < 7 || digits.length > 15) fail("VALIDATION_ERROR", 422);
    out.phone = phone;
  }
  for (const key of ["email", "area", "district", "pincode", "pickup_hours", "notes"] as const) {
    if (payload[key] !== undefined) out[key] = normalizeText(payload[key]);
  }
  if (out.email && !EMAIL_RE.test(out.email)) fail("VALIDATION_ERROR", 422);
  if (out.pincode && !/^\d{6}$/.test(out.pincode)) fail("VALIDATION_ERROR", 422);

  const hasLat = payload.latitude !== undefined;
  const hasLng = payload.longitude !== undefined;
  if (hasLat !== hasLng) fail("VALIDATION_ERROR", 422);
  if (hasLat && hasLng) {
    const lat = payload.latitude;
    const lng = payload.longitude;
    if ((lat === null) !== (lng === null)) fail("VALIDATION_ERROR", 422);
    if (lat === null || lng === null) {
      out.latitude = null;
      out.longitude = null;
    } else if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      fail("VALIDATION_ERROR", 422);
    } else if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      fail("VALIDATION_ERROR", 422);
    } else {
      out.latitude = Math.round(lat * 1e6) / 1e6;
      out.longitude = Math.round(lng * 1e6) / 1e6;
    }
  }

  if (payload.accepted_food_types !== undefined) {
    const types = payload.accepted_food_types;
    if (!Array.isArray(types) || types.length === 0) fail("VALIDATION_ERROR", 422);
    const unique: FoodType[] = [];
    for (const type of types) {
      if (!FOOD_TYPES.includes(type)) fail("VALIDATION_ERROR", 422);
      if (!unique.includes(type)) unique.push(type);
    }
    out.accepted_food_types = unique;
  } else if (!partial) {
    fail("VALIDATION_ERROR", 422);
  }
  return out;
}

function ngoTextMatches(ngo: RawNgo, query: string): boolean {
  const haystack = [
    ngo.name,
    ngo.contact_person,
    ngo.address_line,
    ngo.area,
    ngo.city,
    ngo.district,
    ngo.state,
    ngo.pincode,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

/* --------------------------------------------------------------- alerts */

function syncAlerts(db: DemoDB, userIds?: number[]): { created: number; updated: number; removed: number; total: number } {
  const today = todayIST();
  const now = isoNow();
  const activeUsers = db.users.filter((u) => u.is_active && u.role !== "ngo" && (!userIds || userIds.includes(u.id)));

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
  const donations = db.donations
    .filter((donation) => {
      if (donation.status !== "completed" || !donation.completed_at) return false;
      const t = Date.parse(donation.completed_at);
      return t >= startMs && t < endMs;
    })
    .sort((a, b) => Date.parse(b.completed_at || "") - Date.parse(a.completed_at || ""));

  const expectedRefunded = roundMoney(refunded.reduce((sum, r) => sum + r.expected_refund, 0));
  const recovered = roundMoney(refunded.reduce((sum, r) => sum + (r.actual_refund_amount || 0), 0));
  const lost = roundMoney(waste.reduce((sum, w) => sum + w.loss_amount, 0));
  const wasteByType: Record<WasteType, number> = { expired: 0, damaged: 0, surplus: 0 };
  for (const log of waste) wasteByType[log.waste_type] = roundMoney(wasteByType[log.waste_type] + log.loss_amount);
  const donatedValue = roundMoney(donations.reduce((sum, d) => sum + (d.estimated_value || 0), 0));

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
    donated_count: donations.length,
    donated_units: donations.reduce((sum, d) => sum + d.quantity, 0),
    donated_value: donatedValue,
    donations: donations.map((d) => serializeDonation(db, d)),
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
    if (user.role !== "ngo") syncAlerts(db, [user.id]);
    saveDb(db);
    return {
      access_token: issueToken(user.id),
      token_type: "bearer",
      user: publicUser(db, user),
      shop: publicShop(db),
    };
  },

  async register(payload: RegisterInput): Promise<AuthResponse> {
    const db = loadDb();
    if (!["owner", "staff", "ngo"].includes(payload.role)) fail("VALIDATION_ERROR", 422);
    const rawUsername = (payload.username || "").trim();
    if (!/^[a-zA-Z0-9._@-]{3,40}$/.test(rawUsername)) fail("VALIDATION_ERROR", 422);
    const username = rawUsername.toLowerCase();
    if (db.users.some((u) => u.username === username)) fail("USERNAME_EXISTS", 409);
    const fullName = (payload.full_name || "").trim();
    if (fullName.length < 2) fail("VALIDATION_ERROR", 422);
    if (!payload.password || payload.password.length < 8) fail("VALIDATION_ERROR", 422);

    const now = isoNow();
    let ngoId: number | null = null;

    if (payload.role === "owner") {
      const businessName = (payload.business_name || "").trim();
      if (businessName.length < 2) fail("VALIDATION_ERROR", 422);
      if (!payload.store_type || !STORE_TYPES.includes(payload.store_type)) fail("VALIDATION_ERROR", 422);
      db.settings.business_name = businessName;
      db.settings.store_type = payload.store_type;
      if (payload.city && payload.city.trim()) db.settings.city = payload.city.trim();
    } else if (payload.role === "ngo") {
      const ngoName = (payload.ngo_name || "").trim();
      const city = (payload.city || "").trim();
      if (ngoName.length < 2 || city.length < 2) fail("VALIDATION_ERROR", 422);
      const input: Partial<NgoInput> = {
        name: ngoName,
        contact_person: fullName,
        phone: payload.phone,
        email: payload.email,
        address_line: payload.address_line,
        area: payload.area,
        city,
        district: payload.district,
        state: payload.state || "Karnataka",
        pincode: payload.pincode,
        accepted_food_types:
          payload.accepted_food_types && payload.accepted_food_types.length > 0
            ? payload.accepted_food_types
            : [...FOOD_TYPES],
        pickup_hours: payload.pickup_hours,
        notes: payload.notes,
      };
      if (payload.latitude !== undefined || payload.longitude !== undefined) {
        input.latitude = payload.latitude ?? null;
        input.longitude = payload.longitude ?? null;
      }
      const cleaned = cleanNgoFields(input, false);
      ensureUniqueNgoName(db, cleaned.name as string, cleaned.city as string);
      const ngo: RawNgo = {
        id: nextId(db, "ngo"),
        name: cleaned.name as string,
        contact_person: cleaned.contact_person as string,
        phone: cleaned.phone as string,
        email: (cleaned.email as string | null | undefined) ?? null,
        address_line: cleaned.address_line as string,
        area: (cleaned.area as string | null | undefined) ?? null,
        city: cleaned.city as string,
        district: (cleaned.district as string | null | undefined) ?? null,
        state: (cleaned.state as string | undefined) ?? "Karnataka",
        pincode: (cleaned.pincode as string | null | undefined) ?? null,
        latitude: (cleaned.latitude as number | null | undefined) ?? null,
        longitude: (cleaned.longitude as number | null | undefined) ?? null,
        accepted_food_types: [...(cleaned.accepted_food_types as FoodType[])],
        pickup_hours: (cleaned.pickup_hours as string | null | undefined) ?? null,
        notes: (cleaned.notes as string | null | undefined) ?? null,
        is_active: true,
        accepting_donations: true,
        is_verified: false,
        created_by: null,
        created_at: now,
        updated_at: now,
      };
      db.ngos.push(ngo);
      ngoId = ngo.id;
    }

    const user: RawUser = {
      id: nextId(db, "user"),
      username,
      full_name: fullName,
      role: payload.role,
      is_active: true,
      password: payload.password,
      created_at: now,
      ngo_id: ngoId,
    };
    db.users.push(user);
    if (user.role !== "ngo") syncAlerts(db, [user.id]);
    saveDb(db);
    return {
      access_token: issueToken(user.id),
      token_type: "bearer",
      user: publicUser(db, user),
      shop: publicShop(db),
    };
  },

  async me(): Promise<MeResponse> {
    const db = loadDb();
    return { user: publicUser(db, currentUser(db)), shop: publicShop(db) };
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
    const user = requireShop(db);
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
    requireShop(db);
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
    requireShop(db);
    const batch = db.batches.find((b) => b.id === id);
    if (!batch) fail("BATCH_NOT_FOUND", 404);
    return serializeBatch(db, batch);
  },

  async createBatch(payload: BatchCreateInput): Promise<Batch> {
    const db = loadDb();
    const user = requireShop(db);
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
      product.is_food = data.is_food !== false;
    } else {
      product = {
        id: nextId(db, "product"),
        barcode,
        name,
        brand: normalizeText(data.brand),
        category: normalizeText(data.category),
        image_url: normalizeText(data.image_url),
        is_food: data.is_food !== false,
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
    requireShop(db);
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
          is_food: true,
        },
      };
    } catch {
      return { found: false, source: "none", product: null };
    }
  },

  async listReturnable(): Promise<ReturnableGroup[]> {
    const db = loadDb();
    requireShop(db);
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
    requireShop(db);
    return db.returns
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.id - a.id)
      .map((r) => serializeReturn(db, r));
  },

  async createReturn(payload: ReturnCreateInput): Promise<SupplierReturn> {
    const db = loadDb();
    const user = requireShop(db);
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
    const user = requireShop(db);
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
    requireShop(db);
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
    const user = requireShop(db);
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
    const user = requireShop(db);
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
    const user = requireShop(db);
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
    const user = requireShop(db);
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
    const user = requireShop(db);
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
      summary.month_donated_count = report.donated_count;
      summary.month_donated_units = report.donated_units;
      summary.month_donated_value = report.donated_value;
    }
    void today;
    return summary;
  },

  async getSettings(): Promise<AppSettings> {
    const db = loadDb();
    requireShop(db);
    return {
      red_days: db.settings.red_days,
      yellow_days: db.settings.yellow_days,
      business_name: db.settings.business_name,
      store_type: db.settings.store_type,
      city: db.settings.city,
      updated_at: db.settings.updated_at,
    };
  },

  async updateSettings(payload: SettingsUpdateInput): Promise<AppSettings> {
    const db = loadDb();
    requireOwner(db);
    if (payload.red_days < 0 || payload.red_days > 59 || payload.yellow_days > 60 || payload.yellow_days <= payload.red_days) {
      fail("VALIDATION_ERROR", 422);
    }
    if (payload.business_name !== undefined) {
      const name = payload.business_name.trim();
      if (name.length < 2) fail("VALIDATION_ERROR", 422);
      db.settings.business_name = name;
    }
    if (payload.store_type !== undefined) {
      if (!STORE_TYPES.includes(payload.store_type)) fail("VALIDATION_ERROR", 422);
      db.settings.store_type = payload.store_type;
    }
    if (payload.city !== undefined) {
      db.settings.city = normalizeText(payload.city);
    }
    db.settings.red_days = payload.red_days;
    db.settings.yellow_days = payload.yellow_days;
    db.settings.updated_at = isoNow();
    syncAlerts(db);
    saveDb(db);
    return {
      red_days: db.settings.red_days,
      yellow_days: db.settings.yellow_days,
      business_name: db.settings.business_name,
      store_type: db.settings.store_type,
      city: db.settings.city,
      updated_at: db.settings.updated_at,
    };
  },

  async listUsers(): Promise<User[]> {
    const db = loadDb();
    requireOwner(db);
    return [...db.users].sort((a, b) => a.id - b.id).map((u) => publicUser(db, u));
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
      ngo_id: null,
    };
    db.users.push(user);
    syncAlerts(db, [user.id]);
    saveDb(db);
    return publicUser(db, user);
  },

  async updateUser(id: number, payload: UserUpdateInput): Promise<User> {
    const db = loadDb();
    requireOwner(db);
    const user = db.users.find((u) => u.id === id);
    if (!user) fail("USER_NOT_FOUND", 404);
    if (user.role === "ngo") {
      // NGO accounts are linked to an NGO record: only active status and password can change here.
      if (payload.role !== undefined || (payload.full_name !== undefined && payload.full_name.trim() !== user.full_name)) {
        fail("NGO_ACCOUNT_MANAGED", 409);
      }
      if (payload.is_active !== undefined) user.is_active = payload.is_active;
      if (payload.new_password) {
        if (payload.new_password.length < 8) fail("VALIDATION_ERROR", 422);
        user.password = payload.new_password;
      }
      saveDb(db);
      return publicUser(db, user);
    }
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
    return publicUser(db, user);
  },

  async listNgos(params: NgoListParams = {}): Promise<Ngo[]> {
    const db = loadDb();
    const user = requireShop(db);
    const hasLat = params.lat !== undefined && params.lat !== null;
    const hasLng = params.lng !== undefined && params.lng !== null;
    if (hasLat !== hasLng) fail("INVALID_COORDINATES", 422);
    const foodType = params.food_type || null;
    if (foodType !== null && !FOOD_TYPES.includes(foodType as FoodType)) fail("INVALID_FOOD_TYPE", 422);
    if (hasLat && (Number(params.lat) < -90 || Number(params.lat) > 90)) fail("VALIDATION_ERROR", 422);
    if (hasLng && (Number(params.lng) < -180 || Number(params.lng) > 180)) fail("VALIDATION_ERROR", 422);
    const radius = params.radius_km ?? 25;
    if (!Number.isFinite(radius) || radius < 1 || radius > 200) fail("VALIDATION_ERROR", 422);

    const ownerView = Boolean(params.include_inactive && user.role === "owner");
    let rows = db.ngos.filter((n) => ownerView || n.is_active);
    if (params.accepting_only) rows = rows.filter((n) => n.accepting_donations);
    const query = (params.q || "").trim().toLowerCase();
    if (query) rows = rows.filter((n) => ngoTextMatches(n, query));
    if (foodType) rows = rows.filter((n) => n.accepted_food_types.includes(foodType as FoodType));

    let result: { ngo: RawNgo; distance: number | null }[];
    if (hasLat && hasLng) {
      const lat = Number(params.lat);
      const lng = Number(params.lng);
      result = [];
      for (const ngo of rows) {
        if (ngo.latitude === null || ngo.longitude === null) continue;
        const distance = haversineKm(lat, lng, ngo.latitude, ngo.longitude);
        if (distance <= radius) result.push({ ngo, distance });
      }
      result.sort((a, b) => {
        const da = a.distance as number;
        const db = b.distance as number;
        if (da !== db) return da - db;
        return a.ngo.name.toLowerCase().localeCompare(b.ngo.name.toLowerCase());
      });
    } else {
      result = rows
        .map((ngo) => ({ ngo, distance: null }))
        .sort((a, b) => {
          const city = a.ngo.city.toLowerCase().localeCompare(b.ngo.city.toLowerCase());
          return city !== 0 ? city : a.ngo.name.toLowerCase().localeCompare(b.ngo.name.toLowerCase());
        });
    }
    return result.map(({ ngo, distance }) => serializeNgo(db, ngo, distance, ownerView));
  },

  async geocodeNgo(q: string): Promise<NgoGeocodeResult> {
    const db = loadDb();
    requireOwner(db);
    if (q.trim().length < 3) fail("VALIDATION_ERROR", 422);
    const empty: NgoGeocodeResult = { found: false, latitude: null, longitude: null, display_name: null };
    try {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", q.trim());
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", "1");
      url.searchParams.set("countrycodes", "in");
      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json", "Accept-Language": "en" },
      });
      if (!response.ok) return empty;
      const results = (await response.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
      if (!Array.isArray(results) || results.length === 0) return empty;
      const first = results[0];
      return {
        found: true,
        latitude: Number(first.lat),
        longitude: Number(first.lon),
        display_name: first.display_name || null,
      };
    } catch {
      return empty;
    }
  },

  async getNgo(id: number): Promise<Ngo> {
    const db = loadDb();
    const user = requireShop(db);
    const ngo = ngoOf(db, id);
    const account = user.role === "owner" ? accountForNgo(db, ngo.id) : null;
    const serialized = serializeNgo(db, ngo, null, false);
    if (account) serialized.account = accountSummary(account);
    return serialized;
  },

  async createNgo(payload: NgoInput): Promise<Ngo> {
    const db = loadDb();
    const user = requireOwner(db);
    const cleaned = cleanNgoFields(payload, false);
    const name = cleaned.name as string;
    const city = cleaned.city as string;
    ensureUniqueNgoName(db, name, city);
    const now = isoNow();
    const ngo: RawNgo = {
      id: nextId(db, "ngo"),
      name,
      contact_person: cleaned.contact_person as string,
      phone: cleaned.phone as string,
      email: (cleaned.email as string | null | undefined) ?? null,
      address_line: cleaned.address_line as string,
      area: (cleaned.area as string | null | undefined) ?? null,
      city,
      district: (cleaned.district as string | null | undefined) ?? null,
      state: (cleaned.state as string | undefined) ?? "Karnataka",
      pincode: (cleaned.pincode as string | null | undefined) ?? null,
      latitude: (cleaned.latitude as number | null | undefined) ?? null,
      longitude: (cleaned.longitude as number | null | undefined) ?? null,
      accepted_food_types: [...(cleaned.accepted_food_types as FoodType[])],
      pickup_hours: (cleaned.pickup_hours as string | null | undefined) ?? null,
      notes: (cleaned.notes as string | null | undefined) ?? null,
      is_active: true,
      accepting_donations: true,
      is_verified: false,
      created_by: user.id,
      created_at: now,
      updated_at: now,
    };
    db.ngos.push(ngo);
    saveDb(db);
    return serializeNgo(db, ngo, null, false);
  },

  async updateNgo(id: number, payload: Partial<NgoInput>): Promise<Ngo> {
    const db = loadDb();
    requireOwner(db);
    const ngo = ngoOf(db, id);
    const cleaned = cleanNgoFields(payload, true);
    if (payload.name !== undefined || payload.city !== undefined) {
      const newName = (cleaned.name as string | undefined) ?? ngo.name;
      const newCity = (cleaned.city as string | undefined) ?? ngo.city;
      ensureUniqueNgoName(db, newName, newCity, ngo.id);
    }
    if (cleaned.name !== undefined) ngo.name = cleaned.name as string;
    if (cleaned.contact_person !== undefined) ngo.contact_person = cleaned.contact_person as string;
    if (cleaned.phone !== undefined) ngo.phone = cleaned.phone as string;
    if (cleaned.address_line !== undefined) ngo.address_line = cleaned.address_line as string;
    if (cleaned.city !== undefined) ngo.city = cleaned.city as string;
    if (cleaned.state !== undefined) ngo.state = cleaned.state as string;
    for (const key of ["email", "area", "district", "pincode", "pickup_hours", "notes"] as const) {
      if (cleaned[key] !== undefined) ngo[key] = cleaned[key] as string | null;
    }
    if (cleaned.accepted_food_types !== undefined) {
      ngo.accepted_food_types = [...(cleaned.accepted_food_types as FoodType[])];
    }
    if (cleaned.latitude !== undefined) ngo.latitude = cleaned.latitude as number | null;
    if (cleaned.longitude !== undefined) ngo.longitude = cleaned.longitude as number | null;
    if (payload.is_active !== undefined) ngo.is_active = payload.is_active;
    if (payload.is_verified !== undefined) ngo.is_verified = payload.is_verified;
    if (payload.accepting_donations !== undefined) ngo.accepting_donations = payload.accepting_donations;
    ngo.updated_at = isoNow();
    saveDb(db);
    return serializeNgo(db, ngo, null, true);
  },

  async deleteNgo(id: number): Promise<{ ok: boolean }> {
    const db = loadDb();
    requireOwner(db);
    const ngo = ngoOf(db, id);
    if (db.donations.some((d) => d.ngo_id === ngo.id)) fail("NGO_HAS_DONATIONS", 409);
    db.users = db.users.filter((u) => u.ngo_id !== ngo.id);
    db.ngos = db.ngos.filter((n) => n.id !== ngo.id);
    saveDb(db);
    return { ok: true };
  },

  async createNgoAccount(id: number, payload: NgoAccountInput): Promise<Ngo> {
    const db = loadDb();
    requireOwner(db);
    const ngo = ngoOf(db, id);
    if (!ngo.is_active) fail("NGO_INACTIVE", 409);
    if (accountForNgo(db, ngo.id)) fail("NGO_ACCOUNT_EXISTS", 409);
    const rawUsername = payload.username.trim();
    if (!/^[a-zA-Z0-9._@-]{3,40}$/.test(rawUsername)) fail("VALIDATION_ERROR", 422);
    const username = rawUsername.toLowerCase();
    if (db.users.some((u) => u.username === username)) fail("USERNAME_EXISTS", 409);
    if (!payload.password || payload.password.length < 8) fail("VALIDATION_ERROR", 422);
    let fullName = ngo.contact_person;
    if (payload.full_name !== undefined && payload.full_name !== null) {
      const cleaned = payload.full_name.trim();
      if (cleaned.length > 0) {
        if (cleaned.length < 2) fail("VALIDATION_ERROR", 422);
        fullName = cleaned;
      }
    }
    const now = isoNow();
    const account: RawUser = {
      id: nextId(db, "user"),
      username,
      full_name: fullName,
      role: "ngo",
      is_active: true,
      password: payload.password,
      created_at: now,
      ngo_id: ngo.id,
    };
    db.users.push(account);
    saveDb(db);
    return serializeNgo(db, ngo, null, true);
  },

  async listEligibleBatches(): Promise<Batch[]> {
    const db = loadDb();
    requireShop(db);
    return db.batches
      .filter((b) => b.quantity_remaining > 0 && batchDonationBlockReason(db, b) === null)
      .sort((a, b) => (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : a.id - b.id))
      .map((b) => serializeBatch(db, b));
  },

  async listDonations(status?: string): Promise<Donation[]> {
    const db = loadDb();
    requireShop(db);
    if (status !== undefined && status !== null && !DONATION_STATUSES.includes(status as DonationStatus)) {
      fail("INVALID_STATUS", 422);
    }
    return db.donations
      .filter((d) => !status || d.status === status)
      .sort((a, b) => {
        const t = Date.parse(b.created_at) - Date.parse(a.created_at);
        return t !== 0 ? t : b.id - a.id;
      })
      .slice(0, 500)
      .map((d) => serializeDonation(db, d));
  },

  async getDonation(id: number): Promise<Donation> {
    const db = loadDb();
    requireShop(db);
    const donation = db.donations.find((d) => d.id === id);
    if (!donation) fail("DONATION_NOT_FOUND", 404);
    return serializeDonation(db, donation);
  },

  async createDonation(payload: DonationCreateInput): Promise<Donation> {
    const db = loadDb();
    const user = requireShop(db);
    if (!payload.safety_confirmed) fail("SAFETY_CONFIRMATION_REQUIRED", 422);

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const startMs = requireIso(payload.pickup_window_start);
    const endMs = requireIso(payload.pickup_window_end);
    if (endMs <= startMs) fail("INVALID_PICKUP_WINDOW", 422);
    if (endMs <= nowMs) fail("PICKUP_WINDOW_PASSED", 422);
    if (typeof payload.pickup_address !== "string" || payload.pickup_address.trim().length < 3) {
      fail("VALIDATION_ERROR", 422);
    }
    if (typeof payload.contact_phone !== "string" || !PHONE_RE.test(payload.contact_phone.trim())) {
      fail("VALIDATION_ERROR", 422);
    }
    if (!Number.isInteger(payload.quantity) || payload.quantity < 1 || payload.quantity > 1_000_000) {
      fail("VALIDATION_ERROR", 422);
    }
    if (!Number.isInteger(payload.ngo_id) || payload.ngo_id < 1) fail("VALIDATION_ERROR", 422);
    if (payload.contact_name !== undefined && payload.contact_name !== null && payload.contact_name.length > 120) {
      fail("VALIDATION_ERROR", 422);
    }
    const contactName = normalizeText(payload.contact_name) || user.full_name;
    const notes = normalizeText(payload.notes);

    let source: DonationSource;
    let batchId: number | null = null;
    let ngo: RawNgo;
    let foodName: string;
    let brand: string | null = null;
    let foodType: FoodType;
    let unit: DonationUnit;
    let bestBeforeAt: string;
    let estimatedValue: number | null = null;
    let quantity = payload.quantity;

    if (payload.source === "batch") {
      if (payload.batch_id === null || payload.batch_id === undefined) fail("BATCH_REQUIRED", 422);
      const batch = db.batches.find((b) => b.id === payload.batch_id);
      if (!batch) fail("BATCH_NOT_FOUND", 404);
      const reason = batchDonationBlockReason(db, batch);
      if (reason) fail(reason, 409);
      if (quantity > batch.quantity_remaining) fail("INSUFFICIENT_QUANTITY", 409);
      foodType = (payload.food_type || "packaged") as FoodType;
      if (!FOOD_TYPES.includes(foodType)) fail("INVALID_FOOD_TYPE", 422);
      unit = "units";
      const product = productOf(db, batch);
      foodName = product.name;
      brand = product.brand;
      bestBeforeAt = endOfDayUtc(batch.expiry_date);
      if (endMs > Date.parse(bestBeforeAt)) fail("PICKUP_AFTER_BEST_BEFORE", 422);
      estimatedValue = roundMoney(quantity * batch.cost_price);
      ngo = ensureNgoAvailable(db, payload.ngo_id, foodType);
      batch.quantity_remaining -= quantity;
      batch.updated_at = isoNow();
      batchId = batch.id;
      source = "batch";
    } else if (payload.source === "prepared") {
      if (payload.batch_id !== undefined && payload.batch_id !== null) fail("BATCH_NOT_ALLOWED", 422);
      const cleanFoodName = normalizeText(payload.food_name);
      if (!cleanFoodName) fail("FOOD_NAME_REQUIRED", 422);
      if (!payload.food_type) fail("FOOD_TYPE_REQUIRED", 422);
      if (!FOOD_TYPES.includes(payload.food_type)) fail("INVALID_FOOD_TYPE", 422);
      if (!payload.unit) fail("UNIT_REQUIRED", 422);
      if (!DONATION_UNITS.includes(payload.unit)) fail("VALIDATION_ERROR", 422);
      if (!payload.best_before_at) fail("BEST_BEFORE_REQUIRED", 422);
      const bestBeforeMs = requireIso(payload.best_before_at);
      if (bestBeforeMs <= nowMs) fail("BEST_BEFORE_PASSED", 422);
      if (endMs > bestBeforeMs) fail("PICKUP_AFTER_BEST_BEFORE", 422);
      foodName = cleanFoodName;
      brand = normalizeText(payload.brand);
      foodType = payload.food_type;
      unit = payload.unit;
      bestBeforeAt = new Date(bestBeforeMs).toISOString();
      ngo = ensureNgoAvailable(db, payload.ngo_id, foodType);
      source = "prepared";
    } else {
      fail("VALIDATION_ERROR", 422);
    }

    const donation: RawDonation = {
      id: nextId(db, "donation"),
      source,
      status: "requested",
      batch_id: batchId,
      ngo_id: ngo.id,
      food_name: foodName,
      brand,
      food_type: foodType,
      quantity,
      unit,
      best_before_at: bestBeforeAt,
      pickup_window_start: new Date(startMs).toISOString(),
      pickup_window_end: new Date(endMs).toISOString(),
      pickup_address: payload.pickup_address.trim(),
      contact_name: contactName,
      contact_phone: payload.contact_phone.trim(),
      notes,
      safety_confirmed: true,
      estimated_value: estimatedValue,
      decline_reason: null,
      pickup_at: null,
      scheduled_at: null,
      scheduled_by: null,
      completed_at: null,
      completed_by: null,
      declined_at: null,
      declined_by: null,
      cancelled_at: null,
      cancelled_by: null,
      created_by: user.id,
      created_at: now,
      updated_at: now,
    };
    db.donations.push(donation);
    addDonationEvent(db, donation, "created", user, `Donation request sent to ${ngo.name}.`, now);
    if (source === "batch") syncAlerts(db);
    saveDb(db);
    return serializeDonation(db, donation);
  },

  async updateDonation(id: number, payload: DonationActionInput): Promise<Donation> {
    const db = loadDb();
    const user = requireShop(db);
    const donation = db.donations.find((d) => d.id === id);
    if (!donation) fail("DONATION_NOT_FOUND", 404);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    let stockChanged = false;
    const note = normalizeText(payload.note);

    if (payload.action === "schedule") {
      if (donation.status !== "requested") fail("INVALID_DONATION_STATE", 409);
      if (!payload.pickup_at) fail("PICKUP_TIME_REQUIRED", 422);
      validatePickupTime(donation, payload.pickup_at, nowMs);
      donation.status = "scheduled";
      donation.pickup_at = new Date(Date.parse(payload.pickup_at)).toISOString();
      donation.scheduled_at = now;
      donation.scheduled_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "scheduled", user, note || "Pickup scheduled with the NGO.", now);
    } else if (payload.action === "complete") {
      if (donation.status !== "requested" && donation.status !== "scheduled") fail("INVALID_DONATION_STATE", 409);
      if (nowMs > Date.parse(donation.best_before_at)) fail("DONATION_PAST_SAFE_TIME", 409);
      donation.status = "completed";
      donation.completed_at = now;
      donation.completed_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "completed", user, note || "Food handed over to the NGO.", now);
    } else if (payload.action === "cancel") {
      if (donation.status !== "requested" && donation.status !== "scheduled") fail("INVALID_DONATION_STATE", 409);
      donation.status = "cancelled";
      donation.cancelled_at = now;
      donation.cancelled_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "cancelled", user, note || "Donation cancelled by the shop.", now);
      restoreBatchStock(db, donation);
      stockChanged = true;
    } else if (payload.action === "reassign") {
      if (
        donation.status !== "requested" &&
        donation.status !== "scheduled" &&
        donation.status !== "declined"
      ) {
        fail("INVALID_DONATION_STATE", 409);
      }
      if (payload.ngo_id === null || payload.ngo_id === undefined) fail("NGO_REQUIRED", 422);
      if (payload.ngo_id === donation.ngo_id) fail("SAME_NGO", 422);
      const ngo = ensureNgoAvailable(db, payload.ngo_id, donation.food_type);
      if (donation.status === "declined" && donation.source === "batch") {
        const batch = db.batches.find((b) => b.id === donation.batch_id);
        if (!batch) fail("BATCH_NOT_FOUND", 404);
        const reason = batchDonationBlockReason(db, batch);
        if (reason) fail(reason, 409);
        if (batch.quantity_remaining < donation.quantity) fail("INSUFFICIENT_QUANTITY", 409);
        batch.quantity_remaining -= donation.quantity;
        batch.updated_at = isoNow();
        stockChanged = true;
      }
      donation.ngo_id = ngo.id;
      donation.status = "requested";
      donation.decline_reason = null;
      donation.pickup_at = null;
      donation.scheduled_at = null;
      donation.scheduled_by = null;
      donation.declined_at = null;
      donation.declined_by = null;
      donation.updated_at = now;
      addDonationEvent(db, donation, "reassigned", user, note || `Reassigned to ${ngo.name}.`, now);
    } else {
      fail("VALIDATION_ERROR", 422);
    }

    if (stockChanged) syncAlerts(db);
    saveDb(db);
    return serializeDonation(db, donation);
  },

  async getNgoMe(): Promise<Ngo> {
    const db = loadDb();
    const { ngo } = requireNgoUser(db);
    return serializeNgo(db, ngo, null, false);
  },

  async updateNgoMe(payload: NgoProfileInput): Promise<Ngo> {
    const db = loadDb();
    const { ngo } = requireNgoUser(db);
    const input: Partial<NgoInput> = {};
    for (const key of [
      "contact_person",
      "phone",
      "email",
      "address_line",
      "area",
      "city",
      "district",
      "state",
      "pincode",
      "latitude",
      "longitude",
      "accepted_food_types",
      "pickup_hours",
      "notes",
    ] as const) {
      if (payload[key] !== undefined) {
        (input as Record<string, unknown>)[key] = payload[key];
      }
    }
    const cleaned = cleanNgoFields(input, true);
    if (cleaned.contact_person !== undefined) ngo.contact_person = cleaned.contact_person as string;
    if (cleaned.phone !== undefined) ngo.phone = cleaned.phone as string;
    if (cleaned.address_line !== undefined) ngo.address_line = cleaned.address_line as string;
    if (cleaned.city !== undefined) ngo.city = cleaned.city as string;
    if (cleaned.state !== undefined) ngo.state = cleaned.state as string;
    for (const key of ["email", "area", "district", "pincode", "pickup_hours", "notes"] as const) {
      if (cleaned[key] !== undefined) ngo[key] = cleaned[key] as string | null;
    }
    if (cleaned.accepted_food_types !== undefined) {
      ngo.accepted_food_types = [...(cleaned.accepted_food_types as FoodType[])];
    }
    if (cleaned.latitude !== undefined) {
      ngo.latitude = cleaned.latitude as number | null;
      ngo.longitude = cleaned.longitude as number | null;
    }
    if (payload.accepting_donations !== undefined) ngo.accepting_donations = payload.accepting_donations;
    ngo.updated_at = isoNow();
    saveDb(db);
    return serializeNgo(db, ngo, null, false);
  },

  async listNgoDonations(status?: string): Promise<Donation[]> {
    const db = loadDb();
    const { ngo } = requireNgoUser(db);
    if (status !== undefined && status !== null && !DONATION_STATUSES.includes(status as DonationStatus)) {
      fail("INVALID_STATUS", 422);
    }
    return db.donations
      .filter((d) => d.ngo_id === ngo.id && (!status || d.status === status))
      .sort((a, b) => {
        const t = Date.parse(b.created_at) - Date.parse(a.created_at);
        return t !== 0 ? t : b.id - a.id;
      })
      .slice(0, 500)
      .map((d) => serializeDonation(db, d));
  },

  async updateNgoDonation(id: number, payload: NgoDonationActionInput): Promise<Donation> {
    const db = loadDb();
    const { user, ngo } = requireNgoUser(db);
    const donation = db.donations.find((d) => d.id === id && d.ngo_id === ngo.id);
    if (!donation) fail("DONATION_NOT_FOUND", 404);
    if (!ngo.is_active) fail("NGO_INACTIVE", 409);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    let stockChanged = false;
    const note = normalizeText(payload.note);

    if (payload.action === "accept") {
      if (donation.status !== "requested") fail("INVALID_DONATION_STATE", 409);
      if (!payload.pickup_at) fail("PICKUP_TIME_REQUIRED", 422);
      validatePickupTime(donation, payload.pickup_at, nowMs);
      donation.status = "scheduled";
      donation.pickup_at = new Date(Date.parse(payload.pickup_at)).toISOString();
      donation.scheduled_at = now;
      donation.scheduled_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "scheduled", user, note || "Pickup accepted by the NGO.", now);
    } else if (payload.action === "decline") {
      if (donation.status !== "requested") fail("INVALID_DONATION_STATE", 409);
      donation.status = "declined";
      donation.decline_reason = note || "Declined by the NGO.";
      donation.declined_at = now;
      donation.declined_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "declined", user, donation.decline_reason, now);
      restoreBatchStock(db, donation);
      stockChanged = true;
    } else if (payload.action === "complete") {
      if (donation.status !== "requested" && donation.status !== "scheduled") fail("INVALID_DONATION_STATE", 409);
      if (nowMs > Date.parse(donation.best_before_at)) fail("DONATION_PAST_SAFE_TIME", 409);
      donation.status = "completed";
      donation.completed_at = now;
      donation.completed_by = user.id;
      donation.updated_at = now;
      addDonationEvent(db, donation, "completed", user, note || "Food collected by the NGO.", now);
    } else {
      fail("VALIDATION_ERROR", 422);
    }

    if (stockChanged) syncAlerts(db);
    saveDb(db);
    return serializeDonation(db, donation);
  },

  // called by settings reset
  _reset(): void {
    resetDemo();
  },
};

// Silence unused import warning while keeping helper available for tests.
export const _demoInternals = { buildMonthlyReport, monthKeyFromIso };
