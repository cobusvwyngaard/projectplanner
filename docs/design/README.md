# docs/design: the Shared Planner redesign

A handoff from the design canvas "Shared Planner redesign" (Dec 2026) to Claude Code.

## How to use it

1. Open Claude Code in this repo.
2. Paste in the prompt from `PROMPT.md` (everything below its line), or say:
   "Read docs/design/PROMPT.md and do what it says."
3. When it's done, open the app on your laptop and phone in light and dark, and compare it with the pictures in `screens/`.

## What's here

| File | What it is |
|---|---|
| `PROMPT.md` | The all-in-one instructions for Claude Code |
| `notes.md` | What changed on each screen and why, plus the decisions that must not change |
| `tokens.css` | Colours, type, spacing, radii, shadows and motion as CSS variables, plus a block that maps the old variable names onto the new ones |
| `icons.tsx` | Drop-in replacement for `src/app/components/icons.tsx` (keeps every export, adds new icons) |
| `reference-components.css` | Component styles from the canvas, for exact values |
| `screens/` | One picture per screen, light and dark (desktop 1440 px; phone 390 px at 2×) |
| `reference-html/` | The same screens as static HTML, for exact structure and sizes |

The canvas stays the source of truth. If you change it, export again rather than editing these files by hand.
