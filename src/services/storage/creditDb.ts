import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DemandSnapshot } from '../../types/creditPlan';

interface CreditPlanDbSchema extends DBSchema {
  snapshots: {
    key: string;
    value: DemandSnapshot;
    indexes: { 'by-createdAt': string };
  };
}

const DB_NAME = 'credit-plan-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<CreditPlanDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<CreditPlanDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<CreditPlanDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('snapshots')) {
          const store = db.createObjectStore('snapshots', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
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
