// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { db } from "@/mocks/db";
import { cashierShiftApi, configureHttp } from "@/shared/api";
import { mockAccessToken } from "@/mocks/handlers/identity";
import { handlers } from "@/mocks/handlers";
import { seedDemoOrders } from "@/mocks/seed";
import { url } from "@/mocks/utils";
import { loginAs, resetWorld } from "@/test/helpers";
import { polyfillDialog, renderApp } from "@/test/renderApp";
import { formatVnd } from "@/shared/lib";
import { cashierGroup } from "./model";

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
beforeEach(async () => {
  resetWorld();
  seedDemoOrders();
  loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_CASHIER" });
  configureHttp({ getToken: () => mockAccessToken("u-staff") });
  await cashierShiftApi.openCashierShift({ branchId: 1, openingCash: 300_000 });
});

const code = (id: number) => db.orders.find((o) => o.id === id)!.orderCode;
const awaiting = () =>
  db.orders.filter((o) => cashierGroup(o) === "awaiting_counter");
const paidOnline = () =>
  db.orders.filter((o) => {
    const payment = db.payments.find(
      (p) =>
        p.status === "Success" &&
        (p.paymentMethod === "VNPay" || p.paymentMethod === "Momo") &&
        db.allocations.some((a) => a.paymentId === p.id && a.orderId === o.id),
    );
    return (
      cashierGroup(
        o,
        payment
          ? { status: payment.status, paymentMethod: payment.paymentMethod }
          : null,
      ) === "paid_online"
    );
  });

describe("/staff — Dashboard", () => {
  it("thu ngân thấy đúng nhãn vai trò và đi thẳng vào quầy thanh toán", async () => {
    renderApp("/staff");
    expect(await screen.findByRole("heading", { name: "Quầy thu ngân" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Thu ngân" })).toBeTruthy();
    expect(screen.getAllByText("Thu ngân", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Bàn & phiên" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tablist", { name: "Khu vực làm việc" })).toBeNull();
  });

  it("phục vụ chỉ thấy chức năng cần thiết và bị chuyển khỏi khu vực thu ngân/bàn", async () => {
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_STAFF" });
    renderApp("/staff");
    expect(await screen.findByRole("heading", { name: "Hàng đợi phục vụ" })).toBeTruthy();
    expect(screen.getAllByText("Phục vụ", { exact: true }).length).toBeGreaterThan(0);
    expect(await screen.findByRole("region", { name: "Mới nhận" })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Sẵn sàng trả món" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Đang pha chế" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Quầy thu ngân" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Bàn & phiên" })).toBeNull();

    cleanup();
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_STAFF" });
    const { router } = renderApp("/staff/tables");
    await waitFor(() => expect(router.state.location.pathname).toBe("/staff/queue"));
    expect(screen.queryByRole("heading", { name: "Bàn & phiên bàn" })).toBeNull();
  });

  it("pha chế thấy đúng nhãn vai trò và hàng đợi chuyên biệt", async () => {
    cleanup();
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_BARISTA" });
    renderApp("/staff");
    expect(await screen.findByRole("heading", { name: "Hàng đợi pha chế" })).toBeTruthy();
    expect(screen.getAllByText("Pha chế", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^Hàng đợi pha chế/ }).length).toBeGreaterThan(0);
    expect(await screen.findByRole("region", { name: "Đã xác nhận" })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Đang pha chế" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Mới nhận" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Quầy thu ngân" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Bàn & phiên" })).toBeNull();
  });

  it("chỉ cho phép từng vai trò thao tác các bước đơn thuộc nghiệp vụ của mình", async () => {
    const preparing = db.orders.find((order) => order.status === "Preparing")!;
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_STAFF" });
    renderApp(`/staff/orders/${preparing.id}`);
    expect(await screen.findByRole("heading", { name: "Chi tiết đơn hàng" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bắt đầu pha chế" })).toBeNull();

    cleanup();
    const pending = db.orders.find((order) => order.status === "Pending")!;
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_BARISTA" });
    renderApp(`/staff/orders/${pending.id}`);
    expect(await screen.findByRole("heading", { name: "Chi tiết đơn hàng" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Xác nhận đơn" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Tài chính" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xác nhận đã thu tiền (COD)" })).toBeNull();
  });

  it("hiển thị thông tin nhận hàng trong chi tiết đơn giao hàng", async () => {
    const delivery = db.orders.find((order) => order.fulfillmentType === "Delivery")!;
    loginAs("Staff", { id: "u-staff", branchId: 1, roleNameRaw: "ROLE_STAFF" });
    renderApp(`/staff/orders/${delivery.id}`);

    const customerInfo = await screen.findByRole("region", { name: "Thông tin khách hàng" });
    expect(within(customerInfo).getByText(delivery.deliveryName!)).toBeTruthy();
    expect(within(customerInfo).getByText(delivery.deliveryPhone!)).toBeTruthy();
    expect(within(customerInfo).getByText(delivery.deliveryAddress!)).toBeTruthy();
  });

  it("thu ngân vào được màn bàn & phiên bàn", async () => {
    const { router } = renderApp("/staff/tables");
    expect(
      await screen.findByRole("heading", { name: "Bàn & phiên bàn" }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: "Bàn & phiên" }).length,
    ).toBeGreaterThan(0);
    expect(router.state.location.pathname).toBe("/staff/tables");
  });

  it("role guard: khách bị chuyển khỏi /staff, chưa đăng nhập về /login", async () => {
    loginAs("Customer");
    const a = renderApp("/staff?tab=cashier");
    await waitFor(() => expect(a.router.state.location.pathname).toBe("/home"));
    cleanup();
    resetWorld();
    const b = renderApp("/staff");
    await waitFor(() =>
      expect(b.router.state.location.pathname).toBe("/login"),
    );
  });
});

describe("Tab Thu ngân", () => {
  it("phân biệt đơn chờ thu tại quầy và đơn đã trả online, đúng theo dữ liệu", async () => {
    renderApp("/staff?tab=cashier");
    const wait = await screen.findByRole("region", {
      name: "Chờ thu tại quầy",
    });
    const online = await screen.findByRole("region", { name: "Đã trả online" });
    expect(within(wait).getAllByRole("button")).toHaveLength(awaiting().length);
    expect(within(online).getAllByRole("button")).toHaveLength(
      paidOnline().length,
    );
    for (const o of awaiting())
      expect(
        within(wait).getByText(new RegExp(`#${o.orderCode}`)),
      ).toBeTruthy();
    for (const o of paidOnline())
      expect(
        within(online).getByText(new RegExp(`#${o.orderCode}`)),
      ).toBeTruthy();
    // Đơn Online đang chờ cổng thanh toán không bị suy diễn là đã trả
    expect(screen.queryByText(new RegExp(`#${code(10)}`))).toBeNull();
  });

  it("tìm theo mã đơn: không phân biệt hoa thường, bỏ khoảng trắng; không khớp → empty state", async () => {
    renderApp("/staff?tab=cashier");
    await screen.findByRole("region", { name: "Chờ thu tại quầy" });
    const box = screen.getByLabelText("Tìm theo mã đơn / số bàn");

    fireEvent.change(box, {
      target: { value: `  ${code(6).toLowerCase()}  ` },
    });
    const hits = screen.getAllByRole("button", { name: /^Mở hóa đơn/ });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.textContent).toContain(`#${code(6)}`);

    fireEvent.change(box, { target: { value: "KHONGCO" } });
    expect(await screen.findByText(/Không có đơn nào khớp/)).toBeTruthy();
  });

  it("bộ lọc trạng thái kết hợp với tìm kiếm", async () => {
    renderApp("/staff?tab=cashier");
    await screen.findByRole("region", { name: "Chờ thu tại quầy" });
    fireEvent.click(screen.getByRole("button", { name: /Đã trả online \(/ }));
    expect(
      screen.queryByRole("region", { name: "Chờ thu tại quầy" }),
    ).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Mở hóa đơn/ })).toHaveLength(
      paidOnline().length,
    );
  });

  it("Bill Modal: hiện đủ món/giá/tổng, đóng modal không đổi trạng thái thanh toán, nút thu bị khoá cho tới khi nhập đủ tiền khách đưa", async () => {
    renderApp("/staff?tab=cashier");
    const target = db.orders.find((o) => o.id === 1)!;
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`Mở hóa đơn #${target.orderCode}`),
      }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(`Đơn #${target.orderCode}`)).toBeTruthy();
    expect(within(dialog).getByText("Tổng thanh toán")).toBeTruthy();
    expect(
      within(dialog).getAllByText(formatVnd(target.finalAmount)).length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getByText(target.items[0]!.productName)).toBeTruthy();
    expect(within(dialog).getByText("Chưa thanh toán")).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Xác nhận đã thu",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(db.orders.find((o) => o.id === 1)!.paymentStatus).toBe("Unpaid");
  });

  it("đơn đã trả online: modal không có nút thu tiền", async () => {
    renderApp("/staff?tab=cashier");
    const target = paidOnline()[0]!;
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`Mở hóa đơn #${target.orderCode}`),
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Đã thanh toán")).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: "Xác nhận đã thu" }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Xem hóa đơn điện tử" }),
    ).toBeTruthy();
  });

  it("lỗi tải → thông báo + Thử lại; tải lại thành công", async () => {
    server.use(
      http.get(url("/orders"), () =>
        HttpResponse.json({ message: "Máy chủ lỗi" }, { status: 500 }),
      ),
    );
    renderApp("/staff?tab=cashier");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Máy chủ lỗi",
    );
    server.resetHandlers();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(
      await screen.findByRole("region", { name: "Chờ thu tại quầy" }),
    ).toBeTruthy();
  });

  it("empty state khi không có đơn nào", async () => {
    db.orders.length = 0;
    renderApp("/staff?tab=cashier");
    expect(
      await screen.findByText("Không có đơn nào đang chờ thu tại quầy."),
    ).toBeTruthy();
    expect(
      await screen.findByText("Chưa có đơn trả online nào đang mở."),
    ).toBeTruthy();
  });
});
