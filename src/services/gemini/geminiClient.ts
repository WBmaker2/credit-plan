import { GoogleGenAI } from '@google/genai';

const API_KEY_STORAGE_KEY = 'credit-plan:gemini-api-key';
export const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';

export function loadStoredApiKey(): string {
  try {
    return window.localStorage.getItem(API_KEY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStoredApiKey(apiKey: string): void {
  try {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(API_KEY_STORAGE_KEY, trimmed);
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
