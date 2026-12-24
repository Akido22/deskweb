import { openDB, type IDBPDatabase } from "idb";

export const DAPP_DB_VERSION = 2;
export const DAPP_APPS_STORE = "apps";
export const DAPP_FILES_STORE = "files";
export const DAPP_STORAGE_STORE = "storage";
export const DAPP_PERMISSIONS_STORE = "permissions";
export const DAPP_DB_STORES = [
  DAPP_APPS_STORE,
  DAPP_FILES_STORE,
  DAPP_STORAGE_STORE,
  DAPP_PERMISSIONS_STORE,
] as const;

/** Open the per-profile .dapp registry and app-storage database. */
export function openDappDatabase(dbName: string): Promise<IDBPDatabase> {
  return openDB(dbName, DAPP_DB_VERSION, {
    upgrade(database) {
      for (const name of DAPP_DB_STORES) {
        if (!database.objectStoreNames.contains(name)) {
          database.createObjectStore(name);
        }
      }
    },
  });
}
