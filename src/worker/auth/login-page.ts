// The phrase page (SPEC 3.1): one field, one button, no usernames, no email,
// no reset. Every failure, lockouts included, shows the same message.

import { LOGO, escapeHtml, renderPage } from "./html";

export const LOGIN_FAILED_MESSAGE = "That didn't work. Check your phrase and try again in a little while.";

const ALERT_ICON = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>`;
const EYE_ICON = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const LOCK_ICON = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;

export function renderLoginPage(options: { next: string; failed: boolean }): string {
  const error = options.failed
    ? `<p class="notice error" role="alert">${ALERT_ICON}<span>${escapeHtml(LOGIN_FAILED_MESSAGE)}</span></p>\n`
    : "";
  const invalid = options.failed ? ` aria-invalid="true"` : "";
  return renderPage(
    "Sign in · Shared Planner",
    `<div class="head">
${LOGO}
<h1>Shared Planner</h1>
<p class="muted">Welcome back.</p>
</div>
<form method="post" action="/login" class="card">
${error}<input type="hidden" name="next" value="${escapeHtml(options.next)}">
<div class="field">
<label for="phrase">Enter your phrase</label>
<div class="phrase-row">
<input id="phrase" name="phrase" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" autofocus required class="phrase-input"${invalid}>
<button type="button" id="show-phrase" class="secondary phrase-toggle" aria-pressed="false" aria-label="Show phrase" hidden>${EYE_ICON}<span>Show</span></button>
</div>
</div>
<button type="submit">Sign in</button>
</form>
<p class="foot">${LOCK_ICON}<span>A private planner. Only its members can sign in.</span></p>`,
    `<script src="/login.js" defer></script>`,
    "plain",
  );
}

const MAX_NEXT_LENGTH = 2048;

/**
 * A safe place to go after signing in: a path on this site ("/..."), never
 * another origin ("//host", "/\host"). Control characters and backslashes
 * are refused anywhere, because browsers drop or reinterpret them. Anything
 * else becomes "/".
 */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_NEXT_LENGTH) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return "/";
  return value;
}
