/**
 * settings.js — LocalStorage による設定管理
 *
 * ①APIキー・同行間隔（通常設定） に加え、
 * ②personality.json / coreMemory.json のユーザー編集による上書きデータも
 * LocalStorageで管理する（設定モーダルの「人格設定」「記憶設定」タブから編集）。
 * 上書きが無い場合は、対応するデフォルトJSONファイルの内容が使用される
 * （実際のマージ判断は prompt.js 側で行う）。
 */

/** @type {string} 通常設定（APIキー・間隔）の LocalStorage キー */
const STORAGE_KEY = "pocketCompanion_settings";

/** @type {string} personality.json 上書きデータの LocalStorage キー */
const STORAGE_KEY_PERSONALITY = "pocketCompanion_personality";

/** @type {string} coreMemory.json 上書きデータの LocalStorage キー */
const STORAGE_KEY_COREMEMORY = "pocketCompanion_coreMemory";

/** @type {string} personality.json のデフォルトファイルパス（js/ からの相対パス） */
const PERSONALITY_PATH = "../data/personality.json";

/** @type {string} coreMemory.json のデフォルトファイルパス（js/ からの相対パス） */
const COREMEMORY_PATH = "../data/coreMemory.json";

/**
 * @typedef {Object} AppSettings
 * @property {string} apiKey - Gemini API キー
 * @property {number} interval - 同行モードの間隔（分）
 */

/** @type {AppSettings} デフォルト設定 */
const DEFAULT_SETTINGS = {
  apiKey: "",
  interval: 5,
};

/** 同行間隔の許容範囲（分） */
const INTERVAL_MIN = 1;
const INTERVAL_MAX = 120;

/**
 * 同行間隔を有効な整数（分）に正規化する
 * @param {unknown} value
 * @returns {number}
 */
function normalizeInterval(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.interval;
  }
  return Math.min(INTERVAL_MAX, Math.max(INTERVAL_MIN, Math.round(num)));
}

/**
 * 保存済み設定を取得する（未保存時はデフォルト値）
 * @returns {AppSettings}
 */
export function getSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }

    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : DEFAULT_SETTINGS.apiKey,
      interval: normalizeInterval(parsed.interval),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * 設定を LocalStorage に保存する
 * @param {Partial<AppSettings>} newSettings - 更新する設定（部分指定可）
 * @returns {AppSettings} 保存後の正規化済み設定
 */
export function saveSettings(newSettings) {
  const current = getSettings();

  const merged = {
    apiKey:
      typeof newSettings.apiKey === "string"
        ? newSettings.apiKey.trim()
        : current.apiKey,
    interval:
      newSettings.interval !== undefined
        ? normalizeInterval(newSettings.interval)
        : current.interval,
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

/**
 * personality.json のユーザー上書きデータを取得する（未設定時は null）
 * @returns {object|null}
 */
export function getPersonalityOverride() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PERSONALITY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * personality.json のユーザー上書きデータを保存する
 * @param {object} personality
 */
export function savePersonalityOverride(personality) {
  localStorage.setItem(STORAGE_KEY_PERSONALITY, JSON.stringify(personality ?? {}));
}

/**
 * coreMemory.json のユーザー上書きデータを取得する（未設定時は null）
 * @returns {object|null}
 */
export function getCoreMemoryOverride() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_COREMEMORY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * coreMemory.json のユーザー上書きデータを保存する
 * @param {object} coreMemory
 */
export function saveCoreMemoryOverride(coreMemory) {
  localStorage.setItem(STORAGE_KEY_COREMEMORY, JSON.stringify(coreMemory ?? {}));
}

/**
 * 設定編集UI向けに personality の実効値を取得する
 * （上書きがあればそれを、無ければデフォルトファイルを読み込む）
 * @returns {Promise<object>}
 */
export async function loadPersonalityForEdit() {
  const override = getPersonalityOverride();
  if (override) return override;

  const response = await fetch(PERSONALITY_PATH);
  if (!response.ok) {
    throw new Error(`personality.json の取得に失敗しました (${response.status})`);
  }
  return response.json();
}

/**
 * 設定編集UI向けに coreMemory の実効値を取得する
 * （上書きがあればそれを、無ければデフォルトファイルを読み込む）
 * @returns {Promise<object>}
 */
export async function loadCoreMemoryForEdit() {
  const override = getCoreMemoryOverride();
  if (override) return override;

  const response = await fetch(COREMEMORY_PATH);
  if (!response.ok) {
    throw new Error(`coreMemory.json の取得に失敗しました (${response.status})`);
  }
  return response.json();
}