/**
 * sleep.js — 睡眠処理（短期記憶の要約 ➔ 長期記憶化 ➔ 初期化）
 *
 * 1日の終わりに short_memory の会話ログを Gemini API で要約し、
 * long_memory に保存したのち、short_memory をクリアする一連の処理を担当する。
 *
 * 依存関係ルール上、このファイルは [memory.js] の公開関数のみを利用する。
 * [chat.js] の内部状態には一切アクセスせず、Gemini API 呼び出しはこのファイル内で完結させる
 * （要約リクエストは通常会話プロンプトと性質が異なるため、chat.js とは独立させている）。
 */

import { getSettings } from "./settings.js";
import { loadShortMemory, saveLongMemory, clearShortMemory } from "./memory.js";

/** @type {string} 使用モデル */
const MODEL = "gemini-2.5-flash";

/** @type {string} Gemini REST API ベース URL */
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** @type {string} 睡眠実行前の確認ダイアログ文言 */
const CONFIRM_MESSAGE = "相棒を寝かせますか？短期記憶が整理されます。";

/** @type {string} 要約生成時に Gemini へ渡すシステム指示 */
const SUMMARY_INSTRUCTION =
  "あなたはユーザーとAI相棒との会話ログを整理する要約係です。" +
  "以下の会話履歴から重要な出来事や知識を箇条書きで要約してください。" +
  "ユーザーの発言内容（好み・状況・予定など）を中心に、簡潔な日本語の箇条書きでまとめてください。" +
  "前置きや結びの言葉は不要で、箇条書きのみを出力してください。";

/** @type {boolean} 睡眠処理中フラグ（多重実行防止） */
let isSleeping = false;

/**
 * @typedef {Object} SleepCallbacks
 * @property {() => void} [onStart] - 睡眠処理開始時（確認ダイアログ承認後）
 * @property {(message: string) => void} [onEmpty] - 整理対象の会話が無かった場合
 * @property {(summary: string) => void} [onComplete] - 要約保存・短期記憶クリアまで成功した場合
 * @property {(message: string) => void} [onError] - 途中でエラーが発生した場合（データは保護される）
 */

/**
 * short_memory の会話配列を、要約依頼用のプレーンテキストに変換する
 * @param {Array<{ role: "USER"|"AI", content: string }>} shortMemory
 * @returns {string}
 */
function formatConversationText(shortMemory) {
  return shortMemory
    .map((msg) => `${msg.role === "USER" ? "ユーザー" : "AI"}: ${msg.content}`)
    .join("\n");
}

/**
 * Gemini API レスポンスからテキストを抽出する
 * @param {unknown} data
 * @returns {string}
 */
function extractReplyText(data) {
  const response = /** @type {Record<string, unknown>} */ (data);
  const candidates = /** @type {Array<Record<string, unknown>>|undefined} */ (
    response.candidates
  );
  const content = /** @type {Record<string, unknown>|undefined} */ (candidates?.[0]?.content);
  const parts = /** @type {Array<{ text?: string }>|undefined} */ (content?.parts);

  return parts?.map((part) => part.text ?? "").join("").trim() ?? "";
}

/**
 * API エラーレスポンスからユーザー向けメッセージを生成する
 * @param {Response} response
 * @returns {Promise<string>}
 */
async function buildApiErrorMessage(response) {
  try {
    const body = await response.json();
    const message = body?.error?.message;
    if (typeof message === "string" && message.length > 0) {
      return message;
    }
  } catch {
    // JSON パース失敗時はステータスコードのみ使用
  }
  return `APIエラー (${response.status})`;
}

/**
 * 会話ログテキストを Gemini API に送り、箇条書き要約を取得する
 * @param {string} apiKey - Gemini API キー
 * @param {string} conversationText - formatConversationText() で整形した会話ログ
 * @returns {Promise<string>} 要約テキスト
 * @throws {Error} APIエラー・要約取得失敗時
 */
async function callGeminiForSummary(apiKey, conversationText) {
  const response = await fetch(`${API_BASE}/${MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SUMMARY_INSTRUCTION }] },
      contents: [
        {
          role: "user",
          parts: [{ text: conversationText }],
        },
      ],
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 512,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(await buildApiErrorMessage(response));
  }

  const data = await response.json();
  const summary = extractReplyText(data);

  if (!summary) {
    throw new Error("要約を取得できませんでした。");
  }

  return summary;
}

/**
 * 睡眠処理を実行する。
 *
 * 【処理フロー】
 * ① 実行確認ダイアログを表示（キャンセル時は何もしない）
 * ② short_memory の全ログを取得（0件なら onEmpty を呼んで終了）
 * ③ Gemini API に要約を依頼
 * ④ 生成された要約を long_memory に保存
 * ⑤ short_memory をクリア（画面リセットは呼び出し元の onComplete で行う）
 *
 * 【安全対策】
 * ③（API呼び出し）に失敗した場合、④⑤は一切実行されないため short_memory は
 * 消失しない。④（long_memory 保存）に失敗した場合も同様に⑤は実行されない。
 * つまり「要約の保存が確実に完了した後でなければ、短期記憶はクリアされない」
 * という順序保証によってデータ消失を防いでいる。
 *
 * @param {SleepCallbacks} [callbacks] - 各段階で呼ばれるUI通知用コールバック
 * @returns {Promise<void>}
 */
export async function sleepMemory(callbacks = {}) {
  if (isSleeping) {
    return;
  }

  // ① 実行確認ダイアログ
  const confirmed = window.confirm(CONFIRM_MESSAGE);
  if (!confirmed) {
    return;
  }

  const { apiKey } = getSettings();
  if (!apiKey) {
    callbacks.onError?.(
      "Gemini APIキーが設定されていません。⚙ 設定からAPIキーを入力してください。"
    );
    return;
  }

  isSleeping = true;
  callbacks.onStart?.();

  try {
    // ② short_memory 取得
    const shortMemory = await loadShortMemory();

    if (shortMemory.length === 0) {
      callbacks.onEmpty?.("整理する会話がまだありません。");
      return;
    }

    const conversationText = formatConversationText(shortMemory);

    // ③ Gemini API へ要約を依頼（失敗時はここで例外 ➔ 記憶は無傷のまま catch へ）
    const summary = await callGeminiForSummary(apiKey, conversationText);

    // ④ 要約を長期記憶に保存（失敗時はここで例外 ➔ short_memory はまだクリアされない）
    await saveLongMemory(summary);

    // ⑤ ④まで確実に成功した場合のみ short_memory をクリア
    await clearShortMemory();

    callbacks.onComplete?.(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : "睡眠処理中にエラーが発生しました。";
    callbacks.onError?.(message);
  } finally {
    isSleeping = false;
  }
}

/**
 * 現在睡眠処理中かどうかを返す（多重実行防止確認用）
 * @returns {boolean}
 */
export function isSleepingNow() {
  return isSleeping;
}