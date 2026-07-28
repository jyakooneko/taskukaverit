/**
 * camera.js — Webカメラ制御・フレームキャプチャ
 */

/** @type {MediaStream|null} 現在のカメラストリーム */
let currentStream = null;

/** @type {HTMLVideoElement|null} 現在バインドされているvideo要素 */
let currentVideoEl = null;

/**
 * カメラを起動し、指定された video 要素にストリームを表示する
 * スマホでの利用を考慮し、環境カメラ（リアカメラ）を優先指定する
 * @param {HTMLVideoElement} videoElement - ストリームを表示する video 要素
 * @returns {Promise<void>}
 * @throws {Error} 権限拒否・カメラ未検出・その他起動失敗時
 */
export async function startCamera(videoElement) {
  if (!videoElement) {
    throw new Error("video要素が指定されていません。");
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("このブラウザはカメラ機能に対応していません。");
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
  } catch (err) {
    throw new Error(mapGetUserMediaError(err));
  }

  // 既存ストリームがあれば先に停止してから差し替える
  stopCamera();

  currentStream = stream;
  currentVideoEl = videoElement;

  videoElement.srcObject = stream;
  videoElement.playsInline = true;
  videoElement.muted = true;

  try {
    await videoElement.play();
  } catch {
    // 一部ブラウザではユーザー操作待ちでplay()が拒否されることがあるが、
    // ストリーム自体は生きているため致命的エラーとしない
  }
}

/**
 * カメラを停止し、ストリーム（トラック）を解放する
 */
export function stopCamera() {
  if (currentStream) {
    currentStream.getTracks().forEach((track) => track.stop());
  }
  currentStream = null;

  if (currentVideoEl) {
    currentVideoEl.srcObject = null;
  }
  currentVideoEl = null;
}

/**
 * 現在のビデオフレームをキャプチャし、ImageBitmap として返す
 * @returns {Promise<ImageBitmap>}
 * @throws {Error} カメラ未起動・フレーム未準備・Canvas取得失敗時
 */
export async function captureFrame() {
  if (!currentVideoEl || !currentStream) {
    throw new Error("カメラが起動していません。");
  }

  const { videoWidth, videoHeight } = currentVideoEl;
  if (!videoWidth || !videoHeight) {
    throw new Error("ビデオフレームがまだ準備できていません。少し待って再度お試しください。");
  }

  const canvas = document.createElement("canvas");
  canvas.width = videoWidth;
  canvas.height = videoHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("キャプチャ用のCanvasコンテキストを取得できませんでした。");
  }

  ctx.drawImage(currentVideoEl, 0, 0, videoWidth, videoHeight);

  return createImageBitmap(canvas);
}

/**
 * カメラが現在起動中かどうか
 * @returns {boolean}
 */
export function isCameraActive() {
  return currentStream !== null;
}

/**
 * getUserMedia の例外を、ユーザー向けの日本語エラーメッセージに変換する
 * @param {unknown} err
 * @returns {string}
 */
function mapGetUserMediaError(err) {
  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
        return "カメラの使用が許可されませんでした。ブラウザの設定からカメラ権限を確認してください。";
      case "NotFoundError":
      case "DevicesNotFoundError":
        return "利用可能なカメラが見つかりませんでした。";
      case "NotReadableError":
        return "カメラに他のアプリからアクセスできず、起動に失敗しました。";
      case "OverconstrainedError":
        return "指定した条件に合うカメラが見つかりませんでした。";
      default:
        return `カメラの起動に失敗しました（${err.name}）。`;
    }
  }
  return "カメラの起動に失敗しました。";
}