import { http, HttpResponse } from 'msw';
import type {
  AdjustInventoryInput, Inventory, InventoryItemView, InventoryLog, InventoryTransactionType, Page, Recipe,
} from '@/shared/types';
import { db, findVariant, nowNaive } from '../db';
import { fail, guarded, ok, readJson, requireAuth, url } from '../utils';
import { accountFromRequest, hasMockToken, type MockAccount } from './identity';

const ALL_TYPES: InventoryTransactionType[] = ['Import', 'Auto_Deduct', 'Refund', 'Waste', 'Adjustment', 'Stocktake'];
const ADJUST_TYPES: AdjustInventoryInput['transactionType'][] = ['Waste', 'Adjustment', 'Stocktake'];

const invalid = (message: string): never => fail(400, 'VALIDATION_ERROR', message);

function intParam(sp: URLSearchParams, name: string, opts: { required?: boolean; fallback?: number; min?: number; max?: number } = {}): number | undefined {
  const raw = sp.get(name);
  if (raw === null || raw === '') {
    if (opts.required) invalid(`Thiếu ${name}`);
    return opts.fallback;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < (opts.min ?? 1) || n > (opts.max ?? Number.POSITIVE_INFINITY)) invalid(`${name} không hợp lệ`);
  return n;
}

/** Bỏ dấu + thường hoá để tìm "ca phe" ra "Cà phê". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase().trim();

/** createdAt của mock không kèm timezone (UTC) → thêm 'Z' trước khi so sánh. */
const ts = (value: string): number => Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`);

function timeParam(sp: URLSearchParams, name: 'from' | 'to'): number | undefined {
  const raw = sp.get(name);
  if (!raw) return undefined;
  const t = ts(raw);
  if (Number.isNaN(t)) invalid(`${name} không phải thời điểm hợp lệ`);
  return t;
}

/** Cùng quy tắc với UI: available = tồn − đang giữ; sắp hết ⇔ available ≤ reorderLevel (bao gồm cả hết hàng). */
export function toInventoryView(row: Inventory): InventoryItemView {
  const ingredient = db.ingredients.find((i) => i.id === row.ingredientId);
  const available = row.quantityInStock - row.reservedQuantity;
  return {
    ...row,
    ingredientName: ingredient?.name ?? `Nguyên liệu #${row.ingredientId}`,
    unit: ingredient?.unit ?? '',
    available,
    isLow: available <= row.reorderLevel,
  };
}

/** Quản lý phải đăng nhập (401) và đúng vai trò (403). Token do mock cấp nhưng hết hạn → accountFromRequest trả undefined → 401. */
function requireManager(request: Request, action = 'điều chỉnh kho'): MockAccount {
  const account = accountFromRequest(request);
  if (!account) {
    if (hasMockToken(request)) fail(401, 'UNAUTHORIZED', 'Phiên đăng nhập không còn hợp lệ');
    return fail(401, 'UNAUTHORIZED', 'Chưa đăng nhập');
  }
  if (account.roleName !== 'Manager') fail(403, 'FORBIDDEN', `Chỉ quản lý mới được ${action}`);
  return account;
}

function recipeBranch(request: Request, branchValue: string | null): number {
  const manager = requireManager(request, 'quản lý công thức');
  const branchId = branchValue === null ? manager.branchId : Number(branchValue);
  if (branchId === null || !Number.isInteger(branchId) || branchId <= 0) fail(400, 'VALIDATION_ERROR', 'Thiếu chi nhánh');
  if (manager.branchId !== branchId) fail(403, 'FORBIDDEN', 'Bạn không quản lý chi nhánh này');
  return branchId;
}

function recipeView(variantId: number, branchId: number | null) {
  const rows = db.recipes.filter((row) => row.variantId === variantId);
  if (rows.length === 0) fail(404, 'RECIPE_NOT_FOUND', `Chưa có công thức cho phiên bản ${variantId}`);
  const items = rows.map((row) => {
    const ingredient = db.ingredients.find((item) => item.id === row.ingredientId);
    if (!ingredient) fail(404, 'INGREDIENT_NOT_FOUND', `Không tìm thấy nguyên liệu ${row.ingredientId}`);
    const branchCost = branchId === null
      ? undefined
      : db.inventory.find((stock) => stock.branchId === branchId && stock.ingredientId === row.ingredientId)?.averageCost;
    const averageCost = branchCost ?? ingredient.averageCost ?? 0;
    return {
      id: row.id,
      recipeId: variantId,
      ingredientId: row.ingredientId,
      ingredientName: ingredient.name,
      unit: ingredient.unit,
      quantityRequired: row.quantityRequired,
      averageCost,
      lineCost: averageCost * row.quantityRequired,
    };
  });
  return {
    variantId,
    items,
    costPrice: items.reduce((total, item) => total + item.lineCost, 0),
  };
}

function parseRecipeItems(body: unknown): Omit<Recipe, 'id' | 'variantId'>[] {
  if (!body || typeof body !== 'object') return invalid('Body công thức không hợp lệ');
  const rawItems = (body as { items?: unknown }).items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return invalid('Công thức phải có ít nhất một nguyên liệu');
  }
  const items = rawItems.map((raw) => {
    if (!raw || typeof raw !== 'object') return invalid('Dòng công thức không hợp lệ');
    const item = raw as { ingredientId?: unknown; ingredient_id?: unknown; quantityRequired?: unknown; quantity_required?: unknown };
    const ingredientId = Number(item.ingredientId ?? item.ingredient_id);
    const quantityRequired = Number(item.quantityRequired ?? item.quantity_required);
    if (!Number.isInteger(ingredientId) || !db.ingredients.some((ingredient) => ingredient.id === ingredientId)) return invalid('Nguyên liệu không hợp lệ');
    if (!Number.isFinite(quantityRequired) || quantityRequired <= 0) return invalid('Định lượng phải lớn hơn 0');
    return { ingredientId, quantityRequired };
  });
  if (new Set(items.map((item) => item.ingredientId)).size !== items.length) return invalid('Nguyên liệu không được trùng lặp');
  return items;
}

function parseAdjustment(body: Partial<AdjustInventoryInput> | null): AdjustInventoryInput {
  if (!body || typeof body !== 'object') return invalid('Body không hợp lệ');
  const { branchId, ingredientId, transactionType, quantityChanged, reason, version } = body;
  if (!Number.isInteger(branchId)) invalid('Thiếu branchId');
  if (!Number.isInteger(ingredientId)) invalid('Thiếu ingredientId');
  if (!transactionType || !ADJUST_TYPES.includes(transactionType)) invalid('transactionType chỉ nhận Waste | Adjustment | Stocktake');
  if (typeof quantityChanged !== 'number' || !Number.isFinite(quantityChanged) || quantityChanged === 0) invalid('Số lượng thay đổi phải khác 0');
  if (typeof reason !== 'string' || reason.trim() === '') invalid('Lý do là bắt buộc');
  if (transactionType === 'Waste' && (quantityChanged as number) >= 0) invalid('Hao hụt (Waste) phải có số lượng thay đổi âm');
  if (!Number.isInteger(version)) invalid('Thiếu version của tồn kho');
  return {
    branchId: branchId as number,
    ingredientId: ingredientId as number,
    transactionType: transactionType as AdjustInventoryInput['transactionType'],
    quantityChanged: quantityChanged as number,
    reason: (reason as string).trim(),
    version: version as number,
  };
}

export const inventoryHandlers = [
  // GET /inventory/recipes?branch_id=&page=&size=
  http.get(
    url('/inventory/recipes'),
    guarded(({ request }) => {
      const sp = new URL(request.url).searchParams;
      const branchId = recipeBranch(request, sp.get('branch_id'));
      const variantId = intParam(sp, 'variant_id');
      const page = intParam(sp, 'page', { fallback: 0, min: 0 }) as number;
      const size = intParam(sp, 'size', { fallback: 20, max: 100 }) as number;
      const variantIds = [...new Set(db.recipes.map((row) => row.variantId))]
        .filter((id) => variantId === undefined || id === variantId)
        .sort((a, b) => a - b);
      const items = variantIds.map((id) => {
        const recipeItems = db.recipes.filter((row) => row.variantId === id);
        const costPrice = recipeItems.reduce((sum, row) => {
          const cost = db.inventory.find((stock) => stock.branchId === branchId && stock.ingredientId === row.ingredientId)?.averageCost ?? 0;
          return sum + cost * row.quantityRequired;
        }, 0);
        return { variantId: id, ingredientCount: recipeItems.length, costPrice };
      });
      const totalPages = Math.ceil(items.length / size);
      return ok(items.slice(page * size, (page + 1) * size), { page, size, totalElements: items.length, totalPages });
    }),
  ),

  // GET /inventory/recipes/variants/:variantId?branch_id=
  http.get(
    url('/inventory/recipes/variants/:variantId'),
    guarded(({ request, params }) => {
      const branchId = recipeBranch(request, new URL(request.url).searchParams.get('branch_id'));
      const variantId = Number(params.variantId);
      if (!Number.isInteger(variantId) || !findVariant(variantId)) fail(404, 'VARIANT_NOT_FOUND', 'Không tìm thấy phiên bản món');
      return HttpResponse.json(recipeView(variantId, branchId));
    }),
  ),

  // PUT /inventory/recipes/variants/:variantId
  http.put(
    url('/inventory/recipes/variants/:variantId'),
    guarded(async ({ request, params }) => {
      const manager = requireManager(request, 'quản lý công thức');
      if (manager.branchId === null) fail(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
      const variantId = Number(params.variantId);
      if (!Number.isInteger(variantId) || !findVariant(variantId)) fail(404, 'VARIANT_NOT_FOUND', 'Không tìm thấy phiên bản món');
      const items = parseRecipeItems(await readJson<unknown>(request));
      db.recipes = db.recipes.filter((row) => row.variantId !== variantId);
      for (const item of items) {
        db.seq.recipeItem += 1;
        db.recipes.push({ id: db.seq.recipeItem, variantId, ...item });
      }
      return HttpResponse.json(recipeView(variantId, null));
    }),
  ),

  // DELETE /inventory/recipes/:id
  http.delete(
    url('/inventory/recipes/:id'),
    guarded(({ request, params }) => {
      const manager = requireManager(request, 'quản lý công thức');
      if (manager.branchId === null) fail(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
      const id = Number(params.id);
      const index = db.recipes.findIndex((row) => row.id === id);
      if (index < 0) fail(404, 'RECIPE_NOT_FOUND', `Không tìm thấy nguyên liệu công thức ${id}`);
      db.recipes.splice(index, 1);
      return ok({ id });
    }),
  ),

  // GET /inventory/stock?branchId=&q=&lowOnly=
  http.get(
    url('/inventory/stock'),
    guarded(({ request }) => {
      requireAuth(request);
      const sp = new URL(request.url).searchParams;
      const branchId = intParam(sp, 'branchId', { required: true });
      const q = fold(sp.get('q') ?? '');
      const lowOnly = sp.get('lowOnly') === 'true';

      const items = db.inventory
        .filter((row) => row.branchId === branchId)
        .map(toInventoryView)
        .filter((v) => (q === '' || fold(v.ingredientName).includes(q)) && (!lowOnly || v.isLow))
        .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName, 'vi'));
      return HttpResponse.json<InventoryItemView[]>(items);
    }),
  ),

  // GET /inventory/logs?branchId=&ingredientId=&transactionType=&from=&to=&page=&pageSize=
  http.get(
    url('/inventory/logs'),
    guarded(({ request }) => {
      requireAuth(request);
      const sp = new URL(request.url).searchParams;
      const branchId = intParam(sp, 'branchId', { required: true });
      const ingredientId = intParam(sp, 'ingredientId');
      const type = sp.get('transactionType') as InventoryTransactionType | null;
      if (type && !ALL_TYPES.includes(type)) invalid(`transactionType không hợp lệ: ${type}`);
      const from = timeParam(sp, 'from');
      const to = timeParam(sp, 'to');
      const page = intParam(sp, 'page', { fallback: 1 }) as number;
      const pageSize = intParam(sp, 'pageSize', { fallback: 20, max: 200 }) as number;

      const rows = db.inventoryLogs
        .filter((l) => l.branchId === branchId)
        .filter((l) => ingredientId === undefined || l.ingredientId === ingredientId)
        .filter((l) => !type || l.transactionType === type)
        .filter((l) => (from === undefined || ts(l.createdAt) >= from) && (to === undefined || ts(l.createdAt) <= to))
        .sort((a, b) => ts(b.createdAt) - ts(a.createdAt) || b.id - a.id);

      const start = (page - 1) * pageSize;
      return HttpResponse.json<Page<InventoryLog>>({ items: rows.slice(start, start + pageSize), total: rows.length, page, pageSize });
    }),
  ),

  // POST /inventory/adjustments — Waste / Adjustment / Stocktake. Chỉ Manager của đúng chi nhánh; so version (optimistic lock).
  http.post(
    url('/inventory/adjustments'),
    guarded(async ({ request }) => {
      const manager = requireManager(request);
      const input = parseAdjustment(await readJson<Partial<AdjustInventoryInput> | null>(request));
      if (manager.branchId !== input.branchId) fail(403, 'FORBIDDEN', 'Bạn không quản lý chi nhánh này');

      const row = db.inventory.find((r) => r.branchId === input.branchId && r.ingredientId === input.ingredientId);
      if (!row) fail(404, 'INGREDIENT_NOT_FOUND', `Không tìm thấy nguyên liệu ${input.ingredientId} trong kho`);
      if (row.version !== input.version) fail(409, 'VERSION_CONFLICT', 'Tồn kho đã được người khác thay đổi, vui lòng tải lại');

      const balanceAfter = row.quantityInStock + input.quantityChanged;
      if (balanceAfter < 0) fail(400, 'INSUFFICIENT_STOCK', 'Số lượng giảm vượt quá tồn kho hiện có');

      row.quantityInStock = balanceAfter;
      row.version += 1;
      row.updatedAt = nowNaive();

      db.seq.inventoryLog += 1;
      const log: InventoryLog = {
        id: db.seq.inventoryLog,
        idempotencyKey: null,
        branchId: input.branchId,
        ingredientId: input.ingredientId,
        transactionType: input.transactionType,
        quantityChanged: input.quantityChanged,
        balanceAfter,
        referenceType: null,
        referenceId: null,
        reason: input.reason,
        createdBy: manager.id,
        createdAt: nowNaive(),
      };
      db.inventoryLogs.push(log);
      return HttpResponse.json<InventoryLog>(log, { status: 201 });
    }),
  ),

  // GET /inventory/ingredients
  http.get(
    url('/inventory/ingredients'),
    guarded(({ request }) => {
      const sp = new URL(request.url).searchParams;
      const q = fold(sp.get('q') ?? '');
      const isActiveParam = sp.get('is_active');
      const page = intParam(sp, 'page', { fallback: 0, min: 0 }) as number;
      const size = intParam(sp, 'size', { fallback: 10, min: 1, max: 100 }) as number;

      let list = [...db.ingredients];
      if (q) list = list.filter((i) => fold(i.name).includes(q));
      if (isActiveParam !== null) {
        const active = isActiveParam === 'true';
        list = list.filter((i) => i.isActive === active);
      }

      const totalElements = list.length;
      const totalPages = Math.max(1, Math.ceil(totalElements / size));
      const start = page * size;
      const pageItems = list.slice(start, start + size);

      return ok(pageItems, { page, size, totalElements, totalPages });
    }),
  ),

  // POST /inventory/ingredients
  http.post(
    url('/inventory/ingredients'),
    guarded(async ({ request }) => {
      const body = await readJson<{ name: string; unit: string; averageCost?: number; isActive?: boolean }>(request);
      if (!body.name || !body.unit) fail(400, 'VALIDATION_ERROR', 'Thiếu tên hoặc đơn vị');
      const maxId = db.ingredients.reduce((m, i) => Math.max(m, i.id), 0);
      const newIng = {
        id: maxId + 1,
        name: body.name.trim(),
        unit: body.unit.trim(),
        averageCost: body.averageCost ?? 0,
        isActive: body.isActive ?? true,
      };
      db.ingredients.push(newIng);
      return ok(newIng, null, { status: 201 });
    }),
  ),

  // PUT /inventory/ingredients/:id
  http.put(
    url('/inventory/ingredients/:id'),
    guarded(async ({ request, params }) => {
      const id = Number(params.id);
      const body = await readJson<{ name: string; unit: string; averageCost?: number; isActive?: boolean }>(request);
      const ing = db.ingredients.find((i) => i.id === id);
      if (!ing) fail(404, 'NOT_FOUND', 'Không tìm thấy nguyên liệu');
      if (body.name) ing.name = body.name.trim();
      if (body.unit) ing.unit = body.unit.trim();
      if (body.averageCost !== undefined) ing.averageCost = body.averageCost;
      if (body.isActive !== undefined) ing.isActive = body.isActive;
      return ok(ing);
    }),
  ),

  // PATCH /inventory/ingredients/:id/active
  http.patch(
    url('/inventory/ingredients/:id/active'),
    guarded(async ({ request, params }) => {
      const id = Number(params.id);
      const body = await readJson<{ is_active?: boolean; isActive?: boolean }>(request);
      const ing = db.ingredients.find((i) => i.id === id);
      if (!ing) fail(404, 'NOT_FOUND', 'Không tìm thấy nguyên liệu');
      const nextActive = body.is_active ?? body.isActive ?? true;
      ing.isActive = nextActive;
      return ok(ing);
    }),
  ),

  // DELETE /inventory/ingredients/:id
  http.delete(
    url('/inventory/ingredients/:id'),
    guarded(({ params }) => {
      const id = Number(params.id);
      const idx = db.ingredients.findIndex((i) => i.id === id);
      if (idx === -1) fail(404, 'NOT_FOUND', 'Không tìm thấy nguyên liệu');
      db.ingredients.splice(idx, 1);
      return ok({ id });
    }),
  ),
];
