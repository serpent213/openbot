# UI patterns

How the web UI is put together, so new screens look and behave like the existing
ones. The building blocks live in `frontend/src/components/ui.tsx` and the
colours in `frontend/src/index.css`. This file explains when to use which, and
the patterns built from them. If a screen needs something this file doesn't
cover, add it here once it exists in two places.

## Colour and theme

Components use the semantic colour names only: `bg-canvas`, `bg-surface`,
`bg-sunken`, `border-line`, `border-line-strong`, `text-fg`, `text-muted`,
`text-faint`, `accent`, `accent-strong`, `on-accent`, `ok`, `warn`, `danger`,
`info`, `overlay`. Each name has a light and a dark value in `index.css`, so a
component never needs a `dark:` class, a Tailwind palette colour (`red-500`) or
a hex value.

| Name | Used for |
| --- | --- |
| `canvas` | Page background, and the inside of code and output boxes |
| `surface` | Cards, dialogs, menus, inputs |
| `sunken` | Hover and selected backgrounds, inline code, the run log |
| `line` / `line-strong` | Hairline borders and dividers; the hover border |
| `fg` / `muted` / `faint` | Main text; secondary text; meta text and placeholders |
| `accent` | Primary buttons, focus, selection, the active nav bar |
| `ok` / `warn` / `danger` / `info` | Status only: done, needs attention, failed or destructive, in progress |

Tints use the colour with an opacity: `bg-accent/10` for a selected chip or
choice, `bg-warn/[0.06]` behind a callout, `hover:bg-danger/10` on a danger
button.

## Type and spacing

- The base font is IBM Plex Mono at 14px. Prose (hints, descriptions, message
  bodies, markdown) is set in the sans with `font-sans`.
- Sizes: `text-base` for the page title, `text-[13px]` for controls and row
  text, `text-xs` for hints, meta and errors, `text-[11px]` for badges, tags
  and timestamps.
- Corners are always `rounded-ui` (3px). Cards and inputs have no shadow; only
  floating things do (dialogs, menus, toasts, see below).
- Layout (`components/Layout.tsx`) already pads the content area
  (`p-4 md:p-6`). A page starts with a width container, such as
  `mx-auto max-w-3xl space-y-5`, and never adds its own padding or another
  `<main>`.
- Page widths: `max-w-3xl` for single-column pages (threads, a bot, the
  inbox), `max-w-4xl` for the thread view and scheduled messages, `max-w-5xl`
  for settings with its side nav. The bots grid uses the full width.
- Vertical rhythm: `space-y-5` (or `gap-6`) between cards on a page,
  `space-y-3` inside a card, `space-y-1.5` between a label and its control.

## Building blocks (`ui.tsx`)

| Component | Use it for |
| --- | --- |
| `PageTitle` | The page heading, with page-level actions on the right |
| `Card` | A flat panel grouping one topic |
| `SectionTitle` | A heading with a trailing rule; the first line of a card or a page section |
| `Hint` | Explanatory prose (13px, muted). Use `className="text-xs"` for a smaller note under a group |
| `Field` | A label, the control and an optional hint (string or JSX). Every form control gets one |
| `Input`, `Textarea`, `Select` | Form controls. Never style a raw `<input>` or `<select>` |
| `Button` | Actions: `primary` (the main action, at most one per form), `secondary` (everything else), `danger` (deletes or destroys), `ghost` (a quiet action in a header). `size="sm"` in rows and card headers |
| `buttonClass()` | From `components/buttonClass.ts`: the button look for a router `Link` ("New bot") |
| `IconButton` | A square icon-only button. Always give it an `aria-label` |
| `Badge` | A status word with a coloured dot (`● running`) |
| `Tag` | A plain label with no status, such as the sandbox names on a credential |
| `Callout` | A boxed note that must not be skimmed past, `tone="warn"` or `"danger"` |
| `Code` | Code inside a sentence: `server__tool`, `${VAR}`, `Name=value` |
| `Kbd` | A key in a shortcut hint |
| `Spinner` | Loading |
| `ErrorText` | A failed request or mutation; shows the backend-down text when the server is unreachable |
| `OfflineNotice` | A page that cannot load at all because the backend is down |
| `EmptyState` | An empty page-level list: say what belongs here and how to get it |
| `Dialog` | A modal; `as="form"` when it submits |

Plugins get the same components from `@openbot/plugin-api` (see
[plugins.md](plugins.md)).

## Patterns

### Cards with an action in the header

A card that manages a collection puts its Add button on the heading line:

```tsx
<div className="flex items-center justify-between gap-3">
  <SectionTitle className="flex-1">MCP servers</SectionTitle>
  <Button variant="secondary" size="sm" onClick={…}>Add server</Button>
</div>
```

Long explanations go once at the top of the card or page, never repeated in
every row.

### Lists of configured records: compact rows and a dialog

Settings that hold records (MCP servers, credentials, external actors) show
them as compact rows and do all editing in a dialog. Examples:
`McpServersCard` in `pages/SettingsPage.tsx` and
`components/CredentialSettings.tsx`.

- The rows sit in a `<ul className="divide-y divide-line text-[13px]">`, sorted
  by name. Each row is
  `flex flex-wrap items-center gap-2 py-2.5`, holding:
  - the name, `font-medium`
  - what it points to: a target, URL or command, in `text-xs text-muted` or
    `text-faint`, truncated
  - its state: a `Badge`, `Tag`s, or "not attached" in faint text
  - the actions on the right (`ml-auto flex gap-1`), `size="sm"`: Edit, then
    other secondary actions, then the danger action last
- Repeated buttons get an `aria-label` that names the record (`Edit Exa`,
  `Delete @ci`), so screen readers and tests can tell them apart.
- Offer Edit only for what the API can change. Fields that are fixed after
  creation are shown read-only in the edit dialog, with a note saying so.
- The empty list is a single line in the card,
  `<p className="text-xs text-faint">No servers yet.</p>`, shown only once the
  query has data.
- A card with several kinds of record (environment variables, files) gets one
  card per kind, each with its own Add button, rather than a kind selector in
  the form.

### Pages whose job is creating: the form above the list

Where creating is the main thing the page is for (Threads, Scheduled
messages, a bot's inbox), the create form stays open in a card at the top, and
the list follows below under a `SectionTitle`. After a successful create the
form clears and stays.

Top-level collections that link somewhere are either a grid of `Card` links
(Bots) or a bordered list of full-row links
(`divide-y divide-line rounded-ui border border-line bg-surface`, Threads),
with `hover:bg-sunken/60` or `hover:border-line-strong` on hover.

### Dialogs

- `Dialog as="form"` with an `onSubmit` that calls `preventDefault()`, a
  unique `titleId`, and the record's name in the title ("Edit Exa", "Add MCP
  server").
- Autofocus the first field.
- `ErrorText` goes inside the dialog, above the footer, so a refusal is shown
  next to the form. A dialog closes only on success.
- The footer is `flex justify-end gap-2`: a secondary Cancel, then the submit
  button. The submit is `primary`, or `danger` for a destructive confirmation.
- While the request runs, disable both buttons and ignore close
  (`onClose={() => { if (!pending) onClose(); }}`).
- Open a dialog from state held by the card
  (`{ mode: "add" } | { mode: "edit", record }`), and mount it only while open,
  so every open starts with fresh fields.

### Forms and fields

- Every control sits in a `Field` with a visible label. A placeholder only
  shows an example value (`https://mcp.example.com/mcp`), never the label.
  Controls without a visible label, such as a search box or the composer, get
  an `aria-label`.
- Hints say what the value does and its format, in one or two sentences.
- Validation errors appear once the user has tried to submit (`touched`), as
  `<p className="text-xs text-danger">` under the field.
- **Secrets are write-only.** Never prefill them. When editing, an empty field
  keeps the stored value: say so in the placeholder ("Leave blank to keep the
  stored secret"). Use `type="password"` with `autoComplete="new-password"`
  (or `"off"`) for single-line secrets.
- Save stays disabled while nothing has changed, and while saving.
- A card of several settings (`SettingsGroupCard`) edits into a draft: changed
  fields get `border-warn`, and Save and Discard act on the whole card. A
  single toggle that stands alone (share memory, enable a server) saves when
  clicked.

### Saving and feedback

- A mutation that creates, changes or deletes stored data uses
  `useSaveMutation(options, "Thing saved")` from `lib/saveNotifications.ts`.
  It clears the previous notice when the request starts, shows the message on
  success and a generic failure notice on error. Write the message as the
  thing plus a past participle: "Credential updated", "Bot deleted",
  "Schedule created".
- Show the error itself with `ErrorText` next to the form or list.
- Local-only changes (browser storage) call `notifySave(message, tone)`
  directly.
- Actions whose effect is visible right where they happen use a plain
  `useMutation` without a notice: sending a message, marking read, connecting
  an MCP server, cancelling a run, answering a question.
- Every button that starts a request is disabled while it is pending. Slow or
  multi-step actions also change the label ("Saving…", "Adding…",
  "Clearing…"); quick ones can keep it.

### Destructive actions

- Deleting or destroying stored data uses `variant="danger"` and asks first
  with `confirm()`. The question names the thing and says what does and
  doesn't go with it:
  `Delete “Deploy key”? This does not revoke it at its provider or erase sandbox copies.`
- When an action can't be done right now, disable it and say why in `title`
  ("Detach it in Settings → Sandboxes first"), rather than letting the request
  fail.
- The most dangerous actions, which wipe files or cancel work across a
  sandbox, open a danger dialog that asks the user to type the name of the
  thing (Clear home in `SandboxSettings.tsx`). Keep them behind a `<details>`
  with a `text-danger` summary.
- Stopping work in flight (cancel a run, cancel a pending scheduled message)
  is `secondary` with no confirmation, because nothing stored is lost.

### Status, tags and progress

- `Badge` tones mean the same everywhere: `green` done, connected or active;
  `blue` queued, pending or running; `amber` needs attention (waiting for a
  person, overridden, disabled); `red` failed or cancelled; `zinc` neutral.
  Add `pulse` while something is in flight.
- `Tag` is for names and other plain labels. Don't use `Badge` (with its dot)
  for things that aren't a status.
- `Spinner` alone while a list loads. Inline, next to a row that is still
  working.

### Loading, empty, error and offline

- While loading: a `Spinner` (pages and lists), or nothing for small parts of
  a card that fill in.
- When empty: `EmptyState` for a page-level list, written as an invitation
  ("No bots yet. Choose one from the catalog below, or create one."), or a
  faint `text-xs` line inside a card. Show it only once the query has data,
  never while loading or after an error.
- When a request fails: `ErrorText` with the query or mutation error. When the
  whole page can't load because the backend is down, `OfflineNotice` instead
  (`isBackendUnavailable`).

### Hints and callouts

- `Hint` explains; it can be skimmed.
- `Callout tone="warn"` is for a risk that must be read before acting
  (`run_shell` in the bot editor). `Callout tone="danger"` is for a choice
  with irreversible reach (Host execution when creating a thread).
- A one-line status warning without a box is `text-xs text-warn` (an MCP
  server waiting for authorization, an uncertain send in the composer).

### Code and paths

- Inside a sentence: `Code`.
- As the value of a row or field (a credential target, a cron expression, a
  path): a plain `<code>` in `text-xs text-muted`, truncated or `break-all`.
- Larger blocks (command output, file contents, the scratchpad): `<pre>` in a
  `rounded-ui border border-line bg-canvas p-2` box with `scrollbar-subtle`
  and a max height. Highlighted code uses `CodeView` from
  `components/runlog/ToolCall.tsx`.

### Choosing and switching

- **Page tabs** (a bot's Inbox / Memory / Settings): text buttons on a
  `border-b border-line` rule, the active one with `border-b-2 border-accent`.
  Keep the tab in the URL (`?tab=`).
- **Segmented control** (a choice inside a form or a small tool: MCP
  transport, directory root, theme, approve/reject): an
  `inline-flex rounded-ui border border-line p-0.5` group of `h-6`/`h-7`
  buttons with `rounded-[2px]`, the active one `bg-sunken text-fg`. Use
  `role="tablist"`/`"tab"` when it switches what is shown, and
  `role="radiogroup"`/`"radio"` when it picks a value.
- **Toggle chips** (bots in a new thread, model filters): bordered
  `text-xs` buttons or labels with a hidden checkbox; selected is
  `border-accent bg-accent/10`.
- **Choice cards** (the setup wizard): full-width bordered buttons with a
  title and a sans hint, `aria-pressed`, selected `border-accent bg-accent/10`.
- **Checkboxes** for on/off settings and grants, with the label text right
  of the box. A group checkbox shows `indeterminate` when only some are on.

### Menus and popovers

- `role="menu"` with `role="menuitem"` buttons; the trigger has
  `aria-haspopup="menu"` and `aria-expanded`.
- Panel: `rounded-ui border border-line bg-surface p-1` with
  `shadow-[0_12px_32px_-12px_rgb(0_0_0/0.45)]`. Toasts and the
  connection banner use the same shadow; dialogs use the deeper
  `shadow-[0_24px_60px_-20px_rgb(0_0_0/0.5)]`.
- Close on Escape and on a pointer-down outside; return focus to the trigger.
- A destructive menu item is `text-danger hover:bg-danger/10` and still
  confirms.

### Expanding and collapsing

- A row that folds open is a `<button aria-expanded>` with a
  `ChevronRightIcon`/`ChevronDownIcon` in `text-faint`; the content is
  indented (`ml-6`) or separated by `border-t border-line` (run cards, todo
  lists, MCP tool groups).
- Secondary or rarely used sections inside a card are a native `<details>`
  with a `cursor-pointer text-sm` summary (MCP catalog, credential
  attachments).

### Links

- In-app navigation is a router `Link`. Links in a sentence and small text
  links are `underline underline-offset-2 hover:text-fg`.
- A link that is the page's main action looks like a button:
  `className={buttonClass()}`.
- Back links in a page header are icon-only, with `aria-label` and `title`
  ("Back to bots").
- External links open with `target="_blank" rel="noreferrer"` (or
  `noopener noreferrer`).

### Keyboard hints

Shortcut hints sit in a `text-[11px] text-faint` line, each as
`<Kbd>⏎</Kbd> send`, and are hidden on phones (`hidden sm:flex`). Use
`modKey` from `lib/shortcuts.ts` for ⌘ or Ctrl.

### Phones

- Below `md` the sidebar becomes an icon rail with a drawer, and the settings
  nav becomes a `Select`.
- Inputs get 16px text on phones (in `index.css`) so Safari doesn't zoom. Don't
  override it.
- Rows use `flex-wrap`, so their actions drop to a second line instead of
  overflowing.

### Accessibility and test hooks

- Icon-only buttons and repeated per-row buttons have an `aria-label`.
- Errors are `role="alert"` (via `ErrorText`); live status lines are
  `role="status"`.
- Tests find elements by these labels and roles (`[aria-label="Edit Exa"]`,
  `'[role="dialog"] button[type="submit"]'`), not by class names. jsdom tests
  follow `components/CredentialSettings.test.tsx`: `vi.mock("../api/client")`,
  a `QueryClientProvider`, and the `until` and `setValue` helpers.

## Known differences

These are deliberate, or haven't been worth unifying yet:

- The segmented control is written out four times (`McpServerDialog`,
  `DirectoryPicker`, `ThemeToggle`, `InterruptCard`) with the same classes.
  Extract it if a fifth one appears.
- The thread header uses a compact `h-7` raw `<select>` and back link, sized
  for the header; the rest of the app uses `Select` and `h-9` controls.
- Toggle chips have two implementations (`ThreadsPage`, `ModelPicker`'s
  `Chip`).
- The schedule cards on the Scheduled page are hand-written `<article>`
  elements with `Card`'s classes, so they can carry an `aria-label`.
- External actors can only be added and deleted; the API can change them, but
  the client has no update call yet.
