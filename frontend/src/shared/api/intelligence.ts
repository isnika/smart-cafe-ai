import type {
  AIForecast,
  ChatMessage,
  ChatReply,
  ChatSession,
  CreateChatSessionInput,
  ListChatSessionsParams,
  ListForecastsParams,
  SendChatMessageInput,
} from '@/shared/types';
import { normalizeTimestamps, toCamelKeys } from '@/shared/lib';
import { API_ORIGIN, http, isApiError } from './http';

const AI = '/ai';
const AI_DIRECT = '/ai-service';
// Direct AI calls bypass backend authentication and live-data ownership. Keep
// them opt-in for local diagnostics only; production must go through gateway.
const ENABLE_DIRECT_AI_FALLBACK = import.meta.env.VITE_ENABLE_AI_DIRECT_FALLBACK === 'true';
// API Gateway định tuyến chat tại /api/v1/chat/** (không có /intelligence/chat/**).
const CHAT = '/chat';
const canFallbackToAiService = (error: unknown) =>
  ENABLE_DIRECT_AI_FALLBACK && isApiError(error)
  && (error.status === 403 || error.status === 404 || error.status === 503 || error.status === 504 || error.status === 0);
// A forecasting 503 is a meaningful data-quality/readiness response. Do not
// replace it with a direct-AI request, which would hide the backend's clear
// insufficient-history state.
const canFallbackForecastToAiService = (error: unknown) =>
  ENABLE_DIRECT_AI_FALLBACK && isApiError(error)
  && (error.status === 403 || error.status === 404 || error.status === 504 || error.status === 0);

export interface ChatCompletionRequest {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface ChatCompletionResponse {
  answer: string;
  sources: Array<{
    source: string;
    category: string;
    heading: string;
    score: number;
    content: string;
  }>;
}

export interface AIRecommendationRequest {
  mode: 'personalized' | 'similar';
  productId?: number;
  /** AI schema requires a boolean when the field is present; false is the default. */
  discovery?: boolean;
  topK: number;
}

export interface AIRecommendationItem {
  productId: number;
  name: string;
  category?: string | null;
  priceVnd?: number | null;
  image?: string | null;
  score?: number | null;
  reasonCode?: string | null;
  reason?: string | null;
}

export interface AIRecommendationResponse {
  userId?: string | null;
  branchId: number;
  strategy: string;
  fallbackReason?: string | null;
  modelVersion: string;
  recommendations: AIRecommendationItem[];
}

export interface RevenueForecastRequest {
  startDate: string;
  days: number;
  branchId: number;
}

export interface RevenueForecastResponse {
  branchId: number;
  model: string;
  modelVersion: string;
  metadata?: Record<string, unknown> | null;
  forecast: Array<{ date: string; predictedRevenueVnd: number }>;
}

export interface ForecastingSnapshotOrder {
  orderId?: string | null;
  orderTime?: string | null;
  orderStatus?: string | null;
  paymentStatus?: string | null;
}

export interface ForecastingSnapshotResponse {
  completeThrough?: string | null;
  coverageComplete?: boolean | null;
  timezone?: string | null;
  orders?: ForecastingSnapshotOrder[] | null;
}

export interface TargetDateForecastRequest {
  targetDate: string;
  branchId: number;
}

export interface InventoryForecastResponse {
  targetDate: string;
  branchId: number;
  ingredients: Array<{
    ingredientId: number;
    ingredientName: string;
    unit: string;
    forecastUsage?: number | null;
    recommendedPurchase?: number | null;
    status: 'ok' | 'insufficient_data';
  }>;
}

export interface ProductForecastResponse {
  targetDate: string;
  branchId: number;
  products: Array<{
    productId: number;
    variantId: number | null;
    productName: string;
    predictedQuantity: number;
    recommendedQuantity: number;
    fallbackReason?: string | null;
  }>;
}

const decodeAiResponse = <T>(payload: unknown): T =>
  normalizeTimestamps(toCamelKeys<T>(payload));

/** Gọi chatbot AI qua Spring Intelligence Service, kèm ngữ cảnh chi nhánh và token nếu có. */
export async function completeChat(input: ChatCompletionRequest, branchId: number) {
  const options = { headers: { 'X-Branch-Id': String(branchId) } };
  try {
    return await http.post<ChatCompletionResponse>(CHAT, input, options);
  } catch (error) {
    if (!canFallbackToAiService(error)) throw error;
    return http.post<ChatCompletionResponse>(`${AI_DIRECT}/chat`, input, { ...options, baseUrl: '' });
  }
}

/** Cá nhân hoá theo JWT hiện tại; không nhận userId từ trình duyệt. */
export async function getRecommendations(input: AIRecommendationRequest, branchId: number) {
  const options = {
    headers: { 'X-Branch-Id': String(branchId) },
    snake: true,
  };
  // Keep compatibility with older intelligence-service images that forward
  // nullable DTO fields to FastAPI. `discovery: null` is invalid there.
  const requestBody = { discovery: false, ...input };
  let payload: unknown;
  try {
    payload = await http.post<unknown>(`${AI}/recommendation`, requestBody, options);
  } catch (error) {
    if (!canFallbackToAiService(error)) throw error;
    payload = await http.post<unknown>(`${AI_DIRECT}/api/recommendation`, requestBody, { ...options, baseUrl: '' });
  }
  return decodeAiResponse<AIRecommendationResponse>(payload);
}

export async function forecastRevenue(input: RevenueForecastRequest) {
  let payload: unknown;
  try {
    payload = await http.post<unknown>(`${AI}/forecasting`, input, { snake: true });
  } catch (error) {
    if (!canFallbackForecastToAiService(error)) throw error;
    payload = await http.post<unknown>(`${AI_DIRECT}/api/forecasting`, input, { snake: true, baseUrl: '' });
  }
  return decodeAiResponse<RevenueForecastResponse>(payload);
}

/**
 * The callback snapshot is exposed by the gateway at `/api/ai/**` (the AI
 * service also uses this route). Keep the existing route and only change the
 * base origin so this works with both `/api/v1` dev config and Docker nginx.
 */
export async function getForecastingSnapshot(branchId: number) {
  const payload = await http.get<unknown>('/api/ai/forecasting/snapshot', {
    baseUrl: API_ORIGIN,
    query: { branch_id: branchId },
  });
  return decodeAiResponse<ForecastingSnapshotResponse>(payload);
}

export async function forecastInventory(input: TargetDateForecastRequest) {
  let payload: unknown;
  try {
    payload = await http.post<unknown>(`${AI}/forecasting/inventory`, input, { snake: true });
  } catch (error) {
    if (!canFallbackToAiService(error)) throw error;
    payload = await http.post<unknown>(`${AI_DIRECT}/api/forecasting/inventory`, input, { snake: true, baseUrl: '' });
  }
  return decodeAiResponse<InventoryForecastResponse>(payload);
}

export async function forecastProducts(input: TargetDateForecastRequest) {
  let payload: unknown;
  try {
    payload = await http.post<unknown>(`${AI}/forecasting/products`, input, { snake: true });
  } catch (error) {
    if (!canFallbackToAiService(error)) throw error;
    payload = await http.post<unknown>(`${AI_DIRECT}/api/forecasting/products`, input, { snake: true, baseUrl: '' });
  }
  return decodeAiResponse<ProductForecastResponse>(payload);
}

// Forecast (Manager)
export const listForecasts = (params: ListForecastsParams) => http.get<AIForecast[]>(`${AI}/forecasts`, { query: params });

// Chat – khách vãng lai dùng guestKey; request vẫn giữ token nếu tài khoản đã đăng nhập.
export const createChatSession = (input: CreateChatSessionInput) =>
  http.post<ChatSession>(`${CHAT}/sessions`, input, {
    headers: input.branchId !== undefined ? { 'X-Branch-Id': String(input.branchId) } : undefined,
  });
export const listChatMessages = (sessionId: number, guestKey?: string, branchId?: number) =>
  http.get<ChatMessage[]>(`${CHAT}/sessions/${sessionId}/messages`, {
    headers: {
      ...(guestKey ? { 'X-Guest-Key': guestKey } : {}),
      ...(branchId !== undefined ? { 'X-Branch-Id': String(branchId) } : {}),
    },
  });
/** Trả tin nhắn user vừa gửi + (nếu có) câu trả lời AI. */
export const sendChatMessage = (sessionId: number, input: SendChatMessageInput, guestKey?: string, branchId?: number) =>
  http.post<ChatReply>(`${CHAT}/sessions/${sessionId}/messages`, input, {
    headers: {
      ...(guestKey ? { 'X-Guest-Key': guestKey } : {}),
      ...(branchId !== undefined ? { 'X-Branch-Id': String(branchId) } : {}),
    },
  });
export const handOffChat = (sessionId: number, guestKey?: string, branchId?: number) =>
  http.post<ChatSession>(`${CHAT}/sessions/${sessionId}/handoff`, undefined, {
    headers: {
      ...(guestKey ? { 'X-Guest-Key': guestKey } : {}),
      ...(branchId !== undefined ? { 'X-Branch-Id': String(branchId) } : {}),
    },
  });

// Staff inbox
export const listChatSessions = (params: ListChatSessionsParams = {}) =>
  http.get<ChatSession[]>(`${CHAT}/sessions`, { query: params });
export const claimChatSession = (sessionId: number) => http.post<ChatSession>(`${CHAT}/sessions/${sessionId}/claim`);
export const closeChatSession = (sessionId: number) => http.post<ChatSession>(`${CHAT}/sessions/${sessionId}/close`);
export const sendStaffChatMessage = (sessionId: number, input: SendChatMessageInput) =>
  http.post<ChatReply>(`${CHAT}/sessions/${sessionId}/messages/staff`, input);
