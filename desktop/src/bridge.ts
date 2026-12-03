/** What the preload script exposes to Mirror's pages. */
export interface Bridge { send(msg: Record<string, unknown>): Promise<unknown>; on(channel: "state" | "card", fn: (data: never) => void): void }
export const mirror = (window as unknown as { mirror: Bridge }).mirror;
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
