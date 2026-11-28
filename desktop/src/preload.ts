// The only bridge between Mirror's pages and the main process: two narrow calls, no Node access.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("mirror", {
  send: (msg: Record<string, unknown>) => ipcRenderer.invoke("cmd", msg),
  on: (channel: "state" | "card", fn: (data: unknown) => void) => { ipcRenderer.on(channel, (_e, data) => fn(data)); },
});
