import { ApiError } from "./apiError";
import { getToken } from "./session";
import { demoApi } from "./demo";
import type {
  AlertItem,
  AlertsResponse,
  AppSettings,
  AuthResponse,
  Batch,
  BatchCreateInput,
  DashboardSummary,
  MonthlyReport,
  ProductLookupResult,
  ReturnActionInput,
  ReturnableGroup,
  ReturnCreateInput,
  Supplier,
  SupplierInput,
  SupplierReturn,
  User,
  UserCreateInput,
  UserUpdateInput,
  WasteInput,
  WasteLog,
} from "../types";

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

type Query = Record<string, string | number | boolean | null | undefined>;

function qs(query?: Query): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`/api${path}${qs(query)}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "Cannot reach the server.", 0);
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const data = (payload || {}) as {
      code?: string;
      detail?: string | { code?: string; message?: string } | { code?: string; message?: string }[];
      message?: string;
    };
    let code = "HTTP_ERROR";
    let message = `Request failed (${response.status}).`;
    if (typeof data.code === "string") {
      code = data.code;
      if (typeof data.message === "string") message = data.message;
    } else if (typeof data.detail === "string") {
      message = data.detail;
    } else if (Array.isArray(data.detail)) {
      code = "VALIDATION_ERROR";
      message = "Please check the entered values.";
    } else if (data.detail && typeof data.detail === "object") {
      code = data.detail.code || "HTTP_ERROR";
      message = data.detail.message || message;
    }
    if (response.status === 401 && token && !path.startsWith("/auth/login")) {
      code = "SESSION_EXPIRED";
      window.dispatchEvent(new CustomEvent("eg:session-expired"));
    }
    throw new ApiError(code, message, response.status);
  }
  return payload as T;
}

const realApi = {
  login: (username: string, password: string) =>
    request<AuthResponse>("POST", "/auth/login", { username, password }),
  me: () => request<{ user: User }>("GET", "/auth/me"),
  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean }>("POST", "/auth/change-password", { current_password, new_password }),

  listSuppliers: (includeInactive = false) =>
    request<Supplier[]>("GET", "/suppliers", undefined, { include_inactive: includeInactive || undefined }),
  createSupplier: (payload: SupplierInput) => request<Supplier>("POST", "/suppliers", payload),
  updateSupplier: (id: number, payload: Partial<SupplierInput>) =>
    request<Supplier>("PATCH", `/suppliers/${id}`, payload),

  listBatches: (params: { status?: string; supplier_id?: number; q?: string; include_closed?: boolean } = {}) =>
    request<Batch[]>("GET", "/batches", undefined, { ...params, include_closed: params.include_closed || undefined }),
  getBatch: (id: number) => request<Batch>("GET", `/batches/${id}`),
  createBatch: (payload: BatchCreateInput) => request<Batch>("POST", "/batches", payload),
  lookupBarcode: (barcode: string) =>
    request<ProductLookupResult>("GET", `/products/lookup/${encodeURIComponent(barcode)}`),

  listReturnable: () => request<ReturnableGroup[]>("GET", "/returns/returnable"),
  listReturns: (status?: string) => request<SupplierReturn[]>("GET", "/returns", undefined, { status }),
  createReturn: (payload: ReturnCreateInput) => request<SupplierReturn>("POST", "/returns", payload),
  updateReturn: (id: number, payload: ReturnActionInput) =>
    request<SupplierReturn>("PATCH", `/returns/${id}`, payload),

  listWaste: (month?: string) => request<WasteLog[]>("GET", "/waste", undefined, { month }),
  createWaste: (payload: WasteInput) => request<WasteLog>("POST", "/waste", payload),

  listAlerts: (unreadOnly = false) =>
    request<AlertsResponse>("GET", "/alerts", undefined, { unread_only: unreadOnly || undefined }),
  markAlertRead: (id: number) => request<{ ok: boolean; unread_count: number }>("PATCH", `/alerts/${id}/read`),
  markAllAlertsRead: () => request<{ ok: boolean; unread_count: number }>("POST", "/alerts/read-all"),
  runAlertCheck: () => request<{ ok: boolean; created: number; updated: number; removed: number; total: number }>("POST", "/alerts/run-check"),

  getReport: (month?: string) => request<MonthlyReport>("GET", "/reports/monthly", undefined, { month }),
  getDashboard: () => request<DashboardSummary>("GET", "/dashboard"),

  getSettings: () => request<AppSettings>("GET", "/settings"),
  updateSettings: (payload: { red_days: number; yellow_days: number }) =>
    request<AppSettings>("PATCH", "/settings", payload),

  listUsers: () => request<User[]>("GET", "/users"),
  createUser: (payload: UserCreateInput) => request<User>("POST", "/users", payload),
  updateUser: (id: number, payload: UserUpdateInput) => request<User>("PATCH", `/users/${id}`, payload),
};

export type ApiClient = typeof realApi;

export const api: ApiClient = DEMO_MODE ? (demoApi as unknown as ApiClient) : realApi;

export { ApiError };

export function normalizeError(error: unknown): string {
  if (error instanceof ApiError) return error.code;
  return "GENERIC";
}

// re-export for pages
export type { AlertItem };
