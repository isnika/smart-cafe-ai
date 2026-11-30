import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Coffee, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthBranchId } from '@/features/auth/branch-context';
import { isApiError, catalogApi, inventoryApi } from '@/shared/api';
import type { RecipeView } from '@/shared/api/inventory';
import type { Category, Ingredient, MenuProduct, ProductDetail } from '@/shared/types';
import { formatVnd } from '@/shared/lib';
import { Badge, Button, Card, Input, Skeleton } from '@/shared/ui';

interface RecipeDraftRow {
  key: string;
  ingredientId: string;
  quantityRequired: string;
}

const RECIPE_KEY = (branchId: number | null, variantId: number | null) => ['manager', 'recipe', branchId, variantId] as const;
const FIELD_CLASS = 'h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-body text-gray-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200';
const fold = (value: string) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const errorMessage = (error: unknown) => isApiError(error) ? error.message : error instanceof Error ? error.message : 'Đã có lỗi xảy ra.';

function RecipeEditorPanel({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="recipe-panel-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="fixed inset-y-0 right-0 m-0 h-full max-h-full w-full max-w-2xl rounded-l-xl border-0 bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-gray-900/50"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-gray-200 px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <p className="text-caption text-gray-500">Chỉnh sửa công thức</p>
              <h2 id="recipe-panel-title" className="truncate text-h3 text-gray-900">{title}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Đóng" className="shrink-0 rounded-md p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600">
              <X aria-hidden className="size-5" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
        </div>
      )}
    </dialog>
  );
}

type RecipeStatus = 'configured' | 'missing' | 'partial' | 'no-variants';

interface ProductRecipeData {
  statuses: Record<number, RecipeStatus>;
  details: Record<number, ProductDetail>;
}

async function loadActiveIngredients(signal?: AbortSignal): Promise<Ingredient[]> {
  const items: Ingredient[] = [];
  let page = 1;
  while (true) {
    const result = await inventoryApi.listIngredientsPaged({ isActive: true, page, size: 100 }, signal);
    items.push(...result.items);
    if (page >= result.meta.totalPages || result.items.length === 0) return items;
    page += 1;
  }
}

async function loadProductRecipeData(
  products: MenuProduct[],
  branchId: number,
  signal?: AbortSignal,
): Promise<ProductRecipeData> {
  const [summaries, details] = await Promise.all([
    inventoryApi.listRecipeSummaries(branchId, signal),
    (async () => {
      const results: ProductDetail[] = [];
      for (let offset = 0; offset < products.length; offset += 8) {
        const batch = await Promise.all(
          products.slice(offset, offset + 8).map((product) => catalogApi.getProduct(product.id, branchId, signal)),
        );
        results.push(...batch);
      }
      return results;
    })(),
  ]);
  const configuredVariants = new Set(
    summaries.filter((summary) => summary.ingredientCount > 0).map((summary) => summary.variantId),
  );
  const detailByProduct: Record<number, ProductDetail> = {};
  const statusByProduct: Record<number, RecipeStatus> = {};

  products.forEach((product, index) => {
    const detail = details[index];
    detailByProduct[product.id] = detail;
    const activeVariantIds = detail.variants.filter((variant) => variant.status === 'Active').map((variant) => variant.id);
    const configuredCount = activeVariantIds.filter((variantId) => configuredVariants.has(variantId)).length;
    statusByProduct[product.id] = activeVariantIds.length === 0
      ? 'no-variants'
      : configuredCount > 0
        ? 'configured'
        : 'missing';
  });

  return { statuses: statusByProduct, details: detailByProduct };
}

function ProductCardList({
  products,
  statuses,
  categories,
  categoryId,
  onCategoryChange,
  search,
  onSearchChange,
  productId,
  onProductChange,
}: {
  products: MenuProduct[];
  statuses: Record<number, RecipeStatus>;
  categories: Category[];
  categoryId: number | null;
  onCategoryChange: (id: number | null) => void;
  search: string;
  onSearchChange: (value: string) => void;
  productId: number | null;
  onProductChange: (id: number) => void;
}) {
  return (
    <section aria-labelledby="recipe-products-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="recipe-products-heading" className="text-h4 text-gray-900">Chọn món cần cập nhật</h2>
          <p className="mt-1 text-body text-gray-600">Chọn một món để xem và chỉnh sửa công thức.</p>
        </div>
        <div className="w-full sm:max-w-sm">
          <Input
            label="Tìm món trong danh sách"
            placeholder="Nhập tên món, ví dụ: Cà phê sữa đá"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            leftIcon={<Search aria-hidden />}
          />
        </div>
      </div>
      <div role="group" aria-label="Lọc món theo danh mục" className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={categoryId === null}
          onClick={() => onCategoryChange(null)}
          className={`rounded-full border px-4 py-2 text-body font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 ${
            categoryId === null ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-primary-300 hover:bg-primary-50'
          }`}
        >
          Tất cả danh mục
        </button>
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            aria-pressed={categoryId === category.id}
            onClick={() => onCategoryChange(category.id)}
            className={`rounded-full border px-4 py-2 text-body font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 ${
              categoryId === category.id ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-primary-300 hover:bg-primary-50'
            }`}
          >
            {category.name}
          </button>
        ))}
      </div>
      {products.length === 0 ? (
        <Card padding="md"><p role="status">Không tìm thấy món phù hợp. Hãy thử từ khóa khác.</p></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => {
            const selected = product.id === productId;
            const recipeStatus = statuses[product.id];
            const priceRange = product.price == null
              ? 'Chưa có giá'
              : product.maxPrice != null && product.maxPrice > product.price
                ? `${formatVnd(product.price)} – ${formatVnd(product.maxPrice)}`
                : formatVnd(product.price);
            return (
              <button
                key={product.id}
                type="button"
                aria-label={`Chọn món ${product.name}`}
                aria-pressed={selected}
                onClick={() => onProductChange(product.id)}
                className={`group flex min-h-28 w-full items-center gap-4 rounded-xl border bg-white p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-dropdown focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 ${
                  selected ? 'border-primary-500 bg-primary-50 ring-2 ring-primary-100' : 'border-gray-200'
                }`}
              >
                {product.image ? (
                  <img src={product.image} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary-700">
                    <Coffee aria-hidden className="size-7" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-gray-900">{product.name}</span>
                  <span className="mt-1 block text-caption text-gray-600">Giá bán: {priceRange}</span>
                  <span className="mt-2 block">
                    <Badge tone={recipeStatus === 'missing' ? 'warning' : recipeStatus === 'partial' ? 'info' : recipeStatus === 'configured' ? 'success' : 'neutral'}>
                      {recipeStatus === 'missing' ? 'Chưa có công thức' : recipeStatus === 'partial' ? 'Thiếu công thức' : recipeStatus === 'configured' ? 'Đã có công thức' : 'Chưa có phiên bản'}
                    </Badge>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function RecipeEditor({
  branchId,
  variantId,
  productName,
  variantName,
  recipe,
  ingredients,
  costByIngredientId,
}: {
  branchId: number;
  variantId: number;
  productName: string;
  variantName: string;
  recipe: RecipeView | null;
  ingredients: Ingredient[];
  costByIngredientId: Map<number, number>;
}) {
  const queryClient = useQueryClient();
  const nextRowId = useRef(0);
  const initialRows = recipe?.items.map((item) => ({
    key: `recipe-${item.id}`,
    ingredientId: String(item.ingredientId),
    quantityRequired: String(item.quantityRequired),
  })) ?? [];
  const [rows, setRows] = useState<RecipeDraftRow[]>(initialRows);
  const [formError, setFormError] = useState('');
  const recipeKey = RECIPE_KEY(branchId, variantId);
  const ingredientById = useMemo(() => new Map(ingredients.map((item) => [item.id, item])), [ingredients]);
  const initialSignature = JSON.stringify(initialRows.map(({ ingredientId, quantityRequired }) => [ingredientId, quantityRequired]));
  const currentSignature = JSON.stringify(rows.map(({ ingredientId, quantityRequired }) => [ingredientId, quantityRequired]));
  const dirty = initialSignature !== currentSignature;
  const ids = rows.map((row) => Number(row.ingredientId)).filter((id) => Number.isInteger(id) && id > 0);
  const duplicateIngredients = new Set(ids).size !== ids.length;
  const quantitiesValid = rows.every((row) => {
    const quantity = Number(row.quantityRequired);
    return Number.isFinite(quantity) && quantity >= 0.001;
  });
  const ingredientsValid = rows.every((row) => ingredientById.has(Number(row.ingredientId)));
  const canSave = dirty && (rows.length === 0 ? !!recipe : ingredientsValid && quantitiesValid && !duplicateIngredients);
  const estimatedCost = !dirty && recipe
    ? recipe.costPrice
    : rows.reduce((total, row) => {
      const ingredientId = Number(row.ingredientId);
      const currentItem = recipe?.items.find((item) => item.ingredientId === ingredientId);
      const averageCost =
        costByIngredientId.get(ingredientId)
        ?? currentItem?.averageCost
        ?? ingredientById.get(ingredientId)?.averageCost
        ?? 0;
      const quantity = Number(row.quantityRequired);
      return total + (Number.isFinite(quantity) ? averageCost * quantity : 0);
    }, 0);
  const hasUnknownCost = rows.some((row) => {
    const ingredientId = Number(row.ingredientId);
    const cost =
      costByIngredientId.get(ingredientId)
      ?? recipe?.items.find((item) => item.ingredientId === ingredientId)?.averageCost
      ?? ingredientById.get(ingredientId)?.averageCost;
    return ingredientById.has(ingredientId) && cost == null;
  });

  const save = useMutation({
    mutationFn: async () => {
      if (rows.length === 0 && recipe) {
        await Promise.all(recipe.items.map((item) => inventoryApi.deleteRecipeItem(item.id)));
        return null;
      }
      const items = rows.map((row) => ({ ingredientId: Number(row.ingredientId), quantityRequired: Number(row.quantityRequired) }));
      return inventoryApi.setRecipeForVariant(variantId, items);
    },
    onSuccess: () => {
      toast.success(rows.length === 0 ? 'Đã xoá công thức' : 'Đã lưu công thức');
      setFormError('');
    },
    onError: (error) => {
      setFormError(errorMessage(error));
      toast.error(errorMessage(error));
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: recipeKey }),
        queryClient.invalidateQueries({ queryKey: ['manager', 'recipe-status', branchId] }),
      ]);
    },
  });

  const addRow = () => {
    setFormError('');
    setRows((current) => [...current, { key: `draft-${nextRowId.current++}`, ingredientId: '', quantityRequired: '' }]);
  };
  const updateRow = (key: string, patch: Partial<RecipeDraftRow>) => {
    setFormError('');
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  };
  const removeRow = (key: string) => {
    setFormError('');
    setRows((current) => current.filter((row) => row.key !== key));
  };

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-h4 text-gray-900">{productName} · {variantName}</h2>
          <p className="mt-1 text-caption text-gray-500">Định lượng nguyên liệu cho một đơn vị món.</p>
        </div>
        <div className="rounded-lg bg-primary-50 px-4 py-2 text-right">
          <p className="text-caption text-gray-600">Chi phí nguyên liệu / món</p>
          <p className="font-semibold text-primary-800">{hasUnknownCost ? 'Chưa đủ dữ liệu' : formatVnd(estimatedCost)}</p>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center">
          <p className="font-medium text-gray-800">{recipe ? 'Công thức hiện chưa có nguyên liệu.' : 'Món này chưa có công thức.'}</p>
          <p className="mt-1 text-caption text-gray-500">Thêm nguyên liệu và định lượng cần dùng cho mỗi món.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-body">
            <thead>
              <tr className="border-b border-gray-200 text-caption text-gray-500">
                <th scope="col" className="pb-2 pr-3 font-medium">Nguyên liệu</th>
                <th scope="col" className="w-48 pb-2 pr-3 font-medium">Định lượng</th>
                <th scope="col" className="w-24 pb-2 pr-3 font-medium">Đơn vị</th>
                <th scope="col" className="w-32 pb-2 pr-3 text-right font-medium">Thành tiền</th>
                <th scope="col" className="w-12 pb-2 text-right"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((row, index) => {
                const ingredientId = Number(row.ingredientId);
                const selectedIngredient = ingredientById.get(ingredientId);
                const alreadyUsed = new Set(rows.filter((other) => other.key !== row.key).map((other) => Number(other.ingredientId)));
                const currentItem = recipe?.items.find((item) => item.ingredientId === ingredientId);
                const averageCost =
                  costByIngredientId.get(ingredientId)
                  ?? currentItem?.averageCost
                  ?? selectedIngredient?.averageCost
                  ?? 0;
                const quantity = Number(row.quantityRequired);
                const lineCost = Number.isFinite(quantity) ? averageCost * quantity : 0;
                return (
                  <tr key={row.key}>
                    <td className="py-2 pr-3">
                      <select aria-label={`Nguyên liệu dòng ${index + 1}`} className={FIELD_CLASS} value={row.ingredientId} onChange={(event) => updateRow(row.key, { ingredientId: event.target.value })}>
                        <option value="">Chọn nguyên liệu</option>
                        {ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id} disabled={alreadyUsed.has(ingredient.id)}>{ingredient.name}</option>)}
                      </select>
                    </td>
                    <td className="py-2 pr-3">
                      <input aria-label={`Định lượng dòng ${index + 1}`} className={FIELD_CLASS} type="number" min="0.001" step="0.001" value={row.quantityRequired} onChange={(event) => updateRow(row.key, { quantityRequired: event.target.value })} />
                    </td>
                    <td className="py-2 pr-3 text-gray-600">{selectedIngredient?.unit ?? '—'}</td>
                    <td className="py-2 pr-3 text-right font-medium text-gray-800">{row.ingredientId && Number.isFinite(lineCost) ? formatVnd(lineCost) : '—'}</td>
                    <td className="py-2 text-right">
                      <button type="button" aria-label={`Xoá nguyên liệu dòng ${index + 1}`} className="rounded p-2 text-gray-500 hover:bg-error-soft hover:text-error-strong" onClick={() => removeRow(row.key)}>
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {duplicateIngredients && <p role="alert" className="text-caption text-error-strong">Mỗi nguyên liệu chỉ được thêm một lần.</p>}
      {rows.some((row) => row.ingredientId && !ingredientById.has(Number(row.ingredientId))) && <p role="alert" className="text-caption text-error-strong">Vui lòng chọn nguyên liệu hợp lệ.</p>}
      {rows.some((row) => row.quantityRequired && (!Number.isFinite(Number(row.quantityRequired)) || Number(row.quantityRequired) < 0.001)) && <p role="alert" className="text-caption text-error-strong">Định lượng phải từ 0,001 trở lên.</p>}
      {formError && <p role="alert" className="text-caption text-error-strong">{formError}</p>}

      <div className="flex flex-wrap justify-between gap-2 border-t border-gray-100 pt-4">
        <Button type="button" variant="outline" leftIcon={<Plus className="size-4" />} onClick={addRow} disabled={ingredients.length === 0 || save.isPending}>
          Thêm nguyên liệu
        </Button>
        <Button type="button" leftIcon={<Save className="size-4" />} onClick={() => save.mutate()} loading={save.isPending} disabled={!canSave}>
          {rows.length === 0 && recipe ? 'Xoá công thức' : 'Lưu công thức'}
        </Button>
      </div>
    </Card>
  );
}

export default function ManagerRecipesPage() {
  const branchId = useAuthBranchId();
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const productsQuery = useQuery({
    queryKey: ['manager', 'recipe-products', branchId],
    queryFn: ({ signal }) => catalogApi.listProducts({ branchId: branchId!, includeUnavailable: true }, signal),
    enabled: branchId !== null,
  });
  const ingredientsQuery = useQuery({
    queryKey: ['manager', 'recipe-ingredients'],
    queryFn: ({ signal }) => loadActiveIngredients(signal),
    enabled: branchId !== null,
  });
  const inventoryQuery = useQuery({
    queryKey: ['manager', 'recipe-inventory-costs', branchId],
    queryFn: () => inventoryApi.listInventory({ branchId: branchId! }),
    enabled: branchId !== null,
  });
  const categoriesQuery = useQuery({
    queryKey: ['manager', 'recipe-categories'],
    queryFn: () => catalogApi.listCategories(),
    enabled: branchId !== null,
  });
  const products = productsQuery.data ?? [];
  const normalizedSearch = fold(productSearch.trim());
  const filteredProducts = products.filter((product) =>
    (selectedCategoryId === null || product.categoryId === selectedCategoryId)
      && (!normalizedSearch || fold(product.name).includes(normalizedSearch)),
  );
  const productId = products.some((product) => product.id === selectedProductId) ? selectedProductId : null;
  const productRecipeQuery = useQuery({
    queryKey: ['manager', 'recipe-status', branchId, products.map((product) => product.id)],
    queryFn: ({ signal }) => loadProductRecipeData(products, branchId!, signal),
    enabled: branchId !== null && products.length > 0,
  });
  const productDetail = productId === null ? undefined : productRecipeQuery.data?.details[productId];
  const activeVariants = productDetail?.variants.filter((variant) => variant.status === 'Active') ?? [];
  const variantId = activeVariants.some((variant) => variant.id === selectedVariantId) ? selectedVariantId : activeVariants[0]?.id ?? null;
  const costByIngredientId = useMemo(
    () => new Map(
      (inventoryQuery.data ?? [])
        .filter((item) => Number.isFinite(item.averageCost) && item.averageCost >= 0)
        .map((item) => [item.ingredientId, item.averageCost]),
    ),
    [inventoryQuery.data],
  );
  const recipeQuery = useQuery({
    queryKey: RECIPE_KEY(branchId, variantId),
    queryFn: async ({ signal }) => {
      try {
        return await inventoryApi.getRecipeForVariant(variantId!, branchId!, signal);
      } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
      }
    },
    enabled: branchId !== null && variantId !== null,
  });

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      <header>
        <p className="text-caption text-gray-500">Quản lý / Công thức</p>
        <h1 className="flex items-center gap-2 text-h2 text-gray-900"><BookOpen aria-hidden className="size-6 text-primary-600" /> Quản lý công thức</h1>
        <p className="mt-1 text-body text-gray-600">Thiết lập nguyên liệu và định lượng cho từng phiên bản món tại chi nhánh.</p>
      </header>
      <Card accent="info" padding="sm">
        <p className="text-caption text-gray-700">Thực đơn được lọc theo chi nhánh; công thức gắn với phiên bản món và sẽ dùng chung ở các chi nhánh có cùng phiên bản.</p>
      </Card>

      {branchId === null ? (
        <Card padding="md"><p role="alert" className="text-error-strong">Tài khoản chưa được gán chi nhánh.</p></Card>
      ) : productsQuery.isPending ? (
        <Skeleton className="h-36" />
      ) : productsQuery.isError ? (
        <Card padding="md" role="alert" className="space-y-3">
          <p>Không tải được thực đơn chi nhánh: {errorMessage(productsQuery.error)}</p>
          <Button variant="outline" onClick={() => void productsQuery.refetch()}>Thử lại</Button>
        </Card>
      ) : products.length === 0 ? (
        <Card padding="md"><p role="status">Chi nhánh chưa có món nào trong thực đơn.</p></Card>
      ) : (
        <>
          {categoriesQuery.isPending ? (
            <Skeleton className="h-48" />
          ) : categoriesQuery.isError ? (
            <Card padding="md" role="alert" className="space-y-3">
              <p>Không tải được danh mục món: {errorMessage(categoriesQuery.error)}</p>
              <Button variant="outline" onClick={() => void categoriesQuery.refetch()}>Thử lại</Button>
            </Card>
          ) : productRecipeQuery.isPending ? (
            <Skeleton className="h-64" />
          ) : productRecipeQuery.isError ? (
            <Card padding="md" role="alert" className="space-y-3">
              <p>Không tải được trạng thái công thức: {errorMessage(productRecipeQuery.error)}</p>
              <Button variant="outline" onClick={() => void productRecipeQuery.refetch()}>Thử lại</Button>
            </Card>
          ) : (
            <ProductCardList
              products={filteredProducts}
              statuses={productRecipeQuery.data.statuses}
              categories={categoriesQuery.data}
              categoryId={selectedCategoryId}
              onCategoryChange={(id) => {
                setSelectedCategoryId(id);
                setSelectedProductId(null);
                setSelectedVariantId(null);
              }}
              search={productSearch}
              onSearchChange={(search) => {
                setProductSearch(search);
                setSelectedProductId(null);
                setSelectedVariantId(null);
              }}
              productId={productId}
              onProductChange={(id) => { setSelectedProductId(id); setSelectedVariantId(null); }}
            />
          )}

          <RecipeEditorPanel
            open={productId !== null}
            onClose={() => {
              setSelectedProductId(null);
              setSelectedVariantId(null);
            }}
            title={products.find((product) => product.id === productId)?.name ?? 'Cập nhật công thức'}
          >
            {productRecipeQuery.isError ? (
              <Card padding="md" role="alert" className="space-y-3">
                <p>Không tải được thông tin phiên bản: {errorMessage(productRecipeQuery.error)}</p>
                <Button variant="outline" onClick={() => void productRecipeQuery.refetch()}>Thử lại</Button>
              </Card>
            ) : productRecipeQuery.isPending ? (
              <Skeleton className="h-60" />
            ) : !productDetail ? (
              <Card padding="md" role="alert"><p>Không tìm thấy thông tin phiên bản của món.</p></Card>
            ) : activeVariants.length === 0 ? (
              <Card padding="md"><p role="status">Món này chưa có phiên bản đang bán.</p></Card>
            ) : ingredientsQuery.isPending ? (
              <Skeleton className="h-60" />
            ) : ingredientsQuery.isError ? (
              <Card padding="md" role="alert" className="space-y-3">
                <p>Không tải được danh sách nguyên liệu: {errorMessage(ingredientsQuery.error)}</p>
                <Button variant="outline" onClick={() => void ingredientsQuery.refetch()}>Thử lại</Button>
              </Card>
            ) : inventoryQuery.isPending ? (
              <Skeleton className="h-60" />
            ) : inventoryQuery.isError ? (
              <Card padding="md" role="alert" className="space-y-3">
                <p>Không tải được giá nguyên liệu tại chi nhánh: {errorMessage(inventoryQuery.error)}</p>
                <Button variant="outline" onClick={() => void inventoryQuery.refetch()}>Thử lại</Button>
              </Card>
            ) : (
              <div className="space-y-4">
                <label className="block text-body font-medium text-gray-800">
                  Phiên bản món
                  <select
                    aria-label="Chọn phiên bản món"
                    className={`mt-1 ${FIELD_CLASS}`}
                    value={variantId ?? ''}
                    onChange={(event) => event.target.value && setSelectedVariantId(Number(event.target.value))}
                  >
                    {activeVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.variantName} · {formatVnd(variant.price)}</option>)}
                  </select>
                </label>
                {recipeQuery.isPending ? (
                  <Skeleton className="h-60" />
                ) : recipeQuery.isError ? (
                  <Card padding="md" role="alert" className="space-y-3">
                    <p>Không tải được công thức: {errorMessage(recipeQuery.error)}</p>
                    <Button variant="outline" onClick={() => void recipeQuery.refetch()}>Thử lại</Button>
                  </Card>
                ) : variantId !== null ? (
                  <RecipeEditor
                    key={`${branchId}-${variantId}`}
                    branchId={branchId!}
                    variantId={variantId}
                    productName={productDetail.name}
                    variantName={activeVariants.find((variant) => variant.id === variantId)?.variantName ?? ''}
                    recipe={recipeQuery.data}
                    ingredients={ingredientsQuery.data ?? []}
                    costByIngredientId={costByIngredientId}
                  />
                ) : null}
              </div>
            )}
          </RecipeEditorPanel>
        </>
      )}
    </div>
  );
}
