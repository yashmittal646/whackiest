// The Windows app's camera: frames go straight to the pose model and are never kept. Same measures as the extension.
import { PoseLandmarker } from "@mediapipe/tasks-vision";
import { inView, pose, type Point, type Pose } from "@mirror/shared";

export interface Look { seen: boolean; pose: Pose | null; points: Point[] | null }
const LOOKS = 12, EVERY_MS = 500; // 6 seconds at 2 fps

export async function openCamera(video: HTMLVideoElement): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
  video.srcObject = stream;
  video.muted = true;
  const close = () => { for (const t of stream.getTracks()) t.stop(); video.srcObject = null; };
  try { await video.play(); } catch (e) { close(); throw e; }
  return close;
}

// The model files ship inside the app and are served by its own mirror://vision/ address (pages can't fetch file://).
const V = "mirror://vision/";
export const poseModel = () => PoseLandmarker.createFromOptions(
  { wasmLoaderPath: `${V}vision_wasm_internal.js`, wasmBinaryPath: `${V}vision_wasm_internal.wasm` },
  { baseOptions: { modelAssetPath: `${V}pose_landmarker_full.task`, delegate: "CPU" }, runningMode: "VIDEO", numPoses: 2, minPoseDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });

export function look(model: PoseLandmarker, video: HTMLVideoElement): Look {
  const all = model.detectForVideo(video, performance.now()).landmarks, lm = all[0] ?? null;
  // With someone else in view, do not judge anyone.
  if (all.length > 1) return { seen: true, pose: null, points: null };
  return { seen: !!lm && inView(lm), pose: lm ? pose(lm, video.videoWidth / video.videoHeight) : null, points: lm };
}

export async function burst(video: HTMLVideoElement): Promise<Look[]> {
  const model = await poseModel();
  try {
    const looks: Look[] = [];
    for (let i = 0; i < LOOKS; i++) { await new Promise((r) => setTimeout(r, EVERY_MS)); looks.push(look(model, video)); }
    return looks;
  } finally { model.close(); }
}

export function explain(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError") return "Camera access is blocked. Allow it in Windows Settings → Privacy & security → Camera.";
  if (name === "NotFoundError") return "No camera was found.";
  if (name === "NotReadableError") return "Another app is using the camera.";
  console.error(e);
  return "The camera check failed.";
}
