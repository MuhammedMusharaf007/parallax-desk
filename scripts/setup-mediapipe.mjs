import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const wasmSrcDir = path.join(projectRoot, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDestDir = path.join(projectRoot, 'public', 'mediapipe', 'wasm');
const modelDestDir = path.join(projectRoot, 'public', 'models');
const modelDestPath = path.join(modelDestDir, 'face_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

function copyWasmAssets() {
  if (!fs.existsSync(wasmSrcDir)) {
    console.warn(`[setup:mediapipe] WASM source directory not found: ${wasmSrcDir}`);
    return false;
  }
  fs.mkdirSync(wasmDestDir, { recursive: true });
  const files = fs.readdirSync(wasmSrcDir);
  let copied = 0;
  for (const file of files) {
    const src = path.join(wasmSrcDir, file);
    const dest = path.join(wasmDestDir, file);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dest);
      copied += 1;
    }
  }
  console.log(`[setup:mediapipe] Copied ${copied} WASM files to public/mediapipe/wasm/`);
  return copied > 0;
}

async function downloadModel() {
  fs.mkdirSync(modelDestDir, { recursive: true });
  if (fs.existsSync(modelDestPath)) {
    const stat = fs.statSync(modelDestPath);
    if (stat.size > 1_000_000) {
      console.log(
        `[setup:mediapipe] Model already present (${(stat.size / (1024 * 1024)).toFixed(2)} MB), skipping download.`
      );
      return true;
    }
  }

  console.log(`[setup:mediapipe] Downloading face_landmarker.task ...`);
  const response = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} while downloading ${MODEL_URL}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength < 100_000) {
    throw new Error(`Downloaded model appears too small (${buffer.byteLength} bytes).`);
  }
  fs.writeFileSync(modelDestPath, buffer);
  console.log(
    `[setup:mediapipe] Saved face_landmarker.task (${(buffer.byteLength / (1024 * 1024)).toFixed(2)} MB)`
  );
  return true;
}

async function main() {
  copyWasmAssets();
  try {
    await downloadModel();
  } catch (err) {
    console.warn(`[setup:mediapipe] Model download failed (will fall back to CDN at runtime):`, err.message);
    process.exitCode = 0;
  }
}

main();
