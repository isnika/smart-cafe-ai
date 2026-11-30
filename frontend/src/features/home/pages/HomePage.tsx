import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Coffee, ListChecks, QrCode, ShoppingCart, UtensilsCrossed } from "lucide-react";
import { Link } from "react-router-dom";
import { PATHS } from "@/app/routes";
import { useAuthStore } from "@/features/auth/store";
import { useOnlineCartStore } from '@/features/online-order/store';
import { RecommendationSection } from "@/features/recommendation/components/RecommendationSection";
import { CategoryChips } from "../components/CategoryChips";
import { MenuSearch } from "../components/MenuSearch";
import { MenuEmpty, MenuError, MenuSkeleton } from "../components/MenuStates";
import { ProductTile } from "../components/ProductTile";
import { useCategories, usePublicMenu } from "../hooks/useMenu";
import { useDefaultBranch } from "../hooks/useDefaultBranch";
import { filterMenu } from "../menuFilter";

const FEATURED_COUNT = 4;

const STEPS = [
  { icon: QrCode, to: PATHS.start, title: "Quét mã QR trên bàn", text: "Dùng camera điện thoại hoặc nhập mã bàn." },
  { icon: UtensilsCrossed, to: PATHS.menu, title: "Chọn món", text: "Xem thực đơn theo danh mục và tuỳ chỉnh đồ uống." },
  { icon: ShoppingCart, to: PATHS.cart, title: "Thêm vào giỏ hàng", text: "Kiểm tra lại món và số lượng." },
  { icon: ListChecks, to: PATHS.menu, title: "Xác nhận đặt món", text: "Chọn món và bắt đầu đơn hàng của bạn." },
] as const;

function ChristmasTreeSticker() {
  return (
    <svg viewBox="0 0 100 120" role="img" aria-label="Cây thông Noel" xmlns="http://www.w3.org/2000/svg">
      <path d="M50 8 44 20h-8l7 7-13 21h12L27 72h14L30 95h40L56 72h14L58 48h12L57 27l7-7h-8z" fill="#3f6b4a" />
      <path d="M50 8 44 20h-8l7 7-13 21h12L27 72h14L30 95h20V8z" fill="#587c59" opacity=".65" />
      <path d="M43 95h14v17H43z" fill="#925831" />
      <path d="m50 3 3.2 6.4 7 .9-5.1 4.8 1.3 6.9-6.4-3.1-6.4 3.1 1.3-6.9-5.1-4.8 7-.9z" fill="#d9ae7c" />
      <circle cx="39" cy="52" r="4" fill="#b84a40" />
      <circle cx="63" cy="69" r="4" fill="#d9ae7c" />
      <circle cx="48" cy="83" r="3.5" fill="#b84a40" />
    </svg>
  );
}

function SantaHatSticker() {
  return (
    <svg viewBox="0 0 120 90" role="img" aria-label="Mũ Noel" xmlns="http://www.w3.org/2000/svg">
      <path d="M17 65c19-4 35-18 48-49 4-9 11-10 14-1l11 31c3 8 9 14 18 17z" fill="#b84a40" />
      <path d="M18 63c16 1 35-2 55-11 12-5 25-4 35 6 3 3 1 10-4 11l-77 4c-8 0-12-7-9-10z" fill="#fffaf1" />
      <circle cx="73" cy="13" r="10" fill="#fffaf1" />
      <path d="M35 60c16-3 29-12 38-27" fill="none" stroke="#e46b5f" strokeLinecap="round" strokeWidth="4" opacity=".65" />
    </svg>
  );
}

function BellSticker() {
  return (
    <svg viewBox="0 0 80 100" role="img" aria-label="Chuông Noel" xmlns="http://www.w3.org/2000/svg">
      <path d="M40 8c-8 0-14 6-14 14v5c0 8-4 13-10 20-5 6-8 13-8 21h64c0-8-3-15-8-21-6-7-10-12-10-20v-5c0-8-6-14-14-14z" fill="#d9ae7c" />
      <path d="M18 68h44c-2 10-10 16-22 16s-20-6-22-16z" fill="#b8874b" />
      <path d="M32 91c2 5 5 7 8 7s6-2 8-7" fill="none" stroke="#b84a40" strokeLinecap="round" strokeWidth="5" />
      <path d="M25 25c4-4 9-6 15-6" fill="none" stroke="#fff5d6" strokeLinecap="round" strokeWidth="4" opacity=".8" />
    </svg>
  );
}

function PineSticker() {
  return (
    <svg viewBox="0 0 150 85" role="img" aria-label="Lá thông Noel" xmlns="http://www.w3.org/2000/svg">
      <path d="M8 73c25-15 38-34 49-61M38 78c23-20 35-40 43-69M76 79c18-17 29-35 36-62M111 80c11-14 19-27 25-47" fill="none" stroke="#3f6b4a" strokeLinecap="round" strokeWidth="12" />
      <path d="M19 55 45 43M48 57 72 42M82 59l22-16M115 63l19-13" fill="none" stroke="#587c59" strokeLinecap="round" strokeWidth="5" />
      <circle cx="46" cy="44" r="5" fill="#b84a40" />
      <circle cx="104" cy="43" r="5" fill="#b84a40" />
      <circle cx="135" cy="50" r="4" fill="#d9ae7c" />
    </svg>
  );
}

function ReindeerSticker() {
  return (
    <svg viewBox="0 0 190 112" role="img" aria-label="Tuần lộc kéo xe ông già Noel" xmlns="http://www.w3.org/2000/svg">
      <g fill="none" stroke="#4a2a16" strokeLinecap="round" strokeLinejoin="round" strokeWidth="5">
        <path d="M125 31c-2-12 2-21 9-27M132 14c7-5 13-6 18-3M131 17c-5-5-9-6-14-5" />
        <path d="M145 33c4-9 11-14 19-16M157 21c7-1 11 1 15 5M158 20c0-7 3-11 7-14" />
        <path d="M55 73 48 100M75 75 76 101M103 73l6 28M122 69l9 28" />
        <path d="M45 100h9M73 101h9M106 101h9M128 97h9" />
      </g>
      <ellipse cx="80" cy="61" rx="47" ry="24" fill="#a86b45" />
      <path d="M113 46c8-17 17-24 30-19 8 3 12 12 8 20l-8 15h-26z" fill="#a86b45" />
      <ellipse cx="147" cy="53" rx="16" ry="12" fill="#bb7c50" />
      <circle cx="157" cy="48" r="4" fill="#4a2a16" />
      <circle cx="158" cy="60" r="6" fill="#c7463d" />
      <path d="M115 44c7 4 14 6 23 5" fill="none" stroke="#fff7ed" strokeLinecap="round" strokeWidth="6" />
      <path d="M49 51c17-10 45-12 67-4" fill="none" stroke="#d38c5c" strokeLinecap="round" strokeWidth="5" opacity=".8" />
      <path d="M91 40h27v10H91z" fill="#c7463d" />
      <path d="M94 49h22" stroke="#e8c875" strokeWidth="3" />
      <circle cx="106" cy="56" r="5" fill="#e8c875" />
      <path d="M7 76h56l-8 18H21z" fill="#c7463d" />
      <path d="M7 96c16 7 40 8 61-1" fill="none" stroke="#e8c875" strokeLinecap="round" strokeWidth="5" />
      <path d="M15 77h44M20 87h31" fill="none" stroke="#fff7ed" strokeLinecap="round" strokeWidth="3" opacity=".9" />
      <ellipse cx="27" cy="61" rx="12" ry="16" fill="#c7463d" />
      <circle cx="27" cy="40" r="9" fill="#f0bd8d" />
      <path d="M17 38c2-10 12-14 21-8l6 5-8 4z" fill="#c7463d" />
      <circle cx="38" cy="35" r="5" fill="#fff7ed" />
      <path d="M21 46c4 4 10 5 16 0-1 8-4 12-8 12s-7-4-8-12z" fill="#fff7ed" />
      <path d="M18 58h18" stroke="#e8c875" strokeWidth="3" />
      <path d="M59 76c8-5 14-10 20-17" fill="none" stroke="#e8c875" strokeLinecap="round" strokeWidth="3" />
    </svg>
  );
}

/** Trang chủ công khai cho khách vãng lai: giới thiệu, món theo danh mục (từ catalog API), hướng dẫn gọi món tại bàn. */
export default function HomePage() {
  const authed = useAuthStore((s) => s.status === "authenticated");
  const categories = useCategories();
  const menu = usePublicMenu();
  const { branchId, branches } = useDefaultBranch();
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [keyword, setKeyword] = useState("");

  const matches = filterMenu(menu.data ?? [], categoryId, keyword);
  const featured = keyword.trim() ? matches : matches.slice(0, FEATURED_COUNT);
  const heroPool = useMemo(() => (menu.data ?? []).slice(0, 8), [menu.data]);
  const [heroOffset, setHeroOffset] = useState(0);
  useEffect(() => {
    if (heroPool.length < 2) return;
    const timer = window.setInterval(() => {
      setHeroOffset((current) => (current + 1 + Math.floor(Math.random() * (heroPool.length - 1))) % heroPool.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [heroPool.length]);
  const heroProducts = useMemo(
    () => (heroPool.length > 0 ? Array.from({ length: Math.min(4, heroPool.length) }, (_, index) => heroPool[(heroOffset + index) % heroPool.length]) : []),
    [heroPool, heroOffset],
  );
  const menuParams = new URLSearchParams();
  if (categoryId !== null) menuParams.set("category", String(categoryId));
  if (keyword.trim()) menuParams.set("q", keyword.trim());
  const menuLink = menuParams.size ? `${PATHS.menu}?${menuParams}` : PATHS.menu;

  return (
    <div className="customer-page customer-home-page space-y-8 px-4 pb-24 pt-4">
      <header className="flex items-center justify-between">
        <Link to={PATHS.home} className="flex items-center gap-2" aria-label="Smart Cafe – trang chủ">
          <span className="grid size-10 place-items-center rounded-lg bg-primary-600 text-white">
            <Coffee className="size-5" aria-hidden />
          </span>
          <span className="font-heading text-h3 text-gray-900">Smart Cafe</span>
        </Link>
        {!authed && (
          <Link to={PATHS.login} className="rounded-full border border-primary-200 bg-white px-4 py-2 text-body font-medium text-primary-700 hover:bg-primary-50">
            Đăng nhập
          </Link>
        )}
      </header>

      <section aria-labelledby="hero-title" className="customer-hero customer-hero--christmas relative overflow-hidden rounded-2xl bg-primary-800 px-6 py-8 text-white">
        <div className="customer-hero__layout">
          <div className="customer-hero__copy">
        <p className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-caption font-medium">
          Cà phê & công nghệ
        </p>
        <h1 id="hero-title" className="mt-4 font-heading text-h1 leading-tight">
          Một ly ngon, theo cách của bạn
        </h1>
        <p className="mt-2 text-body-lg text-primary-100">Chọn món ngay trên điện thoại, gửi đơn tới quầy mà không cần chờ gọi.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={PATHS.start} className="inline-flex h-12 items-center gap-2 rounded-full bg-accent-500 px-6 font-medium !text-white hover:bg-accent-600">
            Đặt món <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link to={PATHS.menu} className="inline-flex h-12 items-center rounded-full border border-white/40 px-6 font-medium text-white hover:bg-white/10">
            Xem món
          </Link>
        </div>
          </div>

          <div className="customer-hero__visual" aria-label="Món nổi bật và ưu đãi">
            <div className="customer-hero__festive-banner" aria-hidden="true">
              <strong>Merry Christmas</strong>
            </div>
            <span className="customer-hero__sticker customer-hero__sticker--tree" aria-hidden="true"><ChristmasTreeSticker /></span>
            <span className="customer-hero__sticker customer-hero__sticker--hat" aria-hidden="true"><SantaHatSticker /></span>
            <span className="customer-hero__sticker customer-hero__sticker--bell" aria-hidden="true"><BellSticker /></span>
            <span className="customer-hero__sticker customer-hero__sticker--pine" aria-hidden="true"><PineSticker /></span>
            <div className="customer-hero__glow customer-hero__glow--one" />
            <div className="customer-hero__glow customer-hero__glow--two" />
            <div className="customer-hero__visual-body">
              <div className="customer-hero__promo-stack">
                <div className="customer-hero__promo customer-hero__promo--top">
                  <span>Ưu đãi thành viên</span>
                  <strong>Giáng sinh giảm 20%</strong>
                </div>
                <div className="customer-hero__promo customer-hero__promo--bottom">
                  <span>Tích tem đổi quà</span>
                  <strong>Thêm một ly, thêm niềm vui</strong>
                </div>
              </div>
              <div className="customer-hero__product-grid">
                {[0, 1, 2, 3].map((index) => {
                  const product = heroProducts[index];
                  const content = (
                    <>
                      <span className="customer-hero-product__image">
                        {product?.image ? <img src={product.image} alt="" loading="lazy" /> : <Coffee className="size-8" aria-hidden />}
                      </span>
                      <span className="customer-hero-product__name">{product?.name ?? "Món nổi bật"}</span>
                    </>
                  );
                  return product ? (
                    <Link key={product.id} to={`${PATHS.menu}/${product.id}`} className={`customer-hero-product customer-hero-product--${index + 1}`}>
                      {content}
                    </Link>
                  ) : (
                    <div key={index} className={`customer-hero-product customer-hero-product--${index + 1}`}>
                      {content}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
        <div className="customer-hero__reindeer-track" aria-hidden="true">
          <span className="customer-hero__reindeer"><ReindeerSticker /></span>
        </div>
      </section>

      <RecommendationSection variant="home" />

      <section className="rounded-xl border border-primary-100 bg-white p-4">
        <label htmlFor="home-branch" className="mb-2 block text-body font-semibold">Chi nhánh xem thực đơn</label>
        <select id="home-branch" aria-label="Chi nhánh xem thực đơn" value={branchId ?? ''} disabled={branches.isPending} onChange={(event) => useOnlineCartStore.getState().setBranch(event.target.value ? Number(event.target.value) : null)} className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-body">
          <option value="">Đang chọn chi nhánh…</option>
          {branches.data?.filter((branch) => branch.status === 'Active' && branch.acceptsOnlineOrders).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select>
      </section>

      <section aria-labelledby="featured-title" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="featured-title" className="text-h3">
            Món nổi bật
          </h2>
          <Link to={menuLink} className="text-body font-semibold text-primary-600 hover:underline">
            Xem tất cả
          </Link>
        </div>

        <MenuSearch value={keyword} onChange={setKeyword} />
        {categories.data && categories.data.length > 0 && <CategoryChips categories={categories.data} activeId={categoryId} onChange={setCategoryId} />}

        {branchId !== null && menu.isPending && <MenuSkeleton />}
        {menu.isError && <MenuError error={menu.error} onRetry={() => void menu.refetch()} />}
        {menu.isSuccess && featured.length === 0 && <MenuEmpty>{keyword.trim() ? "Không tìm thấy món phù hợp. Hãy thử từ khóa hoặc danh mục khác." : "Danh mục này hiện chưa có món để hiển thị."}</MenuEmpty>}
        {featured.length > 0 && (
          <div className="customer-featured-grid grid grid-cols-2 gap-3">
            {featured.map((p) => (
              <ProductTile key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="how-title" className="space-y-4">
        <h2 id="how-title" className="text-h3">
          Gọi món tại bàn
        </h2>
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map(({ icon: Icon, to, title, text }, i) => (
            <li key={title} className="rounded-xl border border-primary-100 bg-white p-4">
              <Link to={to} className="flex w-full gap-3 text-inherit no-underline">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary-600">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="font-semibold text-gray-900">
                    {i + 1}. {title}
                  </p>
                  <p className="text-body text-gray-600">{text}</p>
                </div>
              </Link>
            </li>
          ))}
        </ol>
        <p className="rounded-xl bg-primary-100 p-4 text-body text-primary-900">
          Bạn đang ở quán? Quét mã QR trên bàn để bắt đầu, hoặc{" "}
          <Link to={PATHS.start} className="font-semibold underline">
            nhập mã bàn
          </Link>
          .
        </p>
      </section>

    </div>
  );
}
