// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import PwaUpdates from "./PwaUpdates";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let cleanup = () => {};
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("offers an update without auto-activation; cancellation preserves unsaved work", async () => {
  vi.stubEnv("PROD", true);
  vi.stubGlobal("isSecureContext", true);
  const waiting = { state: "installed", postMessage: vi.fn() };
  const registration = Object.assign(new EventTarget(), { waiting, installing: null, update: vi.fn() });
  const serviceWorker = Object.assign(new EventTarget(), { controller: {}, register: vi.fn(async () => registration) });
  vi.stubGlobal("navigator", { serviceWorker });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const container = document.createElement("div");
  const root = createRoot(container);
  cleanup = () => { act(() => root.unmount()); };
  await act(async () => root.render(<PwaUpdates />));
  expect(serviceWorker.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
  expect(container.textContent).toContain("update available");
  expect(waiting.postMessage).not.toHaveBeenCalled();
  await act(async () => container.querySelector("button")!.click());
  expect(waiting.postMessage).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await act(async () => container.querySelector("button")!.click());
  expect(waiting.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_UPDATE" });
});
it("does not register in development", async () => {
  vi.stubEnv("PROD", false);
  const register = vi.fn();
  vi.stubGlobal("navigator", { serviceWorker: { register } });
  const root = createRoot(document.createElement("div"));
  cleanup = () => { act(() => root.unmount()); };
  await act(async () => root.render(<PwaUpdates />));
  expect(register).not.toHaveBeenCalled();
});
it("activates a waiting worker silently when the page already runs its build", async () => {
  vi.stubEnv("PROD", true);
  vi.stubGlobal("isSecureContext", true);
  const script = Object.assign(document.createElement("script"), { type: "module", src: "/assets/index-abcdefgh.js" });
  document.head.append(script);
  const asked: string[] = [];
  const waiting = { state: "installed", postMessage: vi.fn((message: any, ports?: MessagePort[]) => {
    if (message.type === "HAS_ENTRY") { asked.push(message.path); ports![0].postMessage(true); }
  }) };
  const registration = Object.assign(new EventTarget(), { waiting, installing: null, update: vi.fn() });
  const serviceWorker = Object.assign(new EventTarget(), { controller: {}, register: vi.fn(async () => registration) });
  vi.stubGlobal("navigator", { serviceWorker });
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const container = document.createElement("div");
  const root = createRoot(container);
  cleanup = () => { act(() => root.unmount()); script.remove(); };
  await act(async () => root.render(<PwaUpdates />));
  for (let i = 0; i < 50 && !waiting.postMessage.mock.calls.some(([m]) => m.type === "ACTIVATE_UPDATE"); i++)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(asked).toEqual(["/assets/index-abcdefgh.js"]);
  expect(waiting.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_UPDATE" });
  await act(async () => { serviceWorker.dispatchEvent(new Event("controllerchange")); });
  expect(container.textContent).toBe("");
  expect(reload).not.toHaveBeenCalled();
  // A later switch (another tab activated a newer build) is still offered.
  await act(async () => { serviceWorker.dispatchEvent(new Event("controllerchange")); });
  expect(container.textContent).toContain("update available");
});
it("checks for updates while the tab stays in front", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.stubEnv("PROD", true);
  vi.stubGlobal("isSecureContext", true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const registration = Object.assign(new EventTarget(), { waiting: null, installing: null, update: vi.fn(async () => {}) });
  const serviceWorker = Object.assign(new EventTarget(), { controller: {}, register: vi.fn(async () => registration) });
  vi.stubGlobal("navigator", { serviceWorker });
  const root = createRoot(document.createElement("div"));
  cleanup = () => { act(() => root.unmount()); vi.useRealTimers(); };
  await act(async () => root.render(<PwaUpdates />));
  expect(registration.update).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(10 * 60_000); });
  expect(registration.update).toHaveBeenCalledOnce();
});
