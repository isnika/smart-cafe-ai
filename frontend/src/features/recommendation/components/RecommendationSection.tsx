import { useEffect, useId, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ProductOptionsModal } from '@/features/dine-in/components/ProductOptionsModal';
import { useOnlineCartStore } from '@/features/online-order/store';
import type { MenuProduct } from '@/shared/types';
import { Badge, Button, Skeleton } from '@/shared/ui';
import { useRecommendations } from '../hooks/useRecommendations';
import { RecommendationCard } from './RecommendationCard';

interface Props {
  /**
   * home  : khối chính của trang → rỗng hiện "AI đang học dữ liệu", lỗi hiện thông báo nhẹ + Thử lại.
   * detail: khối phụ cạnh thanh thêm giỏ → rỗng/lỗi thì ẩn hẳn để không làm rối việc chọn món.
   */
  variant: 'home' | 'detail';
  /** Món đang xem (ProductDetail), được loại khỏi danh sách. */
  excludeProductId?: number;
}

const MOBILE_ITEMS_PER_PAGE = 6;
const DESKTOP_HOME_ITEMS_PER_PAGE = 10;
const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const update = () => {
      setIsDesktop(mediaQuery.matches);
    };

    update();
    mediaQuery.addEventListener?.('change', update);
    return () => mediaQuery.removeEventListener?.('change', update);
  }, []);

  return isDesktop;
}

/** "Gợi ý cho bạn": Home desktop 10 món/trang (2 hàng × 5), mobile giữ 6 món/trang. */
export function RecommendationSection({ variant, excludeProductId }: Props) {
  const titleId = useId();
  const { state, items, refetch } = useRecommendations({ excludeProductId });
  const fulfillment = useOnlineCartStore((s) => s.fulfillmentType);
  const addLine = useOnlineCartStore((s) => s.addLine);
  const [picking, setPicking] = useState<Pick<MenuProduct, 'id' | 'name'> | null>(null);
  const isHome = variant === 'home';
  const isDesktop = useIsDesktop();
  const itemsPerPage = isHome && isDesktop ? DESKTOP_HOME_ITEMS_PER_PAGE : MOBILE_ITEMS_PER_PAGE;
  const totalPages = Math.max(1, Math.ceil(items.length / itemsPerPage));
  const [currentPage, setCurrentPage] = useState(1);
  const safeCurrentPage = Math.min(currentPage, totalPages);

  useEffect(() => {
    // Keep the page state aligned when the recommendation data shrinks.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const visibleItems = items.slice((safeCurrentPage - 1) * itemsPerPage, safeCurrentPage * itemsPerPage);

  if (state === 'disabled') return null;
  if (variant === 'detail' && (state === 'empty' || state === 'error')) return null;

  return (
    <section aria-labelledby={titleId} className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 id={titleId} className="text-h3 text-gray-900">
          Gợi ý cho bạn
        </h2>
        <Badge tone="ai">
          <Sparkles className="size-3" aria-hidden />
          AI
        </Badge>
      </div>

      {state === 'loading' && (
        <div role="status" aria-busy aria-label="Đang tải gợi ý" className="flex gap-3 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-60 w-40 shrink-0 rounded-xl" />
          ))}
        </div>
      )}

      {state === 'error' && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-primary-100 bg-white p-4">
          <p className="text-body text-gray-600">Chưa tải được gợi ý lúc này.</p>
          <Button variant="outline" size="sm" onClick={refetch}>
            Thử lại
          </Button>
        </div>
      )}

      {state === 'empty' && (
        <p role="status" className="rounded-xl border border-dashed border-ai-from/40 bg-white p-4 text-body text-gray-600">
          AI đang học dữ liệu để hiểu khẩu vị của bạn. Đặt thêm vài món để nhận gợi ý riêng nhé.
        </p>
      )}

      {state === 'ready' && (
        <>
          <ul
            className={
              isHome
                ? 'grid grid-cols-2 items-stretch gap-3 pb-2 md:grid-cols-3 lg:grid-cols-5'
                : 'grid grid-cols-2 items-stretch gap-3 pb-2'
            }
          >
            {visibleItems.map((item) => (
              <li key={item.id} className="flex min-w-0">
                <RecommendationCard item={item} onAdd={fulfillment ? () => setPicking(item.product) : undefined} />
              </li>
            ))}
          </ul>

          {totalPages > 1 && (
            <nav aria-label="Phân trang gợi ý cho bạn" className="flex items-center justify-center gap-2 pt-1">
              {Array.from({ length: totalPages }, (_, index) => {
                const page = index + 1;
                const isCurrent = page === safeCurrentPage;

                return (
                  <button
                    key={page}
                    type="button"
                    aria-label={`Trang ${page}`}
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => setCurrentPage(page)}
                    className={`grid size-9 place-items-center rounded-md border text-body font-medium transition-colors ${
                      isCurrent
                        ? 'border-ai-from bg-ai-from text-white'
                        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {page}
                  </button>
                );
              })}
            </nav>
          )}
        </>
      )}

      {fulfillment && (
        <ProductOptionsModal
          product={picking}
          onClose={() => setPicking(null)}
          onAdd={(line, quantity) => {
            addLine(line, quantity);
            toast.success(`Đã thêm ${quantity} ${line.productName} vào giỏ hàng`);
            setPicking(null);
          }}
        />
      )}
    </section>
  );
}
