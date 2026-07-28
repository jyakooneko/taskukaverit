/**
 * chat.js — Gemini API 通信・会話フロー制御
 *
 * search.js の extractKeywords() / searchLongMemory() を用いてユーザー発言に
 * 関連する長期記憶を検索し、prompt.js の buildPrompt() を通じて Personality /
 * Core Memory / Long Memory / Short Memory / Vision Context / User Input を
 * 統合したプロンプトを構築して Gemini API へ送信する。
 *
 * sendCompanionUtterance() は companion.js（同行モード）専用の送信経路で、
 * 通常会話と異なりユーザー発言としては表示・記憶保存されない
 * （AIの独り言のみを表示・保存する）。
 */

import { getSettings } from "./settings.js";
import { loadShortMemory, saveMessage } from "./memory.js";
import { appendMessage } from "./ui.js";
import { buildPrompt } from "./prompt.js";
import { extractKeywords, searchLongMemory } from "./search.js";

/** @type {string} 使用モデル */
const MODEL = "gemini-2.5-flash";

/** @type {string} Gemini REST API ベース URL */
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** @type {boolean} 送信中フラグ（通常送信・同行発話共通の二重送信防止） */
let isSending = false;

/** @type {string} 同行モード（自然発話）用のGeminiへの指示文 */
const COMPANION_INSTRUCTION =
  "これは自然発話です。ユーザーへの質問や返答ではなく、" +
  "見えたものについて静かに一言だけ独り言を呟いてください。30文字以内。";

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
 * Gemini API に systemInstruction / contents を送信し、返答テキストを取得する
 * @param {string} apiKey - Gemini API キー
 * @param {{ parts: Array<{ text: string }> }} systemInstruction - buildPrompt() の systemInstruction
 * @param {Array<{ role: string, parts: Array<{ text: string }> }>} contents - buildPrompt() の contents
 * @returns {Promise<string>} 返答テキスト
 * @throws {Error} APIエラー・返答なし時
 */
async function callGemini(apiKey, systemInstruction, contents) {
  const response = await fetch(`${API_BASE}/${MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction,
      contents,
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 1024,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(await buildApiErrorMessage(response));
  }

  const data = await response.json();
  const reply = extractReplyText(data);

  if (!reply) {
    throw new Error("返答を取得できませんでした。");
  }

  return reply;
}

/**
 * ユーザー入力（および任意の Vision Context）を Gemini API に送信し、
 * 返答を表示・短期記憶に保存する。
 *
 * @param {string} userInput - ユーザー入力テキスト（通常送信・キャプチャ送信共通）
 * @param {string|null} [visionContext] - vision.js の summarizeVisionResult() 等で得た視覚情報要約。
 *   通常のテキスト送信時は null（未指定）とし、キャプチャ送信時のみ値を渡す。
 * @returns {Promise<void>}
 */
export async function sendToGemini(userInput, visionContext = null) {
  const text = userInput.trim();
  if (!text || isSending) {
    return;
  }

  const { apiKey } = getSettings();
  if (!apiKey) {
    appendMessage(
      "AI",
      "Gemini APIキーが設定されていません。⚙ 設定からAPIキーを入力してください。"
    );
    return;
  }

  isSending = true;
  appendMessage("USER", text);

  try {
    const shortMemory = await loadShortMemory();

    // search.js: ユーザー発言からキーワードを抽出 ➔ long_memory を検索して関連記憶を取得
    const keywords = extractKeywords(text);
    const relatedLongMemory = await searchLongMemory(keywords);

    // ①Personality ②CoreMemory ③LongMemory ④ShortMemory ⑤VisionContext ⑥UserInput の順で統合
    const { systemInstruction, contents } = await buildPrompt(
      text,
      visionContext ?? "",
      shortMemory,
      relatedLongMemory
    );

    const reply = await callGemini(apiKey, systemInstruction, contents);

    appendMessage("AI", reply);
    await saveMessage("USER", text);
    await saveMessage("AI", reply);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "通信エラーが発生しました。";
    appendMessage("AI", `エラー: ${message}`);
  } finally {
    isSending = false;
  }
}

/**
 * 同行モード（companion.js）専用の送信経路。
 * ユーザー発言としては表示・記憶保存せず、AIが生成した独り言のみを
 * チャット画面に表示し short_memory に保存する（トークループを防ぐため）。
 *
 * 通常送信（sendToGemini）と isSending フラグを共有し、同時実行を防ぐ。
 * APIキー未設定・送信中・エラー発生時は、チャット欄を汚さないよう
 * コンソール警告のみに留めて静かに終了する（同行モードはバックグラウンド処理のため）。
 *
 * @param {string} visionContext - vision.js の summarizeVisionResult() で得た視覚情報要約
 * @returns {Promise<void>}
 */
export async function sendCompanionUtterance(visionContext = "") {
  if (isSending) {
    return;
  }

  const { apiKey } = getSettings();
  if (!apiKey) {
    return;
  }

  isSending = true;

  try {
    const shortMemory = await loadShortMemory();

    const keywords = extractKeywords(visionContext);
    const relatedLongMemory =
      keywords.length > 0 ? await searchLongMemory(keywords) : [];

    const { systemInstruction, contents } = await buildPrompt(
      COMPANION_INSTRUCTION,
      visionContext,
      shortMemory,
      relatedLongMemory
    );

    const reply = await callGemini(apiKey, systemInstruction, contents);

    appendMessage("AI", reply);
    await saveMessage("AI", reply);
  } catch (err) {
    console.warn(
      "[companion] sendCompanionUtterance failed:",
      err instanceof Error ? err.message : err
    );
  } finally {
    isSending = false;
  }
}