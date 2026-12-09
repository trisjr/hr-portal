// Trang đăng nhập do server dựng: HTML thuần, không script, mọi giá trị chèn vào đều được escape.
import { TOKEN_TTL_MS } from './login-service.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);

// Ba bước của magic link nối thành một "đường tín hiệu": dây liền là đã qua, dây đứt là chưa tới.
// Màu nhấn indigo trùng --primary của web. Chuyển động duy nhất: tín hiệu chạy tới bước hiện tại khi tải trang.
const STYLE = `
:root{color-scheme:light dark;
--paper:#f6f8fc;--surface:#fff;--ink:#0f172a;--muted:#475569;--line:#dbe2ec;--input:#758196;
--signal:#4f46e5;--signal-hover:#4338ca;--signal-ink:#4338ca;--signal-soft:#eef2ff;--halo:rgb(79 70 229/.18);--on-signal:#fff;
--trace:#a5b4fc;--grid:#d5dcea;--error:#dc2626;--error-soft:#fef2f2;--error-halo:rgb(220 38 38/.16);
--mark-gray:#444;--mark-gray-shade:#363636}
@media (prefers-color-scheme:dark){:root{
--paper:#090d16;--surface:#0f172a;--ink:#f1f5f9;--muted:#94a3b8;--line:#1e293b;--input:#64748b;
--signal-hover:#5b52f0;--signal-ink:#a5b4fc;--signal-soft:#1e1b4b;--halo:rgb(129 140 248/.22);
--trace:#4338ca;--grid:#1c2436;--error:#f87171;--error-soft:#450a0a;--error-halo:rgb(248 113 113/.2);
--mark-gray:#9aa3ab;--mark-gray-shade:#7b8289}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;min-height:100dvh;background:var(--paper);color:var(--ink);
font:400 1rem/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;
background:radial-gradient(var(--grid) 1px,transparent 1.5px) 0 0/1.25rem 1.25rem;
-webkit-mask-image:radial-gradient(ellipse 70% 60% at 50% 0,#000,transparent);mask-image:radial-gradient(ellipse 70% 60% at 50% 0,#000,transparent)}
main{max-width:30rem;margin:0 auto;padding:clamp(2rem,9vh,6rem) 1.25rem 2.5rem}
.brand{display:flex;align-items:center;gap:.625rem;font-weight:650;letter-spacing:-.01em;margin:0 0 2.75rem}
.mark{width:1.5rem;height:1.5rem;flex:none}
.mark .gray{fill:var(--mark-gray)}
.mark .gray-shade{fill:var(--mark-gray-shade)}
h1{font-size:clamp(1.75rem,6vw,2.125rem);line-height:1.15;font-weight:700;letter-spacing:-.03em;margin:0 0 .625rem;text-wrap:balance}
.lede{color:var(--muted);margin:0 0 2.5rem;max-width:34ch;text-wrap:pretty}
.steps{list-style:none;margin:0;padding:0}
.step{position:relative;padding:0 0 2rem 3rem}
.step:last-child{padding-bottom:0}
.step::before{content:"";position:absolute;left:calc(.875rem - 1px);top:2.25rem;bottom:.5rem;width:2px;
background:repeating-linear-gradient(to bottom,var(--trace) 0 4px,transparent 4px 9px)}
.step:last-child::before{display:none}
.node{position:absolute;left:0;top:0;width:1.75rem;height:1.75rem;border-radius:.5rem;display:grid;place-items:center;
font-size:.8125rem;font-weight:650;font-variant-numeric:tabular-nums;color:var(--muted);background:var(--paper);border:1.5px solid var(--trace)}
.node svg{width:.875rem;height:.875rem}
.title{display:block;font-weight:600;line-height:1.75rem;color:var(--muted)}
.detail{margin:.125rem 0 0;color:var(--muted);font-size:.9375rem;text-wrap:pretty}
.step[data-state=done]::before{background:var(--signal)}
.step[data-state=done] .node{background:var(--signal);border-color:var(--signal);color:var(--on-signal)}
.step[data-state=active] .title,.step[data-state=error] .title,.step[data-state=error] .detail{color:var(--ink)}
.step[data-state=active] .node{background:var(--signal-soft);border-color:var(--signal);color:var(--signal-ink);box-shadow:0 0 0 4px var(--halo)}
.step[data-state=error] .node{background:var(--error-soft);border-color:var(--error);color:var(--error);box-shadow:0 0 0 4px var(--error-halo)}
.step[data-state=done]:has(+ [data-state=active])::before{transform-origin:top;animation:wire .7s cubic-bezier(.3,.7,.2,1) both}
.step[data-state=active] .node{animation:arrive .5s ease-out .55s both}
@keyframes wire{from{transform:scaleY(0)}}
@keyframes arrive{from{box-shadow:0 0 0 0 var(--halo);transform:scale(.88)}}
form{margin:1rem 0 0}
input[type=email]{display:block;width:100%;height:3rem;padding:0 .875rem;font:inherit;color:var(--ink);background:var(--surface);
border:1px solid var(--input);border-radius:.625rem}
input[type=email]::placeholder{color:var(--muted);opacity:.8}
.button{display:flex;align-items:center;justify-content:center;width:100%;min-height:3rem;margin-top:.75rem;padding:.625rem 1rem;
font:inherit;font-weight:600;color:var(--on-signal);background:var(--signal);border:0;border-radius:.625rem;cursor:pointer;text-decoration:none}
.button:hover{background:var(--signal-hover)}
.button:active{transform:translateY(1px)}
:focus-visible{outline:2px solid var(--signal-ink);outline-offset:2px}
.aside{margin:2.5rem 0 0;padding-top:1.25rem;border-top:1px solid var(--line);color:var(--muted);font-size:.9375rem}
.aside a{color:var(--signal-ink);font-weight:600;text-underline-offset:.2em}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
`;

const CHECK =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';

type StepState = 'done' | 'active' | 'todo' | 'error';
/** `content`: HTML đã dựng sẵn (form, nút); `detail`: chữ thuần, được escape. */
type Step = { state: StepState; title: string; detail?: string; content?: string };

const STATE_LABEL: Record<StepState, string> = { done: 'Done: ', active: 'Current step: ', todo: '', error: 'Error: ' };

function steps(list: Step[]): string {
  const items = list.map((s, i) => {
    const node = s.state === 'done' ? CHECK : s.state === 'error' ? '!' : String(i + 1);
    const current = s.state === 'active' || s.state === 'error' ? ' aria-current="step"' : '';
    const detail = s.detail === undefined ? '' : `<p class="detail">${esc(s.detail)}</p>`;
    return `<li class="step" data-state="${s.state}"${current}><span class="node" aria-hidden="true">${node}</span><span class="title"><span class="sr">${STATE_LABEL[s.state]}</span>${esc(s.title)}</span>${detail}${s.content ?? ''}</li>`;
  });
  return `<ol class="steps" aria-label="Sign-in steps">${items.join('')}</ol>`;
}

const STEP_EMAIL = 'Enter company email';
const STEP_TEAMS = 'Open the HR Portal message in Teams';
const STEP_CONFIRM = 'Confirm sign-in';
const TTL_NOTE = `This link can be used once and expires in ${TOKEN_TTL_MS / 60_000} minutes.`;

// Logo Tenomad, cùng path với BrandMark của web; vạch xám đổi màu theo theme qua --mark-gray.
const MARK = `<svg class="mark" viewBox="0 0 247.49 248.28" aria-hidden="true">\
<path fill="#ffb501" d="M16.75 38.32L16.75 209.96L0.01 190.56L0.01 57.79ZM49.5 0.21L49.5 247.92L32.75 228.51L32.75 19.7ZM214.75 19.67L214.75 228.57L197.81 248.28L197.81 0.03ZM247.49 57.61L247.49 190.47L230.75 209.95L230.75 38.21ZM66 17.98L181.5 151.85L181.5 177.65L66 43.78ZM66 68.69L181.5 202.56L181.5 228.37L66 94.5ZM135.86 98.95L102.91 137.28L91.77 124.37L124.72 86.04ZM156.87 123.31L123.92 161.64L112.8 148.75L145.75 110.42Z"/>\
<path class="gray" d="M198.31 26.29L146.46 86.61L135.32 73.7L198.23 0.52L198.31 0.61ZM92.14 149.81L49.25 199.71L49.25 173.85L81 136.9ZM198.31 75.09L167.48 110.97L156.35 98.08L198.31 49.26ZM113.16 174.17L49.63 248.08L49.25 247.63L49.25 222.69L102.03 161.28Z"/>\
<path class="gray-shade" d="M198.31 26.29L189.81 36.18L189.81 10.31L198.23 0.52L198.31 0.61ZM57.75 189.82L49.25 199.71L49.25 173.85L57.75 163.96ZM198.31 75.09L189.81 84.98L189.81 59.15L198.31 49.26ZM57.75 238.63L49.63 248.08L49.25 247.63L49.25 222.69L57.75 212.8Z"/>\
<path fill="#cc9101" d="M135.86 98.95L141.24 105.19L130.13 118.12L124.75 111.87ZM156.87 123.31L162.26 129.55L151.15 142.47L145.76 136.23ZM114.02 124.35L119.41 130.59L108.29 143.52L102.91 137.28ZM135.04 148.71L140.42 154.95L129.31 167.88L123.92 161.64Z"/>\
</svg>`;

function page(title: string, lede: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>${esc(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="brand">${MARK}HR Portal</p>
<h1>${esc(title)}</h1>
<p class="lede">${esc(lede)}</p>
${body}
</main>
</body>
</html>`;
}

/** Form nhập email; `returnTo` đã qua `safeReturnTo`. */
export function loginPage(returnTo: string): string {
  const form = `<form method="post" action="/auth/request">
<label for="email" class="sr">Company email</label>
<input id="email" name="email" type="email" required autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="name@tenomad.com" autofocus>
<input type="hidden" name="returnTo" value="${esc(returnTo)}">
<button type="submit" class="button">Send link to Teams</button>
</form>`;
  return page(
    'Sign in to HR Portal',
    'Enter your company email and a sign-in link will be sent to your Teams.',
    steps([
      { state: 'active', title: STEP_EMAIL, content: form },
      { state: 'todo', title: STEP_TEAMS },
      { state: 'todo', title: STEP_CONFIRM, detail: TTL_NOTE },
    ]),
  );
}

/** Luôn giống nhau, dù email có trong hệ thống hay không. */
export function requestedPage(): string {
  return page(
    'Check Teams',
    'If your email is registered, a sign-in link has been sent to your Teams.',
    steps([
      { state: 'done', title: STEP_EMAIL },
      { state: 'active', title: STEP_TEAMS, detail: 'Look for the message titled “Sign in to HR Portal” and click Sign in.' },
      { state: 'todo', title: STEP_CONFIRM, detail: TTL_NOTE },
    ]) + '<p class="aside">Didn’t receive a message after a few minutes? <a href="/dang-nhap">Resend link</a></p>',
  );
}

/** Trang trung gian của link: phải bấm nút mới dùng token, để trình xem trước link của Teams không dùng mất. */
export function verifyPage(token: string, returnTo: string): string {
  const form = `<form method="post" action="/auth/verify">
<input type="hidden" name="token" value="${esc(token)}">
<input type="hidden" name="returnTo" value="${esc(returnTo)}">
<button type="submit" class="button">Sign in</button>
</form>`;
  return page(
    'Sign in to HR Portal',
    'Click Sign in to open HR Portal in this browser.',
    steps([
      { state: 'done', title: STEP_EMAIL },
      { state: 'done', title: STEP_TEAMS },
      { state: 'active', title: STEP_CONFIRM, content: form },
    ]),
  );
}

export function invalidLinkPage(): string {
  return page(
    'Unable to sign in',
    'This link is invalid or has expired.',
    steps([
      { state: 'done', title: STEP_EMAIL },
      { state: 'done', title: STEP_TEAMS },
      {
        state: 'error',
        title: STEP_CONFIRM,
        detail: `${TTL_NOTE} Request a new link to sign in again.`,
        content: '<a class="button" href="/dang-nhap">Request new link</a>',
      },
    ]),
  );
}
