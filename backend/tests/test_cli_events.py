"""The run-log events CLI agents report beyond text and tool calls: subagent nesting, live
progress, notices and plans. The Claude stream is a real capture of Claude Code 2.1.323 (a todo
list, a Bash command, an Agent subagent that reads a file, an edit), with paths replaced."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from openbot.runtime.cli_agents.claude_code import ClaudeStream

FIXTURE = Path(__file__).parent / "fixtures" / "claude_subagent_tasks_real.jsonl"


def _stream() -> ClaudeStream:
    return ClaudeStream(re.compile(r"^[0-9a-fA-F-]{8,64}$"))


def _feed(events) -> list[tuple[str, object]]:
    parser, out = _stream(), []
    for event in events:
        out += parser.feed(event)
    return out


def _real():
    return _feed(json.loads(line) for line in FIXTURE.read_text().splitlines())


def test_subagent_calls_carry_their_parent():
    out = _real()
    calls = [p for k, p in out if k == "tool_call"]
    agent = next(c for c in calls if c["name"] == "Agent")
    children = [c for c in calls if c.get("parent_id")]
    assert sorted((c["name"], c["parent_id"]) for c in children) == [("Bash", agent["id"]), ("Read", agent["id"])]
    assert "parent_id" not in agent
    results = [p for k, p in out if k == "tool_result" and p.get("parent_id")]
    assert sorted(r["name"] for r in results) == ["Bash", "Read"]
    # The subagent's text is still not the reply.
    assert all("[Subagent" not in t for k, t in out if k == "text")


def test_task_tools_become_the_todo_list():
    plans = [p for k, p in _real() if k == "todos"]
    assert plans[0] == [{"content": "Run echo/sleep Bash command", "status": "pending"}]
    assert plans[-1] == [
        {"content": "Run echo/sleep Bash command", "status": "completed"},
        {"content": "Have subagent read a.py", "status": "completed"},
        {"content": "Edit a.py: hi -> hello", "status": "completed"},
    ]
    assert any(p[0]["status"] == "in_progress" for p in plans)


def test_background_tasks_report_progress():
    progress = [p for k, p in _real() if k == "tool_progress"]
    assert {"label": "Print start, wait 3 seconds, print done"}.items() <= progress[0].items()
    assert any(p.get("label") == "Reading a.py" and p.get("elapsed_s", 0) > 0 for p in progress)


def test_task_update_of_an_unknown_or_failed_task_changes_nothing():
    out = _feed([
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "u1", "name": "TaskUpdate", "input": {"taskId": "9", "status": "completed"}}]}},
        {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "u1", "content": "Updated"}]}},
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "c1", "name": "TaskCreate", "input": {"subject": "x"}}]}},
        {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "c1", "is_error": True, "content": "no"}]}},
    ])
    assert [k for k, _ in out if k == "todos"] == []


def test_task_create_falls_back_to_the_result_text_and_delete_removes():
    out = _feed([
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "c1", "name": "TaskCreate", "input": {"subject": "a"}},
                                                      {"type": "tool_use", "id": "c2", "name": "TaskCreate", "input": {"subject": "b"}}]}},
        {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "c1", "content": "Task #1 created successfully: a"},
                                                 {"type": "tool_result", "tool_use_id": "c2", "content": "Task #2 created successfully: b"}]}},
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "u1", "name": "TaskUpdate", "input": {"taskId": "1", "status": "deleted"}}]}},
        {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "u1", "content": "Updated task #1 deleted"}]}},
    ])
    assert [p for k, p in out if k == "todos"][-1] == [{"content": "b", "status": "pending"}]


def test_todo_write_is_a_plan_too():
    out = _feed([{"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "t", "name": "TodoWrite", "input": {
        "todos": [{"content": "Read", "status": "completed", "activeForm": "Reading"}, {"content": "Fix", "status": "in_progress"}]}}]}}])
    assert ("todos", [{"content": "Read", "status": "completed"}, {"content": "Fix", "status": "in_progress"}]) in out
    assert out[0][0] == "tool_call"


@pytest.mark.parametrize(("event", "notice"), [
    ({"type": "system", "subtype": "compact_boundary", "compact_metadata": {"trigger": "auto", "pre_tokens": 180000, "post_tokens": 12000}},
     {"level": "info", "kind": "compaction", "text": "Context compacted automatically (180,000 → 12,000 tokens)"}),
    ({"type": "system", "subtype": "api_retry", "attempt": 2, "max_retries": 10, "retry_delay_ms": 4000, "error_status": 529, "error": "overloaded"},
     {"level": "warn", "kind": "retry", "text": "API request failed (529), retrying in 4 s (attempt 2 of 10)"}),
    ({"type": "system", "subtype": "permission_denied", "tool_name": "Bash", "tool_use_id": "x"},
     {"level": "warn", "kind": "permission_denied", "text": "Permission denied: Bash"}),
    ({"type": "system", "subtype": "model_refusal_fallback", "original_model": "a", "fallback_model": "b", "trigger": "refusal", "direction": "retry"},
     {"level": "warn", "kind": "model_fallback", "text": "The model declined; switched from a to b"}),
    ({"type": "rate_limit_event", "rate_limit_info": {"status": "allowed_warning", "rateLimitType": "five_hour", "utilization": 0.9}},
     {"level": "warn", "kind": "rate_limit", "text": "Rate limit close (five hour, 90% used)"}),
    ({"type": "rate_limit_event", "rate_limit_info": {"status": "rejected", "rateLimitType": "seven_day", "resetsAt": 1795300000}},
     {"level": "error", "kind": "rate_limit", "text": "Rate limit reached (seven day) until 2026-11-21 22:26 UTC"}),
])
def test_notices(event, notice):
    assert _feed([event]) == [("notice", notice)]


def test_quiet_events_say_nothing():
    assert _feed([{"type": "rate_limit_event", "rate_limit_info": {"status": "allowed"}},
                  {"type": "system", "subtype": "status", "status": "requesting"},
                  {"type": "system", "subtype": "thinking_tokens", "estimated_tokens": 50},
                  {"type": "system", "subtype": "compact_boundary", "compact_metadata": "odd"}]) == [
        ("notice", {"level": "info", "kind": "compaction", "text": "Context compacted on request"})]


def test_tool_progress_elapsed():
    assert _feed([{"type": "tool_progress", "tool_use_id": "t", "tool_name": "Bash", "parent_tool_use_id": None, "elapsed_time_seconds": 42}]) == [
        ("tool_progress", {"tool_call_id": "t", "elapsed_s": 42})]
