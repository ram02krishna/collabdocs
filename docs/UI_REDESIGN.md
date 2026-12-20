# UI redesign

A full redesign of the web app around a white/gray surface, a single violet accent, and a canvas that
is the primary focus. Backend services are unchanged apart from one backward-compatible protocol
extension (see "Data model").

## What changed

**Design system** (`apps/web/app/globals.css`, `tailwind.config.ts`, `components/ui`)

- Token-driven light and dark themes (RGB triplets so Tailwind alpha works). Accent: violet `#7059F0`.
- Figtree (UI) and Kalam (handwriting font for canvas text) are self-hosted from npm via
  `@fontsource`, so builds never need to reach Google Fonts.
- New primitives: `Tip` (tooltips), `Popover`, `Menu*`, `Switch`, `Segmented`, `Kbd`, `Skeleton`;
  `Button`, `IconButton`, `Modal`, `Avatar`, `Badge` restyled. All previous exports are kept.

**App shell** (`components/AppShell.tsx`)

- Top navigation: sidebar toggle, workspace breadcrumb, search pill (`Ctrl/⌘ K`), page action slot
  (`TopBarActionsPortal`), **New** menu, account menu (theme, sign out).
- Collapsible sidebar (remembered). Pages can call `useShellFocus(true)` to tuck it away; the canvas does.

**Pages**: dashboard (greeting, composer, type filter, generated thumbnails), sign in / register,
document editor (paper sheet, floating formatting toolbar, status/presence/actions in the top nav),
share / history / comments / search / slash menu restyled, error and not-found pages.

**Canvas** (`components/canvas/*`, `lib/canvas/*`)

- Infinite dotted grid; wheel pans, `Ctrl/⌘`+wheel or pinch zooms to the cursor, `Space`/middle-drag/Hand
  tool pans, animated zoom controls, fit-to-content, per-canvas saved view.
- Floating tool dock: select, hand, rectangle, diamond, ellipse, arrow, line, pencil, text, sticky note,
  image, eraser, plus a "keep tool active" lock.
- Selection: click, shift-click, marquee; move (shift = axis lock, alt = duplicate), 8-handle resize
  (shift = proportional, alt = from centre) that works on rotated shapes, rotate handle (shift = 15°),
  line/arrow vertex handles, group resize, smart guides, optional snap-to-grid.
- Contextual toolbar above the selection; properties sidebar (position, fill, stroke, width, dash,
  corner radius, font, size, alignment, text colour, opacity, align/distribute, arrange, lock);
  new shapes inherit the last style you chose.
- Left rail: **Elements** (shapes, flowchart, arrows, text, notes, 60 icons; drag onto the canvas or
  click), **Templates** (flowchart, kanban, mind map, SWOT, user journey, retro, wireframe, brainstorm,
  org chart), **Layers** (select, rename, lock, drag to reorder).
- Images: tool, library button, drag-and-drop of files, or paste (uses the existing presigned upload API).
- Undo/redo (`Ctrl/⌘ Z`, `⇧⌘ Z`), copy/cut/paste (also across tabs), duplicate, nudge, right-click menu,
  keyboard shortcuts dialog (`?`), collaborator cursors and selection outlines.

## Data model (backward compatible)

`packages/crdt` gains element kinds (`diamond`, `line`, `arrow`, `draw`, `shape`, `icon`, `image`) and style
registers (`stroke`, `strokeWidth`, `strokeStyle`, `opacity`, `rotation`, `radius`, `fontSize`,
`fontFamily`, `textAlign`, `color`, `points`, `src`, `locked`, `name`). Missing registers fall back to
defaults on read, so existing documents open unchanged. `packages/shared` (`CANVAS_OP_FIELDS`) accepts the
new fields on the wire; a test asserts it can never drift from the CRDT. Remote values are sanitised
(colours are allow-listed, points are validated, pasted data is whitelisted).

## Dependencies

Added to `apps/web`: `@radix-ui/react-popover`, `@radix-ui/react-tooltip`,
`@radix-ui/react-context-menu`, `@fontsource-variable/figtree`, `@fontsource/kalam`.
Added to the workspace root (dev): `jsdom`, `@testing-library/react`, `@testing-library/dom`.
Run `pnpm install` after pulling.

## Tests

`pnpm test` — 122 tests, including a jsdom suite that drives the real canvas workspace (drawing,
dragging, resizing, rotating, undo/redo, text editing, templates, drag-and-drop, clipboard, read-only
mode) and smoke tests for the shell and dashboard.
