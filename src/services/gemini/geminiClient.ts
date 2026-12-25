import { GoogleGenAI } from '@google/genai';

const API_KEY_STORAGE_KEY = 'credit-plan:gemini-api-key';
const PUBLIC_PC_STORAGE = 'credit-plan:public-pc';
export const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';

/** 공용 PC를 체크하면 창을 닫을 때 키를 지우고, 아니면 이 브라우저에 계속 기억한다. */
export function loadPublicPcMode(): boolean {
  try {
    return window.localStorage.getItem(PUBLIC_PC_STORAGE) === 'true';
  } catch {
    return false;
  }
}

export function loadStoredApiKey(): string {
  try {
    const sessionKey = window.sessionStorage.getItem(API_KEY_STORAGE_KEY);
    if (sessionKey) return sessionKey;
    return window.localStorage.getItem(API_KEY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStoredApiKey(apiKey: string, publicPc = loadPublicPcMode()): void {
  try {
    const trimmed = apiKey.trim();
    window.localStorage.setItem(PUBLIC_PC_STORAGE, publicPc ? 'true' : 'false');
    window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    window.sessionStorage.removeItem(API_KEY_STORAGE_KEY);
    if (trimmed) (publicPc ? window.sessionStorage : window.localStorage).setItem(API_KEY_STORAGE_KEY, trimmed);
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
