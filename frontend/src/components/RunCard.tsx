import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Api } from "../api/client";
import { usageLabel } from "../lib/usageLabel";
import type { Run, RunEvent, ToolProgress } from "../api/types";
import { Badge, Button, Dialog, ErrorText, IconButton, type BadgeTone } from "./ui";
import { ChevronDownIcon, ChevronRightIcon, ExternalIcon, NotepadIcon } from "./icons";
import ToolCall from "./runlog/ToolCall";

const ACTIVE = ["queued", "running", "waiting_human"];

const tone = (s: string): BadgeTone => (s === "completed" ? "green" : s === "failed" || s === "cancelled" ? "red" : s === "waiting_human" ? "amber" : "blue");

/**
 * The run log under a bot's message: what it said while working and every tool it called, as a
 * transcript. Tool calls read like shell lines, with the result folded beneath (runlog/ToolCall).
 */
const noticeTone: Record<string, string> = { info: "text-faint", warn: "text-warn", error: "text-danger" };
const noticeMark: Record<string, string> = { info: "ⓘ", warn: "⚠", error: "✕" };

/** One line for something the agent's CLI reported: a compaction, a retry, a denied permission. */
function Notice({ event }: { event: RunEvent }) {
  const level = String(event.payload.level ?? "info");
  return <p className={`flex gap-2 px-1.5 py-0.5 leading-relaxed ${noticeTone[level] ?? noticeTone.info}`} data-notice={level}>
    <span className="w-3 shrink-0 select-none text-center" aria-hidden>{noticeMark[level] ?? noticeMark.info}</span>
    <span className="min-w-0 break-words">{String(event.payload.text ?? "")}</span>
  </p>;
}

export default function RunCard({ run, events, streaming, progress, botName }: { run: Run; events: RunEvent[]; streaming?: string; progress?: Record<string, ToolProgress>; botName?: string | null }) {
  // Always collapsed by default regardless of run status; the user clicks to expand.
  const active = ACTIVE.includes(run.status);
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  // Nothing to invalidate: the cancel lands as a `run.updated` over SSE like any other status change.
  const cancel = useMutation({ mutationFn: () => Api.cancelRun(run.id) });
  // The bot's persistent scratchpad. It is per bot, so every card of the same bot shares one
  // query; the header shows an icon for it only when there is something saved.
  const qc = useQueryClient();
  const pad = useQuery({ queryKey: ["bot-scratchpad", run.actor_id], queryFn: () => Api.getBotScratchpad(run.actor_id), staleTime: 30_000, retry: false });
  const [padOpen, setPadOpen] = useState(false);
  const openScratchpad = () => {
    setPadOpen(true);
    void pad.refetch(); // show the latest write, not the cached copy
  };
  // A scratchpad save landing in this run changes the pad: refetch it. Only saves that arrive while
  // the card is mounted count — a thread full of old runs must not each refetch on mount.
  const padSaves = events.filter((e) => e.type === "tool_result" && e.payload.name === "scratchpad").length;
  const seenPadSaves = useRef(padSaves);
  useEffect(() => {
    if (padSaves > seenPadSaves.current) qc.invalidateQueries({ queryKey: ["bot-scratchpad", run.actor_id] });
    seenPadSaves.current = padSaves;
  }, [padSaves, qc, run.actor_id]);
  const padText = pad.data?.content ?? "";
  // Events arrive sorted by seq; group contiguous text events and build a chronological list of content blocks.
  const results = new Map<unknown, RunEvent>(events.filter((e) => e.type === "tool_result").map((e) => [e.payload.tool_call_id, e] as const));
  // A subagent's calls nest under the call that started it; a parent missing from the run leaves them on top.
  const calls = events.filter((e) => e.type === "tool_call");
  const callIds = new Set(calls.map((e) => e.payload.id));
  const parentOf = (e: RunEvent) => (callIds.has(e.payload.parent_id) && e.payload.parent_id !== e.payload.id ? e.payload.parent_id : undefined);
  const childrenOf = new Map<unknown, RunEvent[]>();
  calls.forEach((e) => { const parent = parentOf(e); if (parent !== undefined) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), e]); });
  const toolCalls = calls.filter((e) => parentOf(e) === undefined).length;
  const nested = calls.length - toolCalls;
  const renderCall = (e: RunEvent, depth: number): React.ReactNode =>
    <ToolCall key={e.payload.id ?? e.id} call={e} result={results.get(e.payload.id)} progress={progress?.[e.payload.id]}>
      {depth < 6 ? (childrenOf.get(e.payload.id) ?? []).map((child) => renderCall(child, depth + 1)) : null}
    </ToolCall>;
  const failed = [...results.values()].filter((r) => r.payload.status === "error").length;
  /** Render a chronological transcript: text blocks interleaved with tool calls. */
  const body: React.ReactNode[] = [];
  for (const e of events) {
    if (e.type === "text") {
      const content: string = e.payload.content ?? "";
      if (content.trim()) {
        body.push(<pre key={e.id} className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-fg">{content}</pre>);
      }
    } else if (e.type === "tool_call" && parentOf(e) === undefined) {
      body.push(renderCall(e, 0));
    } else if (e.type === "notice" && String(e.payload.text ?? "").trim()) {
      body.push(<Notice key={e.id} event={e} />);
    }
  }
  return (
    <div className="mt-2 rounded-ui border border-line bg-sunken/50 text-xs">
      <div className="flex min-h-8 items-center gap-2 px-2 py-1">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={toggle} aria-expanded={open}>
          {open ? <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-faint" /> : <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-faint" />}
          <Badge tone={tone(run.status)} pulse={run.status === "running"}>{run.status.replace("_", " ")}</Badge>
          <span className="whitespace-nowrap text-muted">{toolCalls} tool call{toolCalls === 1 ? "" : "s"}{nested > 0 && <span className="text-faint"> · +{nested} in subagents</span>}{failed > 0 && <span className="text-danger"> · {failed} failed</span>}</span>
          {usageLabel(run) && <span className="hidden truncate text-faint sm:inline" title="prompt + completion tokens for this run">{usageLabel(run)}</span>}
        </button>
        {run.langsmith_run_id && (
          <a className="inline-flex shrink-0 items-center gap-1 text-muted hover:text-fg" target="_blank" rel="noreferrer" href={`https://smith.langchain.com/o/-/projects/p/-/r/${run.langsmith_run_id}`}>LangSmith <ExternalIcon className="h-3 w-3" /></a>
        )}
        {padText.trim() && (
          <IconButton size="sm" className="-mx-1 h-6 w-6" onClick={openScratchpad} aria-label="Show scratchpad" title={botName ? `${botName}'s scratchpad` : "Scratchpad"}>
            <NotepadIcon className="h-3.5 w-3.5" />
          </IconButton>
        )}
        {active && (
          <Button variant="secondary" size="sm" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
            {cancel.isPending ? "Cancelling…" : "Cancel"}
          </Button>
        )}
      </div>
      {cancel.error && <div className="px-2 pb-1"><ErrorText error={cancel.error} /></div>}
      {padOpen && (
        <Dialog title={botName ? `${botName}'s scratchpad` : "Scratchpad"} titleId={`scratchpad-${run.id}`} onClose={() => setPadOpen(false)} className="max-w-2xl gap-3">
          {pad.data?.updated_at && <p className="-mt-2 text-xs text-faint">updated {new Date(pad.data.updated_at).toLocaleString()}</p>}
          {pad.error && <ErrorText error={pad.error} />}
          {padText.trim()
            ? <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-ui border border-line bg-canvas p-3 text-xs leading-relaxed text-fg scrollbar-subtle">{padText}</pre>
            : !pad.error && <p className="text-xs text-faint">Scratchpad is empty.</p>}
        </Dialog>
      )}
      {open && (
        <div className="space-y-1 border-t border-line p-2">
          {body.length > 0 ? body : null}
          {run.error && <pre className="whitespace-pre-wrap rounded-ui border border-danger/30 bg-danger/5 p-2 text-danger">{run.error}</pre>}
          {streaming && <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-fg">{streaming}<span className="caret ml-0.5" aria-hidden /></pre>}
          {body.length === 0 && !run.error && !streaming && <p className="px-1.5 text-faint">No tool calls.</p>}
        </div>
      )}
    </div>
  );
}
