const LEGACY_WORLDS_KEY = 'wild_forest_saved_worlds_v1';
const DB_NAME = 'wild_forest_db';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';
export const SAVE_SCHEMA_VERSION = 2;

/**
 * Migrates v1 (localStorage) or partial saves to the v2 schema containing
 * worldTime, vitals, inventory, depletedResources, vehicles, and structures.
 */
export function migrateWorldSave(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const version = Number(raw.version) || 1;
  return {
    version: SAVE_SCHEMA_VERSION,
    id: raw.id || `world_${raw.seed || Date.now()}`,
    seed: Number(raw.seed) || 123456,
    mode: raw.mode || 'survival',
    worldTime: Number.isFinite(Number(raw.worldTime)) ? Number(raw.worldTime) : 7.5,
    inventory: raw.inventory && typeof raw.inventory === 'object' ? { ...raw.inventory } : { berry: 3, wood: 4, stone: 2 },
    vitals: raw.vitals && typeof raw.vitals === 'object'
      ? {
          hp: Number(raw.vitals.hp ?? 100),
          hunger: Number(raw.vitals.hunger ?? 100),
          thirst: Number(raw.vitals.thirst ?? 100),
          stamina: Number(raw.vitals.stamina ?? 100),
          temperature: Number(raw.vitals.temperature ?? 37.0),
        }
      : { hp: 100, hunger: 100, thirst: 100, stamina: 100, temperature: 37.0 },
    structures: Array.isArray(raw.structures) ? raw.structures : [],
    depletedResources: Array.isArray(raw.depletedResources) ? raw.depletedResources : [],
    vehicles: Array.isArray(raw.vehicles) ? raw.vehicles : [],
    updatedAt: Number(raw.updatedAt) || Date.now(),
    migratedFrom: version < SAVE_SCHEMA_VERSION ? version : undefined,
  };
}

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function migrateLegacyLocalStorage(db) {
  if (typeof localStorage === 'undefined') return;
  const rawStr = localStorage.getItem(LEGACY_WORLDS_KEY);
  if (!rawStr) return;
  try {
    const legacyList = JSON.parse(rawStr);
    if (Array.isArray(legacyList)) {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of legacyList) {
        const migrated = migrateWorldSave(item);
        if (migrated) store.put(migrated);
      }
    }
    localStorage.removeItem(LEGACY_WORLDS_KEY);
  } catch {
    // ignore corrupt legacy entry
  }
}

export async function listSavedWorlds() {
  const db = await openDb();
  if (!db) return [];
  await migrateLegacyLocalStorage(db);
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = (req.result || []).map(migrateWorldSave).filter(Boolean);
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => resolve([]);
  });
}

export async function saveWorldState(worldData) {
  const migrated = migrateWorldSave({ ...worldData, updatedAt: Date.now() });
  const db = await openDb();
  if (!db || !migrated) return;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(migrated);
    tx.oncomplete = () => resolve(migrated);
    tx.onerror = () => resolve(null);
  });
}

export async function deleteSavedWorld(id) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export function exportWorldJson(worldData) {
  const migrated = migrateWorldSave(worldData);
  const blob = new Blob([JSON.stringify(migrated, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wild-forest-${migrated.seed || 'save'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
