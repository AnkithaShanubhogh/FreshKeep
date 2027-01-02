export type Role = "owner" | "staff" | "ngo";
export type StaffRole = "owner" | "staff";
export type ReturnRule = "AFTER_EXPIRY" | "BEFORE_EXPIRY";
export type Urgency = "red" | "yellow" | "green";
export type BatchStatus = Urgency | "closed";
export type ReturnStatus = "draft" | "sent" | "refunded" | "cancelled";
export type WasteType = "expired" | "damaged" | "surplus";
export type FoodType = "packaged" | "cooked" | "bakery" | "produce" | "dairy" | "other";
export type DonationUnit = "units" | "packs" | "meals" | "kg";
export type DonationSource = "batch" | "prepared";
export type DonationStatus = "requested" | "scheduled" | "completed" | "declined" | "cancelled";
export type StoreType = "produce" | "grocery" | "restaurant";
export type Lang = "en" | "kn";

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  ngo_id?: number | null;
  ngo_name?: string | null;
}

export interface ShopProfile {
  name: string;
  store_type: StoreType;
  city: string | null;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_at?: string;
  user: User;
  shop: ShopProfile;
}

export interface MeResponse {
  user: User;
  shop: ShopProfile;
}

export interface RegisterInput {
  role: Role;
  username: string;
  full_name: string;
  password: string;
  business_name?: string;
  store_type?: StoreType;
  city?: string;
  ngo_name?: string;
  phone?: string;
  email?: string;
  address_line?: string;
  area?: string;
  district?: string;
  state?: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  accepted_food_types?: FoodType[];
  pickup_hours?: string;
  notes?: string;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string | null;
  return_rule: ReturnRule;
  return_window_days: number;
  refund_percentage: number;
  is_active: boolean;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierInput {
  name: string;
  phone?: string | null;
  return_rule: ReturnRule;
  return_window_days: number;
  refund_percentage: number;
  notes?: string | null;
  is_active?: boolean;
}

export interface Product {
  id: number | null;
  name: string;
  brand: string | null;
  category: string | null;
  barcode: string | null;
  image_url: string | null;
  is_food: boolean;
}

export interface Batch {
  id: number;
  code: string;
  product: Product;
  supplier: { id: number; name: string; is_active?: boolean };
  quantity_received: number;
  quantity_remaining: number;
  cost_price: number;
  expiry_date: string;
  return_deadline: string;
  return_rule: ReturnRule;
  return_window_days: number;
  refund_percentage: number;
  expected_refund_remaining: number;
  days_to_expiry: number;
  days_to_return: number;
  expiry_state: "expired" | Urgency;
  return_state: "open" | "closed";
  return_urgency: Urgency | null;
  status: BatchStatus;
  is_returnable: boolean;
  created_at?: string;
}

export interface BatchCreateInput {
  product: {
    id?: number | null;
    barcode?: string | null;
    name: string;
    brand?: string | null;
    category?: string | null;
    image_url?: string | null;
    is_food?: boolean;
  };
  supplier_id: number;
  quantity: number;
  cost_price: number;
  expiry_date: string;
}

export interface ProductLookupResult {
  found: boolean;
  source: "local" | "openfoodfacts" | "none";
  product: Product | null;
}

export interface DashboardSummary {
  red: number;
  yellow: number;
  green: number;
  active_batches: number;
  expired_count: number;
  returnable_batches: number;
  open_returns: number;
  expected_refund_total: number;
  unread_alerts: number;
  thresholds: { red_days: number; yellow_days: number };
  month?: string;
  month_recovered?: number;
  month_lost?: number;
  month_net?: number;
  month_donated_count?: number;
  month_donated_units?: number;
  month_donated_value?: number;
}

export interface ReturnItem {
  id: number;
  batch_id: number;
  batch_code: string;
  product_name: string;
  brand: string | null;
  quantity: number;
  unit_cost: number;
  refund_percentage: number;
  expected_refund: number;
}

export interface SupplierReturn {
  id: number;
  code: string;
  supplier: { id: number; name: string };
  status: ReturnStatus;
  expected_refund: number;
  actual_refund_amount: number | null;
  notes: string | null;
  items: ReturnItem[];
  total_units: number;
  created_at: string;
  created_by_name: string | null;
  sent_at: string | null;
  sent_by_name: string | null;
  refunded_at: string | null;
  refunded_by_name: string | null;
  cancelled_at: string | null;
}

export interface ReturnableGroup {
  supplier: Supplier;
  batches: Batch[];
  expected_refund_total: number;
  total_units: number;
}

export interface ReturnCreateInput {
  supplier_id: number;
  items: { batch_id: number; quantity: number }[];
  notes?: string | null;
}

export interface ReturnActionInput {
  action: "send" | "refund" | "cancel";
  actual_refund_amount?: number;
  notes?: string | null;
}

export interface AlertItem {
  id: number;
  type: "expiry" | "return_deadline";
  severity: "yellow" | "red";
  due_date: string;
  days_left: number;
  batch_id: number;
  batch_code: string;
  product_name: string;
  brand: string | null;
  supplier_name: string;
  quantity_remaining: number;
  read_at: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AlertsResponse {
  alerts: AlertItem[];
  unread_count: number;
}

export interface WasteLog {
  id: number;
  batch_id: number;
  batch_code: string;
  product_name: string;
  brand: string | null;
  waste_type: WasteType;
  quantity: number;
  unit_cost: number;
  loss_amount: number;
  note: string | null;
  created_at: string;
  logged_by_name: string | null;
}

export interface WasteInput {
  batch_id: number;
  waste_type: WasteType;
  quantity: number;
  note?: string | null;
}

export interface MonthlyReport {
  month: string;
  period_start: string;
  period_end: string;
  recovered: number;
  expected_refunded: number;
  variance: number;
  lost: number;
  net: number;
  refunded_count: number;
  waste_count: number;
  waste_by_type: Record<WasteType, number>;
  refunded_returns: SupplierReturn[];
  waste_logs: WasteLog[];
  donated_count: number;
  donated_units: number;
  donated_value: number;
  donations: Donation[];
}

export interface NgoAccount {
  user_id: number;
  username: string;
  is_active: boolean;
}

export interface Ngo {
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
  distance_km: number | null;
  account: NgoAccount | null;
  created_at?: string;
  updated_at?: string;
}

export interface NgoInput {
  name: string;
  contact_person: string;
  phone: string;
  email?: string | null;
  address_line: string;
  area?: string | null;
  city: string;
  district?: string | null;
  state?: string;
  pincode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accepted_food_types: FoodType[];
  pickup_hours?: string | null;
  notes?: string | null;
  is_active?: boolean;
  is_verified?: boolean;
  accepting_donations?: boolean;
}

export type NgoProfileInput = Partial<Omit<NgoInput, "name" | "is_active" | "is_verified">>;

export interface NgoListParams {
  lat?: number | null;
  lng?: number | null;
  radius_km?: number;
  q?: string;
  food_type?: FoodType | "";
  accepting_only?: boolean;
  include_inactive?: boolean;
}

export interface NgoGeocodeResult {
  found: boolean;
  latitude: number | null;
  longitude: number | null;
  display_name: string | null;
}

export interface NgoAccountInput {
  username: string;
  full_name?: string | null;
  password: string;
}

export interface DonationEvent {
  id: number;
  action: string;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

export interface DonationNgo {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string | null;
  address_line: string;
  area: string | null;
  city: string;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  is_active: boolean;
  is_verified: boolean;
}

export interface Donation {
  id: number;
  code: string;
  source: DonationSource;
  status: DonationStatus;
  batch_id: number | null;
  batch_code: string | null;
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
  ngo: DonationNgo;
  pickup_at: string | null;
  scheduled_at: string | null;
  scheduled_by_name: string | null;
  completed_at: string | null;
  completed_by_name: string | null;
  declined_at: string | null;
  declined_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  events: DonationEvent[];
}

export interface DonationCreateInput {
  source: DonationSource;
  batch_id?: number | null;
  ngo_id: number;
  food_name?: string | null;
  brand?: string | null;
  food_type?: FoodType | null;
  quantity: number;
  unit?: DonationUnit | null;
  best_before_at?: string | null;
  pickup_window_start: string;
  pickup_window_end: string;
  pickup_address: string;
  contact_name?: string | null;
  contact_phone: string;
  notes?: string | null;
  safety_confirmed: boolean;
}

export interface DonationActionInput {
  action: "schedule" | "complete" | "cancel" | "reassign";
  pickup_at?: string | null;
  ngo_id?: number | null;
  note?: string | null;
}

export interface NgoDonationActionInput {
  action: "accept" | "decline" | "complete";
  pickup_at?: string | null;
  note?: string | null;
}

export interface AppSettings {
  red_days: number;
  yellow_days: number;
  business_name: string;
  store_type: StoreType;
  city: string | null;
  updated_at?: string;
}

export interface SettingsUpdateInput {
  red_days: number;
  yellow_days: number;
  business_name?: string;
  store_type?: StoreType;
  city?: string | null;
}

export interface UserCreateInput {
  username: string;
  full_name: string;
  role: StaffRole;
  password: string;
}

export interface UserUpdateInput {
  full_name?: string;
  role?: StaffRole;
  is_active?: boolean;
  new_password?: string;
}
