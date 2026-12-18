const DB_NAME = "pdf-studio-db";
const DB_VERSION = 1;
const STORE_SIGNATURES = "signatures";
const STORE_DRAFTS = "drafts";
const ACTIVE_SESSION_ID = "active-session";

export interface SavedSignature {
  id: string;
  name: string;
  kind: "signature" | "initial";
  dataUrl: string;
  createdAt: number;
}

export interface SessionDraft {
  id: "active-session";
  filename: string;
  buffer: ArrayBuffer;
  annotationsJson?: string;
  updatedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SIGNATURES)) {
        db.createObjectStore(STORE_SIGNATURES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = run(store);

      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error ?? new Error(`IndexedDB error in ${storeName}`));
    });
  } finally {
    db.close();
  }
}

export async function saveSignature(sig: SavedSignature): Promise<void> {
  await withStore(STORE_SIGNATURES, "readwrite", (store) => store.put(sig));
}

export async function listSignatures(): Promise<SavedSignature[]> {
  const items = await withStore<SavedSignature[]>(
    STORE_SIGNATURES,
    "readonly",
    (store) => store.getAll() as IDBRequest<SavedSignature[]>,
  );
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteSignature(id: string): Promise<void> {
  await withStore(STORE_SIGNATURES, "readwrite", (store) => store.delete(id));
}

export async function saveSessionDraft(draft: SessionDraft): Promise<void> {
  await withStore(STORE_DRAFTS, "readwrite", (store) => store.put(draft));
}

export async function loadSessionDraft(): Promise<SessionDraft | null> {
  const result = await withStore<SessionDraft | undefined>(
    STORE_DRAFTS,
    "readonly",
    (store) =>
      store.get(ACTIVE_SESSION_ID) as IDBRequest<SessionDraft | undefined>,
  );
  return result ?? null;
}

export async function clearSessionDraft(): Promise<void> {
  await withStore(STORE_DRAFTS, "readwrite", (store) =>
    store.delete(ACTIVE_SESSION_ID),
  );
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_SIGNATURES, STORE_DRAFTS], "readwrite");
      tx.objectStore(STORE_SIGNATURES).clear();
      tx.objectStore(STORE_DRAFTS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Failed to clear IndexedDB stores"));
    });
  } finally {
    db.close();
  }
}
