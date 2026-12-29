"use client";
import { useSyncExternalStore } from "react";
const KEY = "supmind-dev-admin-theme";
let memory = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
function snapshot() {
  try { const saved = localStorage.getItem(KEY); return saved === null ? memory : saved === "dark"; }
  catch { return memory; }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const storage = (event: StorageEvent) => { if (event.key === KEY) listener(); };
  window.addEventListener("storage", storage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", storage); };
}
export function useDevTheme() {
  const dark = useSyncExternalStore(subscribe, snapshot, () => false);
  return { dark, toggle() {
    memory = !snapshot();
    try { localStorage.setItem(KEY, memory ? "dark" : "light"); } catch { /* préférence en mémoire */ }
    notify();
  } };
}
