/**
 * prompt.js — コンテキスト統合型プロンプトビルダー
 *
 * Personality / Core Memory / Long Memory / Short Memory / Vision Context /
 * User Input を【厳格な順序】で統合し、Gemini API 用のプロンプト
 * （systemInstruction + contents）を生成する。
 *
 * personality.json / coreMemory.json は、settings.js にユーザー編集による
 * 上書きデータが保存されていればそちらを優先し、無ければデフォルトファイルを使用する
 * （設定モーダルの「人格設定」「記憶設定」タブでの編集を反映するため）。
 *
 * 依存関係ルール上、このファイルは [memory.js] や [chat.js] の内部状態に
 * 直接アクセスしない。Short Memory / Long Memory は呼び出し元から
 * 引数として受け取るのみとする。
 */

import { getPersonalityOverride, getCoreMemoryOverride } from "./settings.js";

/** @type {string} personality.json のパス（js/ からの相対パス） */
const PERSONALITY_PATH = "../data/personality.json";

/** @type {string} coreMemory.json のパス（js/ からの相対パス） */
const CORE_MEMORY_PATH = "../data/coreMemory.json";

/**
 * @typedef {Object} Personality
 * @property {string} name - AIの名前
 * @property {string} firstPerson - 一人称
 * @property {string} callUserAs - ユーザーの呼び方
 * @property {string} tone - 話し方トーン
 * @property {string} personality - 性格設定
 * @property {string[]} [speakingRules] - 話し方の追加ルール
 */

/**
 * @typedef {Object} CoreMemory
 * @property {string} userName - ユーザーの名前
 * @property {string} userNickname - ユーザーの呼び方
 * @property {string[]} [fixedNotes] - 固定の重要メモ
 */

/**
 * @typedef {Object} StaticData
 * @property {Personality} personality
 * @property {CoreMemory} coreMemory
 */

/**
 * @typedef {import("./memory.js").LongMemoryRecord} LongMemoryRecord
 * @typedef {import("./memory.js").ShortMemoryRecord} ShortMemoryRecord
 */

/**
 * @typedef {Object} GeminiContent
 * @property {"user"|"model"} role
 * @property {Array<{ text: string }>} parts
 */

/**
 * @typedef {Object} BuiltPrompt
 * @property {{ parts: Array<{ text: string }> }} systemInstruction - ①②③を統合したシステム指示
 * @property {GeminiContent[]} contents - ④⑤⑥を反映した会話コンテンツ
 */

/** @type {Promise<{ personality: Personality, coreMemory: CoreMemory }>|null} デフォルトJSON取得のキャッシュ（二重読み込み防止） */
let defaultDataPromise = null;

/**
 * JSON ファイルを取得しパースする内部ヘルパー
 * @param {string} path - フェッチ対象のパス
 * @returns {Promise<any>}
 */
async function fetchJSON(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`静的データの取得に失敗しました: ${path} (${response.status})`);
  }
  return response.json();
}

/**
 * personality.json と coreMemory.json のデフォルトファイルを非同期に読み込む。
 * 一度読み込んだ結果はキャッシュし、以降の呼び出しでは再フェッチしない
 * （ユーザー上書きの有無はキャッシュせず、呼び出しごとに最新値を確認する）。
 * @returns {Promise<{ personality: Personality, coreMemory: CoreMemory }>}
 */
function loadDefaultStaticData() {
  if (defaultDataPromise) {
    return defaultDataPromise;
  }

  defaultDataPromise = Promise.all([
    fetchJSON(PERSONALITY_PATH),
    fetchJSON(CORE_MEMORY_PATH),
  ])
    .then(([personality, coreMemory]) => ({ personality, coreMemory }))
    .catch((err) => {
      // 読み込み失敗時は次回呼び出しで再試行できるようキャッシュをクリアする
      defaultDataPromise = null;
      throw err instanceof Error
        ? err
        : new Error("静的データ(personality/coreMemory)の読み込みに失敗しました。");
    });

  return defaultDataPromise;
}

/**
 * personality.json / coreMemory.json の実効値を取得する。
 * settings.js に上書きデータがあればそれを優先し、無ければデフォルトファイルの内容を使用する。
 * @returns {Promise<StaticData>}
 */
export async function loadStaticData() {
  const defaults = await loadDefaultStaticData();
  const personalityOverride = getPersonalityOverride();
  const coreMemoryOverride = getCoreMemoryOverride();

  return {
    personality: personalityOverride ?? defaults.personality,
    coreMemory: coreMemoryOverride ?? defaults.coreMemory,
  };
}

/**
 * ① Personality セクションをテキスト化する
 * @param {Personality} personality
 * @returns {string}
 */
function formatPersonalitySection(personality) {
  const rules = Array.isArray(personality?.speakingRules)
    ? personality.speakingRules.map((r) => `- ${r}`).join("\n")
    : "";

  return [
    "【あなたの人格設定】",
    `名前: ${personality?.name ?? "未設定"}`,
    `一人称: ${personality?.firstPerson ?? "未設定"}`,
    `ユーザーの呼び方: ${personality?.callUserAs ?? "未設定"}`,
    `話し方トーン: ${personality?.tone ?? "未設定"}`,
    `性格: ${personality?.personality ?? "未設定"}`,
    rules ? `話し方ルール:\n${rules}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * ② Core Memory セクションをテキスト化する
 * @param {CoreMemory} coreMemory
 * @returns {string}
 */
function formatCoreMemorySection(coreMemory) {
  const notes = Array.isArray(coreMemory?.fixedNotes)
    ? coreMemory.fixedNotes.map((n) => `- ${n}`).join("\n")
    : "";

  return [
    "【ユーザーに関する固定情報（Core Memory）】",
    `名前: ${coreMemory?.userName ?? "未設定"}`,
    `呼び方: ${coreMemory?.userNickname ?? "未設定"}`,
    notes ? `固定メモ:\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * ③ Long Memory セクションをテキスト化する
 * search.js の searchLongMemory() によって検索された、
 * ユーザー発言に関連度の高い長期記憶（relatedLongMemory）を整形する。
 * @param {LongMemoryRecord[]} longMemory
 * @returns {string}
 */
function formatLongMemorySection(longMemory) {
  if (!Array.isArray(longMemory) || longMemory.length === 0) {
    return "";
  }

  const items = longMemory
    .map((record) => `- ${record.summary}`)
    .join("\n");

  return ["【関連する長期記憶（要約）】", items].join("\n");
}

/**
 * ⑤ Vision Context セクションをテキスト化する
 * @param {string} cameraContext - vision.js の summarizeVisionResult() 等で生成された要約文字列
 * @returns {string}
 */
function formatVisionSection(cameraContext) {
  const trimmed = (cameraContext ?? "").trim();
  if (!trimmed) {
    return "";
  }
  return ["【現在カメラに映っている物体・状況】", trimmed].join("\n");
}

/**
 * ①②③を統合し、Gemini の systemInstruction 用テキストを生成する
 * @param {Personality} personality
 * @param {CoreMemory} coreMemory
 * @param {LongMemoryRecord[]} longMemory
 * @returns {string}
 */
function buildSystemInstructionText(personality, coreMemory, longMemory) {
  const sections = [
    formatPersonalitySection(personality),
    formatCoreMemorySection(coreMemory),
    formatLongMemorySection(longMemory),
    "以上の設定・記憶を踏まえ、上記の話し方ルールに従って一貫した相棒として応答してください。",
  ].filter(Boolean);

  return sections.join("\n\n");
}

/**
 * ④ Short Memory を Gemini contents 形式（role: user/model）に変換する
 * @param {ShortMemoryRecord[]} shortMemory
 * @returns {GeminiContent[]}
 */
function buildShortMemoryContents(shortMemory) {
  if (!Array.isArray(shortMemory)) {
    return [];
  }

  return shortMemory.map((msg) => ({
    role: msg.role === "USER" ? "user" : "model",
    parts: [{ text: msg.content }],
  }));
}

/**
 * ⑤⑥ Vision Context と User Input を結合し、最終ターン（role: user）を生成する
 * @param {string} userInput
 * @param {string} cameraContext
 * @returns {GeminiContent}
 */
function buildFinalUserTurn(userInput, cameraContext) {
  const visionSection = formatVisionSection(cameraContext);
  const text = visionSection
    ? `${visionSection}\n\n【ユーザーの発言】\n${userInput}`
    : userInput;

  return {
    role: "user",
    parts: [{ text }],
  };
}

/**
 * Personality / Core Memory / Long Memory / Short Memory / Vision Context /
 * User Input を固定順序で統合し、Gemini API に渡せる形式のプロンプトを生成する。
 *
 * 【厳格な構築順序】
 * ① Personality → ② Core Memory → ③ Long Memory → ④ Short Memory →
 * ⑤ Vision Context → ⑥ User Input
 *
 * ①②③は systemInstruction に、④⑤⑥は contents に反映される。
 *
 * @param {string} userInput - ユーザーの最新発言
 * @param {string} [cameraContext] - vision.js から得た視覚情報の要約テキスト（未使用時は空文字/省略可）
 * @param {ShortMemoryRecord[]} [shortMemory] - 直近の会話履歴（memory.js の loadShortMemory() 等から取得）
 * @param {LongMemoryRecord[]} [longMemory] - chat.js が search.js（extractKeywords + searchLongMemory）
 *   経由で取得した、ユーザー発言に関連する長期記憶（該当なしの場合は空配列）
 * @returns {Promise<BuiltPrompt>} Gemini API に渡せる systemInstruction / contents
 */
export async function buildPrompt(
  userInput,
  cameraContext = "",
  shortMemory = [],
  longMemory = []
) {
  const { personality, coreMemory } = await loadStaticData();

  const systemInstructionText = buildSystemInstructionText(
    personality,
    coreMemory,
    longMemory
  );

  const contents = [
    ...buildShortMemoryContents(shortMemory),
    buildFinalUserTurn(userInput, cameraContext),
  ];

  return {
    systemInstruction: { parts: [{ text: systemInstructionText }] },
    contents,
  };
}