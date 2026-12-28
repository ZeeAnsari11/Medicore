/**
 * The folder database backups are saved into, chosen once in Settings and remembered in this browser (IndexedDB, since
 * a folder handle cannot go in localStorage). Uses the File System Access API: Chrome and Edge on a computer. Elsewhere
 * `canPickFolder` is false and backups go to the normal Downloads folder.
 */

/** The parts of the File System Access API used here (not in every TypeScript DOM lib yet). */
interface PermissionedHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}
export type BackupFolder = FileSystemDirectoryHandle & PermissionedHandle;
type PickerWindow = Window & { showDirectoryPicker?: (options?: { id?: string; mode?: 'readwrite' }) => Promise<BackupFolder> };

const DB_NAME = 'medicore-backup';
const STORE = 'folder';
const KEY = 'backup-folder';

export const canPickFolder = () => typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => {
        resolve(request.result);
        db.close();
      };
      request.onerror = () => {
        reject(request.error);
        db.close();
      };
    };
  });
}

/** The remembered folder, or null (none chosen, another browser, or storage blocked). */
export async function getBackupFolder(): Promise<BackupFolder | null> {
  if (!canPickFolder()) return null;
  try {
    return (await withStore<BackupFolder | undefined>('readonly', (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

/** Asks for a folder and remembers it; null when the person cancels. */
export async function pickBackupFolder(): Promise<BackupFolder | null> {
  try {
    const folder = await (window as PickerWindow).showDirectoryPicker!({ id: 'medicore-backup', mode: 'readwrite' });
    await withStore('readwrite', (s) => s.put(folder, KEY));
    return folder;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

/** Writes the file into the folder, asking the browser for write access again if it has lapsed. False if refused. */
export async function saveToFolder(folder: BackupFolder, fileName: string, data: Blob): Promise<boolean> {
  if ((await folder.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await folder.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    return false;
  }
  const file = await folder.getFileHandle(fileName, { create: true });
  const writable = await file.createWritable();
  await writable.write(data);
  await writable.close();
  return true;
}
