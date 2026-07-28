/**
 * memory.js — IndexedDB による Short / Long Memory 管理
 */

/** @type {string} データベース名 */
const DB_NAME = "PocketCompanionDB";

/** @type {number} スキーマバージョン */
const DB_VERSION = 1;

/** @type {string} 短期記憶ストア */
const STORE_SHORT = "short_memory";

/** @type {string} 長期記憶ストア */
const STORE_LONG = "long_memory";

/** @type {Promise<IDBDatabase>|null} DB接続キャッシュ */
let dbPromise = null;

/**
 * @typedef {Object} ShortMemoryRecord
 * @property {number} id
 * @property {number} timestamp
 * @property {"USER"|"AI"} role
 * @property {string} content
 */

/**
 * @typedef {Object} LongMemoryRecord
 * @property {number} id
 * @property {number} timestamp
 * @property {string} summary
 */

/**
 * IndexedDB を初期化・オープンする
 * @returns {Promise<IDBDatabase>}
 */
export function initDB() {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("IndexedDB を開けませんでした"));
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onupgradeneeded = (event) => {
      const db = /** @type {IDBOpenDBRequest} */ (event.target).result;

      if (!db.objectStoreNames.contains(STORE_SHORT)) {
        const shortStore = db.createObjectStore(STORE_SHORT, {
          keyPath: "id",
          autoIncrement: true,
        });
        shortStore.createIndex("timestamp", "timestamp", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_LONG)) {
        const longStore = db.createObjectStore(STORE_LONG, {
          keyPath: "id",
          autoIncrement: true,
        });
        longStore.createIndex("timestamp", "timestamp", { unique: false });
      }
    };
  });

  return dbPromise;
}

/**
 * 内部用: 初期化済み DB を取得する
 * @returns {Promise<IDBDatabase>}
 */
async function getDB() {
  return initDB();
}

/**
 * IDB リクエストを Promise 化する
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 操作に失敗しました"));
  });
}

/**
 * 会話1件を short_memory に保存する
 * @param {"USER"|"AI"} role - 発言者
 * @param {string} content - メッセージ本文
 * @returns {Promise<number>} 追加されたレコードの id
 */
export async function saveMessage(role, content) {
  const db = await getDB();
  const tx = db.transaction(STORE_SHORT, "readwrite");
  const store = tx.objectStore(STORE_SHORT);

  const record = {
    timestamp: Date.now(),
    role,
    content,
  };

  const id = await promisifyRequest(store.add(record));

  return /** @type {number} */ (id);
}

/**
 * short_memory の全会話履歴を取得する（古い順）
 * @returns {Promise<ShortMemoryRecord[]>}
 */
export async function loadShortMemory() {
  const db = await getDB();
  const tx = db.transaction(STORE_SHORT, "readonly");
  const store = tx.objectStore(STORE_SHORT);

  const results = await promisifyRequest(store.getAll());
  const records = /** @type {ShortMemoryRecord[]} */ (results ?? []);

  return records.sort((a, b) => a.id - b.id);
}

/**
 * short_memory を全消去する
 * @returns {Promise<void>}
 */
export async function clearShortMemory() {
  const db = await getDB();
  const tx = db.transaction(STORE_SHORT, "readwrite");
  const store = tx.objectStore(STORE_SHORT);

  await promisifyRequest(store.clear());
}

/**
 * 要約を long_memory に保存する
 * @param {string} summary - 要約テキスト
 * @returns {Promise<number>} 追加されたレコードの id
 */
export async function saveLongMemory(summary) {
  const db = await getDB();
  const tx = db.transaction(STORE_LONG, "readwrite");
  const store = tx.objectStore(STORE_LONG);

  const record = {
    timestamp: Date.now(),
    summary,
  };

  const id = await promisifyRequest(store.add(record));

  return /** @type {number} */ (id);
}

/**
 * long_memory の全レコードを取得する（古い順）
 * @returns {Promise<LongMemoryRecord[]>}
 */
export async function loadLongMemory() {
  const db = await getDB();
  const tx = db.transaction(STORE_LONG, "readonly");
  const store = tx.objectStore(STORE_LONG);

  const results = await promisifyRequest(store.getAll());
  const records = /** @type {LongMemoryRecord[]} */ (results ?? []);

  return records.sort((a, b) => a.id - b.id);
}
