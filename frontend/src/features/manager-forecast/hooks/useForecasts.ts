import { useQuery } from '@tanstack/react-query';
import { intelligenceApi, isApiError } from '@/shared/api';
import type { AIForecast, ForecastType, IsoDate } from '@/shared/types';
import {
  addDays,
  FORECAST_DAYS,
  INGREDIENT_FORECAST_DAYS,
  MIN_HISTORY_DAYS,
  toIsoDate,
} from '../model';

export const FORECAST_KEY = ['manager', 'forecast'] as const;
export const forecastKey = (branchId: number | null, type: ForecastType, today: IsoDate) =>
  [...FORECAST_KEY, branchId, type, today] as const;

const generatedAtFrom = (metadata?: Record<string, unknown> | null) =>
  (typeof metadata?.snapshotGeneratedAt === 'string' && metadata.snapshotGeneratedAt)
  || (typeof metadata?.trainedAt === 'string' && metadata.trainedAt)
  || new Date().toISOString();

export type RevenueForecastErrorCode =
  | 'SNAPSHOT_UNAVAILABLE'
  | 'SNAPSHOT_INVALID'
  | 'HISTORY_INSUFFICIENT'
  | 'FORECAST_DATA_UNAVAILABLE'
  | 'CUTOFF_MISMATCH';

/** User-facing errors for forecast preconditions, kept separate from connectivity errors. */
export class RevenueForecastError extends Error {
  readonly code: RevenueForecastErrorCode;

  constructor(code: RevenueForecastErrorCode, message: string) {
    super(message);
    this.name = 'RevenueForecastError';
    this.code = code;
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate a date-only value without parsing it as UTC. */
const readIsoDate = (value: unknown): IsoDate | null => {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const candidate = value as IsoDate;
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toIsoDate(parsed) === candidate ? candidate : null;
};

const dateOnlyFromTimestamp = (value: unknown): IsoDate | null => {
  if (typeof value !== 'string') return null;
  return readIsoDate(value.slice(0, 10));
};

/** Calendar-day count using local date arithmetic, inclusive of both dates. */
const daysInclusive = (from: IsoDate, through: IsoDate): number => {
  let count = 0;
  let cursor = from;
  while (cursor <= through && count <= 36600) {
    count += 1;
    cursor = addDays(cursor, 1);
  }
  return count;
};

const eligibleHistoryStart = (
  snapshot: Awaited<ReturnType<typeof intelligenceApi.getForecastingSnapshot>>,
  cutoff: IsoDate,
): IsoDate | null => {
  const eligible = new Set(['Paid', 'Partially_Refunded', 'Refunded']);
  const dates = (snapshot.orders ?? [])
    .filter((order) => order.orderStatus === 'Completed' && eligible.has(order.paymentStatus ?? ''))
    .map((order) => dateOnlyFromTimestamp(order.orderTime))
    .filter((date): date is IsoDate => date !== null && date <= cutoff);
  return dates.sort()[0] ?? null;
};

const forecastFromSnapshot = async (branchId: number) => {
  let snapshot: Awaited<ReturnType<typeof intelligenceApi.getForecastingSnapshot>>;
  try {
    snapshot = await intelligenceApi.getForecastingSnapshot(branchId);
  } catch {
    throw new RevenueForecastError(
      'SNAPSHOT_UNAVAILABLE',
      'Không tải được snapshot dữ liệu forecasting của chi nhánh; chưa thể xác định ngày bắt đầu dự báo.',
    );
  }

  const cutoff = readIsoDate(snapshot.completeThrough);
  if (!cutoff || snapshot.coverageComplete === false) {
    throw new RevenueForecastError(
      'SNAPSHOT_INVALID',
      'Snapshot forecasting chưa sẵn sàng hoặc thiếu complete_through; chưa gửi yêu cầu dự báo.',
    );
  }

  const historyStart = eligibleHistoryStart(snapshot, cutoff);
  if (!historyStart || daysInclusive(historyStart, cutoff) < MIN_HISTORY_DAYS) {
    throw new RevenueForecastError(
      'HISTORY_INSUFFICIENT',
      `Chưa đủ ${MIN_HISTORY_DAYS} ngày dữ liệu lịch sử hợp lệ để dự báo doanh thu. Vui lòng bổ sung dữ liệu rồi thử lại.`,
    );
  }

  const startDate = addDays(cutoff, 1);
  if (startDate <= cutoff) {
    throw new RevenueForecastError(
      'SNAPSHOT_INVALID',
      'Không xác định được ngày bắt đầu sau data_cutoff_date; chưa gửi yêu cầu dự báo.',
    );
  }

  let response: Awaited<ReturnType<typeof intelligenceApi.forecastRevenue>>;
  try {
    response = await intelligenceApi.forecastRevenue({
      branchId,
      startDate,
      days: FORECAST_DAYS,
    });
  } catch (error) {
    if (isApiError(error) && error.status === 503) {
      throw new RevenueForecastError(
        'FORECAST_DATA_UNAVAILABLE',
        `AI chưa thể dự báo từ snapshot hiện tại. Dữ liệu lịch sử hợp lệ phải có tối thiểu ${MIN_HISTORY_DAYS} ngày; đây không phải lỗi kết nối.`,
      );
    }
    throw error;
  }

  const responseCutoff = readIsoDate(response.metadata?.dataCutoffDate);
  if (!responseCutoff) {
    throw new RevenueForecastError(
      'SNAPSHOT_INVALID',
      'Phản hồi forecasting thiếu data_cutoff_date; chưa hiển thị dữ liệu dự báo.',
    );
  }
  if (responseCutoff !== cutoff) {
    throw new RevenueForecastError(
      'CUTOFF_MISMATCH',
      'Snapshot và phản hồi forecasting có data_cutoff_date khác nhau; vui lòng tải lại dữ liệu.',
    );
  }
  if (response.forecast.some((point) => {
    const date = readIsoDate(point.date);
    return date === null || date <= responseCutoff;
  })) {
    throw new RevenueForecastError(
      'CUTOFF_MISMATCH',
      'Phản hồi forecasting chứa ngày không nằm sau data_cutoff_date; chưa hiển thị dữ liệu dự báo.',
    );
  }

  return response;
};

/** Adapt the stateless AI forecast response to the view model used by the manager screen. */
export const useRevenueForecast = (branchId: number | null, today: IsoDate) =>
  useQuery<AIForecast[]>({
    queryKey: forecastKey(branchId, 'Revenue', today),
    queryFn: async () => {
      const response = await forecastFromSnapshot(branchId as number);
      const generatedAt = generatedAtFrom(response.metadata);
      const runId = typeof response.metadata?.dataVersion === 'string'
        ? response.metadata.dataVersion
        : `${response.branchId}:${response.modelVersion}`;
      return response.forecast.map((point, index) => ({
        id: index + 1,
        branchId: response.branchId,
        forecastType: 'Revenue',
        targetId: 0,
        forecastDate: point.date,
        predictedValue: point.predictedRevenueVnd,
        lowerBound: null,
        upperBound: null,
        actualValue: null,
        modelVersion: response.modelVersion,
        runId,
        isLatest: true,
        generatedAt,
      }));
    },
    enabled: branchId !== null,
  });

/** The current AI contract forecasts inventory one target day per request. */
export const useIngredientForecast = (branchId: number | null, today: IsoDate) =>
  useQuery<AIForecast[]>({
    queryKey: forecastKey(branchId, 'Ingredient_Usage', today),
    queryFn: async () => {
      const targets = Array.from({ length: INGREDIENT_FORECAST_DAYS }, (_, index) => addDays(today, index));
      const responses = await Promise.all(targets.map((targetDate) =>
        intelligenceApi.forecastInventory({ branchId: branchId as number, targetDate }),
      ));
      const generatedAt = new Date().toISOString();
      let id = 0;
      return responses.flatMap((response, index) => response.ingredients.flatMap((ingredient) => {
        if (ingredient.status !== 'ok' || ingredient.forecastUsage == null) return [];
        return [{
          id: ++id,
          branchId: response.branchId,
          forecastType: 'Ingredient_Usage' as const,
          targetId: ingredient.ingredientId,
          forecastDate: targets[index],
          predictedValue: ingredient.forecastUsage,
          lowerBound: null,
          upperBound: null,
          actualValue: null,
          runId: `${response.branchId}:${targets[index]}`,
          isLatest: true,
          generatedAt,
        }];
      }));
    },
    enabled: branchId !== null,
  });
