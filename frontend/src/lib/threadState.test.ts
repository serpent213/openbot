import { describe, expect, it } from "vitest";
import type { ThreadDetail } from "../api/types";
import { emptyThreadState, hydrate, mergeRun, missedRunEnds, reduceThreadEvent } from "./threadState";

const msg = (id: string, t: string) => ({ id, thread_id: "t", sender_actor_id: null, sender_kind: "human", sender_name: "You",
  content: "c" + id, mentions: [], hop: 0, run_id: null, metadata: {}, created_at: t });
const ev = (id: string, seq: number, type: string) => ({ id, run_id: "r1", seq, type, payload: { name: "x" }, created_at: "" });
const run = (id: string, status: string) => ({ id, actor_id: "b", thread_id: "t", status, interrupt: null, error: null,
  langsmith_run_id: null, created_at: "2026-01-01T00:00:00Z", started_at: null, finished_at: null });
const detail = (runs: ReturnType<typeof run>[]) => ({ id: "t", title: "t", messages: [], has_more: false, runs, waiters: [] }) as unknown as ThreadDetail;

describe("threadState", () => {
  it("appends messages once, sorted", () => {
    let s = emptyThreadState();
    s = reduceThreadEvent(s, { event: "message.created", thread_id: "t", data: msg("2", "2026-01-01T00:00:02Z") });
    s = reduceThreadEvent(s, { event: "message.created", thread_id: "t", data: msg("1", "2026-01-01T00:00:01Z") });
    s = reduceThreadEvent(s, { event: "message.created", thread_id: "t", data: msg("1", "2026-01-01T00:00:01Z") });
    expect(s.messages.map((m) => m.id)).toEqual(["1", "2"]);
  });
  it("tracks runs, deltas and events", () => {
    let s = emptyThreadState();
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "running") });
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: { run_id: "r1", type: "text_delta", payload: { delta: "He" } } });
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: { run_id: "r1", type: "text_delta", payload: { delta: "y" } } });
    expect(s.streaming["r1"]).toBe("Hey");
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: { id: "e1", run_id: "r1", seq: 0, type: "tool_call", payload: { name: "x" }, created_at: "" } });
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: { id: "e1", run_id: "r1", seq: 0, type: "tool_call", payload: { name: "x" }, created_at: "" } });
    expect(s.runEvents["r1"]).toHaveLength(1);
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "completed") });
    expect(s.runs["r1"].status).toBe("completed");
    expect(s.streaming["r1"]).toBeUndefined();
  });
  it("keeps a lazily fetched run in state so its card survives the query", () => {
    let s = emptyThreadState();
    // A completed run is absent from GET /threads/{id}; only GET /runs/{id} has it.
    s = mergeRun(s, { ...run("r1", "completed"), events: [ev("e2", 1, "tool_result"), ev("e1", 0, "tool_call")] });
    expect(s.runs["r1"].status).toBe("completed");
    expect(s.runEvents["r1"].map((e) => e.id)).toEqual(["e1", "e2"]);
    // Idempotent: StrictMode double-invokes the effect that calls it.
    const again = mergeRun(s, { ...run("r1", "completed"), events: [ev("e1", 0, "tool_call")] });
    expect(again.runEvents["r1"]).toHaveLength(2);
    expect(again.runs["r1"].status).toBe("completed");
  });
  it("does not let a fetched run clobber the fresher SSE copy", () => {
    let s = emptyThreadState();
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "completed") });
    s = mergeRun(s, { ...run("r1", "running"), events: [ev("e1", 0, "tool_call")] });
    expect(s.runs["r1"].status).toBe("completed");
    expect(s.runEvents["r1"]).toHaveLength(1);
  });
  it("merges fetched events with events already streamed in", () => {
    let s = emptyThreadState();
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: ev("e1", 0, "tool_call") });
    s = mergeRun(s, { ...run("r1", "completed"), events: [ev("e1", 0, "tool_call"), ev("e2", 1, "tool_result")] });
    expect(s.runEvents["r1"].map((e) => e.id)).toEqual(["e1", "e2"]);
  });
  it("never rolls a finished run back to open from a response fetched before it finished", () => {
    let s = emptyThreadState("t");
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "completed") });
    s = hydrate(s, detail([run("r1", "running")]));
    expect(s.runs["r1"].status).toBe("completed");
    s = hydrate(s, detail([run("r2", "queued")]));
    expect(s.runs["r2"].status).toBe("queued");
  });
  it("lists open runs the thread response no longer has as finished unseen", () => {
    let s = emptyThreadState("t");
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "running") });
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r2", "completed") });
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r3", "waiting_human") });
    expect(missedRunEnds(s, detail([run("r3", "waiting_human")]))).toEqual(["r1"]);
    expect(missedRunEnds(s, detail([run("r1", "running"), run("r3", "waiting_human")]))).toEqual([]);
  });
  it("keeps live tool progress until the call's result or the run's end", () => {
    let s = emptyThreadState("t");
    const progress = (payload: Record<string, unknown>) => ({ event: "run.event", thread_id: "t", data: { run_id: "r1", type: "tool_progress", payload } });
    s = reduceThreadEvent(s, progress({ tool_call_id: "a", content: "one" }));
    s = reduceThreadEvent(s, progress({ tool_call_id: "a", elapsed_s: 3 }));
    s = reduceThreadEvent(s, progress({ tool_call_id: "b", content: "x" }));
    s = reduceThreadEvent(s, progress({ content: "no id" }));
    expect(s.progress).toEqual({ r1: { a: { tool_call_id: "a", content: "one", elapsed_s: 3 }, b: { tool_call_id: "b", content: "x" } } });
    expect(s.runEvents.r1).toBeUndefined();  // never stored as an event
    s = reduceThreadEvent(s, { event: "run.event", thread_id: "t", data: { id: "e1", run_id: "r1", seq: 1, type: "tool_result", payload: { tool_call_id: "a" }, created_at: "" } });
    expect(Object.keys(s.progress.r1)).toEqual(["b"]);
    s = reduceThreadEvent(s, { event: "run.updated", thread_id: "t", data: run("r1", "completed") });
    expect(s.progress.r1).toBeUndefined();
  });
});
