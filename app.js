/**
 * app.js — アプリ起動・初期化・各モジュール接続（エントリーポイント）
 */

import {
  initUI,
  appendMessage,
  getInputValue,
  clearInput,
  openSettingsModal,
  setCaptureBusy,
  setSleepBusy,
  clearChatLog,
} from "./js/ui.js";
import {
  getSettings,
  saveSettings,
  loadPersonalityForEdit,
  loadCoreMemoryForEdit,
  savePersonalityOverride,
  saveCoreMemoryOverride,
} from "./js/settings.js";
import { initDB, loadShortMemory } from "./js/memory.js";
import { sendToGemini } from "./js/chat.js";
import { startCamera, captureFrame, isCameraActive } from "./js/camera.js";
import { recognizeObjects, summarizeVisionResult } from "./js/vision.js";
import { sleepMemory } from "./js/sleep.js";
import {
  startCompanion,
  stopCompanion,
  resetCompanionTimer,
  isCompanionActive,
} from "./js/companion.js";

/** @type {boolean} 初回挨拶を表示済みか */
let hasShownWelcome = false;

/** @type {HTMLVideoElement|null} カメラプレビュー用のvideo要素 */
let cameraVideoEl = null;

/** @type {string} キャプチャ送信時、テキスト入力が空の場合に使う既定のユーザー発言 */
const DEFAULT_CAPTURE_MESSAGE = "（今カメラに映っているものについて話しかけて）";

/**
 * アプリケーションを起動する
 */
async function bootstrap() {
  initUI({
    onSend: handleSend,
    onCapture: handleCapture,
    onCompanionToggle: handleCompanionToggle,
    onSettingsOpen: handleSettingsOpen,
    onSettingsSaved: handleSettingsSave,
    onSleep: handleSleep,
  });

  await restoreChatHistory();
  await initCameraPreview();
}

/**
 * IndexedDB を初期化し、短期記憶があればチャット画面に復元する
 */
async function restoreChatHistory() {
  try {
    await initDB();
    const messages = await loadShortMemory();

    if (messages.length > 0) {
      for (const msg of messages) {
        appendMessage(msg.role, msg.content);
      }
      hasShownWelcome = true;
      return;
    }
  } catch {
    // DB 初期化失敗時もアプリ自体は継続する
  }

  showWelcomeMessage();
}

/**
 * 初回挨拶メッセージを表示する
 */
function showWelcomeMessage() {
  if (hasShownWelcome) return;

  appendMessage("AI", "こんにちは！ メッセージを待っています");
  hasShownWelcome = true;
}

/**
 * 同行モードON/OFFボタン押下時 — companion.js のタイマーを開始/停止する
 * @param {boolean} active - トグル後の状態（true: ON）
 */
function handleCompanionToggle(active) {
  if (active) {
    startCompanion();
    appendMessage("AI", "同行モードをON。");
  } else {
    stopCompanion();
    appendMessage("AI", "同行モードをOFF。");
  }
}

/**
 * 設定ボタン押下 — モーダルを現在の設定値（APIキー・間隔・人格・記憶）で開く
 */
async function handleSettingsOpen() {
  let personality = {};
  let coreMemory = {};

  try {
    [personality, coreMemory] = await Promise.all([
      loadPersonalityForEdit(),
      loadCoreMemoryForEdit(),
    ]);
  } catch (err) {
    console.warn("[settings] 人格/記憶データの読み込みに失敗しました:", err);
  }

  openSettingsModal({ ...getSettings(), personality, coreMemory });
}

/**
 * 設定保存 — APIキー・間隔は settings.js の通常設定に、
 * 人格・記憶データは settings.js の上書きストレージにそれぞれ保存する。
 * （APIキーはログ出力しない）
 * @param {{
 *   apiKey: string,
 *   interval: number,
 *   personality: object,
 *   coreMemory: object
 * }} formValues
 */
function handleSettingsSave(formValues) {
  const saved = saveSettings({
    apiKey: formValues.apiKey,
    interval: formValues.interval,
  });

  savePersonalityOverride(formValues.personality);
  saveCoreMemoryOverride(formValues.coreMemory);

  // 同行モード実行中なら、変更後の間隔設定を即座に反映する
  if (isCompanionActive()) {
    startCompanion();
  }

  appendMessage("AI", `設定を保存しました。同行間隔: ${saved.interval}分`);
}

/**
 * 送信ボタン押下時 — Gemini API へ送信（Vision Context なし）
 */
async function handleSend() {
  const text = getInputValue();
  if (!text) return;

  // 手動発言があったので、同行モードの自発発話タイマーをリセットする
  resetCompanionTimer();

  clearInput();
  await sendToGemini(text);
}

/**
 * 睡眠ボタン押下時 —
 * sleep.js の sleepMemory() を実行し、各段階の結果に応じて画面表示を更新する。
 * ① 確認 ➔ ② 短期記憶取得 ➔ ③ 要約生成 ➔ ④ 長期記憶保存 ➔ ⑤ 短期記憶クリア・画面リセット
 */
async function handleSleep() {
  await sleepMemory({
    onStart: () => {
      setSleepBusy(true);
    },
    onEmpty: (message) => {
      appendMessage("AI", message);
      setSleepBusy(false);
    },
    onComplete: () => {
      // short_memory のクリアに成功した場合のみ画面側もリセットする
      clearChatLog();
      hasShownWelcome = false;
      appendMessage("AI", "おやすみなさい…今日の記憶を整理したよ。");
      setSleepBusy(false);
    },
    onError: (message) => {
      // エラー時は short_memory・チャットログともに保持されたまま
      appendMessage("AI", `睡眠処理エラー: ${message}`);
      setSleepBusy(false);
    },
  });
}

/**
 * 画面読み込み時にカメラを初期化し、プレビュー用の video 要素を
 * #camera-preview 内にセットアップする（プレースホルダーは置き換える）
 */
async function initCameraPreview() {
  const previewContainer = document.getElementById("camera-preview");
  if (!previewContainer) return;

  cameraVideoEl = document.createElement("video");
  cameraVideoEl.className = "camera-video";
  cameraVideoEl.autoplay = true;
  cameraVideoEl.playsInline = true;
  cameraVideoEl.muted = true;

  try {
    await startCamera(cameraVideoEl);
    // 起動成功: プレースホルダーを消してvideoを表示
    previewContainer.replaceChildren(cameraVideoEl);
  } catch (err) {
    const message = err instanceof Error ? err.message : "カメラの起動に失敗しました。";
    console.warn("[camera] startCamera failed:", message);
    // 起動失敗時はプレースホルダーの文言を差し替えて維持
    previewContainer.textContent = "";
    const placeholder = document.createElement("span");
    placeholder.className = "camera-placeholder";
    placeholder.textContent = message;
    previewContainer.appendChild(placeholder);
  }
}

/**
 * キャプチャボタン押下時 —
 * フレーム取得(camera.js) ➔ 物体認識(vision.js) ➔ Vision Contextを添えて
 * Gemini送信(chat.js、内部でprompt.js/memory.jsを利用) までの一連のフローを実行する。
 */
async function handleCapture() {
  if (!isCameraActive()) {
    appendMessage("AI", "カメラが起動していません。ページを再読み込みして権限を許可してください。");
    return;
  }

  // 手動キャプチャがあったので、同行モードの自発発話タイマーをリセットする
  resetCompanionTimer();

  setCaptureBusy(true);

  let bitmap = null;
  try {
    // 1. フレーム取得
    bitmap = await captureFrame();

    // 2. 物体認識 ➔ Vision Context用テキストに要約
    const visionResult = await recognizeObjects(bitmap);
    const visionContext = summarizeVisionResult(visionResult);

    // 3. 現在の入力欄の内容をユーザー発言として使用（空なら既定メッセージ）
    const typedText = getInputValue();
    const userInput = typedText || DEFAULT_CAPTURE_MESSAGE;
    clearInput();

    // 4. prompt.js(buildPrompt) ➔ Gemini API 送信・表示・記憶保存は chat.js に委譲
    await sendToGemini(userInput, visionContext);
  } catch (err) {
    const message = err instanceof Error ? err.message : "キャプチャ処理に失敗しました。";
    console.error("[capture] flow failed:", message);
    appendMessage("AI", `キャプチャエラー: ${message}`);
  } finally {
    bitmap?.close();
    setCaptureBusy(false);
  }
}

// DOM準備完了後に起動
document.addEventListener("DOMContentLoaded", () => {
  bootstrap().catch(() => {
    showWelcomeMessage();
  });
});