import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DemandSnapshot, WorkspaceDraftRecord } from '../../types/creditPlan';

interface CreditPlanDbSchema extends DBSchema {
  snapshots: {
    key: string;
    value: DemandSnapshot;
    indexes: { 'by-createdAt': string };
  };
  drafts: {
    key: string;
    value: WorkspaceDraftRecord;
  };
}

const DB_NAME = 'credit-plan-db';
const DB_VERSION = 2;
const WORKSPACE_DRAFT_KEY = 'current-workspace';

let dbPromise: Promise<IDBPDatabase<CreditPlanDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<CreditPlanDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<CreditPlanDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('snapshots')) {
          const store = db.createObjectStore('snapshots', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function listSnapshots(): Promise<DemandSnapshot[]> {
  try {
    const db = await getDb();
    const all = await db.getAllFromIndex('snapshots', 'by-createdAt');
    return all.reverse();
  } catch {
    return [];
  }
}

export async function saveSnapshot(snapshot: DemandSnapshot): Promise<void> {
  const db = await getDb();
  await db.put('snapshots', snapshot);
}

export async function deleteSnapshot(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('snapshots', id);
}

export async function saveWorkspaceDraft(
  dataSourceLabel: string,
  bundleJson: string
): Promise<void> {
  try {
    const db = await getDb();
    const record: WorkspaceDraftRecord = {
      id: WORKSPACE_DRAFT_KEY,
      savedAt: new Date().toISOString(),
      dataSourceLabel,
      bundleJson,
    };
    await db.put('drafts', record);
  } catch {
    // IndexedDB unavailable (private mode / Node test) -> safely ignore
  }
}

export async function loadWorkspaceDraft(): Promise<WorkspaceDraftRecord | null> {
  try {
    const db = await getDb();
    const record = await db.get('drafts', WORKSPACE_DRAFT_KEY);
    return record ?? null;
  } catch {
    return null;
  }
}

export async function clearWorkspaceDraft(): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('drafts', WORKSPACE_DRAFT_KEY);
  } catch {
    // ignore
  }
}
