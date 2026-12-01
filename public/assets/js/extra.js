// Page shells for screens that load their content from the API.
const basePage = Scriptly.page;
const asyncPages = new Set(['dashboard', 'courses', 'course', 'lesson', 'practice', 'community', 'messages', 'profile', 'instructor', 'admin', 'assignments', 'notifications', 'settings', 'bookmarks']);
const pageNames = {
  dashboard: 'Dashboard',
  courses: 'Courses',
  course: 'Course overview',
  lesson: 'Learn',
  practice: 'Practice lab',
  community: 'Community',
  messages: 'Messages',
  profile: 'Your profile',
  instructor: 'Instructor studio',
  admin: 'Admin console',
  assignments: 'Projects & quizzes',
  notifications: 'Notifications',
  settings: 'Settings',
  bookmarks: 'Saved lessons'
};

const allSidebarLinks = [
  ['index.html','Dashboard'],['courses.html','Courses'],['practice.html','Practice lab'],
  ['assignments.html','Projects & quizzes'],['community.html','Community'],['messages.html','Messages'],['profile.html','Profile']
];
window.scriptlySidebarForPage = (name, user) => {
  const roleLinks = [
    ...(user?.role === 'instructor' || user?.role === 'admin' ? [['instructor.html','Teach']] : []),
    ...(user?.role === 'admin' ? [['admin.html','Admin']] : [])
  ];
  const allowed = [...allSidebarLinks, ...roleLinks];
  return { primary: allowed, more: [] };
};

Scriptly.page = function (name) {
  if (name === 'login' || name === 'signup') { renderAuthPage(name); refreshFooter(name); return; }
  if (name === 'reset-password') { renderResetPage(); refreshFooter(name); return; }
  if (!asyncPages.has(name)) return basePage(name);

  const title = pageNames[name];
  window.ScriptlyCurrentPage = name;
  const { primary: links } = window.scriptlySidebarForPage(name, null);
  const loading = {
    dashboard: 'Loading your learning space…',
    courses: 'Loading learning paths…',
    course: 'Loading course details…',
    lesson: 'Loading your lesson…',
    practice: 'Preparing your practice challenge…',
    community: 'Loading your learner community…',
    messages: 'Loading your messages…',
    profile: 'Loading your learning record…',
    instructor: 'Checking teaching access…',
    admin: 'Checking administrator access…',
    assignments: 'Loading projects and quizzes…',
    notifications: 'Loading your notifications…',
    settings: 'Loading your preferences…',
    bookmarks: 'Loading saved lessons…'
  };
  document.querySelector('#app').innerHTML = `<div class="layout"><aside class="side"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><nav class="nav" aria-label="Main navigation">${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav></aside><main class="main"><header class="top"><span>Learning space / ${title}</span><span>Loading account…</span></header><div class="content"><p class="page-loading" role="status" aria-live="polite">${loading[name]}</p></div><footer class="site-footer"></footer></main></div>`;
  document.querySelectorAll('.side .nav a').forEach((link) => {
    if (link.getAttribute('href') === `${name}.html` || (name === 'dashboard' && link.getAttribute('href') === 'index.html')) {
      link.classList.add('on');
      link.setAttribute('aria-current', 'page');
    }
  });
};

function renderAuthPage(mode) {
  const signingUp = mode === 'signup';
  const content = signingUp
    ? `<label for="auth-name">Your name</label><input id="auth-name" class="field" autocomplete="name" required><label for="auth-account-type">Account type</label><select id="auth-account-type" class="field" name="accountType"><option value="student">Student</option><option value="admin">Administrator (invite required)</option></select><div id="admin-invite-row" hidden><label for="auth-admin-invite">Administrator invite</label><input id="auth-admin-invite" class="field" autocomplete="off"></div>`
    : '';
  document.querySelector('#app').innerHTML = `<main class="auth-page"><header class="auth-header"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><a href="courses.html">Explore courses</a></header><section class="auth-card"><div class="k">${signingUp ? 'GET STARTED' : 'WELCOME BACK'}</div><h1 class="title">${signingUp ? 'Create your account' : 'Sign in to Scriptly'}</h1><p class="muted auth-intro">${signingUp ? 'Create an account to save progress and join the learner community.' : 'Continue your learning journey.'}</p><form class="auth-form" id="auth-form"><label for="auth-email">Email address</label><input id="auth-email" class="field" type="email" autocomplete="email" placeholder="you@example.com" required>${content}<label for="auth-password">Password</label><input id="auth-password" class="field" type="password" autocomplete="${signingUp ? 'new-password' : 'current-password'}" minlength="8" placeholder="At least 8 characters" required>${signingUp ? '' : '<p class="auth-help"><a href="reset-password.html">Forgot your password?</a></p>'}<button class="btn auth-submit" type="submit">${signingUp ? 'Create account' : 'Sign in'}</button><p class="auth-error" id="auth-message" role="status" aria-live="polite"></p></form><p class="auth-switch">${signingUp ? `Already have an account? <a href="login.html${location.search}">Sign in</a>` : `New to Scriptly? <a href="signup.html${location.search}">Create an account</a>`}</p><p class="auth-note">Account and learning data are stored by this local demo.</p></section></main>`;
  const role = document.querySelector('#auth-account-type');
  role?.addEventListener('change', () => { document.querySelector('#admin-invite-row').hidden = role.value !== 'admin'; });
  document.querySelector('#auth-form').addEventListener('submit', (event) => handleAuth(event, mode));
}

function renderResetPage() {
  const token = new URLSearchParams(location.search).get('token') || '';
  document.querySelector('#app').innerHTML = `<main class="auth-page"><header class="auth-header"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><a href="login.html">Back to sign in</a></header><section class="auth-card"><div class="k">ACCOUNT RECOVERY</div><h1 class="title">Reset your password</h1><form class="auth-form" id="reset-request-form" ${token ? 'hidden' : ''}><p class="muted">Enter your account email. In this local demo, a reset link is shown here; a hosted deployment needs an email delivery provider.</p><label for="reset-email">Email address</label><input class="field" id="reset-email" type="email" required><button class="btn auth-submit">Create reset link</button><p id="reset-request-message" role="status" aria-live="polite"></p></form><form class="auth-form" id="reset-password-form" ${token ? '' : 'hidden'}><input type="hidden" name="token" value="${safeAuth(token)}"><label for="reset-password">New password</label><input class="field" id="reset-password" name="password" type="password" minlength="8" autocomplete="new-password" required><button class="btn auth-submit">Save new password</button><p id="reset-password-message" role="status" aria-live="polite"></p></form></section></main>`;
  document.querySelector('#reset-request-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const output = document.querySelector('#reset-request-message');
    try {
      const response = await fetch('/api/password/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.elements['reset-email'].value }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not request a reset link. Please try again later.');
      output.textContent = result.message || 'Check your email for recovery instructions.';
      if (result.resetUrl) output.innerHTML += ` <a href="${safeAuth(result.resetUrl)}">Open local reset link</a>`;
    } catch (error) { output.textContent = error.message || 'Could not request a reset link. Check that the server is running.'; }
  });
  document.querySelector('#reset-password-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const output = document.querySelector('#reset-password-message');
    try { const response = await fetch('/api/password/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: form.elements.token.value, password: form.elements.password.value }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); location.href = 'dashboard.html'; }
    catch (error) { output.textContent = error.message || 'Could not reset the password.'; }
  });
}

function safeAuth(value) { return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }

async function handleAuth(event, mode) {
  event.preventDefault(); const form = event.currentTarget; const message = form.querySelector('#auth-message'); const submit = form.querySelector('[type="submit"]');
  const payload = { email: form.querySelector('#auth-email').value, password: form.querySelector('#auth-password').value };
  if (mode === 'signup') {
    payload.name = form.querySelector('#auth-name').value;
    payload.accountType = form.elements.accountType.value;
    if (payload.accountType === 'admin') payload.adminInvite = form.querySelector('#auth-admin-invite').value;
  }
  submit.disabled = true; message.textContent = ''; submit.textContent = mode === 'signup' ? 'Creating account…' : 'Signing in…';
  try {
    const response = await fetch(`/api/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
    const next = new URLSearchParams(location.search).get('next'); let destination = result.user?.role === 'admin' ? 'admin.html' : result.user?.role === 'instructor' ? 'instructor.html' : 'dashboard.html';
    if (next) { try { const target = new URL(next, location.href); if (target.origin === location.origin && target.pathname.endsWith('.html')) destination = `${target.pathname.slice(1)}${target.search}${target.hash}`; } catch { /* Keep the learner dashboard. */ } }
    location.href = destination;
  } catch (error) { message.textContent = error.message === 'Failed to fetch' ? 'Cannot reach Scriptly. Check that the local server is running.' : error.message; submit.disabled = false; submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in'; }
}





