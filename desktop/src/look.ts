// A hidden window that exists for one posture check: about 6 seconds of camera, judged here, then closed.
import { judge, type Pose, type Reading } from "@mirror/shared";
import { $, mirror } from "./bridge.ts";
import { burst, explain, openCamera } from "./camera.ts";

void (async () => {
  const job = JSON.parse(decodeURIComponent(location.hash.slice(1))) as { bases: Pose[]; following: boolean };
  let reading: Reading | null = null, error = "";
  try {
    const close = await openCamera($<HTMLVideoElement>("v"));
    try { reading = judge(await burst($<HTMLVideoElement>("v")), job.bases, "normal", job.following); } finally { close(); }
  } catch (e) { error = explain(e); }
  await mirror.send({ cmd: "reading", reading, error });
})();
