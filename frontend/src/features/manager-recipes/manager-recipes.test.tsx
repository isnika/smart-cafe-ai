// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { db } from '@/mocks/db';
import { handlers } from '@/mocks/handlers';
import { MOCK_PASSWORD, resetAuthMock } from '@/mocks/handlers/identity';
import { url } from '@/mocks/utils';
import { identityApi } from '@/shared/api';
import { resetWorld } from '@/test/helpers';
import { polyfillDialog, renderApp } from '@/test/renderApp';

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
  resetAuthMock();
  const session = await identityApi.login({ identifier: 'manager@smartcafe.vn', password: MOCK_PASSWORD });
  useAuthStore.getState().applySession(session);
});

describe('/manager/recipes', () => {
  it('tải thực đơn chi nhánh và hiển thị công thức có sẵn', async () => {
    renderApp('/manager/recipes');

    expect(await screen.findByRole('heading', { name: 'Chọn món cần cập nhật' })).toBeTruthy();
    expect(screen.getByLabelText('Tìm món trong danh sách')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chọn món Cà phê sữa đá' })).toBeTruthy();
    expect(screen.queryByLabelText('Định lượng dòng 1')).toBeNull();
    expect(within(screen.getByRole('button', { name: 'Chọn món Matcha latte' })).getByText('Chưa có công thức')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chọn món Cà phê sữa đá' }));

    expect(await screen.findByRole('heading', { name: 'Cà phê sữa đá · S' })).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Chọn phiên bản món' }) as HTMLSelectElement).value).toBe('11');
    expect(screen.getByLabelText('Nguyên liệu dòng 1')).toBeTruthy();
    expect(screen.getByLabelText('Định lượng dòng 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lưu công thức' })).toHaveProperty('disabled', true);
    expect(screen.getAllByText('5đ').length).toBeGreaterThanOrEqual(1);
    fireEvent.change(screen.getByLabelText('Định lượng dòng 1'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Định lượng dòng 2'), { target: { value: '18' } });
    expect(screen.getAllByText('6đ').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByLabelText('Định lượng dòng 1')).toBeNull());
  });

  it('lọc thẻ món theo danh mục và kết hợp với tìm kiếm tên', async () => {
    renderApp('/manager/recipes');

    expect(await screen.findByRole('group', { name: 'Lọc món theo danh mục' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trà & Đá xay' }));
    expect(screen.getByRole('button', { name: 'Trà & Đá xay' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Chọn món Cà phê sữa đá' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Chọn món Matcha latte' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tìm món trong danh sách'), { target: { value: 'matcha' } });
    expect(screen.getByRole('button', { name: 'Chọn món Matcha latte' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chọn món Trà đào cam sả' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Chọn món Matcha latte' }));
    expect(await screen.findByRole('heading', { name: 'Matcha latte · M' })).toBeTruthy();
  });

  it('lưu định lượng đã sửa xuống API mock', async () => {
    renderApp('/manager/recipes');

    let receivedBody: unknown = null;
    server.use(
      http.put(url('/inventory/recipes/variants/11'), async ({ request }) => {
        receivedBody = await request.json();
        const body = receivedBody as { items: Array<{ ingredient_id: number; quantity_required: number }> };
        for (const item of body.items) {
          const row = db.recipes.find((recipe) => recipe.variantId === 11 && recipe.ingredientId === item.ingredient_id);
          if (row) row.quantityRequired = item.quantity_required;
        }
        return HttpResponse.json({
          variantId: 11,
          items: [
            { id: 1, recipeId: 1, ingredientId: 1, ingredientName: 'Cà phê hạt Robusta', unit: 'g', quantityRequired: 22.5, averageCost: 0.25, lineCost: 5.625 },
            { id: 2, recipeId: 2, ingredientId: 4, ingredientName: 'Sữa đặc', unit: 'ml', quantityRequired: 20, averageCost: 0.035, lineCost: 0.7 },
          ],
          costPrice: 6.325,
        });
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn món Cà phê sữa đá' }));
    const quantity = await screen.findByLabelText('Định lượng dòng 1') as HTMLInputElement;
    fireEvent.change(quantity, { target: { value: '22.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu công thức' }));

    await waitFor(() => {
      expect(db.recipes.find((item) => item.variantId === 11 && item.ingredientId === 1)?.quantityRequired).toBe(22.5);
    });
    await waitFor(() => expect(receivedBody).toEqual({
      items: [
        { ingredient_id: 1, quantity_required: 22.5 },
        { ingredient_id: 4, quantity_required: 20 },
      ],
    }));
  });

  it('cho phép tạo công thức khi món chưa có công thức', async () => {
    renderApp('/manager/recipes');

    fireEvent.click(await screen.findByRole('button', { name: 'Chọn món Bạc xỉu' }));
    expect(await screen.findByText('Món này chưa có công thức.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Thêm nguyên liệu' }));
    fireEvent.change(screen.getByLabelText('Nguyên liệu dòng 1'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Định lượng dòng 1'), { target: { value: '15' } });
    expect(screen.getAllByText(/đ/).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu công thức' }));

    await waitFor(() => {
      expect(db.recipes).toContainEqual(expect.objectContaining({ variantId: 21, ingredientId: 2, quantityRequired: 15 }));
    });
    await waitFor(() => {
      expect(within(screen.getByRole('button', { name: 'Chọn món Bạc xỉu' })).getByText('Đã có công thức')).toBeTruthy();
    });
  });

  it('báo lỗi tải công thức ngoài trường hợp chưa cấu hình', async () => {
    server.use(
      http.get(url('/inventory/recipes/variants/11'), () =>
        HttpResponse.json({ message: 'Không có quyền', code: 'FORBIDDEN' }, { status: 403 }),
      ),
    );
    renderApp('/manager/recipes');

    fireEvent.click(await screen.findByRole('button', { name: 'Chọn món Cà phê sữa đá' }));
    expect(await screen.findByText(/Không tải được công thức: Không có quyền/)).toBeTruthy();
    expect(screen.queryByText('Món này chưa có công thức.')).toBeNull();
    expect(db.recipes[0].variantId).toBe(11);
  });
});
