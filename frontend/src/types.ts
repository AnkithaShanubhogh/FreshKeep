export type Role = "owner" | "staff";
export type ReturnRule = "AFTER_EXPIRY" | "BEFORE_EXPIRY";
export type Urgency = "red" | "yellow" | "green";
export type BatchStatus = Urgency | "closed";
export type ReturnStatus = "draft" | "sent" | "refunded" | "cancelled";
export type WasteType = "expired" | "damaged" | "surplus";
export type Lang = "en" | "kn";

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_at?: string;
  user: User;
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
}

export interface AppSettings {
  red_days: number;
  yellow_days: number;
  updated_at?: string;
}

export interface UserCreateInput {
  username: string;
  full_name: string;
  role: Role;
  password: string;
}

export interface UserUpdateInput {
  full_name?: string;
  role?: Role;
  is_active?: boolean;
  new_password?: string;
}
