import type {
  AdjustInventoryInput,
  Ingredient,
  InventoryItemView,
  InventoryLog,
  ListInventoryLogsParams,
  ListInventoryParams,
  Page,
  PurchaseOrder,
  PurchaseOrderDetail,
  PurchaseOrderStatus,
  Supplier,
} from '@/shared/types';
import { http } from './http';

const P = '/inventory';

export interface RecipeItemView {
  id: number;
  recipeId: number;
  ingredientId: number;
  ingredientName: string;
  unit: string;
  quantityRequired: number;
  averageCost: number;
  lineCost: number;
}

export interface RecipeView {
  variantId: number;
  items: RecipeItemView[];
  costPrice: number;
}

export interface RecipeItemInput {
  ingredientId: number;
  quantityRequired: number;
}

export interface RecipeSummaryView {
  variantId: number;
  ingredientCount: number;
}

const recipeNumber = (value: unknown, field: string): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Phản hồi công thức không hợp lệ: ${field}`);
  return parsed;
};

function toRecipeView(raw: unknown): RecipeView {
  if (!raw || typeof raw !== 'object') throw new Error('Phản hồi công thức không hợp lệ');
  const recipe = raw as Record<string, unknown>;
  if (!Array.isArray(recipe.items)) throw new Error('Phản hồi công thức thiếu danh sách nguyên liệu');
  return {
    variantId: recipeNumber(recipe.variantId, 'variantId'),
    costPrice: recipeNumber(recipe.costPrice, 'costPrice'),
    items: recipe.items.map((rawItem) => {
      if (!rawItem || typeof rawItem !== 'object') throw new Error('Dòng công thức không hợp lệ');
      const item = rawItem as Record<string, unknown>;
      if (typeof item.ingredientName !== 'string' || typeof item.unit !== 'string') throw new Error('Dòng công thức thiếu tên hoặc đơn vị nguyên liệu');
      return {
        id: recipeNumber(item.id, 'id'),
        recipeId: recipeNumber(item.recipeId, 'recipeId'),
        ingredientId: recipeNumber(item.ingredientId, 'ingredientId'),
        ingredientName: item.ingredientName,
        unit: item.unit,
        quantityRequired: recipeNumber(item.quantityRequired, 'quantityRequired'),
        averageCost: recipeNumber(item.averageCost, 'averageCost'),
        lineCost: recipeNumber(item.lineCost, 'lineCost'),
      };
    }),
  };
}

export const getRecipeForVariant = async (variantId: number, branchId: number, signal?: AbortSignal) =>
  toRecipeView(await http.get<unknown>(`${P}/recipes/variants/${variantId}`, { query: { branch_id: branchId }, signal }));

export const listRecipeSummaries = async (branchId: number, signal?: AbortSignal): Promise<RecipeSummaryView[]> => {
  const summaries: RecipeSummaryView[] = [];
  const size = 100;
  for (let page = 0; ; page += 1) {
    const { data, meta } = await http.getWithMeta<unknown[]>(`${P}/recipes`, {
      query: { branch_id: branchId, page, size },
      signal,
    });
    const rows = Array.isArray(data) ? data : [];
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') throw new Error('Dòng tóm tắt công thức không hợp lệ');
      const summary = raw as Record<string, unknown>;
      summaries.push({
        variantId: recipeNumber(summary.variantId, 'variantId'),
        ingredientCount: recipeNumber(summary.ingredientCount, 'ingredientCount'),
      });
    }
    const totalPages = Number(meta?.totalPages ?? 1);
    if (!Number.isFinite(totalPages) || page + 1 >= totalPages || rows.length === 0) return summaries;
  }
};

export const setRecipeForVariant = async (variantId: number, items: RecipeItemInput[]) =>
  toRecipeView(await http.put<unknown>(`${P}/recipes/variants/${variantId}`, { items }, { snake: true }));

export const deleteRecipeItem = (id: number) => http.delete(`${P}/recipes/${id}`);

export interface ListIngredientsParams {
  q?: string;
  isActive?: boolean;
  page?: number;
  size?: number;
}

export interface IngredientInput {
  name: string;
  unit: string;
  averageCost?: number;
  isActive?: boolean;
}

export interface IngredientPage {
  items: Ingredient[];
  meta: {
    page: number;
    size: number;
    totalElements: number;
    totalPages: number;
  };
}

export const listIngredients = () => http.get<Ingredient[]>(`${P}/ingredients`);

export const listIngredientsPaged = async (
  params: ListIngredientsParams = {},
  signal?: AbortSignal,
): Promise<IngredientPage> => {
  const page = params.page ? Math.max(0, params.page - 1) : 0;
  const size = params.size ?? 10;
  const { data, meta } = await http.getWithMeta<Ingredient[]>(`${P}/ingredients`, {
    query: {
      q: params.q?.trim() || undefined,
      is_active: params.isActive,
      page,
      size,
    },
    signal,
  });
  const items = Array.isArray(data) ? data : [];
  const totalElements = Number(meta?.totalElements ?? meta?.total ?? items.length);
  const totalPages = Number(meta?.totalPages ?? Math.max(1, Math.ceil(totalElements / size)));
  const currentPage = Number(meta?.page != null ? meta.page + 1 : (params.page ?? 1));
  return {
    items,
    meta: {
      page: currentPage,
      size,
      totalElements,
      totalPages,
    },
  };
};

export const createIngredient = (input: IngredientInput) =>
  http.post<Ingredient>(`${P}/ingredients`, input);

export const updateIngredient = (id: number, input: IngredientInput) =>
  http.put<Ingredient>(`${P}/ingredients/${id}`, input);

export const updateIngredientStatus = (id: number, isActive: boolean) =>
  http.patch<Ingredient>(`${P}/ingredients/${id}/active`, { is_active: isActive });

export const deleteIngredient = (id: number) =>
  http.delete(`${P}/ingredients/${id}`);
export const listSuppliers = () => http.get<Supplier[]>(`${P}/suppliers`);

export const listInventory = (params: ListInventoryParams) => http.get<InventoryItemView[]>(`${P}/stock`, { query: params });
export const listInventoryLogs = (params: ListInventoryLogsParams) =>
  http.get<Page<InventoryLog>>(`${P}/logs`, { query: params });
/** Waste / Adjustment / Stocktake – bắt buộc `reason`. */
export const adjustInventory = (input: AdjustInventoryInput) => http.post<InventoryLog>(`${P}/adjustments`, input);

export const listPurchaseOrders = (branchId: number, status?: PurchaseOrderStatus) =>
  http.get<PurchaseOrder[]>(`${P}/purchase-orders`, { query: { branchId, status } });
export const getPurchaseOrder = (id: number) => http.get<PurchaseOrderDetail>(`${P}/purchase-orders/${id}`);

export interface RecipeItem {
  id?: number;
  recipeId?: number;
  ingredientId: number;
  ingredientName?: string;
  unit?: string;
  quantityRequired: number;
  averageCost?: number;
  lineCost?: number;
}

export interface RecipeResponse {
  variantId: number;
  items: RecipeItem[];
  costPrice?: number;
}

export interface RecipeSummaryResponse {
  variantId: number;
  ingredientCount: number;
  costPrice?: number;
}

export interface RecipeItemInput {
  ingredientId: number;
  quantityRequired: number;
}

export interface RecipeRequest {
  items: RecipeItemInput[];
}

export const getRecipeByVariant = (variantId: number, branchId?: number) =>
  http.get<RecipeResponse>(`${P}/recipes/variants/${variantId}`, {
    query: branchId ? { branch_id: branchId } : undefined,
  });

export const setRecipeForVariant = (variantId: number, input: RecipeRequest) =>
  http.put<RecipeResponse>(`${P}/recipes/variants/${variantId}`, input);

export const addRecipeItem = (variantId: number, item: RecipeItemInput) =>
  http.post<RecipeItem>(`${P}/recipes/variants/${variantId}/items`, item);

export const updateRecipeItem = (id: number, item: RecipeItemInput) =>
  http.put<RecipeItem>(`${P}/recipes/${id}`, item);

export const deleteRecipeItem = (id: number) =>
  http.delete(`${P}/recipes/${id}`);

export const listRecipeSummaries = (params?: { branchId?: number; variantId?: number; page?: number; size?: number }) =>
  http.get<RecipeSummaryResponse[]>(`${P}/recipes`, {
    query: {
      branch_id: params?.branchId,
      variant_id: params?.variantId,
      page: params?.page ?? 0,
      size: params?.size ?? 100,
    },
  });
