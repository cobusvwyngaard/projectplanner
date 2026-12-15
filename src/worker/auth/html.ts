// The small server-rendered pages (login, consent, errors) share this shell:
// inline styles, at most one same-origin script, no external resources, light
// and dark. The colours are the planner's design tokens (src/app/styles.css),
// copied here because these pages are not served with the app's stylesheet.

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape text for use in HTML content and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

const STYLE = `
:root {
  color-scheme: light dark;
  --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-display: ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bg: #fbf1f4; --canvas-dot: #e3cbd5; --surface: #fffcfd; --surface-2: #f7eaef;
  --border: #ead6de; --border-input: #9c7f8c;
  --ink: #2b1d24; --ink-2: #5f4954; --ink-3: #76616b;
  --accent-fill: #b0306a; --accent-hover: #982659; --on-accent: #ffffff; --focus: #b0306a;
  --danger: #c0262d; --danger-soft: #fde4e3; --danger-ink: #a51f25;
  --warning-soft: #fdebcf; --warning-ink: #8f4206;
  --shadow-md: 0 6px 16px -4px rgba(74, 20, 44, 0.12), 0 2px 4px rgba(74, 20, 44, 0.05);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1a1418; --canvas-dot: #3a2d34; --surface: #231b20; --surface-2: #2c2228;
    --border: #3b2e35; --border-input: #8a7480;
    --ink: #f6eaf0; --ink-2: #cfbcc5; --ink-3: #a8949e;
    --accent-fill: #e8689f; --accent-hover: #f28fb8; --on-accent: #24101a; --focus: #ef7fae;
    --danger: #ff8a85; --danger-soft: #4a1d1f; --danger-ink: #ffaaa6;
    --warning-soft: #45301a; --warning-ink: #f7c387;
    --shadow-md: 0 6px 16px -4px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.04);
  }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; }
body {
  min-height: 100vh; min-height: 100dvh; display: grid; place-items: center;
  padding: 32px 20px; color: var(--ink);
  background-color: var(--bg); background-image: radial-gradient(var(--canvas-dot) 1px, transparent 1.2px);
  background-size: 22px 22px;
  font: 15px/22px var(--font-sans);
  -webkit-text-size-adjust: 100%; -webkit-font-smoothing: antialiased;
}
main {
  width: 100%; max-width: 400px; display: flex; flex-direction: column; gap: 16px;
}
.card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
  padding: 24px; box-shadow: var(--shadow-md);
}
main.plain { align-items: stretch; gap: 24px; }
.head { display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; }
.head p { margin: 0; }
.mark { width: 40px; height: 40px; }
main.plain .mark { width: 52px; height: 52px; }
.mark-bg { fill: var(--accent-fill); }
.mark-fg { fill: none; stroke: var(--on-accent); stroke-width: 1.75; stroke-linecap: round; }
h1 { font: 700 22px/28px var(--font-display); letter-spacing: -0.01em; margin: 0; }
main.plain h1 { font-size: 30px; line-height: 36px; }
p { margin: 0; }
.muted { color: var(--ink-2); }
.small { font-size: 13px; line-height: 18px; }
form { display: flex; flex-direction: column; gap: 16px; }
.field { display: flex; flex-direction: column; gap: 6px; }
label { font-size: 13px; line-height: 18px; font-weight: 600; color: var(--ink-2); }
.phrase-row { display: flex; gap: 8px; align-items: stretch; }
.phrase-input {
  flex: 1 1 auto; min-width: 0; height: 44px; font: inherit; font-size: 16px; padding: 0 12px; border-radius: 10px;
  border: 1px solid var(--border-input); background: var(--surface); color: var(--ink);
}
.phrase-input:focus { outline: 2px solid var(--focus); outline-offset: 2px; }
.phrase-input[aria-invalid="true"] { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
.phrase-toggle { flex: none; width: auto; margin-top: 0; padding: 0 14px; font-size: 14px; }
button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; min-height: 44px; padding: 0 18px; border: 1px solid var(--accent-fill); border-radius: 12px;
  font: inherit; font-size: 15px; font-weight: 600; background: var(--accent-fill); color: var(--on-accent); cursor: pointer;
}
button:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.secondary { background: var(--surface); color: var(--ink); border-color: var(--border); }
button.secondary:hover { background: var(--surface-2); }
.icon { flex: none; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.actions { display: flex; gap: 12px; flex-wrap: wrap-reverse; }
.actions button { flex: 1 1 140px; }
.notice { display: flex; align-items: flex-start; gap: 10px; border-radius: 12px; padding: 10px 14px; }
.error { background: var(--danger-soft); color: var(--danger-ink); }
.warning { background: var(--warning-soft); color: var(--warning-ink); }
.foot { display: flex; gap: 6px; align-items: center; justify-content: center; text-align: center; color: var(--ink-3); font-size: 12px; line-height: 16px; }
.foot .icon { width: 14px; height: 14px; }
strong { overflow-wrap: anywhere; }
`;

/** The planner's logo mark, drawn inline so no file has to be fetched. */
export const LOGO = `<svg class="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect class="mark-bg" x="2" y="2" width="20" height="20" rx="6"/><path class="mark-fg" d="M15 22v-4a3 3 0 0 1 3-3h4"/><path class="mark-fg" d="M7 8h8M7 12h5"/></svg>`;

/** The page's two layouts: a card holding everything, or a plain column whose body draws its own card. */
export type PageLayout = "card" | "plain";

/** A complete page. `body` must already be escaped HTML. */
export function renderPage(title: string, body: string, script = "", layout: PageLayout = "card"): string {
  return `<!doctype html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
${script}
</head>
<body>
<main class="${layout}">
${layout === "card" ? LOGO : ""}
${body}
</main>
</body>
</html>
`;
}

/** A page with a heading and one paragraph, for errors. */
export function renderMessagePage(title: string, message: string): string {
  return renderPage(title, `<h1>${escapeHtml(title)}</h1>\n<p class="muted">${escapeHtml(message)}</p>`);
}
