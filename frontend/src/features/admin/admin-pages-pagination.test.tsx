// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { useAuthStore } from "@/features/auth/store";
import { handlers } from "@/mocks/handlers";
import { ok, url } from "@/mocks/utils";
import { fakeUser, resetWorld } from "@/test/helpers";
import { polyfillDialog, renderApp } from "@/test/renderApp";

const server = setupServer(...handlers);

beforeAll(() => {
  server.listen();
  polyfillDialog();
});
afterAll(() => server.close());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(() => {
  resetWorld();
  useAuthStore.setState({
    status: "authenticated",
    accessToken: "test-token",
    user: fakeUser({ id: "admin-test", roleId: 4 }),
    roleName: "Admin",
  });
});

it("shows the overall product count at the top of product management", async () => {
  server.use(
    http.get(url("/catalog/admin/products"), () =>
      ok([], { page: 1, size: 1, total: 37, totalPages: 37 }),
    ),
    http.get(url("/catalog/admin/categories"), () => ok([])),
  );

  renderApp("/admin/products");

  expect(await screen.findByText("37")).toBeTruthy();
  expect(screen.getByText("Tổng số sản phẩm")).toBeTruthy();
});

it("paginates the branch menu and requests the selected page", async () => {
  const requestedPages: number[] = [];
  server.use(
    http.get(url("/branches"), () =>
      ok([{ id: 1, code: "HN", name: "Chi nhánh Hà Nội", address: "Hà Nội", status: "Active" }]),
    ),
    http.get(url("/catalog/products"), ({ request }) => {
      const requestUrl = new URL(request.url);
      const page = Number(requestUrl.searchParams.get("page"));
      requestedPages.push(page);
      const firstId = page === 1 ? 1 : 11;
      const products = Array.from({ length: 10 }, (_, index) => {
        const id = firstId + index;
        return {
          id,
          category_id: 1,
          name: `Món ${id}`,
          caffeine_level: "Low",
          flavor_tags: [],
          sort_order: id,
          price: 25000,
          max_price: 25000,
          is_available: true,
        };
      });
      return ok(products, { page, size: 10, total: 20, totalPages: 2 });
    }),
  );

  renderApp("/admin/menus");

  expect(await screen.findByText("Món 1")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Trang tiếp" }));
  expect(await screen.findByText("Món 11")).toBeTruthy();
  expect(requestedPages).toContain(2);
});
