import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Api } from "../api/client";
import type { SandboxCredential } from "../api/types";
import { useSaveMutation } from "../lib/saveNotifications";
import { Button, Card, Dialog, ErrorText, Field, Hint, Input, SectionTitle, Textarea } from "./ui";

type Kind = SandboxCredential["kind"];
type DialogState = { mode: "add"; kind: Kind } | { mode: "edit"; credential: SandboxCredential };

const LISTS: { kind: Kind; title: string; add: string; empty: string }[] = [
  { kind: "env", title: "Environment variables", add: "Add variable", empty: "No variables yet." },
  { kind: "file", title: "Files in private home", add: "Add file", empty: "No files yet." },
];
const TARGET: Record<Kind, { label: string; hint: string }> = {
  env: { label: "Environment variable", hint: "For example EXA_API_KEY. Execution-control variables are reserved." },
  file: { label: "Path relative to home", hint: "For example .ssh/project_key. No absolute paths, symlinks, or attached mounts; files are written with mode 0600. Existing regular files at this path are replaced." },
};

export default function CredentialSettings() {
  const qc = useQueryClient();
  const credentials = useQuery({ queryKey: ["sandbox-credentials"], queryFn: Api.listSandboxCredentials });
  const boxes = useQuery({ queryKey: ["sandboxes"], queryFn: Api.listSandboxes });
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["sandbox-credentials"] }); qc.invalidateQueries({ queryKey: ["sandboxes"] }); };
  const remove = useSaveMutation({ mutationFn: (id: string) => Api.deleteSandboxCredential(id), onSuccess: refresh }, "Credential deleted");
  const sandboxName = new Map((boxes.data?.sandboxes ?? []).map((box) => [box.id, box.name]));
  const sorted = [...(credentials.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  return <div className="space-y-5">
    <Card className="space-y-3">
      <SectionTitle>Sandbox credentials</SectionTitle>
      <Hint>Named secrets for sandbox shells and native agent apps. Attach them in Settings → Sandboxes. Plugin/API credentials remain in their existing plugin settings; these are not controller credentials.</Hint>
      <Hint>Values are write-only and encrypted in the database. Any process in a granted sandbox may copy or disclose them. Detaching does not revoke tokens or remove existing file copies. Native OAuth dotfiles are not discovered or imported.</Hint>
      <ErrorText error={credentials.error ?? remove.error} />
    </Card>
    {LISTS.map((list) => {
      const rows = sorted.filter((row) => row.kind === list.kind);
      return <Card key={list.kind} className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle className="flex-1">{list.title}</SectionTitle>
          <Button variant="secondary" size="sm" onClick={() => setDialog({ mode: "add", kind: list.kind })}>{list.add}</Button>
        </div>
        {credentials.data && rows.length === 0 && <p className="text-xs text-faint">{list.empty}</p>}
        <ul className="divide-y divide-line text-[13px]">
          {rows.map((row) => <li key={row.id} className="flex flex-wrap items-center gap-2 py-2.5">
            <span className="font-medium">{row.name}</span>
            <code className="truncate text-xs text-muted">{row.target}</code>
            <span className="flex flex-wrap gap-1">
              {row.sandbox_ids.length === 0 && <span className="text-xs text-faint">not attached</span>}
              {boxes.data
                ? row.sandbox_ids.map((id) => <span key={id} className="rounded-ui border border-line px-1.5 py-px text-[11px] leading-4 text-muted">{sandboxName.get(id) ?? id}</span>)
                : row.sandbox_ids.length > 0 && <span className="text-xs text-muted">attached to {row.sandbox_ids.length} sandbox(es)</span>}
            </span>
            <span className="ml-auto flex gap-1">
              <Button variant="secondary" size="sm" aria-label={`Edit ${row.name}`} disabled={remove.isPending} onClick={() => setDialog({ mode: "edit", credential: row })}>Edit</Button>
              <Button variant="danger" size="sm" aria-label={`Delete ${row.name}`} disabled={row.sandbox_ids.length > 0 || remove.isPending}
                title={row.sandbox_ids.length > 0 ? "Detach it in Settings → Sandboxes first" : undefined}
                onClick={() => { if (confirm(`Delete stored credential “${row.name}”? This does not revoke it at its provider or erase sandbox copies.`)) remove.mutate(row.id); }}>Delete</Button>
            </span>
          </li>)}
        </ul>
      </Card>;
    })}
    {dialog && <CredentialDialog state={dialog} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); refresh(); }} />}
  </div>;
}

function CredentialDialog({ state, onClose, onSaved }: { state: DialogState; onClose: () => void; onSaved: () => void }) {
  const existing = state.mode === "edit" ? state.credential : undefined;
  const kind = state.mode === "edit" ? state.credential.kind : state.kind;
  const [name, setName] = useState(existing?.name ?? "");
  const [target, setTarget] = useState("");
  const [value, setValue] = useState("");
  const create = useSaveMutation({ mutationFn: () => Api.createSandboxCredential({ name, kind, target, value }), onSuccess: onSaved }, "Credential saved");
  const update = useSaveMutation({
    mutationFn: () => Api.updateSandboxCredential(existing!.id, { ...(name !== existing!.name ? { name } : {}), ...(value ? { value } : {}) }),
    onSuccess: onSaved,
  }, "Credential updated");
  const pending = create.isPending || update.isPending;
  const unchanged = !!existing && !value && name === existing.name;
  const what = kind === "env" ? "variable" : "file";
  const secret = { "aria-label": "Secret value", required: !existing, value, placeholder: existing ? "Leave blank to keep the stored secret" : undefined };
  return <Dialog as="form" title={existing ? `Edit ${existing.name}` : `Add ${what}`} titleId="credential-dialog-title" onClose={() => { if (!pending) onClose(); }}
    onSubmit={(event) => { event.preventDefault(); if (existing) update.mutate(); else create.mutate(); }}>
    <Field label="Name"><Input aria-label="Credential name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
    {existing
      ? <Field label={TARGET[kind].label} hint="Fixed once created; add a new credential to deliver the secret elsewhere."><code className="block text-sm">{existing.target}</code></Field>
      : <Field label={TARGET[kind].label} hint={TARGET[kind].hint}><Input aria-label="Credential target" required value={target} onChange={(e) => setTarget(e.target.value)} /></Field>}
    <Field label={existing ? "Replacement value" : "Secret value"}>{kind === "env"
      ? <Input type="password" autoComplete="new-password" {...secret} onChange={(e) => setValue(e.target.value)} />
      : <Textarea autoComplete="off" {...secret} onChange={(e) => setValue(e.target.value)} />}</Field>
    {existing && <Hint>Rotation requires all attached sandboxes to be idle. Native CLI continuation is restarted when credential grants or values change.</Hint>}
    <ErrorText error={create.error ?? update.error} />
    <div className="flex justify-end gap-2">
      <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>Cancel</Button>
      <Button type="submit" disabled={pending || unchanged}>{existing ? "Save" : `Add ${what}`}</Button>
    </div>
  </Dialog>;
}
