// Opened once on install (and from the popup): the six-card tour, then the tab closes.
import { showTour } from "../../ui/tour.ts";
import { $ } from "./dom.ts";

showTour($("tour"), "browser", () => { void chrome.storage.local.set({ tourSeen: true }).finally(() => window.close()); });
