import type {
  AIForecast, AIRecommendation, ChatMessage, ChatSession, Ingredient, Inventory, InventoryLog, Invoice, InvoiceItem, InvoiceRequestInput, LoyaltyCard, MenuProduct, OrderDetail, Payment, PaymentOrderAllocation,
  LeaveRequest, ProductVariant, Schedule, Shift, StaffProfile, Table, TableSession, Timekeeping, Voucher,
} from '@/shared/types';
import type {
  InvoiceProviderConfigItem,
  InvoiceRequestDetail,
} from '@/shared/api/invoice-request';
import { BRANCH_ID, seedProducts, seedTables, type SeedProduct } from './fixtures';
import { buildForecastSeed } from './forecast-seed';
import { buildInventorySeed } from './inventory-seed';
import { buildRecommendationSeed } from './recommendation-seed';
import { buildWorkforceSeed } from './workforce-seed';

export { BRANCH_ID };

/** Hóa đơn + liên kết nội bộ (Invoice trong contract không mang paymentId/orderId). 1 payment ↔ tối đa 1 hóa đơn. */
export interface MockInvoiceRecord {
  invoice: Invoice;
  paymentId: number;
  orderIds: number[];
  items: InvoiceItem[];
  createdBy?: string | null;
}

/** Giỏ QR server-side (spec "4. Order / Giỏ hàng"): một giỏ Active cho mỗi (phiên bàn, client key). */
export interface MockCartItem {
  id: number;
  variantId: number;
  quantity: number;
  note: string | null;
  options: { optionId: number; quantity: number }[];
}
export interface MockCart {
  id: number;
  branchId: number;
  tableSessionId: number;
  clientKey: string;
  status: 'Active' | 'Converted' | 'Abandoned';
  items: MockCartItem[];
  createdAt: string;
  updatedAt: string;
}

/** Giỏ Online server-side (spec "4. Order / Giỏ hàng"): MỘT giỏ Active/user, tách hẳn giỏ QR (định danh bằng user_id từ Bearer). */
export interface MockOnlineCart {
  id: number;
  userId: string;
  branchId: number;
  fulfillmentType: 'Delivery' | 'Pickup';
  status: 'Active' | 'Converted' | 'Abandoned';
  items: MockCartItem[];
  createdAt: string;
  updatedAt: string;
}

/** Cashier Shift mock state. Kept separate from Workforce Shift/Schedule. */
export interface MockCashierShift {
  id: number;
  branchId: number;
  registerCode: string;
  staffUserId: string;
  openingTime: string;
  closingTime: string | null;
  openingCash: number;
  totalOrders: number;
  totalCashSales: number;
  totalOnlineSales: number;
  totalCashRefunds: number;
  totalCashIn: number;
  totalCashOut: number;
  expectedCash: number | null;
  closingCash: number | null;
  discrepancy: number | null;
  status: 'Open' | 'Closed';
}

/** Địa chỉ giao hàng của khách (spec "1. Identity / Địa chỉ giao hàng"). */
export interface MockAddress {
  id: number;
  userId: string;
  label: string | null;
  receiverName: string;
  phone: string;
  province: string;
  district: string | null;
  ward: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MockDb {
  products: SeedProduct[];
  tables: Table[];
  sessions: TableSession[];
  carts: MockCart[];
  onlineCarts: MockOnlineCart[];
  addresses: MockAddress[];
  loyaltyCards: Record<string, LoyaltyCard>;
  vouchers: Voucher[];
  orders: OrderDetail[];
  payments: Payment[];
  cashierShifts: MockCashierShift[];
  allocations: PaymentOrderAllocation[];
  invoices: MockInvoiceRecord[];
  /** Thông tin người mua khách xin lúc tạo giao dịch cổng thanh toán; dùng khi giao dịch thành công. paymentId → input. */
  invoiceRequests: Record<number, InvoiceRequestInput>;
  /** Danh sách yêu cầu xuất hóa đơn VAT theo workflow chuẩn (PENDING -> PROCESSING -> ISSUED...). */
  vatInvoiceRequests: InvoiceRequestDetail[];
  /** Cấu hình nhà cung cấp hóa đơn điện tử VAT cho Admin. */
  invoiceProviders: InvoiceProviderConfigItem[];
  /** Bộ nhớ đối soát nhà cung cấp mô phỏng (providerRef -> invoiceNumber). */
  mockProviderIssuedByRef: Record<string, { invoiceNumber: string; lookupCode: string; issuedAt: string }>;
  /** "branchId:variantId" – không có key = CÒN HÀNG (đúng quy ước của types.ts). */
  unavailableVariants: Set<string>;
  /** Kho: nguyên liệu, tồn kho theo chi nhánh (có version cho optimistic locking) và nhật ký biến động. */
  ingredients: Ingredient[];
  inventory: Inventory[];
  inventoryLogs: InventoryLog[];
  /** Dự báo AI (Intelligence service): doanh thu + tiêu thụ nguyên liệu theo ngày, gồm cả lượt chạy cũ (isLatest=false). Chỉ đọc. */
  forecasts: AIForecast[];
  /** Gợi ý AI theo người dùng (Intelligence service). Nằm trong RAM: bấm vào gợi ý sẽ ghi clickedAt, reset cùng resetDb. */
  recommendations: AIRecommendation[];
  /** Chat AI cho khách (Intelligence service): phiên + tin nhắn, giữ trong RAM nên F5 là mất (reset cùng resetDb). */
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  /** Workforce (Store service): ca, hồ sơ nhân viên, lịch làm và bản ghi chấm công. Nằm trong RAM, reset cùng resetDb. */
  shifts: Shift[];
  staffProfiles: StaffProfile[];
  schedules: Schedule[];
  timekeepings: Timekeeping[];
  leaveRequests: LeaveRequest[];
  seq: {
    order: number; item: number; option: number; history: number; session: number;
    payment: number; allocation: number; invoice: number; invoiceItem: number; cashierShift: number; inventoryLog: number;
    chatSession: number; chatMessage: number; timekeeping: number; cart: number; cartItem: number; onlineCart: number; address: number;
  };
}

export const availKey = (branchId: number, variantId: number) => `${branchId}:${variantId}`;

const createDb = (): MockDb => {
  const inv = buildInventorySeed();
  const wf = buildWorkforceSeed();
  return {
    products: seedProducts(),
    tables: seedTables(),
    sessions: [],
    carts: [],
    onlineCarts: [],
    addresses: [],
    loyaltyCards: {},
    vouchers: [
      {
        id: 1,
        code: 'GIAM10',
        name: 'Giảm 10% đơn từ 50.000đ',
        discountType: 'Percent',
        discountValue: 10,
        maxDiscountAmount: 30_000,
        minOrderAmount: 50_000,
        branchId: null,
        applicableFulfillment: 'All',
        startsAt: '2025-01-01T00:00:00Z',
        endsAt: '2029-12-31T23:59:59Z',
        usageLimitTotal: 1000,
        usageLimitPerUser: 5,
        usedCount: 0,
        status: 'Active',
        createdAt: '2025-01-01T00:00:00Z',
      },
    ],
    orders: [],
    payments: [],
    cashierShifts: [],
    allocations: [],
    invoices: [],
    invoiceRequests: {},
    vatInvoiceRequests: [],
    invoiceProviders: [
      {
        id: 1,
        providerCode: 'MOCK',
        providerName: 'Mock E-Invoice Provider (Mô phỏng kiểm thử)',
        branchId: null,
        enabled: true,
        isActiveDefault: true,
        credentialsConfigured: true,
        apiBaseUrl: 'mock://smartcafe-einvoice',
        sellerName: 'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM',
        sellerTaxCode: '0318889999',
        sellerAddress: '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        sellerPhone: '02838221199',
        sellerEmail: 'einvoice@smartcafe.vn',
        invoiceSymbol: '1C26TAA',
        templateCode: '1/001',
        defaultFoodVatRate: 8,
        defaultServiceVatRate: 8,
        mockMode: 'SUCCESS',
        timeoutMs: 10000,
        updatedBy: null,
        updatedAt: null,
      },
      {
        id: 2,
        providerCode: 'MISA_MEINVOICE',
        providerName: 'MISA meInvoice',
        branchId: null,
        enabled: false,
        isActiveDefault: false,
        credentialsConfigured: false,
        apiBaseUrl: 'https://testapi.meinvoice.vn',
        sellerName: 'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM',
        sellerTaxCode: '0318889999',
        sellerAddress: '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        sellerPhone: '02838221199',
        sellerEmail: 'einvoice@smartcafe.vn',
        invoiceSymbol: '1C26TMM',
        templateCode: '1/001',
        defaultFoodVatRate: 8,
        defaultServiceVatRate: 8,
        mockMode: 'SUCCESS',
        timeoutMs: 15000,
        updatedBy: null,
        updatedAt: null,
      },
      {
        id: 3,
        providerCode: 'VIETTEL_SINVOICE',
        providerName: 'Viettel S-Invoice',
        branchId: null,
        enabled: false,
        isActiveDefault: false,
        credentialsConfigured: false,
        apiBaseUrl: 'https://api-vinvoice.viettel.vn',
        sellerName: 'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM',
        sellerTaxCode: '0318889999',
        sellerAddress: '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        sellerPhone: '02838221199',
        sellerEmail: 'einvoice@smartcafe.vn',
        invoiceSymbol: '1C26TVT',
        templateCode: '1/001',
        defaultFoodVatRate: 8,
        defaultServiceVatRate: 8,
        mockMode: 'SUCCESS',
        timeoutMs: 15000,
        updatedBy: null,
        updatedAt: null,
      },
      {
        id: 4,
        providerCode: 'VNPT_INVOICE',
        providerName: 'VNPT Invoice',
        branchId: null,
        enabled: false,
        isActiveDefault: false,
        credentialsConfigured: false,
        apiBaseUrl: 'https://portaltool-miennam.vnpt-invoice.com.vn',
        sellerName: 'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM',
        sellerTaxCode: '0318889999',
        sellerAddress: '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        sellerPhone: '02838221199',
        sellerEmail: 'einvoice@smartcafe.vn',
        invoiceSymbol: '1C26TVP',
        templateCode: '1/001',
        defaultFoodVatRate: 8,
        defaultServiceVatRate: 8,
        mockMode: 'SUCCESS',
        timeoutMs: 15000,
        updatedBy: null,
        updatedAt: null,
      },
    ],
    mockProviderIssuedByRef: {},
    unavailableVariants: new Set([availKey(BRANCH_ID, 41)]), // Matcha hết hàng
    ingredients: inv.ingredients,
    inventory: inv.inventory,
    inventoryLogs: inv.logs,
    forecasts: buildForecastSeed(),
    recommendations: buildRecommendationSeed(),
    chatSessions: [],
    chatMessages: [],
    shifts: wf.shifts,
    staffProfiles: wf.staffProfiles,
    schedules: wf.schedules,
    timekeepings: [],
    leaveRequests: wf.leaveRequests,
    seq: {
      order: 0, item: 0, option: 0, history: 0, session: 0, payment: 0, allocation: 0, invoice: 0, invoiceItem: 0, cashierShift: 0,
      inventoryLog: inv.logs.length, chatSession: 0, chatMessage: 0, timekeeping: 0, cart: 0, cartItem: 0, onlineCart: 0, address: 0,
    },
  };
};

export const db: MockDb = createDb();

/** Đưa mọi thứ về seed ban đầu (dùng trong beforeEach của test hoặc `__mock.resetDb()`). */
export const resetDb = () => Object.assign(db, createDb());

/** Backend lưu datetime không kèm timezone (UTC) → mock cố ý trả đúng dạng đó để normalizeTimestamps được chạy thật. */
export const nowNaive = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().slice(0, 19);
export const isExpired = (naive?: string | null) => !!naive && Date.parse(`${naive}Z`) <= Date.now();

export function findVariant(variantId: number): { seed: SeedProduct; variant: ProductVariant } | undefined {
  for (const seed of db.products) {
    const variant = seed.variants.find((v) => v.id === variantId);
    if (variant) return { seed, variant };
  }
  return undefined;
}

/** Sellable ⇔ product Active ∧ variant Active ∧ (không có row ∨ isAvailable). */
export const isSellable = (branchId: number, seed: SeedProduct, variant: ProductVariant) =>
  seed.product.status === 'Active' && variant.status === 'Active' && !db.unavailableVariants.has(availKey(branchId, variant.id));

export function toMenuProduct(seed: SeedProduct, branchId: number): MenuProduct {
  const active = seed.variants.filter((v) => v.status === 'Active');
  const prices = active.map((v) => v.price);
  const p = seed.product;
  return {
    id: p.id, categoryId: p.categoryId, name: p.name, image: p.image, description: p.description,
    temperature: p.temperature, caffeineLevel: p.caffeineLevel, flavorTags: p.flavorTags,
    status: p.status, sortOrder: p.sortOrder,
    price: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    isAvailable: active.some((v) => isSellable(branchId, seed, v)),
  };
}

/** Giả lập "người khác vừa sửa đơn" → lần PATCH kế tiếp của UI sẽ dính 409 VERSION_CONFLICT. */
export function bumpVersion(orderId: number): void {
  const order = db.orders.find((o) => o.id === orderId);
  if (order) {
    order.version += 1;
    order.updatedAt = nowNaive();
  }
}
