/**
 * ui.js — DOM操作・画面描画・イベントハンドラ
 */

/** @type {HTMLElement|null} */
let chatLogEl = null;

/** @type {HTMLInputElement|null} */
let chatInputEl = null;

/** @type {HTMLFormElement|null} */
let chatFormEl = null;

/** @type {HTMLButtonElement|null} */
let btnCaptureEl = null;

/** @type {string} キャプチャボタンの通常時ラベル */
const CAPTURE_LABEL_IDLE = "📷 キャプチャ";

/** @type {string} キャプチャボタンの処理中ラベル */
const CAPTURE_LABEL_BUSY = "🔍 認識中...";

/** @type {HTMLButtonElement|null} */
let btnSleepEl = null;

/** @type {string} 睡眠ボタンの通常時ラベル */
const SLEEP_LABEL_IDLE = "🌙 睡眠";

/** @type {string} 睡眠ボタンの処理中ラベル */
const SLEEP_LABEL_BUSY = "😴 整理中...";

/** @type {HTMLElement|null} */
let settingsModalEl = null;

/** @type {HTMLFormElement|null} */
let settingsFormEl = null;

/** @type {HTMLInputElement|null} */
let settingsApiKeyEl = null;

/** @type {HTMLInputElement|null} */
let settingsIntervalEl = null;

/** @type {HTMLElement|null} */
let settingsIntervalValueEl = null;

/** @type {NodeListOf<HTMLButtonElement>|null} 設定モーダルのタブボタン群 */
let settingsTabEls = null;

/** @type {NodeListOf<HTMLElement>|null} 設定モーダルのタブパネル群 */
let settingsPanelEls = null;

/** @type {HTMLInputElement|null} */
let settingsPNameEl = null;
/** @type {HTMLInputElement|null} */
let settingsPFirstPersonEl = null;
/** @type {HTMLInputElement|null} */
let settingsPCallUserAsEl = null;
/** @type {HTMLTextAreaElement|null} */
let settingsPToneEl = null;
/** @type {HTMLTextAreaElement|null} */
let settingsPPersonalityEl = null;
/** @type {HTMLTextAreaElement|null} */
let settingsPRulesEl = null;

/** @type {HTMLInputElement|null} */
let settingsCUserNameEl = null;
/** @type {HTMLInputElement|null} */
let settingsCNicknameEl = null;
/** @type {HTMLTextAreaElement|null} */
let settingsCNotesEl = null;

/**
 * UIを初期化し、イベントリスナーを設定する
 * @param {Object} callbacks - 各UI操作時に呼ばれるコールバック群
 * @param {() => void} [callbacks.onSend] - 送信ボタン/Enter押下時
 * @param {() => void} [callbacks.onCapture] - キャプチャボタン押下時
 * @param {(active: boolean) => void} [callbacks.onCompanionToggle] - 同行モード切替時
 * @param {() => void} [callbacks.onSettingsOpen] - 設定ボタン押下時（モーダル表示前）
 * @param {(settings: { apiKey: string, interval: number, personality: object, coreMemory: object }) => void} [callbacks.onSettingsSaved] - 設定保存時
 * @param {() => void} [callbacks.onSleep] - 睡眠ボタン押下時
 */
export function initUI(callbacks = {}) {
  chatLogEl = document.getElementById("chat-log");
  chatInputEl = document.getElementById("chat-input");
  chatFormEl = document.getElementById("chat-form");

  settingsModalEl = document.getElementById("settings-modal");
  settingsFormEl = document.getElementById("settings-form");
  settingsApiKeyEl = document.getElementById("settings-api-key");
  settingsIntervalEl = document.getElementById("settings-interval");
  settingsIntervalValueEl = document.getElementById("settings-interval-value");

  settingsTabEls = document.querySelectorAll(".settings-tab");
  settingsPanelEls = document.querySelectorAll(".settings-panel");

  settingsPNameEl = /** @type {HTMLInputElement|null} */ (document.getElementById("settings-p-name"));
  settingsPFirstPersonEl = /** @type {HTMLInputElement|null} */ (document.getElementById("settings-p-firstperson"));
  settingsPCallUserAsEl = /** @type {HTMLInputElement|null} */ (document.getElementById("settings-p-calluseras"));
  settingsPToneEl = /** @type {HTMLTextAreaElement|null} */ (document.getElementById("settings-p-tone"));
  settingsPPersonalityEl = /** @type {HTMLTextAreaElement|null} */ (document.getElementById("settings-p-personality"));
  settingsPRulesEl = /** @type {HTMLTextAreaElement|null} */ (document.getElementById("settings-p-rules"));

  settingsCUserNameEl = /** @type {HTMLInputElement|null} */ (document.getElementById("settings-c-username"));
  settingsCNicknameEl = /** @type {HTMLInputElement|null} */ (document.getElementById("settings-c-nickname"));
  settingsCNotesEl = /** @type {HTMLTextAreaElement|null} */ (document.getElementById("settings-c-notes"));

  btnCaptureEl = /** @type {HTMLButtonElement|null} */ (
    document.getElementById("btn-capture")
  );
  btnSleepEl = /** @type {HTMLButtonElement|null} */ (
    document.getElementById("btn-sleep")
  );

  const btnCompanion = document.getElementById("btn-companion");
  const btnSettings = document.getElementById("btn-settings");
  const btnSettingsClose = document.getElementById("btn-settings-close");
  const btnSettingsCancel = document.getElementById("btn-settings-cancel");

  // フォーム送信（送信ボタン / Enter）
  chatFormEl?.addEventListener("submit", (e) => {
    e.preventDefault();
    callbacks.onSend?.();
  });

  btnCaptureEl?.addEventListener("click", () => {
    callbacks.onCapture?.();
  });

  btnCompanion?.addEventListener("click", () => {
    const isActive = btnCompanion.dataset.active === "true";
    const nextActive = !isActive;
    btnCompanion.dataset.active = String(nextActive);
    btnCompanion.textContent = nextActive ? "同行モード ON" : "同行モード OFF";
    callbacks.onCompanionToggle?.(nextActive);
  });

  btnSettings?.addEventListener("click", () => {
    callbacks.onSettingsOpen?.();
  });

  btnSleepEl?.addEventListener("click", () => {
    callbacks.onSleep?.();
  });

  // 設定モーダル: タブ切り替え
  settingsTabEls?.forEach((tab) => {
    tab.addEventListener("click", () => {
      switchSettingsTab(tab.dataset.tab ?? "general");
    });
  });

  settingsIntervalEl?.addEventListener("input", updateIntervalLabel);

  settingsFormEl?.addEventListener("submit", (e) => {
    e.preventDefault();
    const formValues = getSettingsFormValues();
    callbacks.onSettingsSaved?.(formValues);
    closeSettingsModal();
  });

  btnSettingsClose?.addEventListener("click", closeSettingsModal);
  btnSettingsCancel?.addEventListener("click", closeSettingsModal);

  settingsModalEl?.querySelectorAll("[data-action='close-settings']").forEach((el) => {
    el.addEventListener("click", closeSettingsModal);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isSettingsModalOpen()) {
      closeSettingsModal();
    }
  });
}

/**
 * 設定モーダルのタブを切り替える（Discordのユーザー設定風の左タブ+右パネル）
 * @param {string} tabName - data-tab / data-panel と一致する識別子（"general" | "personality" | "corememory"）
 */
function switchSettingsTab(tabName) {
  settingsTabEls?.forEach((tab) => {
    tab.setAttribute("aria-selected", String(tab.dataset.tab === tabName));
  });
  settingsPanelEls?.forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tabName;
  });
}

/**
 * 改行区切りのテキストを、空行を除いたトリム済み配列に変換する
 * （話し方ルール・固定メモなどの複数行入力を配列項目に変換するために使用）
 * @param {string|undefined} value
 * @returns {string[]}
 */
function linesToArray(value) {
  return (value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * 設定モーダルを開き、フォームに現在値を反映する
 * @param {{
 *   apiKey: string,
 *   interval: number,
 *   personality?: object,
 *   coreMemory?: object
 * }} settings
 */
export function openSettingsModal(settings) {
  if (!settingsModalEl) return;

  if (settingsApiKeyEl) {
    settingsApiKeyEl.value = settings.apiKey ?? "";
  }

  if (settingsIntervalEl) {
    settingsIntervalEl.value = String(settings.interval ?? 5);
    updateIntervalLabel();
  }

  const p = settings.personality ?? {};
  if (settingsPNameEl) settingsPNameEl.value = p.name ?? "";
  if (settingsPFirstPersonEl) settingsPFirstPersonEl.value = p.firstPerson ?? "";
  if (settingsPCallUserAsEl) settingsPCallUserAsEl.value = p.callUserAs ?? "";
  if (settingsPToneEl) settingsPToneEl.value = p.tone ?? "";
  if (settingsPPersonalityEl) settingsPPersonalityEl.value = p.personality ?? "";
  if (settingsPRulesEl) {
    settingsPRulesEl.value = Array.isArray(p.speakingRules) ? p.speakingRules.join("\n") : "";
  }

  const c = settings.coreMemory ?? {};
  if (settingsCUserNameEl) settingsCUserNameEl.value = c.userName ?? "";
  if (settingsCNicknameEl) settingsCNicknameEl.value = c.userNickname ?? "";
  if (settingsCNotesEl) {
    settingsCNotesEl.value = Array.isArray(c.fixedNotes) ? c.fixedNotes.join("\n") : "";
  }

  switchSettingsTab("general");

  settingsModalEl.hidden = false;
  settingsModalEl.setAttribute("aria-hidden", "false");
  settingsApiKeyEl?.focus();
}

/**
 * 設定モーダルを閉じる
 */
export function closeSettingsModal() {
  if (!settingsModalEl) return;

  settingsModalEl.hidden = true;
  settingsModalEl.setAttribute("aria-hidden", "true");
}

/**
 * 設定モーダルが開いているか
 * @returns {boolean}
 */
export function isSettingsModalOpen() {
  return settingsModalEl !== null && !settingsModalEl.hidden;
}

/**
 * 設定フォームの入力値を取得する（APIキー・間隔・人格・記憶をまとめて返す）
 * @returns {{
 *   apiKey: string,
 *   interval: number,
 *   personality: { name: string, firstPerson: string, callUserAs: string, tone: string, personality: string, speakingRules: string[] },
 *   coreMemory: { userName: string, userNickname: string, fixedNotes: string[] }
 * }}
 */
export function getSettingsFormValues() {
  return {
    apiKey: settingsApiKeyEl?.value ?? "",
    interval: Number(settingsIntervalEl?.value ?? 5),
    personality: {
      name: settingsPNameEl?.value.trim() ?? "",
      firstPerson: settingsPFirstPersonEl?.value.trim() ?? "",
      callUserAs: settingsPCallUserAsEl?.value.trim() ?? "",
      tone: settingsPToneEl?.value.trim() ?? "",
      personality: settingsPPersonalityEl?.value.trim() ?? "",
      speakingRules: linesToArray(settingsPRulesEl?.value),
    },
    coreMemory: {
      userName: settingsCUserNameEl?.value.trim() ?? "",
      userNickname: settingsCNicknameEl?.value.trim() ?? "",
      fixedNotes: linesToArray(settingsCNotesEl?.value),
    },
  };
}

/**
 * スライダーラベルの表示を更新する
 */
function updateIntervalLabel() {
  if (settingsIntervalValueEl && settingsIntervalEl) {
    settingsIntervalValueEl.textContent = settingsIntervalEl.value;
  }
}

/**
 * キャプチャボタンの処理中／通常状態を切り替える（連打防止・進行状況表示）
 * @param {boolean} isBusy - 認識・送信処理中なら true
 */
export function setCaptureBusy(isBusy) {
  if (!btnCaptureEl) return;

  btnCaptureEl.disabled = isBusy;
  btnCaptureEl.textContent = isBusy ? CAPTURE_LABEL_BUSY : CAPTURE_LABEL_IDLE;
}

/**
 * 睡眠ボタンの処理中／通常状態を切り替える（連打防止・進行状況表示）
 * @param {boolean} isBusy - 要約・保存処理中なら true
 */
export function setSleepBusy(isBusy) {
  if (!btnSleepEl) return;

  btnSleepEl.disabled = isBusy;
  btnSleepEl.textContent = isBusy ? SLEEP_LABEL_BUSY : SLEEP_LABEL_IDLE;
}

/**
 * チャット画面にメッセージを追加する
 * （textContent のみを使用しHTML/スクリプトを一切解釈しないため、
 *  ユーザー入力やAI応答にHTMLタグ等が含まれてもそのまま無害な文字列として表示される）
 * @param {"USER"|"AI"} role - 発言者
 * @param {string} text - メッセージ本文
 */
export function appendMessage(role, text) {
  if (!chatLogEl) return;

  const messageEl = document.createElement("div");
  messageEl.classList.add("message");
  messageEl.classList.add(role === "USER" ? "message--user" : "message--ai");

  const headerEl = document.createElement("div");
  headerEl.classList.add("message-header");

  const roleEl = document.createElement("span");
  roleEl.classList.add("message-role");
  roleEl.textContent = role === "USER" ? "You" : "Companion";

  const timeEl = document.createElement("span");
  timeEl.classList.add("message-time");
  timeEl.textContent = formatTime(new Date());

  const textEl = document.createElement("div");
  textEl.classList.add("message-text");
  textEl.textContent = text;

  headerEl.appendChild(roleEl);
  headerEl.appendChild(timeEl);
  messageEl.appendChild(headerEl);
  messageEl.appendChild(textEl);
  chatLogEl.appendChild(messageEl);

  // 最新メッセージへスクロール
  chatLogEl.scrollTop = chatLogEl.scrollHeight;
}

/**
 * チャットログ画面を空にリセットする（睡眠処理完了時など、
 * short_memory がクリアされたタイミングで画面側も同期させるために使用）
 */
export function clearChatLog() {
  if (!chatLogEl) return;
  chatLogEl.replaceChildren();
}

/**
 * 入力欄の現在値を取得する（前後の空白は除去する）
 * @returns {string}
 */
export function getInputValue() {
  return chatInputEl?.value.trim() ?? "";
}

/**
 * 入力欄をクリアする
 */
export function clearInput() {
  if (chatInputEl) {
    chatInputEl.value = "";
  }
}

/**
 * 時刻を HH:MM 形式にフォーマットする
 * @param {Date} date
 * @returns {string}
 */
function formatTime(date) {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}