import { create } from "zustand";

export const useBlockedStorageUpgrades = create<number>(() => 0);

export function openDeviceDatabase(
  name: string,
  version: number,
  migrate: (database: IDBDatabase, oldVersion: number) => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    let blocked = false;
    const settled = () => {
      if (blocked) useBlockedStorageUpgrades.setState((count) => count - 1);
    };
    // IndexedDB resumes this request on its own when the older connection closes.
    request.onblocked = () => {
      if (blocked) return;
      blocked = true;
      useBlockedStorageUpgrades.setState((count) => count + 1);
    };
    request.onupgradeneeded = (event) => migrate(request.result, event.oldVersion);
    request.onerror = () => {
      settled();
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      settled();
      resolve(db);
    };
  });
}
