/**
 * companion.js — 同行モード（定期自動撮影 & 自発発話）
 *
 * settings.js で指定された間隔（分）ごとに、camera.js で自動キャプチャ ➔
 * vision.js で画像認識 ➔ chat.js の sendCompanionUtterance() を呼び出し、
 * AIに一言だけ自発的な独り言（自然発話）を生成させる。
 *
 * 【トークループ防止策】
 * - 独り言に対する自動返信フックは作らない（chat.js 側の応答をここで再送信しない）。
 * - ユーザーが手動で発言・キャプチャした場合は resetCompanionTimer() で
 *   タイマーのカウントをリセットする（app.js から呼び出される）。
 * - chat.js の isSending フラグを共有利用し、手動送信と同行発話が
 *   同時に走らないようにする（chat.js 側で制御）。
 */

import { getSettings } from "./settings.js";
import { captureFrame, isCameraActive } from "./camera.js";
import { recognizeObjects, summarizeVisionResult } from "./vision.js";
import { sendCompanionUtterance } from "./chat.js";

/** @type {number|null} setInterval の ID（未起動時は null） */
let timerId = null;

/** @type {boolean} companionLoop() の多重実行防止フラグ */
let isRunning = false;

/**
 * 同行モードが現在ONかどうかを返す
 * @returns {boolean}
 */
export function isCompanionActive() {
  return timerId !== null;
}

/**
 * 同行モードを開始する。
 * settings.js の interval（分）を読み取り、その間隔でcompanionLoop()を定期実行する。
 * 既にタイマーが動作中の場合は一度停止してから再スタートする
 * （設定変更後の間隔即時反映・多重起動防止の両方を兼ねる）。
 */
export function startCompanion() {
  stopCompanion();

  const { interval } = getSettings();
  const intervalMs = Math.max(1, interval) * 60 * 1000;

  timerId = setInterval(() => {
    companionLoop();
  }, intervalMs);
}

/**
 * 同行モードを停止し、タイマーを解除する
 */
export function stopCompanion() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

/**
 * ユーザーの手動発言・手動キャプチャがあった際に呼び出し、
 * 次の自発発話までのカウントをリセットする（同行モードOFF中は何もしない）。
 */
export function resetCompanionTimer() {
  if (!isCompanionActive()) return;
  startCompanion();
}

/**
 * 同行モードの1サイクル分の処理。
 * ① camera.js で自動キャプチャ ➔ ② vision.js で画像認識 ➔
 * ③ chat.js 経由でGeminiに自然発話を依頼 ➔ ④ 表示・short_memory保存はchat.js側で実施。
 * カメラ未起動時・認識対象なし・多重実行時は、チャット欄を汚さないよう静かにスキップする。
 * @returns {Promise<void>}
 */
async function companionLoop() {
  if (isRunning) return;
  if (!isCameraActive()) return;

  isRunning = true;
  let bitmap = null;

  try {
    // ① 自動キャプチャ
    bitmap = await captureFrame();

    // ② 物体認識 ➔ Vision Context用テキストに要約
    const visionResult = await recognizeObjects(bitmap);
    const visionContext = summarizeVisionResult(visionResult);

    // 何も認識できなければ発話する意味が無いためスキップ
    if (!visionContext) return;

    // ③④ Geminiへの自然発話依頼・表示・記憶保存はchat.jsに委譲
    await sendCompanionUtterance(visionContext);
  } catch (err) {
    console.warn(
      "[companion] loop failed:",
      err instanceof Error ? err.message : err
    );
  } finally {
    bitmap?.close();
    isRunning = false;
  }
}