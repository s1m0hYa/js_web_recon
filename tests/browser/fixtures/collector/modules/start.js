import {label} from "./leaf.js";

export function moduleRequest() {
  return fetch("module-window.json");
}

export const moduleLabel = label;
