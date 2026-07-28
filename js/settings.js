/**
 * settings.js — LocalStorage による設定管理
 */

/** @type {string} LocalStorage キー */
const STORAGE_KEY = "pocketCompanion_settings";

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
