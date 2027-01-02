import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { NotFound, DesignSystemRoute } from "@/app/RoutePages";
import { RequireRole } from "@/app/guards/RequireRole";
import { CustomerLayout } from "@/app/layouts/CustomerLayout";
import { CustomerChatLayout } from "@/app/layouts/CustomerChatLayout";
import { StaffShellLayout } from "@/app/layouts/StaffShellLayout";
import { PATHS } from "@/app/routes";
import LoginPage from "@/features/auth/pages/LoginPage";
import RegisterPage from "@/features/auth/pages/RegisterPage";
import VerifyOtpPage from "@/features/auth/pages/VerifyOtpPage";
import ForgotPasswordPage from "@/features/auth/pages/ForgotPasswordPage";
import ResetPasswordPage from "@/features/auth/pages/ResetPasswordPage";
import DineInTablePage from "@/features/dine-in/pages/DineInTablePage";
import DineInCheckoutPage from "@/features/dine-in/pages/DineInCheckoutPage";
import CounterPaymentPage from "@/features/dine-in/pages/CounterPaymentPage";
import PaymentGatewayPage from "@/features/payment/pages/PaymentGatewayPage";
import HomePage from "@/features/home/pages/HomePage";
import MenuBrowsePage from "@/features/home/pages/MenuBrowsePage";
import OrderModePage from "@/features/home/pages/OrderModePage";
import OrderDetailPage from "@/features/order-queue/pages/OrderDetailPage";
import OrderQueuePage from "@/features/order-queue/pages/OrderQueuePage";
import ProductDetailPage from "@/features/product-detail/pages/ProductDetailPage";
import CartPage from "@/features/online-order/pages/CartPage";
import OnlineCheckoutPage from "@/features/online-order/pages/OnlineCheckoutPage";
import OrderSuccessPage from "@/features/online-order/pages/OrderSuccessPage";
import PaymentReturnPage from "@/features/online-order/pages/PaymentReturnPage";
import OrderHistoryPage from "@/features/orders/pages/OrderHistoryPage";
import ProfilePage from "@/features/profile/pages/ProfilePage";
import OrderTrackingPage from "@/features/online-order/pages/OrderTrackingPage";
import OrderReviewPage from "@/features/online-order/pages/OrderReviewPage";
import NotificationsPage from "@/features/notifications/NotificationsPage";
import ManagerDashboardPage from "@/features/manager-dashboard/pages/ManagerDashboardPage";
import ReviewModerationPage from "@/features/reviews/ReviewModerationPage";
import InventoryPage from "@/features/manager-inventory/pages/InventoryPage";
import ManagerForecastPage from "@/features/manager-forecast/pages/ManagerForecastPage";
import StaffDashboardPage from "@/features/staff-dashboard/pages/StaffDashboardPage";
import StaffCheckinPage from "@/features/staff-checkin/pages/StaffCheckinPage";
import StaffTablesPage from "@/features/staff-tables/pages/StaffTablesPage";
import CashierVatInvoicesPage from "@/features/invoices/pages/CashierVatInvoicesPage";
import {
  AdminVatInvoicesPage,
  ManagerVatInvoicesPage,
} from "@/features/invoices/pages/ManagerAdminVatInvoicesPage";
import { AdminDashboardPage, AdminBranchesPage, AdminTablesPage, AdminUsersPage, AdminProductsPage, AdminCategoriesPage, AdminBranchMenusPage } from "@/features/admin/pages/AdminPages";
import { AdminRevenuePage } from "@/features/admin/pages/AdminRevenuePage";
import { StaffLeavePage, ManagerLeavePage } from "@/features/workforce/LeavePages";
import { ScheduleManagementPage } from "@/features/workforce/ScheduleManagementPage";
import OrderManagementPage from "@/features/orders/pages/OrderManagementPage";
import IngredientsPage from "@/features/manager-inventory/pages/IngredientsPage";
import RecipesPage from "@/features/manager-inventory/pages/RecipesPage";

// Trang xem design system: chỉ tồn tại khi chạy dev
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: "/design-system",
        element: (
          <DesignSystemRoute />
        ),
      },
    ]
  : [];

/** Tách ra khỏi createBrowserRouter để test dựng router bộ nhớ từ đúng cấu hình thật. */
export const routes: RouteObject[] = [
  // ── Auth (spec #1–5, CORE) ──────────────────────────────────────────
  { path: PATHS.login, element: <LoginPage /> },
  {
    path: PATHS.register,
    element: <RegisterPage />,
  },
  { path: PATHS.verifyOtp, element: <VerifyOtpPage /> },
  { path: PATHS.forgotPassword, element: <ForgotPasswordPage /> },
  { path: PATHS.resetPassword, element: <ResetPasswordPage /> },
  ...devRoutes,

  // ── Toàn bộ luồng đặt món khách hàng dùng chung một chatbot ─────────
  {
    element: <CustomerChatLayout />,
    children: [
      {
        path: PATHS.start,
        element: <OrderModePage />,
      },
      // Dine-in và thanh toán QR là các trang riêng, không có bottom-nav.
      { path: PATHS.dineInTable, element: <DineInTablePage /> },
      { path: PATHS.counterPayment, element: <CounterPaymentPage /> },
      { path: PATHS.payment, element: <PaymentGatewayPage /> },
      {
        element: <RequireRole allow={["Customer"]} />,
        children: [{ path: PATHS.orderReview, element: <OrderReviewPage /> }],
      },
      {
        element: <CustomerLayout />,
        children: [
          { path: PATHS.home, element: <HomePage /> },
          { path: PATHS.menu, element: <MenuBrowsePage /> },
          { path: PATHS.product, element: <ProductDetailPage /> },
          { path: PATHS.cart, element: <CartPage /> },
          { path: PATHS.dineInCheckout, element: <DineInCheckoutPage /> },
          {
            element: <RequireRole allow={["Customer"]} />,
            children: [
              { path: PATHS.checkout, element: <OnlineCheckoutPage /> },
              // Màn thành công của đơn Online (đọc đơn đã tạo, không bao giờ POST)
              { path: PATHS.paymentSuccess, element: <OrderSuccessPage /> },
              // Khách quay về từ cổng VNPay/Momo: chỉ hiển thị kết quả server chốt (polling), không tạo gì
              { path: PATHS.paymentReturn, element: <PaymentReturnPage /> },
              { path: PATHS.orders, element: <OrderHistoryPage /> },
              { path: PATHS.order, element: <OrderTrackingPage /> },
              { path: PATHS.profile, element: <ProfilePage /> },
              { path: PATHS.notifications, element: <NotificationsPage /> },
            ],
          },
        ],
      },
    ],
  },

  // ── Nhân viên / Quản lý / Quản trị ──────────────────────────────────
  // Guard nằm NGOÀI shell để người chưa đăng nhập không thấy khung sidebar trước khi bị chuyển hướng.
  {
    element: <RequireRole allow={["Staff"]} />,
    children: [
      {
        element: <StaffShellLayout />,
        children: [
          {
            path: PATHS.staff,
            element: <StaffDashboardPage />,
          },
          { path: PATHS.staffQueue, element: <OrderQueuePage /> },
          { path: PATHS.staffInvoices, element: <CashierVatInvoicesPage /> },
          { path: PATHS.staffOrder, element: <OrderDetailPage /> },
          { path: PATHS.staffCheckin, element: <StaffCheckinPage /> },
          { path: PATHS.staffLeave, element: <StaffLeavePage /> },
          { path: PATHS.staffTables, element: <StaffTablesPage /> },
          { path: PATHS.staffRecipes, element: <RecipesPage readOnly /> },
        ],
      },
    ],
  },
  {
    element: <RequireRole allow={["Manager"]} />,
    children: [
      {
        element: <StaffShellLayout />,
        children: [
          { path: PATHS.manager, element: <ManagerDashboardPage /> },
          { path: PATHS.managerOrders, element: <OrderManagementPage /> },
          { path: PATHS.managerInvoices, element: <ManagerVatInvoicesPage /> },
          { path: PATHS.managerReviews, element: <ReviewModerationPage /> },
          { path: PATHS.managerInventory, element: <InventoryPage /> },
          { path: PATHS.managerIngredients, element: <IngredientsPage /> },
          { path: PATHS.managerRecipes, element: <RecipesPage /> },
          { path: PATHS.managerForecast, element: <ManagerForecastPage /> },
          { path: PATHS.managerLeave, element: <ManagerLeavePage /> },
          { path: PATHS.managerSchedules, element: <ScheduleManagementPage /> },
        ],
      },
    ],
  },
  {
    element: <RequireRole allow={["Admin"]} />,
    children: [
      {
        element: <StaffShellLayout />,
        children: [
          { path: PATHS.admin, element: <AdminDashboardPage /> },
          { path: PATHS.adminRevenue, element: <AdminRevenuePage /> },
          { path: PATHS.adminOrders, element: <OrderManagementPage readOnly /> },
          { path: PATHS.adminInvoices, element: <AdminVatInvoicesPage /> },
          { path: PATHS.adminReviews, element: <ReviewModerationPage /> },
          { path: PATHS.adminBranches, element: <AdminBranchesPage /> },
          { path: PATHS.adminTables, element: <AdminTablesPage /> },
          { path: PATHS.adminUsers, element: <AdminUsersPage /> },
          { path: PATHS.adminProducts, element: <AdminProductsPage /> },
          { path: PATHS.adminCategories, element: <AdminCategoriesPage /> },
          { path: PATHS.adminMenus, element: <AdminBranchMenusPage /> },
          { path: PATHS.adminIngredients, element: <IngredientsPage /> },
          { path: PATHS.adminRecipes, element: <RecipesPage /> },
          { path: PATHS.adminSchedules, element: <ScheduleManagementPage /> },
        ],
      },
    ],
  },

  { path: "*", element: <NotFound /> },
];

export const router = createBrowserRouter(routes);
