import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { addUi, config, privacyGate } from "../dev/config.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await privacyGate();
const c = await config();
await rm(here("dist"), { recursive: true, force: true });
await mkdir(here("dist"), { recursive: true });
// The main process runs in Node: it watches windows and syncs. Pages get no Node access.
const node = { bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], legalComments: "none", define: c.define };
await build({ ...node, entryPoints: [here("src/main.ts")], outfile: here("dist/main.cjs") });
await build({ ...node, entryPoints: [here("src/preload.ts")], outfile: here("dist/preload.cjs") });
await build({ entryPoints: [here("src/widget.ts"), here("src/app.ts"), here("src/card.ts")], outdir: here("dist"), bundle: true, format: "iife", target: "chrome130", legalComments: "none" });
await cp(here("static"), here("dist"), { recursive: true });
await cp(here("src/watch.ps1"), here("dist/watch.ps1"));
await cp(here("build-res/tray.png"), here("dist/icon.png"));
await addUi(here("dist"));
console.log(`Built desktop/dist (privacy check passed, sync ${c.url ? "on" : "off"})`);
