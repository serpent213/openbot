// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CredentialSettings from "./CredentialSettings";
import type { SandboxCredential } from "../api/types";

const fake = vi.hoisted(() => ({ api: {} as Record<string, (...args: any[]) => any> }));
vi.mock("../api/client", () => ({ Api: fake.api }));

let root: Root;
let el: HTMLDivElement;
let qc: QueryClient;
let rows: SandboxCredential[];
const text = () => el.textContent ?? "";
async function until(condition: () => boolean) {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${text()}`);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
}
const byLabel = <T extends HTMLElement>(label: string) => {
  const found = el.querySelector<T>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Missing ${label}`);
  return found;
};
const button = (label: string) => {
  const found = [...el.querySelectorAll("button")].find(b => b.textContent === label || b.getAttribute("aria-label") === label);
  if (!found) throw new Error(`Missing button ${label}`);
  return found;
};
function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}
const credential = (over: Partial<SandboxCredential>): SandboxCredential =>
  ({ id: "c1", name: "Exa", kind: "env", target: "EXA_API_KEY", is_set: true, sandbox_ids: [], ...over });

beforeEach(() => {
  rows = [
    credential({ id: "c1", name: "Exa", sandbox_ids: ["s1"] }),
    credential({ id: "c2", name: "Deploy key", kind: "file", target: ".ssh/deploy_key" }),
  ];
  fake.api.listSandboxCredentials = vi.fn(async () => rows);
  fake.api.listSandboxes = vi.fn(async () => ({ enabled: true, sandboxes: [{ id: "s1", name: "Senegal", resource: "openbot-sbx3", state: "active", share_global_memory: false }] }));
  fake.api.createSandboxCredential = vi.fn(async () => credential({ id: "c3" }));
  fake.api.updateSandboxCredential = vi.fn(async () => rows[0]);
  fake.api.deleteSandboxCredential = vi.fn(async () => { rows = rows.filter(row => row.id !== "c2"); });
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => { act(() => root.unmount()); qc.clear(); el.remove(); vi.unstubAllGlobals(); });

async function render() {
  await act(async () => root.render(<QueryClientProvider client={qc}><CredentialSettings /></QueryClientProvider>));
  await until(() => text().includes("Senegal") && text().includes("Deploy key"));
}

it("lists variables and files separately, without form fields", async () => {
  await render();
  const cards = [...el.querySelectorAll("ul")];
  expect(cards[0].textContent).toContain("ExaEXA_API_KEYSenegal");
  expect(cards[1].textContent).toContain("Deploy key.ssh/deploy_keynot attached");
  expect(el.querySelectorAll("input, textarea")).toHaveLength(0);
});

it("adds a variable in a dialog", async () => {
  await render();
  await act(async () => button("Add variable").click());
  await act(async () => {
    setValue(byLabel("Credential name"), "Linear");
    setValue(byLabel("Credential target"), "LINEAR_API_KEY");
    setValue(byLabel("Secret value"), "s3cret");
  });
  expect(byLabel<HTMLInputElement>("Secret value").type).toBe("password");
  await act(async () => el.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!.click());
  await until(() => !el.querySelector('[role="dialog"]'));
  expect(fake.api.createSandboxCredential).toHaveBeenCalledWith({ name: "Linear", kind: "env", target: "LINEAR_API_KEY", value: "s3cret" });
});

it("renames without sending a value; the target stays fixed", async () => {
  await render();
  await act(async () => button("Edit Exa").click());
  expect(byLabel<HTMLInputElement>("Credential name").value).toBe("Exa");
  expect(byLabel<HTMLInputElement>("Secret value").value).toBe("");
  expect(el.querySelector('[aria-label="Credential target"]')).toBeNull();
  const save = el.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!;
  expect(save.disabled).toBe(true);
  await act(async () => setValue(byLabel("Credential name"), "Exa search"));
  await act(async () => save.click());
  await until(() => !el.querySelector('[role="dialog"]'));
  expect(fake.api.updateSandboxCredential).toHaveBeenCalledWith("c1", { name: "Exa search" });
});

it("deletes only unattached credentials, after confirmation", async () => {
  await render();
  expect(button("Delete Exa").disabled).toBe(true);
  vi.stubGlobal("confirm", vi.fn(() => true));
  await act(async () => button("Delete Deploy key").click());
  await until(() => text().includes("No files yet."));
  expect(fake.api.deleteSandboxCredential).toHaveBeenCalledWith("c2");
});
