/**
 * vision.js — 画像認識（物体検出）モジュール
 *
 * Transformers.js (CDN経由・ESM) を用いて、キャプチャした ImageBitmap から
 * 物体・環境ラベルを抽出する。モバイル環境を考慮し、軽量モデルを使用する。
 *
 * 依存関係ルール上、このファイルは [memory.js] や [chat.js] などの
 * 他モジュールの内部状態には一切アクセスしない（公開関数のみで完結）。
 */

import {
  pipeline,
  env,
  RawImage,
} from "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";

/** @type {string} 使用する物体検出モデル（モバイル向け軽量モデル） */
const MODEL_ID = "Xenova/detr-resnet-50";

/** @type {"object-detection"} パイプラインのタスク種別 */
const TASK = "object-detection";

/** @type {number} 検出結果として採用する最小信頼度 (0〜1) */
const CONFIDENCE_THRESHOLD = 0.5;

/** @type {number} recognizeObjects が返す最大件数 */
const MAX_RESULTS = 5;

/**
 * 英語ラベル → 日本語表示名の簡易対応表。
 * 未登録のラベルは英語のまま返す。
 * @type {Record<string, string>}
 */
const LABEL_JA_MAP = {
  person: "人",
  laptop: "ノートPC",
  cup: "マグカップ",
  "cell phone": "スマートフォン",
  book: "本",
  chair: "椅子",
  "dining table": "テーブル",
  bottle: "ボトル",
  keyboard: "キーボード",
  mouse: "マウス",
  tv: "テレビ",
  backpack: "バックパック",
  handbag: "バッグ",
  clock: "時計",
  bowl: "ボウル",
  couch: "ソファ",
  bed: "ベッド",
  "potted plant": "観葉植物",
  dog: "犬",
  cat: "猫",
  car: "車",
  bicycle: "自転車",
  umbrella: "傘",
  refrigerator: "冷蔵庫",
  microwave: "電子レンジ",
  "wine glass": "ワイングラス",
  fork: "フォーク",
  knife: "ナイフ",
  spoon: "スプーン",
};

/**
 * @typedef {Object} VisionObject
 * @property {string} label - 表示用ラベル（可能な場合は日本語）
 * @property {number} confidence - 信頼度 (0〜1)
 */

/**
 * @typedef {Object} VisionResult
 * @property {VisionObject[]} objects - 検出された物体の一覧（信頼度降順）
 */

/** @type {Promise<Function>|null} モデルロード処理のキャッシュ（二重ロード防止） */
let detectorPromise = null;

/**
 * Transformers.js の物体検出パイプラインを初期化する。
 * 既にロード中／ロード済みの場合はそのPromiseを再利用する（二重ロード防止）。
 * @returns {Promise<Function>} ロード済みの検出パイプライン関数
 */
export function initVision() {
  if (detectorPromise) {
    return detectorPromise;
  }

  // ローカルモデルは使用せず、CDN上の量子化モデルをブラウザキャッシュ経由で利用する
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  detectorPromise = pipeline(TASK, MODEL_ID).catch((err) => {
    // ロード失敗時は次回呼び出しで再試行できるようキャッシュをクリアする
    detectorPromise = null;
    throw err instanceof Error
      ? err
      : new Error("画像認識モデルのロードに失敗しました。");
  });

  return detectorPromise;
}

/**
 * 現在モデルがロード済み（ロード完了）かどうかを返す。
 * @returns {boolean}
 */
export function isVisionReady() {
  return detectorPromise !== null;
}

/**
 * ImageBitmap を Transformers.js が扱える RawImage に変換する。
 * @param {ImageBitmap} imageBitmap
 * @returns {RawImage}
 */
function imageBitmapToRawImage(imageBitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = imageBitmap.width;
  canvas.height = imageBitmap.height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("画像変換用のCanvasコンテキストを取得できませんでした。");
  }

  ctx.drawImage(imageBitmap, 0, 0);

  return RawImage.fromCanvas(canvas);
}

/**
 * 英語ラベルを可能であれば日本語表示名に変換する。
 * @param {string} label
 * @returns {string}
 */
function translateLabel(label) {
  const normalized = label.toLowerCase().trim();
  return LABEL_JA_MAP[normalized] ?? label;
}

/**
 * キャプチャ画像から物体・環境ラベルを認識する。
 * @param {ImageBitmap} imageBitmap - camera.js の captureFrame() で取得した画像
 * @returns {Promise<VisionResult>} 認識結果（信頼度降順、最大 MAX_RESULTS 件）
 * @throws {Error} モデル未ロード・推論失敗・入力不正時
 */
export async function recognizeObjects(imageBitmap) {
  if (!imageBitmap) {
    throw new Error("認識対象の画像が指定されていません。");
  }

  const detector = await initVision();
  const rawImage = imageBitmapToRawImage(imageBitmap);

  /** @type {Array<{ label: string, score: number }>} */
  const rawResults = await detector(rawImage, {
    threshold: CONFIDENCE_THRESHOLD,
  });

  const objects = (rawResults ?? [])
    .map((item) => ({
      label: translateLabel(item.label),
      confidence: item.score,
    }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, MAX_RESULTS);

  return { objects };
}

/**
 * 認識結果を、プロンプト等で使う視覚コンテキスト用のテキスト要約に変換する。
 * 例: "・ノートPC (91%) ・マグカップ (82%)"
 * @param {VisionResult} result - recognizeObjects() の戻り値
 * @returns {string} テキスト要約（該当物体がない場合は空文字列）
 */
export function summarizeVisionResult(result) {
  const objects = result?.objects ?? [];
  if (objects.length === 0) {
    return "";
  }

  return objects
    .map((obj) => `・${obj.label} (${Math.round(obj.confidence * 100)}%)`)
    .join(" ");
}