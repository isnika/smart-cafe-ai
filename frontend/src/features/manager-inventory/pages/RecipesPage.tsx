import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, Input, Modal, Skeleton } from "@/shared/ui";
import {
  listAdminProducts,
  listAdminCategories,
  getAdminProduct,
  type AdminProduct,
} from "@/shared/api/admin";
import {
  listIngredients,
  getRecipeByVariant,
  setRecipeForVariant,
  listRecipeSummaries,
  type RecipeItem,
} from "@/shared/api/inventory";
import { formatVnd } from "@/shared/lib/money";
import { isApiError } from "@/shared/api/http";

const keys = {
  products: ["recipes", "products"] as const,
  categories: ["recipes", "categories"] as const,
  ingredients: ["recipes", "ingredients"] as const,
  recipeSummaries: ["recipes", "summaries"] as const,
  variantRecipe: (id: number) => ["recipes", "variant", id] as const,
};

const displayError = (e: unknown) =>
  isApiError(e) ? e.message : e instanceof Error ? e.message : "Đã có lỗi xảy ra.";

export default function RecipesPage({ readOnly = false }: { readOnly?: boolean }) {
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [selectedProduct, setSelectedProduct] = useState<AdminProduct | null>(null);

  // Load products
  const productsQuery = useQuery({
    queryKey: [...keys.products, { q, categoryId, page, pageSize }],
    queryFn: ({ signal }) =>
      listAdminProducts(
        {
          q: q.trim() || undefined,
          categoryId,
          page,
          size: pageSize,
        },
        signal,
      ),
  });

  // Load categories for filter
  const categoriesQuery = useQuery({
    queryKey: keys.categories,
    queryFn: ({ signal }) => listAdminCategories(signal),
  });

  // Load recipe summaries to know which variants have recipes
  const summariesQuery = useQuery({
    queryKey: keys.recipeSummaries,
    queryFn: () => listRecipeSummaries({ size: 200 }),
  });

  const items = productsQuery.data?.items ?? [];
  const meta = productsQuery.data?.meta;
  const totalPages = meta?.totalPages ?? 1;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ChefHat className="size-6 text-amber-600" />
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              {readOnly ? "Công thức món" : "Quản lý công thức món"}
            </h1>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {readOnly ? "Xem nguyên liệu và định lượng cần dùng cho từng món." : "Cấu hình nguyên liệu & định lượng cho từng món. Hệ thống sẽ tự động trừ kho nguyên liệu khi bắt đầu pha chế."}
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <Input
            aria-label="Tìm kiếm sản phẩm"
            placeholder="Tìm theo tên món..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>
        <select
          aria-label="Lọc theo danh mục"
          value={categoryId ?? ""}
          onChange={(e) => {
            setCategoryId(e.target.value ? Number(e.target.value) : undefined);
            setPage(1);
          }}
          className="h-10 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-800"
        >
          <option value="">Tất cả danh mục</option>
          {categoriesQuery.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          leftIcon={<RefreshCw className="size-4" />}
          loading={productsQuery.isFetching || summariesQuery.isFetching}
          onClick={() => {
            void productsQuery.refetch();
            void summariesQuery.refetch();
          }}
        >
          Làm mới
        </Button>
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {productsQuery.isPending ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : productsQuery.isError ? (
          <div className="p-8 text-center text-sm text-red-600">
            {displayError(productsQuery.error)}
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center">
            <BookOpen className="mx-auto size-10 text-gray-300" />
            <p className="mt-3 text-sm font-medium text-gray-600">
              Không tìm thấy sản phẩm nào
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-700">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Mã</th>
                  <th className="px-5 py-3.5 font-semibold">Tên sản phẩm</th>
                  <th className="px-5 py-3.5 font-semibold">Trạng thái món</th>
                  <th className="px-5 py-3.5 font-semibold">Trạng thái công thức</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map((prod) => {
                  return (
                    <tr key={prod.id} className="hover:bg-amber-50/40">
                      <td className="px-5 py-4 font-mono text-xs text-gray-500">
                        #{prod.id}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          {prod.image ? (
                            <img
                              src={prod.image}
                              alt={prod.name}
                              className="size-10 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="flex size-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                              <ChefHat className="size-5" />
                            </div>
                          )}
                          <div>
                            <span className="font-medium text-gray-900 block">
                              {prod.name}
                            </span>
                            {prod.description && (
                              <span className="text-xs text-gray-400 line-clamp-1">
                                {prod.description}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <Badge
                          tone={prod.status === "Active" ? "success" : "neutral"}
                        >
                          {prod.status === "Active" ? "Đang bán" : "Ngừng bán"}
                        </Badge>
                      </td>
                      <td className="px-5 py-4">
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                          <BookOpen className="size-3.5 text-amber-600" />
                          {readOnly ? "Bấm để xem định lượng" : "Bấm để xem/cấu hình định lượng"}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={readOnly ? <BookOpen className="size-3.5" /> : <Pencil className="size-3.5" />}
                          onClick={() => setSelectedProduct(prod)}
                        >
                          {readOnly ? "Xem" : "Công thức"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-200 px-5 py-3 text-sm text-gray-500">
            <span>
              Trang {page} / {totalPages} (Tổng {meta?.totalItems ?? items.length} món)
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Recipe Detail Modal */}
      {selectedProduct && (
        <RecipeDetailModal
          product={selectedProduct}
          readOnly={readOnly}
          onClose={() => setSelectedProduct(null)}
          onSuccess={() => {
            void summariesQuery.refetch();
          }}
        />
      )}
    </div>
  );
}

interface RecipeDetailModalProps {
  product: AdminProduct;
  readOnly?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function RecipeDetailModal({ product, onClose, onSuccess, readOnly = false }: RecipeDetailModalProps) {
  const qc = useQueryClient();

  // Load product detail to get variants
  const productDetailQuery = useQuery({
    queryKey: ["admin", "product-detail", product.id],
    queryFn: ({ signal }) => getAdminProduct(product.id, signal),
  });

  const variants = productDetailQuery.data?.variants ?? [];
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);

  // Set default selected variant when loaded
  useEffect(() => {
    if (variants.length > 0 && selectedVariantId === null) {
      setSelectedVariantId(variants[0].id);
    }
  }, [variants, selectedVariantId]);

  // Load all available ingredients
  const ingredientsQuery = useQuery({
    queryKey: keys.ingredients,
    queryFn: () => listIngredients(),
  });

  // Load recipe for currently selected variant
  const recipeQuery = useQuery({
    queryKey: keys.variantRecipe(selectedVariantId ?? 0),
    queryFn: () => getRecipeByVariant(selectedVariantId!),
    enabled: selectedVariantId != null,
    retry: false,
  });

  // Local state for recipe items being edited
  const [items, setItems] = useState<RecipeItem[]>([]);
  const [addIngredientId, setAddIngredientId] = useState<number | "">("");
  const [addQuantity, setAddQuantity] = useState<string>("");

  // Sync loaded recipe items to local state
  useEffect(() => {
    if (recipeQuery.data?.items) {
      setItems(recipeQuery.data.items);
    } else if (recipeQuery.isError) {
      // Recipe not yet created for this variant
      setItems([]);
    }
  }, [recipeQuery.data, recipeQuery.isError, selectedVariantId]);

  // Save recipe mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedVariantId) return;
      if (items.length === 0) {
        throw new Error("Công thức phải có ít nhất 1 nguyên liệu");
      }
      return setRecipeForVariant(selectedVariantId, {
        items: items.map((it) => ({
          ingredientId: it.ingredientId,
          quantityRequired: Number(it.quantityRequired),
        })),
      });
    },
    onSuccess: () => {
      toast.success("Lưu công thức thành công!");
      void qc.invalidateQueries({ queryKey: keys.variantRecipe(selectedVariantId!) });
      void qc.invalidateQueries({ queryKey: keys.recipeSummaries });
      onSuccess();
    },
    onError: (e) => {
      toast.error(displayError(e));
    },
  });

  const handleAddItem = () => {
    if (!addIngredientId) {
      toast.error("Vui lòng chọn nguyên liệu");
      return;
    }
    const qty = Number(addQuantity);
    if (!qty || qty <= 0) {
      toast.error("Định lượng phải lớn hơn 0");
      return;
    }
    const existing = items.find((i) => i.ingredientId === Number(addIngredientId));
    if (existing) {
      toast.error("Nguyên liệu này đã có trong công thức");
      return;
    }
    const ing = ingredientsQuery.data?.find((i) => i.id === Number(addIngredientId));
    if (!ing) return;

    const avgCost = ing.averageCost ? Number(ing.averageCost) : 0;
    setItems([
      ...items,
      {
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        quantityRequired: qty,
        averageCost: avgCost,
        lineCost: avgCost * qty,
      },
    ]);
    setAddIngredientId("");
    setAddQuantity("");
  };

  const handleRemoveItem = (ingredientId: number) => {
    setItems(items.filter((i) => i.ingredientId !== ingredientId));
  };

  const handleQuantityChange = (ingredientId: number, val: string) => {
    const num = Number(val);
    setItems(
      items.map((i) => {
        if (i.ingredientId === ingredientId) {
          const avg = i.averageCost ?? 0;
          return {
            ...i,
            quantityRequired: Number.isNaN(num) ? 0 : num,
            lineCost: avg * (Number.isNaN(num) ? 0 : num),
          };
        }
        return i;
      }),
    );
  };

  // Calculate total cost price
  const totalCostPrice = useMemo(() => {
    return items.reduce((sum, it) => {
      const avg = it.averageCost ?? 0;
      return sum + avg * (it.quantityRequired ?? 0);
    }, 0);
  }, [items]);

  const selectedVariant = variants.find((v) => v.id === selectedVariantId);

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`Công thức món: ${product.name}`}
      size="lg"
    >
      <div className="space-y-5">
        {/* Variant Tabs */}
        {productDetailQuery.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : variants.length === 0 ? (
          <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
            Sản phẩm này chưa có biến thể (size/loại). Vui lòng cấu hình biến thể trước.
          </div>
        ) : (
          <div>
            <label className="text-xs font-semibold uppercase text-gray-500 mb-2 block">
              Chọn biến thể (Kích cỡ / Loại):
            </label>
            <div className="flex flex-wrap gap-2">
              {variants.map((v) => {
                const isSelected = v.id === selectedVariantId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                      isSelected
                        ? "bg-amber-600 text-white shadow"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {v.variantName} ({formatVnd(v.price)})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Variant Header Info */}
        {selectedVariant && (
          <div className="flex items-center justify-between rounded-lg bg-gray-50 p-3.5 text-sm border border-gray-100">
            <div>
              <span className="font-semibold text-gray-800">
                {product.name} - {selectedVariant.variantName}
              </span>
              <span className="text-gray-500 ml-2">
                (Giá bán: {formatVnd(selectedVariant.price)})
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-gray-500 block">Giá vốn nguyên liệu (ước tính):</span>
              <span className="font-bold text-amber-700">
                {formatVnd(totalCostPrice)}
              </span>
            </div>
          </div>
        )}

        {/* Ingredients Table for this variant */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-gray-800">
              Nguyên liệu cho 1 ly ({items.length} thành phần):
            </h4>
            {items.length > 0 ? (
              <Badge tone="success" className="gap-1">
                <CheckCircle2 className="size-3" /> Đã có công thức
              </Badge>
            ) : (
              <Badge tone="warning" className="gap-1">
                <AlertCircle className="size-3" /> Chưa có công thức
              </Badge>
            )}
          </div>

          {recipeQuery.isPending ? (
            <div className="space-y-2 py-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
              Biến thể này chưa có nguyên liệu nào. Hãy thêm nguyên liệu ở form bên dưới.
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-gray-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-xs text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Nguyên liệu</th>
                    <th className="px-3.5 py-2.5 font-semibold w-32">Định lượng / ly</th>
                    <th className="px-3.5 py-2.5 font-semibold">Đơn vị</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Chi phí ước tính</th>
                    {!readOnly && <th className="px-3.5 py-2.5 font-semibold text-center w-12">Xóa</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((it) => (
                    <tr key={it.ingredientId} className="hover:bg-gray-50/60">
                      <td className="px-3.5 py-2.5 font-medium text-gray-900">
                        {it.ingredientName ?? `Nguyên liệu #${it.ingredientId}`}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {readOnly ? <span className="font-medium">{it.quantityRequired}</span> : <Input type="number" step="0.01" min="0.001" value={it.quantityRequired || ""} onChange={(e) => handleQuantityChange(it.ingredientId, e.target.value)} className="h-8 text-right font-medium" />}
                      </td>
                      <td className="px-3.5 py-2.5 text-gray-500 font-mono text-xs">
                        {it.unit}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-medium text-gray-700">
                        {formatVnd((it.averageCost ?? 0) * (it.quantityRequired ?? 0))}
                      </td>
                      {!readOnly && <td className="px-3.5 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(it.ingredientId)}
                          className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 transition"
                          title="Xóa nguyên liệu"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Add ingredient row */}
        {!readOnly && <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
          <label className="text-xs font-semibold text-amber-900 block mb-2">
            Thêm nguyên liệu vào món này:
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Chọn nguyên liệu cần thêm"
              value={addIngredientId}
              onChange={(e) =>
                setAddIngredientId(e.target.value ? Number(e.target.value) : "")
              }
              className="h-9 flex-1 min-w-44 rounded-md border border-gray-200 bg-white px-2.5 text-sm"
            >
              <option value="">-- Chọn nguyên liệu --</option>
              {ingredientsQuery.data
                ?.filter((ing) => !items.some((it) => it.ingredientId === ing.id))
                .map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} ({ing.unit})
                  </option>
                ))}
            </select>
            <div className="w-28">
              <Input
                type="number"
                step="0.01"
                min="0.001"
                placeholder="Định lượng"
                value={addQuantity}
                onChange={(e) => setAddQuantity(e.target.value)}
                className="h-9"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Plus className="size-4" />}
              onClick={handleAddItem}
              className="bg-white"
            >
              Thêm
            </Button>
          </div>
        </div>}{/* Modal Actions */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          {!readOnly && <Button variant="primary" loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            disabled={!selectedVariantId || items.length === 0}
          >
            Lưu công thức ({selectedVariant?.variantName})
          </Button>}
        </div>
      </div>
    </Modal>
  );
}
