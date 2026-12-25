import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStoredApiKey, saveStoredApiKey } from '../services/gemini/geminiClient';

const KEY = 'credit-plan:gemini-api-key';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

let local: ReturnType<typeof createMemoryStorage>;
let session: ReturnType<typeof createMemoryStorage>;

beforeEach(() => {
  local = createMemoryStorage();
  session = createMemoryStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Gemini API 키 저장', () => {
  it('창을 닫으면 지워지는 sessionStorage에만 저장한다', () => {
    saveStoredApiKey(' AIza-new ');
    expect(session.getItem(KEY)).toBe('AIza-new');
    expect(local.getItem(KEY)).toBeNull();
    expect(loadStoredApiKey()).toBe('AIza-new');
  });

  it('예전에 localStorage에 남은 키는 현재 창으로 옮기고 지운다', () => {
    local.setItem(KEY, 'AIza-old');
    expect(loadStoredApiKey()).toBe('AIza-old');
    expect(local.getItem(KEY)).toBeNull();
    expect(session.getItem(KEY)).toBe('AIza-old');
  });

  it('현재 창의 키가 있으면 예전 키로 덮어쓰지 않는다', () => {
    session.setItem(KEY, 'AIza-current');
    local.setItem(KEY, 'AIza-old');
    expect(loadStoredApiKey()).toBe('AIza-current');
    expect(local.getItem(KEY)).toBeNull();
  });

  it('키를 지우면 두 저장소 모두에서 사라진다', () => {
    session.setItem(KEY, 'AIza-current');
    local.setItem(KEY, 'AIza-old');
    saveStoredApiKey('');
    expect(session.getItem(KEY)).toBeNull();
    expect(local.getItem(KEY)).toBeNull();
  });
});
