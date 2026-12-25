import { GoogleGenAI } from '@google/genai';

const API_KEY_STORAGE_KEY = 'credit-plan:gemini-api-key';
export const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';

export function loadStoredApiKey(): string {
  try {
    const sessionKey = window.sessionStorage.getItem(API_KEY_STORAGE_KEY);
    const legacyKey = window.localStorage.getItem(API_KEY_STORAGE_KEY);
    if (legacyKey !== null) {
      // 예전 버전이 계속 남겨 둔 키는 현재 창으로 옮기고 지운다.
      if (!sessionKey) window.sessionStorage.setItem(API_KEY_STORAGE_KEY, legacyKey);
      window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    }
    return sessionKey || legacyKey || '';
  } catch {
    return '';
  }
}

export function saveStoredApiKey(apiKey: string): void {
  try {
    const trimmed = apiKey.trim();
    window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    if (!trimmed) {
      window.sessionStorage.removeItem(API_KEY_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(API_KEY_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function createGeminiClient(apiKey: string): GoogleGenAI {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Google AI Studio API 키를 먼저 입력해 주세요.');
  }
  return new GoogleGenAI({ apiKey: trimmed });
}
