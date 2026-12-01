// Browser-side API integration for the static page templates.
const api = async (url, options = {}) => {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
};
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function addEditorGutter(editor) {
  if (!editor || editor.parentElement?.classList.contains('editor-with-gutter')) return;
  const wrapper = document.createElement('div'); wrapper.className = 'editor-with-gutter'; wrapper.hidden = editor.hidden; editor.hidden = false;
  const gutter = document.createElement('pre'); gutter.className = 'editor-line-numbers'; gutter.setAttribute('aria-hidden', 'true');
  const highlight = document.createElement('pre'); highlight.className = 'editor-highlight'; highlight.setAttribute('aria-hidden', 'true'); const code = document.createElement('code'); highlight.append(code);
  editor.before(wrapper); wrapper.append(gutter, highlight, editor);
  const update = () => {
    gutter.textContent = Array.from({ length: Math.max(1, editor.value.split('\n').length) }, (_, index) => index + 1).join('\n'); gutter.scrollTop = editor.scrollTop;
    const tokens = /\/\/[^\n]*|\/(?:\\.|[^\/\\\n])+\/[gimsuy]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)\b|\b\d+(?:\.\d+)?\b/g;
    let output = '', cursor = 0; for (const match of editor.value.matchAll(tokens)) { output += safe(editor.value.slice(cursor, match.index)); const kind = match[0].startsWith('//') ? 'comment' : /^['"`]/.test(match[0]) ? 'string' : /^\d/.test(match[0]) ? 'number' : 'keyword'; output += `<span class="syntax-${kind}">${safe(match[0])}</span>`; cursor = match.index + match[0].length; } code.innerHTML = output + safe(editor.value.slice(cursor)) + (editor.value.endsWith('\n') ? ' ' : '');
    highlight.scrollTop = editor.scrollTop; highlight.scrollLeft = editor.scrollLeft;
  };
  editor.refreshLineNumbers = update;
  editor.addEventListener('input', update); editor.addEventListener('scroll', update); update();
}
const announce = (message, host = document.querySelector('.content')) => {
  if (!host) return;
  let region = host.querySelector('[data-feedback-region]');
  if (!region) { region = document.createElement('p'); region.dataset.feedbackRegion = ''; region.setAttribute('role', 'status'); region.setAttribute('aria-live', 'polite'); host.prepend(region); }
  region.textContent = message;
};
function showToast(message) {
  let toast = document.querySelector('#scriptly-toast');
  if (!toast) { toast = document.createElement('div'); toast.id = 'scriptly-toast'; toast.className = 'scriptly-toast'; toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite'); document.body.append(toast); }
  toast.textContent = message; toast.classList.add('is-visible'); clearTimeout(window.scriptlyToastTimer); window.scriptlyToastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3200);
}
function runCodeInSandbox(source, output, button, onComplete) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = 'Isolated code runner';
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;bottom:0;border:0;opacity:0;pointer-events:none';
  frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src 'none'; media-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"><script>
    (() => {
      const key = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16)).join('');
      const send = (type, value = '') => parent.postMessage({ scriptlyRunner: true, key, type, value }, '*');
      addEventListener('message', async event => {
        if (event.source !== parent || event.data?.type !== 'run' || event.data?.key !== key) return;
        const format = value => { if (typeof value === 'string') return value; try { return JSON.stringify(value) ?? String(value); } catch { return String(value); } };
        const localConsole = Object.freeze(Object.fromEntries(['log','info','warn','error','debug'].map(method => [method, (...values) => send('log', values.map(format).join(' '))])));
        try { await new Function('console', 'return (async () => {' + event.data.source + '\\n})()')(localConsole); send('done', 'Execution complete.'); }
        catch (error) { send('error', error && error.message ? error.message : String(error)); }
      });
      send('ready');
    })();
  </script>`;
  const lines = [];
  let key = '', finished = false;
  const finish = (message) => {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    window.removeEventListener('message', onMessage);
    frame.remove();
    button.disabled = false;
    button.textContent = 'Run code';
    if (message) lines.push(message);
    output.textContent = lines.length ? lines.join('\n').slice(0, 10000) : 'No console output. The code ran successfully.';
    if (onComplete) onComplete({ message, lines: lines.slice(0, -1) });
  };
  const onMessage = (event) => {
    const data = event.data;
    if (event.source !== frame.contentWindow || !data?.scriptlyRunner) return;
    if (data.type === 'ready' && !key) { key = data.key; frame.contentWindow.postMessage({ type: 'run', key, source: String(source) }, '*'); return; }
    if (!key || data.key !== key) return;
    if (data.type === 'log') { if (lines.length < 200) lines.push(String(data.value)); }
    else if (data.type === 'error') finish(`Error: ${data.value}`);
    else if (data.type === 'done') finish(data.value);
    if (!finished) output.textContent = lines.length ? lines.join('\n').slice(0, 10000) : 'Running your code…';
  };
  window.addEventListener('message', onMessage);
  const timeout = setTimeout(() => finish('Stopped after 2 seconds. Check for a loop that never ends.'), 2000);
  button.disabled = true;
  button.textContent = 'Running…';
  output.textContent = 'Running your code…';
  document.body.append(frame);
}

window.runCode = function (editorSelector = '#practice-code', outputSelector = '#practice-output', button, onComplete, sourceOverride) {
  const editor = document.querySelector(editorSelector);
  const output = document.querySelector(outputSelector);
  if (editor && output && button) runCodeInSandbox(sourceOverride ?? editor.value, output, button, onComplete);
};
const appContent = () => document.querySelector('#app .content');
const courseOutlineFallback = {
  'javascript-foundations': { level: 'beginner', chapters: [
    ['Values and variables', ['Values, types, and expressions', 'Declaring variables with const and let', 'Operators and type conversion']],
    ['Decisions and repetition', ['Comparisons and truthy values', 'Conditional branches', 'Loops and iteration']],
    ['Functions and collections', ['Function inputs and return values', 'Arrays and array methods', 'Objects and nested data']]
  ] },
  browser: { level: 'intermediate', chapters: [
    ['The browser document', ['Selecting and updating elements', 'DOM structure and attributes', 'Forms and validation']],
    ['Events and interface state', ['Event listeners and event objects', 'Delegation and propagation', 'Managing interface state']],
    ['Browser storage and APIs', ['Local storage safely', 'Working with JSON', 'Browser APIs and permissions']]
  ] },
  async: { level: 'advanced', chapters: [
    ['Asynchronous JavaScript', ['Promises and lifecycle', 'async and await', 'Errors and retries']],
    ['Data and architecture', ['Fetch and HTTP responses', 'Modules and boundaries', 'Caching and data flow']],
    ['Testing and shipping', ['Unit testing fundamentals', 'Debugging and performance', 'Deploying a small application']]
  ] }
};

const previousPage = Scriptly.page;
Scriptly.page = function (name) {
  previousPage(name);
  document.querySelector('.layout')?.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main-content">Skip to content</a>');
  const main = document.querySelector('.layout > .main'); if (main) main.id = 'main-content';
  document.querySelector('.side .nav')?.setAttribute('aria-label', 'Main navigation');
  installMobileNav();
  refreshFooter(name);
  refreshAccountHeader();
  enhancePage(name);
};

function installMobileNav() {
  const side = document.querySelector('.layout > .side');
  const nav = side?.querySelector('.nav');
  if (!side || !nav || side.querySelector('.mobile-nav-toggle')) return;
  nav.id = 'primary-navigation';
  const toggle = document.createElement('button');
  toggle.className = 'mobile-nav-toggle';
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', nav.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.textContent = 'Menu';
  side.insertBefore(toggle, nav);
  toggle.addEventListener('click', () => {
    const isOpen = side.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.textContent = isOpen ? 'Close menu' : 'Menu';
  });
  nav.addEventListener('click', (event) => {
    if (!event.target.closest('a')) return;
    side.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = 'Menu';
  });
}

function refreshFooter(name) {
  const root = document.querySelector('#app');
  if (!root) return;
  const layout = root.querySelector(':scope > .layout');
  const page = root.querySelector(':scope > .auth-page, :scope > .community-public');
  let footer = root.querySelector(':scope > .site-footer') || layout?.querySelector('.site-footer') || page?.querySelector('.site-footer');
  if (!footer) {
    footer = document.createElement('footer');
    root.append(footer);
  }
  footer.className = 'site-footer';
  footer.innerHTML = `<div class="footer-brand"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><p>Learn JavaScript by making things and understanding how they work.</p><small>© 2026 Scriptly</small><div class="footer-legal"><a href="privacy.html">Privacy</a><span aria-hidden="true">·</span><a href="terms.html">Terms</a></div></div><div class="footer-navigation"><nav class="footer-links footer-row-explore" aria-label="Explore"><h2>Explore</h2><a href="courses.html">Courses</a><a href="practice.html">Practice lab</a><a href="community.html">Community</a><a href="assignments.html">Projects &amp; quizzes</a></nav><nav class="footer-links footer-row-support" aria-label="Support"><h2>Support</h2><a href="about.html">Our method</a><a href="help.html">Help center</a><a href="contact.html#contact">Contact</a></nav></div>`;
  if (layout) layout.after(footer);
  else if (page) page.after(footer);
}

async function refreshAccountHeader() {
  const top = document.querySelector('.top');
  if (!top) return;
  if (!top.querySelector('#global-search')) {
    top.insertAdjacentHTML('beforeend', '<div class="global-search-wrap"><label class="sr-only" for="global-search">Search JavaScript lessons</label><input id="global-search" class="field global-search" type="search" placeholder="Search lessons…" autocomplete="off" aria-controls="global-search-results" aria-expanded="false"><div id="global-search-results" class="global-search-results" role="listbox" hidden></div></div>');
    const search = top.querySelector('#global-search'), results = top.querySelector('#global-search-results'); let timer;
    search.addEventListener('input', () => { clearTimeout(timer); const query = search.value.trim(); if (query.length < 2) { results.hidden = true; search.setAttribute('aria-expanded', 'false'); return; } timer = setTimeout(async () => { try { const data = await api(`/api/search?q=${encodeURIComponent(query)}`); if (search.value.trim() !== query) return; results.innerHTML = data.results.map((item) => `<a role="option" href="lesson.html?course=${encodeURIComponent(item.courseId)}&lesson=${encodeURIComponent(item.lessonId)}"><b>${safe(item.lessonTitle)}</b><small>${safe(item.courseTitle)} · ${safe(item.level)}</small></a>`).join('') || '<p class="muted">No matching lessons.</p>'; results.hidden = false; search.setAttribute('aria-expanded', 'true'); } catch { results.innerHTML = '<p class="muted">Search is unavailable right now.</p>'; results.hidden = false; } }, 180); });
    search.addEventListener('keydown', (event) => { if (event.key === 'Escape') { results.hidden = true; search.setAttribute('aria-expanded', 'false'); } if (event.key === 'Enter') results.querySelector('a')?.click(); });
    document.addEventListener('click', (event) => { if (!event.target.closest('.global-search-wrap')) { results.hidden = true; search.setAttribute('aria-expanded', 'false'); } });
  }
  const spans = top.querySelectorAll(':scope > span');
  const account = spans[spans.length - 1] || top.appendChild(document.createElement('span'));
  account.classList.add('top-account-slot');
  if (spans.length > 1) spans[0].classList.add('top-crumb');
  try {
    const { user, settings } = await api('/api/me');
    const activeSettings = { ...(settings || {}) };
    if (typeof activeSettings.darkMode !== 'boolean') { try { activeSettings.darkMode = localStorage.getItem('scriptly-dark-mode') !== 'false'; } catch { activeSettings.darkMode = true; } }
    applyPreferences(activeSettings);
    document.body.classList.toggle('is-signed-in', Boolean(user));
    const sideNav = document.querySelector('.side .nav');
    if (sideNav) {
      const currentPage = window.ScriptlyCurrentPage || location.pathname.split('/').pop()?.replace('.html','') || 'dashboard';
      const { primary } = window.scriptlySidebarForPage(currentPage, user);
      const activePath = (location.pathname.split('/').pop() || 'index.html') === 'course.html' ? 'courses.html' : (location.pathname.split('/').pop() || 'index.html');
      sideNav.innerHTML = primary.map(([href, label]) => `<a href="${href}">${label}</a>`).join('');
      sideNav.setAttribute('aria-label', 'Main navigation');
      sideNav.querySelectorAll('a').forEach((link) => { if (link.getAttribute('href') === activePath) { link.classList.add('on'); link.setAttribute('aria-current', 'page'); } });
    }
    account.innerHTML = user
      ? `<nav class="top-account" aria-label="Account"><button class="header-icon-button" type="button" data-theme-toggle aria-label="Switch to ${activeSettings.darkMode ? 'light' : 'dark'} mode" title="Switch to ${activeSettings.darkMode ? 'light' : 'dark'} mode">${themeIcon(activeSettings.darkMode)}</button><a class="header-icon-button header-notifications" href="notifications.html" aria-label="Notifications" title="Notifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="notification-badge" hidden></span></a><a class="top-account-name" href="profile.html">${safe(user.name)}</a><button class="text-button" data-header-signout type="button">Sign out</button></nav>`
      : `<nav class="top-account" aria-label="Account"><a href="login.html">Log in</a><a href="signup.html">Sign up</a></nav>`;
    account.querySelector('[data-theme-toggle]')?.addEventListener('click', async (event) => {
      const darkMode = document.body.classList.contains('theme-light');
      activeSettings.darkMode = darkMode;
      try { localStorage.setItem('scriptly-dark-mode', String(darkMode)); } catch { /* Theme still applies for this page. */ }
      applyPreferences(activeSettings);
      const button = event.currentTarget; button.innerHTML = themeIcon(darkMode); button.setAttribute('aria-label', `Switch to ${darkMode ? 'light' : 'dark'} mode`); button.title = `Switch to ${darkMode ? 'light' : 'dark'} mode`;
      if (user) { try { const result = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ darkMode }) }); Object.assign(activeSettings, result.settings); } catch (error) { showToast(`Theme changed here, but could not sync: ${error.message}`); } }
    });
    if (user) updateHeaderNotificationCount(account);
    account.querySelector('[data-header-signout]')?.addEventListener('click', async () => {
      try { await api('/api/logout', { method: 'POST', body: '{}' }); location.href = 'index.html'; }
      catch (error) { showToast(error.message); }
    });
  } catch { account.textContent = 'Account status unavailable'; }
}

function themeIcon(darkMode) { return darkMode ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z"/></svg>'; }
async function updateHeaderNotificationCount(account) { try { const { notifications } = await api('/api/notifications'); const count = notifications.filter((item) => !item.read).length; const link = account.querySelector('.header-notifications'), badge = link?.querySelector('.notification-badge'); if (!link || !badge) return; badge.hidden = !count; badge.textContent = count > 99 ? '99+' : String(count); link.setAttribute('aria-label', count ? `Notifications, ${count} unread` : 'Notifications'); } catch { /* Keep the header usable if notifications are temporarily unavailable. */ } }

async function enhancePage(name) {
  const content = appContent();
  if (!content) return;
  if (name === 'courses') return loadCourses(content);
  if (name === 'course') return loadCourse(content);
  if (name === 'dashboard') return loadDashboard(content);
  if (name === 'lesson') return loadLessonContent(content);
  if (name === 'practice') return loadPractice(content);
  if (name === 'community') return loadCommunityPage(content);
  if (name === 'messages') return loadMessagesPage(content);
  if (name === 'assignments') return loadAssignments(content);
  if (name === 'notifications') return loadNotifications(content);
  if (name === 'profile') return loadProfile(content);
  if (name === 'settings') return loadSettings(content);
  if (name === 'bookmarks') return loadBookmarks(content);
  if (name === 'login' || name === 'signup') {
    const note = content.querySelector('.auth-note');
    if (note) note.textContent = name === 'login' ? 'No demo account is pre-created. Create an account first, then sign in with that same email and password.' : 'Your account is saved by this local demo so you can sign in again later.';
  }
  if (name === 'instructor' || name === 'admin') return loadRestrictedPage(name, content);
}

async function loadRestrictedPage(name, content) {
  try {
    const { user } = await api('/api/me');
    const needed = name === 'admin' ? 'admin' : 'instructor';
    if (!user || (user.role !== needed && user.role !== 'admin')) {
      content.innerHTML = `<div class="k">RESTRICTED AREA</div><h1 class="title">${name === 'admin' ? 'Admin console' : 'Instructor studio'}</h1><div class="role-notice">${user ? 'This account does not have access to this workspace.' : 'Sign in with an instructor account to access this workspace.'}</div><p><a class="btn" href="${user ? 'dashboard.html' : 'login.html'}">${user ? 'Return to dashboard' : 'Sign in'}</a></p>`;
      return;
    }
    if (name === 'admin') return renderAdminUsers(content);
    return renderInstructorSubmissions(content);
  } catch (error) { showPageError(content, error); }
}

async function renderInstructorSubmissions(content) {
  const { submissions } = await api('/api/instructor/submissions');
  content.innerHTML = `<div class="k">TEACHING WORKSPACE</div><h1 class="title">Assignment submissions</h1>${submissions.length ? submissions.map((item) => `<article class="card"><h3>${safe(item.assignmentTitle)}</h3><p>${safe(item.learnerName)} · ${safe(item.learnerEmail)}</p>${item.url ? `<p><a href="${safe(item.url)}" target="_blank" rel="noopener">Open project link</a></p>` : ''}${item.notes ? `<p>${safe(item.notes)}</p>` : ''}<p class="tag">${safe(item.status)}${item.score !== null ? ` · ${item.score}/100` : ''}</p><form class="grade-form" data-grade="${item.id}"><label>Score<input class="field" type="number" name="score" min="0" max="100" value="${item.score ?? ''}" required></label><label>Feedback<textarea class="editor" name="feedback" style="height:90px" required>${safe(item.feedback || '')}</textarea></label><button class="btn">Save grade</button></form></article>`).join('') : '<div class="card"><h3>No submissions yet</h3><p class="muted">Learner submissions will appear here.</p></div>'}`;
  content.querySelectorAll('.grade-form').forEach((form) => form.onsubmit = async (event) => { event.preventDefault(); const values = Object.fromEntries(new FormData(form)); try { await api(`/api/instructor/submissions/${form.dataset.grade}`, { method: 'PATCH', body: JSON.stringify(values) }); await renderInstructorSubmissions(content); } catch (error) { showToast(error.message); } });
}

async function renderAdminUsers(content) {
  const [{ users }, overview, { courses }, contact] = await Promise.all([api('/api/admin/users'), api('/api/admin/overview'), api('/api/admin/courses'), api('/api/admin/contact')]);
  content.innerHTML = `<div class="k">ADMIN WORKSPACE</div><h1 class="title">Platform overview</h1><div class="grid">${Object.entries(overview.stats).filter(([key, value]) => typeof value === 'number').map(([key, value]) => `<article class="card"><span class="tag">${safe(key.replace(/[A-Z]/g, (m) => ` ${m}`).toUpperCase())}</span><h2>${value}</h2></article>`).join('')}</div><h2 class="section-title">Popular saved lessons</h2><div class="card">${overview.popularBookmarks.length ? overview.popularBookmarks.map((item) => `<p>${safe(item.courseTitle)} · ${safe(item.lessonTitle)} — ${item.count} saves</p>`).join('') : '<p class="muted">No bookmarks yet.</p>'}</div><h2 class="section-title">Create course</h2><form class="card" id="admin-course-create"><div class="row"><label>Course title<input class="field" name="title" required maxlength="120"></label><label>Difficulty<select class="field" name="level"><option>beginner</option><option>intermediate</option><option>advanced</option></select></label></div><label>Description<textarea class="editor" name="description" maxlength="1000"></textarea></label><button class="btn">Create course</button><p role="status" aria-live="polite"></p></form><h2 class="section-title">Courses</h2><div class="grid">${courses.map((course) => `<form class="card admin-course-form" data-course="${safe(course.id)}"><h3>${safe(course.title)}</h3><label>Title<input class="field" name="title" value="${safe(course.title)}" required></label><label>Description<textarea class="editor" name="description">${safe(course.description)}</textarea></label><div class="row"><label>Level<select class="field" name="level">${['beginner','intermediate','advanced'].map((level) => `<option ${course.level === level ? 'selected' : ''}>${level}</option>`).join('')}</select></label><label>Category<input class="field" name="category" value="${safe(course.category || 'JavaScript')}"></label></div><button class="btn">Save course</button></form>`).join('')}</div><h2 class="section-title">Learner accounts</h2>${users.map((user) => `<details class="card admin-user" data-user="${user.id}"><summary><b>${safe(user.name)}</b> · ${safe(user.email)} · ${safe(user.role)}</summary><form class="role-form" data-user="${user.id}"><label>Role<select class="field" name="role">${['learner','instructor','admin'].map((role) => `<option ${user.role === role ? 'selected' : ''}>${role}</option>`).join('')}</select></label><button class="ghost">Update access</button><button type="button" class="ghost" data-progress="${user.id}">View progress</button><button type="button" class="ghost" data-reset-progress="${user.id}">Reset learner progress</button><p class="muted" role="status"></p></form><div class="user-progress"></div></details>`).join('') || '<div class="card">No accounts yet.</div>'}<h2 class="section-title">Contact requests</h2>${contact.requests.map((item) => `<article class="card"><h3>${safe(item.name)} · ${safe(item.email)}</h3><p>${safe(item.message)}</p><small>${safe(item.status)} · ${safe(item.createdAt)}</small></article>`).join('') || '<p class="muted">No contact requests.</p>'}`;
  content.querySelectorAll('.admin-course-form').forEach((courseForm) => { const course = courses.find((item) => item.id === courseForm.dataset.course); const del = document.createElement('button'); del.type = 'button'; del.className = 'ghost'; del.textContent = 'Delete course'; del.onclick = async () => { if (!confirm(`Delete “${course.title}”? Courses with learner records cannot be deleted.`)) return; try { await api(`/api/admin/courses/${encodeURIComponent(course.id)}`, { method: 'DELETE' }); await renderAdminUsers(content); } catch (error) { announce(error.message, courseForm); } }; courseForm.append(del); const editor = document.createElement('details'); editor.className = 'course-structure-editor'; editor.innerHTML = `<summary>Edit chapters, lessons, examples, image assets, and quiz bank</summary><p class="muted">Edit the JSON list to reorder or author content. Each chapter needs title, lessons, and quiz. Each quiz question has prompt, type (multiple_choice, true_false, or short), options, answer (zero based), answerText for short answers, and explanation. Lesson fields include objective, body, walkthrough, expected, exercise, example, hint, minutes, optional image assets, and tests such as [{"functionName":"add","arguments":[2,3],"expected":5}].</p><form data-structure-form data-course="${safe(course.id)}"><label>Course structure JSON<textarea class="editor" name="chapters" spellcheck="false" aria-label="Course chapters and lessons JSON">${safe(JSON.stringify(course.chapters || [], null, 2))}</textarea></label><button class="btn">Save course structure</button><p role="status" aria-live="polite"></p></form>`; courseForm.after(editor); });
  content.querySelectorAll('.admin-course-form').forEach((form) => { const course = courses.find((item) => item.id === form.dataset.course); const controls = document.createElement('div'); controls.className = 'row admin-course-options'; controls.innerHTML = `<label>Estimated minutes<input class="field" type="number" min="0" max="10000" name="estimatedMinutes" value="${Number(course.estimatedMinutes) || 0}"></label><label class="setting-row"><input type="hidden" name="free" value="false"><input type="checkbox" name="free" value="true" ${course.free !== false ? 'checked' : ''}> Free course</label>`; form.querySelector('button[type="submit"],button:not([type])')?.before(controls); });
  const activitySection = document.createElement('section'); activitySection.className = 'card admin-activity'; activitySection.innerHTML = `<h2>Recent learner activity</h2>${overview.stats.recentActivity.length ? overview.stats.recentActivity.map((item) => `<p>${safe(item.message)} · ${safe(new Date(item.createdAt).toLocaleString())}</p>`).join('') : '<p class="muted">Learning activity will appear here as accounts use the platform.</p>'}`;
  const popularityHeading = [...content.querySelectorAll('.section-title')].find((heading) => heading.textContent.includes('Popular saved lessons'));
  popularityHeading?.nextElementSibling?.after(activitySection);
  content.querySelectorAll('[data-structure-form]').forEach((form) => form.onsubmit = async (event) => { event.preventDefault(); const message = form.querySelector('[role=status]'); try { const chapters = JSON.parse(form.elements.chapters.value); await api(`/api/admin/courses/${encodeURIComponent(form.dataset.course)}/structure`, { method: 'PUT', body: JSON.stringify({ chapters }) }); message.textContent = 'Chapters, lessons and quizzes saved.'; } catch (error) { message.textContent = error instanceof SyntaxError ? `Invalid JSON: ${error.message}` : error.message; } });
  content.querySelector('#admin-course-create').onsubmit = async (event) => { event.preventDefault(); const form = event.currentTarget; const msg = form.querySelector('[role=status]'); try { await api('/api/admin/courses', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) }); msg.textContent = 'Course created. Add chapters, lessons, examples, and quiz questions below its course card.'; await renderAdminUsers(content); } catch (error) { msg.textContent = error.message; } };
  content.querySelectorAll('.admin-course-form').forEach((form) => form.onsubmit = async (event) => { event.preventDefault(); try { await api(`/api/admin/courses/${encodeURIComponent(form.dataset.course)}`, { method: 'PUT', body: JSON.stringify(Object.fromEntries(new FormData(form))) }); announce('Course details saved.', form); } catch (error) { announce(error.message, form); } });
  content.querySelectorAll('.role-form').forEach((form) => form.onsubmit = async (event) => { event.preventDefault(); try { await api(`/api/admin/users/${form.dataset.user}/role`, { method: 'PATCH', body: JSON.stringify({ role: form.elements.role.value }) }); showToast('Access updated.'); } catch (error) { showToast(error.message); } });
  content.querySelectorAll('[data-progress]').forEach((button) => button.onclick = async () => { const box = button.closest('.admin-user').querySelector('.user-progress'); try { const data = await api(`/api/admin/users/${button.dataset.progress}/progress`); box.innerHTML = `<p>${data.enrollments.length} enrolled courses · ${data.quizAttempts.length} quiz attempts · ${data.exerciseAttempts.length} code attempts · ${data.examAttempts.length} exams · ${data.submissions.length} projects</p>${data.enrollments.map((row) => `<p>${safe(courses.find((course) => course.id === row.courseId)?.title || row.courseId)}: ${row.completedLessons.length} lessons complete</p>`).join('')}`; } catch (error) { announce(error.message, box); } });
  content.querySelectorAll('[data-reset-progress]').forEach((button) => button.onclick = async () => { if (!confirm('Reset all progress, quiz history, certificates, projects, and bookmarks for this learner?')) return; try { await api(`/api/admin/users/${button.dataset.resetProgress}/reset-progress`, { method: 'POST', body: '{}' }); announce('Learner progress reset.', button.closest('.admin-user')); } catch (error) { announce(error.message, button.closest('.admin-user')); } });
}

async function loadCourses(content) {
  try {
    const [{ courses }, me] = await Promise.all([api('/api/courses'), api('/api/me')]);
    const user = me.user;
    const categories = [...new Set(courses.map((course) => course.category || 'JavaScript'))];
    const cards = courses.map((course) => {
      const fallback = courseOutlineFallback[course.id];
      const level = fallback?.level || course.level || 'beginner';
      const locked = !!user && user.role === 'learner' && level !== user.level;
      const hasLessonTitles = course.chapters?.some((chapter) => chapter.lessons?.length);
      const outline = hasLessonTitles ? course.chapters.map((chapter) => ({ title: chapter.title, lessons: chapter.lessons || [] })) : (fallback?.chapters || []).map(([title, lessons]) => ({ title, lessons: lessons.map((lessonTitle) => ({ title: lessonTitle })) }));
      const fallbackLessonCount = outline.reduce((total, chapter) => total + chapter.lessons.length, 0);
      const reportedCount = Number(course.lessonCount ?? course.lesson_count ?? course.lessons?.length ?? 0);
      const count = reportedCount > 0 ? reportedCount : fallbackLessonCount;
      const chapterList = outline.map((chapter, chapterIndex) => `<li><span class="catalog-chapter-number">${String(chapterIndex + 1).padStart(2, '0')}</span><span><b>${safe(chapter.title)}</b><small>${chapter.lessons.length} guided lessons · chapter quiz</small></span></li>`).join('');
      const destination = `course.html?id=${encodeURIComponent(course.id)}`;
      const href = destination;
      const chapterCount = Number(course.chapterCount ?? course.chapter_count ?? 0) || outline.length;
      const description = course.description || 'A practical JavaScript course with guided lessons, code examples, and exercises.';
      const enrollment = me.enrollments?.find((item) => item.courseId === course.id);
      const completed = enrollment?.completedLessons?.length || 0;
      const percent = Math.round(completed / Math.max(1, count) * 100);
      const minutes = course.estimatedMinutes || outline.reduce((total, chapter) => total + chapter.lessons.reduce((sum, lesson) => sum + (Number(lesson.minutes) || 15), 0), 0);
      const free = course.free !== false;
      const action = locked ? `<p class="course-locked-note">Earn your ${safe(user.level)} certificate to unlock this path.</p>` : !free ? '<p class="course-locked-note">Premium checkout is not configured for this local demo.</p>' : `<a class="btn" href="${href}">${enrollment ? 'Continue course' : user ? 'Open course' : 'Preview course'} →</a>`;
      return `<article class="card course-card" data-level="${safe(level.toLowerCase())}" data-category="${safe((course.category || 'JavaScript').toLowerCase())}" data-free="${free}" data-search="${safe(`${course.title} ${description} ${outline.map((chapter) => `${chapter.title} ${chapter.lessons.map((lesson) => lesson.title).join(' ')}`).join(' ')}`.toLowerCase())}"><div class="course-thumb" aria-hidden="true"><span>{ }</span><small>${safe(level.toUpperCase())} PATH</small></div><span class="tag">${safe(level)} PATH · ${safe(count)} LESSONS · ${safe(chapterCount)} CHAPTERS</span><h3>${safe(course.title)}</h3><p class="muted">${safe(description)}</p><div class="course-card-facts"><span>${Math.max(1, Math.round(minutes / 60))} hr estimated</span><span>${free ? 'Free' : 'Premium'}</span><span>${safe(course.category || 'JavaScript')}</span></div>${enrollment ? `<div class="catalog-progress"><span>${completed}/${count} lessons · ${percent}%</span><div class="progress"><i style="width:${percent}%"></i></div></div>` : ''}${action}<details class="course-outline"><summary>Preview the ${safe(chapterCount)} chapters</summary><ol>${chapterList}</ol></details></article>`;
    }).join('');
    const lessonTotal = courses.reduce((total, course) => total + Number(course.lessonCount || course.lesson_count || course.lessons?.length || 0), 0);
    content.innerHTML = `<header class="course-catalog-intro"><div class="k">YOUR JAVASCRIPT LEARNING PATH</div><h1 class="title">Choose where to start.</h1><p class="muted">Each path is broken into short lessons with runnable practice, chapter quizzes, and a project at the end. Start with the foundations if this is your first time learning JavaScript.</p><div class="course-catalog-facts"><span><b>${courses.length}</b> learning paths</span><span><b>${lessonTotal}</b> guided lessons</span><span><b>${courses.filter((course) => course.free !== false).length}</b> free paths</span></div></header><section class="catalog-controls" aria-label="Find a course"><label>Search lessons and courses<input class="field" id="catalog-search" type="search" placeholder="Try “arrays” or “DOM”"></label><label>Difficulty<select class="field" id="catalog-level"><option value="">All levels</option><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></label><label>Category<select class="field" id="catalog-category"><option value="">All categories</option>${categories.map((category) => `<option value="${safe(category.toLowerCase())}">${safe(category)}</option>`).join('')}</select></label><label>Access<select class="field" id="catalog-access"><option value="">Free and premium</option><option value="true">Free</option><option value="false">Premium</option></select></label></section><p id="catalog-result-count" class="muted" aria-live="polite"></p><section class="grid course-grid" id="course-results" aria-label="Available JavaScript courses">${cards || '<div class="card"><h2>No courses are available yet.</h2><p class="muted">Please check back soon.</p></div>'}</section>`;
    const updateCatalog = () => {
      const query = content.querySelector('#catalog-search').value.trim().toLowerCase(); const level = content.querySelector('#catalog-level').value; const category = content.querySelector('#catalog-category').value; const access = content.querySelector('#catalog-access').value;
      let visible = 0;
      content.querySelectorAll('.course-card').forEach((card) => { const shown = (!query || card.dataset.search.includes(query)) && (!level || card.dataset.level === level) && (!category || card.dataset.category === category) && (!access || card.dataset.free === access); card.hidden = !shown; if (shown) visible++; });
      content.querySelector('#catalog-result-count').textContent = `${visible} ${visible === 1 ? 'course' : 'courses'} found`;
    };
    content.querySelectorAll('#catalog-search,#catalog-level,#catalog-category,#catalog-access').forEach((control) => control.addEventListener(control.id === 'catalog-search' ? 'input' : 'change', updateCatalog)); updateCatalog();
  } catch (error) { showPageError(content, error); }
}

function renderQuizQuestion(question, index, enabled) {
  const number = String(index + 1).padStart(2, '0');
  if (question.type === 'short') return `<fieldset><legend><span>${number}</span>${safe(question.prompt)} <small>Short answer</small></legend><label class="sr-only" for="answer-${safe(question.id)}">Your answer</label><input class="field" id="answer-${safe(question.id)}" type="text" name="${safe(question.id)}" maxlength="200" required ${enabled ? '' : 'disabled'} placeholder="Type your answer"></fieldset>`;
  const options = question.type === 'true_false' ? ['True', 'False'] : question.options;
  return `<fieldset><legend><span>${number}</span>${safe(question.prompt)} <small>${question.type === 'true_false' ? 'True or false' : 'Multiple choice'}</small></legend>${options.map((option, optionIndex) => `<label class="quiz-option"><input type="radio" name="${safe(question.id)}" value="${optionIndex}" ${enabled ? '' : 'disabled'} required> <span>${safe(option)}</span></label>`).join('')}</fieldset>`;
}

async function loadCourse(content) {
  const id = new URLSearchParams(location.search).get('id') || 'javascript-foundations';
  try {
    const me = await api('/api/me');
    if (!me.user) {
      const { courses } = await api('/api/courses');
      const course = courses.find((item) => item.id === id);
      if (!course) throw new Error('Course not found.');
      const chapters = (course.chapters || []).map((chapter, i) => `<section class="card chapter"><div class="chapter-heading"><span class="chapter-number">${String(i + 1).padStart(2, '0')}</span><div><span class="tag">CHAPTER ${i + 1}</span><h2>${safe(chapter.title)}</h2></div></div><ul class="preview-lessons">${(chapter.lessons || []).map((lesson) => `<li>${safe(lesson.title)}</li>`).join('')}</ul></section>`).join('');
      content.innerHTML = `<a class="back-link" href="courses.html">← All courses</a><section class="course-hero"><span class="tag">${safe(course.level)} LEARNING PATH · ${course.lessonCount} LESSONS</span><h1 class="title">${safe(course.title)}</h1><p>${safe(course.description || 'A practical JavaScript course with guided lessons, code examples, and exercises.')}</p><div class="course-hero-actions"><a class="btn" href="login.html?next=${encodeURIComponent(`course.html?id=${encodeURIComponent(id)}`)}">Sign in to start learning →</a><a class="ghost" href="signup.html?next=${encodeURIComponent(`course.html?id=${encodeURIComponent(id)}`)}">Create an account</a></div></section><h2 class="section-title">Course outline</h2>${chapters}`;
      return;
    }
    const { course } = await api(`/api/courses/${encodeURIComponent(id)}`);
    const enrollment = me.enrollments?.find((item) => item.courseId === course.id);
    const completedLessons = new Set(enrollment?.completedLessons || []);
    const chapters = course.chapters.map((chapter, i) => {
      const completedInChapter = chapter.lessons.filter((lesson) => completedLessons.has(lesson.id)).length;
      const chapterReady = completedInChapter === chapter.lessons.length;
      const chapterPassed = me.quizAttempts?.some((attempt) => attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed);
      const quizStatus = chapterPassed ? 'Passed · review or retake any time' : chapterReady ? 'Ready · multiple choice · 67% to pass' : `${completedInChapter} of ${chapter.lessons.length} lessons complete · quiz unlocks after the chapter`;
      const nextChapter = course.chapters[i + 1];
      const continueLink = chapterPassed && nextChapter?.lessons[0]
        ? `<a class="quiz-next-step" href="lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(nextChapter.lessons[0].id)}">Continue to ${safe(nextChapter.title)} →</a>`
        : '';
      return `<section class="card chapter" id="${safe(chapter.id)}"><div class="chapter-heading"><span class="chapter-number">${String(i + 1).padStart(2, '0')}</span><div><span class="tag">CHAPTER ${i + 1} · ${chapter.lessons.length} LESSONS</span><h2>${safe(chapter.title)}</h2></div><span class="chapter-progress">${completedInChapter}/${chapter.lessons.length} lessons</span></div><div class="chapter-lessons">${chapter.lessons.map((lesson, j) => `<a class="lesson-row ${completedLessons.has(lesson.id) ? 'is-done' : ''}" href="lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(lesson.id)}"><span class="lesson-row-index">${completedLessons.has(lesson.id) ? '✓' : String(j + 1).padStart(2, '0')}</span><span><b>${safe(lesson.title)}</b><small>${lesson.minutes} min · lesson and code practice</small></span><span aria-hidden="true">↗</span></a>`).join('')}</div><details class="chapter-quiz" id="chapter-quiz-${safe(chapter.id)}"><summary><span><b>${chapterPassed ? 'Chapter quiz passed' : 'Chapter quiz'}</b><small>${safe(quizStatus)}</small></span><span aria-hidden="true">＋</span></summary><form data-chapter="${safe(chapter.id)}">${chapter.quiz.map((question, qi) => renderQuizQuestion(question, qi, chapterReady)).join('')}<button class="btn" ${chapterReady ? '' : 'disabled'}>${chapterReady ? 'Submit chapter quiz' : 'Complete the lessons to unlock'}</button><div class="quiz-result" aria-live="polite">${chapterPassed ? '<p>You have passed this chapter quiz. You can retake it to review the material.</p>' : ''}${continueLink}</div></form></details></section>`;
    }).join('');
    const passed = course.chapters.every((chapter) => me.quizAttempts?.some((attempt) => attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed));
    const lessonsDone = course.lessons.every((lesson) => enrollment?.completedLessons.includes(lesson.id));
    const doneCount = enrollment?.completedLessons.length || 0;
    content.innerHTML = `<section class="course-hero"><div class="k">${safe(course.level).toUpperCase()} LEARNING PATH · ${course.chapters.length} CHAPTERS</div><h1 class="title">${safe(course.title)}</h1><p class="muted">${safe(course.description)}</p><div class="course-hero-meta"><span>${course.lessons.length} guided lessons</span><span>${course.chapters.length} chapter quizzes</span><span>Certificate exam included</span></div><div class="course-progress"><div><b>${doneCount} of ${course.lessons.length} lessons complete</b><span>${Math.round(doneCount / course.lessons.length * 100)}%</span></div><div class="progress"><i style="width:${Math.round(doneCount / course.lessons.length * 100)}%"></i></div></div><button class="btn" id="enroll-course">${enrollment ? 'Continue learning' : 'Start this course'} →</button><p id="course-message" class="muted" aria-live="polite"></p></section><div class="course-layout"><aside class="course-index"><span class="tag">YOUR SYLLABUS</span><h2>Learning path</h2>${course.chapters.map((chapter, i) => `<a href="#${safe(chapter.id)}"><i>${String(i + 1).padStart(2, '0')}</i><span>${safe(chapter.title)}</span></a>`).join('')}<p>Finish each lesson and chapter quiz to unlock your final certification exam.</p></aside><div class="course-chapters">${chapters}<section class="final-exam"><div class="k">COURSE COMPLETION</div><h2>Earn your certificate</h2><p>Complete all lessons, pass every chapter quiz, then score at least 80% on the final exam.</p><div class="exam-facts"><span>${Number(course.finalExamCount) || 0} questions</span><span>80% passing score</span><span>Retake anytime</span></div><button class="btn" id="start-exam" ${lessonsDone && passed ? '' : 'disabled'}>Start final examination →</button><div id="exam-area"></div></section></div></div>`;
    content.querySelectorAll('.chapter-quiz form').forEach((form) => form.onsubmit = async (event) => {
      event.preventDefault(); const answers = Object.fromEntries(new FormData(form)); const resultBox = form.querySelector('.quiz-result'); const submit = form.querySelector('button.btn');
      submit.disabled = true; submit.textContent = 'Checking your answers…';
      try {
        const result = await api(`/api/quizzes/${course.id}/${form.dataset.chapter}/submit`, { method: 'POST', body: JSON.stringify({ answers }) });
        const chapterIndex = course.chapters.findIndex((chapter) => chapter.id === form.dataset.chapter); const nextChapter = course.chapters[chapterIndex + 1];
        const continueLink = result.passed && nextChapter?.lessons[0] ? `<a class="quiz-next-step" href="lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(nextChapter.lessons[0].id)}">Continue to ${safe(nextChapter.title)} →</a>` : '';
        resultBox.innerHTML = `<strong>${result.passed ? 'Passed' : 'Keep practicing'} · ${result.score}%</strong><ol>${result.explanations.map((item) => `<li>${item.correct ? '<b>Correct.</b> ' : `<b>Review.</b> Correct answer: ${safe(item.correctOption)}. `}${safe(item.explanation)}</li>`).join('')}</ol>${continueLink}`;
        if (result.passed) { const summary = form.closest('.chapter-quiz').querySelector('summary small'); if (summary) summary.textContent = 'Passed · review or retake any time'; }
        submit.textContent = 'Submit chapter quiz';
        const updated = await api('/api/me'); const complete = course.lessons.every((lesson) => updated.enrollments.find((entry) => entry.courseId === course.id)?.completedLessons.includes(lesson.id)) && course.chapters.every((chapter) => updated.quizAttempts.some((attempt) => attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed));
        content.querySelector('#start-exam').disabled = !complete;
      } catch (error) { resultBox.textContent = error.message; if (error.message.includes('sign in')) location.href = 'login.html'; submit.disabled = false; submit.textContent = 'Submit chapter quiz'; }
    });
    content.querySelector('#start-exam').onclick = async () => {
      const area = content.querySelector('#exam-area');
      try {
        const { exam } = await api(`/api/courses/${course.id}/exam`);
        area.innerHTML = `<form id="final-exam-form">${exam.map((question) => `<fieldset><legend>${safe(question.prompt)}</legend>${question.options.map((option, index) => `<label class="quiz-option"><input type="radio" name="${safe(question.id)}" value="${index}" required> ${safe(option)}</label>`).join('')}</fieldset>`).join('')}<button class="btn">Submit final exam</button></form><p class="quiz-result" aria-live="polite"></p>`;
        area.querySelector('form').onsubmit = async (event) => {
          event.preventDefault(); const answers = Object.fromEntries(new FormData(event.currentTarget)); const resultBox = area.querySelector('.quiz-result');
          try { const result = await api(`/api/exams/${course.id}/submit`, { method: 'POST', body: JSON.stringify({ answers }) }); resultBox.innerHTML = result.passed ? `Passed with ${result.score}%. <a href="profile.html">View your certificate</a>` : `Score: ${result.score}%. You need 80% to pass. Review the chapters and try again.`; }
          catch (error) { resultBox.textContent = error.message; if (error.message.toLowerCase().includes('sign in')) location.href = 'login.html'; }
        };
      } catch (error) { area.textContent = error.message; }
    };
    content.querySelector('#enroll-course').onclick = async () => { try { await api(`/api/courses/${encodeURIComponent(course.id)}/enroll`, { method: 'POST', body: '{}' }); location.href = `lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(course.lessons[0].id)}`; } catch (error) { content.querySelector('#course-message').textContent = error.message; if (error.message.includes('sign in')) location.href = 'login.html'; } };
  } catch (error) {
    if (error.message.toLowerCase().includes('sign in')) { location.href = `login.html?next=${encodeURIComponent(`course.html?id=${encodeURIComponent(id)}`)}`; return; }
    showPageError(content, error);
  }
}

async function loadLessonContent(content) {
  const params = new URLSearchParams(location.search);
  const courseId = params.get('course') || 'javascript-foundations';
  const lessonId = params.get('lesson') || 'beginner-lesson-1-1';
  try {
    const { course } = await api(`/api/courses/${encodeURIComponent(courseId)}`);
    const lesson = course.lessons.find((item) => item.id === lessonId);
    if (!lesson) throw new Error('This lesson was not found in the course.');
    const index = course.lessons.findIndex((item) => item.id === lesson.id);
    const previous = course.lessons[index - 1], next = course.lessons[index + 1];
    const chapter = course.chapters.find((item) => item.id === lesson.chapterId);
    const me = await api('/api/me');
    const completed = me.enrollments?.find((item) => item.courseId === course.id)?.completedLessons || [];
    const navLink = (item, label) => item ? `<a href="lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(item.id)}">${label}</a>` : '<span></span>';
    const chapterEnd = !next || next.chapterId !== lesson.chapterId;
    const chapterPassed = me.quizAttempts?.some((attempt) => attempt.courseId === course.id && attempt.chapterId === lesson.chapterId && attempt.passed);
    const chapterQuizUrl = `course.html?id=${encodeURIComponent(course.id)}#chapter-quiz-${encodeURIComponent(lesson.chapterId)}`;
    const quizFollowup = chapterEnd && !chapterPassed ? `<a class="btn ghost lesson-quiz-link" id="chapter-quiz-link" href="${chapterQuizUrl}" ${completed.includes(lesson.id) ? '' : 'hidden'}>Take the chapter quiz →</a>` : '';
    const nextNavigation = chapterEnd && !chapterPassed
      ? (completed.includes(lesson.id) ? `<a href="${chapterQuizUrl}">Take the chapter quiz →</a>` : '<span class="next-lesson-locked">Complete this lesson to unlock the chapter quiz.</span>')
      : (next ? navLink(next, 'Next lesson →') : `<a href="course.html?id=${encodeURIComponent(course.id)}">Back to course overview →</a>`);
    content.innerHTML = `<nav class="lesson-nav"><a href="course.html?id=${encodeURIComponent(course.id)}">← ${safe(course.title)}</a><span>${safe(chapter?.title || '')} · ${index + 1} / ${course.lessons.length}</span></nav><div class="lesson-layout"><aside class="lesson-index"><span class="tag">COURSE MAP</span><h2>${safe(course.title)}</h2>${course.chapters.map((item, ci) => `<section><h3><i>${String(ci + 1).padStart(2, '0')}</i>${safe(item.title)}</h3>${item.lessons.map((entry) => `<a class="${entry.id === lesson.id ? 'is-current' : ''} ${completed.includes(entry.id) ? 'is-done' : ''}" href="lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(entry.id)}">${safe(entry.title)} ${completed.includes(entry.id) ? '<b>✓</b>' : ''}</a>`).join('')}</section>`).join('')}</aside><article class="lesson-main"><div class="lesson-heading"><div class="k">${safe(course.level.toUpperCase())} · CHAPTER ${course.chapters.indexOf(chapter) + 1} · ${lesson.minutes} MIN</div><h1 class="title">${safe(lesson.title)}</h1><p>${safe(lesson.objective)}</p></div><section class="lesson-section"><span class="lesson-step">01 · THE IDEA</span><h2>Understand the concept</h2><p>${safe(lesson.body)}</p></section><section class="lesson-section lesson-walkthrough"><span class="lesson-step">02 · CODE EXAMPLE</span><h2>Read the example</h2><p>${safe(lesson.walkthrough)}</p><pre class="lesson-code">${safe(lesson.example)}</pre><p class="lesson-expected"><b>What to notice</b><br>${safe(lesson.expected)}</p></section><section class="lesson-section lesson-practice"><span class="lesson-step">03 · YOUR TURN</span><h2>Practice the idea</h2><p>${safe(lesson.exercise)}</p><label for="code">Edit the example or write your solution</label><textarea class="editor" id="code" spellcheck="false">${safe(lesson.example)}</textarea><div class="lesson-actions"><button class="btn" type="button" data-run-lesson-code>Run code</button><button class="ghost" type="button" data-copy-code>Copy code</button><button class="ghost" type="button" data-reset-example>Reset example</button><span class="muted" id="lesson-code-feedback" role="status" aria-live="polite">Runs in an isolated sandbox with a 2-second limit.</span></div><pre class="output" id="output" aria-live="polite">Run the example to see console output.</pre></section><div class="lesson-completion"><div><b>Done with this lesson?</b><p>Save your progress to unlock this chapter’s quiz.</p></div><button class="btn" id="complete-lesson" ${completed.includes(lesson.id) ? 'disabled' : ''}>${completed.includes(lesson.id) ? 'Lesson completed ✓' : 'Mark lesson complete'}</button><span id="lesson-save-message" role="status" aria-live="polite"></span>${quizFollowup}</div><nav class="lesson-bottom">${navLink(previous, '← Previous lesson')}${nextNavigation}</nav></article></div>`;
    const lessonIndex = content.querySelector('.lesson-index');
    if (lessonIndex) {
      const mapSections = [...lessonIndex.querySelectorAll(':scope > section')];
      const map = document.createElement('details'); map.className = 'lesson-map'; map.open = true;
      const mapSummary = document.createElement('summary'); mapSummary.textContent = `Course map · ${course.chapters.length} chapters · ${course.lessons.length} lessons`;
      map.append(mapSummary);
      mapSections.forEach((section) => {
        const chapter = document.createElement('details'); chapter.className = 'lesson-map-chapter'; chapter.open = Boolean(section.querySelector('.is-current'));
        const summary = document.createElement('summary'); summary.append(section.querySelector('h3')?.cloneNode(true) || document.createTextNode('Chapter'));
        chapter.append(summary);
        section.querySelectorAll('a').forEach((link) => chapter.append(link));
        section.remove();
        map.append(chapter);
      });
      lessonIndex.querySelector('h2')?.after(map);
    }
    setCodePracticeControls(content, lesson.example, 'code', lesson.tests || [], { courseId: course.id, lessonId: lesson.id });
    setupLessonExtras(content, course, lesson, lesson.example, me.user);
    content.querySelector('#complete-lesson').onclick = async (event) => { const button = event.currentTarget; button.disabled = true; try { await api(`/api/courses/${encodeURIComponent(course.id)}/lessons/${encodeURIComponent(lesson.id)}/complete`, { method: 'POST', body: '{}' }); button.textContent = 'Lesson completed ✓'; content.querySelector('#lesson-save-message').textContent = chapterEnd && !chapterPassed ? 'Progress saved. Take the chapter quiz before moving to the next chapter.' : 'Progress saved to your learning record.'; content.querySelector('#chapter-quiz-link')?.removeAttribute('hidden'); } catch (error) { button.disabled = false; content.querySelector('#lesson-save-message').textContent = error.message; } };
  } catch (error) {
    if (error.message.toLowerCase().includes('sign in')) {
      location.href = `login.html?next=${encodeURIComponent(`lesson.html${location.search}`)}`;
      return;
    }
    showPageError(content, error);
  }
}

async function loadPractice(content) {
  try {
    const { user } = await api('/api/me');
    if (!user) { location.replace(`login.html?next=${encodeURIComponent(`practice.html${location.search}${location.hash}`)}`); return; }
  } catch (error) { showPageError(content, error); return; }
  const starter = `const numbers = [4, 8, 15, 8, 23];\n\nfunction findDuplicate(items) {\n  // Return the first number that appears more than once.\n}\n\nconsole.log(findDuplicate(numbers));`;
  content.innerHTML = `<div class="k">PRACTICE LAB · ARRAYS</div><h1 class="title">Array Detective</h1><p class="muted practice-intro">Find the first repeated number. Work through the hint, write your solution, and run it here to see the result.</p><div class="practice-layout"><section class="card practice-task"><span class="tag">10 MIN · BEGINNER</span><h2>Your challenge</h2><p>The array contains one repeated value. Write <code>findDuplicate</code> so it returns the first value it encounters for a second time.</p><div class="practice-data"><span>Input</span><code>[4, 8, 15, 8, 23]</code><span>Expected result</span><code>8</code></div><details class="practice-hint"><summary>Need a hint?</summary><p>Keep track of the values you have seen so far. As soon as a value is already in that collection, return it.</p></details></section><section class="card practice-editor-card"><div class="practice-editor-heading"><div><span class="tag">YOUR SOLUTION</span><h2>Write your code</h2></div><button class="ghost" type="button" data-reset-code>Reset starter</button></div><label class="sr-only" for="practice-code">JavaScript solution</label><textarea class="editor" id="practice-code" spellcheck="false" autocapitalize="off" autocomplete="off">${safe(starter)}</textarea><div class="lesson-actions"><button class="btn" type="button" data-run-code>Run code</button><button class="ghost" type="button" data-check-solution>Check solution</button><button class="ghost" type="button" data-copy-code>Copy code</button><span class="muted" id="practice-feedback" role="status" aria-live="polite">Use Check solution to run three edge cases and get feedback.</span></div><pre class="output" id="practice-output" aria-live="polite">Run your solution to see console output.</pre></section></div>`;
  content.querySelector('[data-reset-code]').addEventListener('click', () => {
    if (!confirm('Replace your current practice code with the starter code?')) return;
    content.querySelector('#practice-code').value = starter;
    content.querySelector('#practice-code').refreshLineNumbers?.();
    content.querySelector('#practice-feedback').textContent = 'Starter code restored.';
  });
  content.querySelector('[data-copy-code]').addEventListener('click', () => copyEditorCode(content, '#practice-code', '#practice-feedback'));
  content.querySelector('[data-run-code]').addEventListener('click', (event) => runCode('#practice-code', '#practice-output', event.currentTarget));
  addEditorGutter(content.querySelector('#practice-code'));
  content.querySelector('[data-check-solution]').addEventListener('click', (event) => {
    const editor = content.querySelector('#practice-code');
    const harness = `${editor.value}\nconsole.log('SCRIPTLY_TEST:' + JSON.stringify([findDuplicate([4, 8, 15, 8, 23]), findDuplicate([1, 2, 1, 3]), findDuplicate([9, 4, 7, 4])]));`;
    runCode('#practice-code', '#practice-output', event.currentTarget, (result) => {
      const line = result.lines.find((value) => value.startsWith('SCRIPTLY_TEST:')); let passed = false;
      try { passed = JSON.stringify(JSON.parse(line.slice('SCRIPTLY_TEST:'.length))) === JSON.stringify([8, 1, 4]); } catch { /* Provide useful feedback below. */ }
      const feedback = content.querySelector('#practice-feedback');
      feedback.textContent = result.message?.startsWith('Error:') ? result.message : passed ? 'All 3 checks passed. Nice work—your function handles repeated and unique values.' : 'Some checks did not pass. Review the hint, inspect the output, and try again.';
      const attempt = { title: 'Array Detective', exerciseId: 'array-detective', passed, score: passed ? 100 : 0, testCount: 3, code: editor.value, completedAt: new Date().toISOString() };
      try { const history = JSON.parse(localStorage.getItem('scriptly-exercise-history') || '[]'); history.unshift(attempt); localStorage.setItem('scriptly-exercise-history', JSON.stringify(history.slice(0, 50))); } catch { /* Keep the result in the current session. */ }
      api('/api/exercise-attempts', { method: 'POST', body: JSON.stringify({ exerciseId: attempt.exerciseId, passed, score: attempt.score, testCount: attempt.testCount, code: attempt.code }) }).catch(() => {});
    }, harness);
  });
  try { const saved = localStorage.getItem('scriptly-practice-draft'); if (saved !== null) content.querySelector('#practice-code').value = saved; } catch { /* Storage can be disabled. */ }
  content.querySelector('#practice-code').refreshLineNumbers?.();
  content.querySelector('#practice-code').addEventListener('input', (event) => { try { localStorage.setItem('scriptly-practice-draft', event.currentTarget.value); } catch { /* Keep the code in the current editor. */ } });
  content.querySelector('#practice-code').addEventListener('keydown', (event) => { const editor = event.currentTarget; if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); content.querySelector('[data-run-code]').click(); } if (event.key === 'Tab') { event.preventDefault(); editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end'); editor.dispatchEvent(new Event('input', { bubbles: true })); } });
}

function setCodePracticeControls(content, starter, editorId, exerciseTests = [], exerciseContext = {}) {
  const editor = content.querySelector(`#${editorId}`);
  addEditorGutter(editor);
  const draftKey = `scriptly-code:${location.pathname}:${location.search}`;
  try { const saved = localStorage.getItem(draftKey); if (saved !== null) editor.value = saved; } catch { /* Storage can be disabled by the browser. */ }
  editor?.addEventListener('input', () => { try { localStorage.setItem(draftKey, editor.value); } catch { /* Keep current work in the editor. */ } });
  editor?.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); content.querySelector('[data-run-lesson-code]')?.click(); } if (event.key === 'Tab') { event.preventDefault(); const start = editor.selectionStart; editor.setRangeText('  ', start, editor.selectionEnd, 'end'); editor.dispatchEvent(new Event('input', { bubbles: true })); } });
  const actions = content.querySelector('.lesson-practice .lesson-actions');
  if (actions) actions.innerHTML = `<button class="btn" type="button" data-run-lesson-code>Run code</button>${exerciseTests.length ? '<button class="ghost" type="button" data-submit-exercise>Submit for checks</button>' : ''}<button class="ghost" type="button" data-copy-code>Copy code</button><button class="ghost" type="button" data-download-lesson-code>Download .js</button><button class="ghost" type="button" data-reset-example>Reset example</button><span class="muted" id="lesson-code-feedback" role="status" aria-live="polite">Runs in an isolated sandbox with a 2-second limit.</span>`;
  const output = content.querySelector('#output');
  if (output) { output.id = 'lesson-output'; output.textContent = 'Run the example to see console output.'; }
  else content.querySelector('.lesson-practice')?.insertAdjacentHTML('beforeend', '<pre class="output" id="lesson-output" aria-live="polite">Run the example to see console output.</pre>');
  content.querySelector('[data-run-lesson-code]')?.addEventListener('click', (event) => runCode(`#${editorId}`, '#lesson-output', event.currentTarget));
  content.querySelector('[data-submit-exercise]')?.addEventListener('click', (event) => {
    const checks = JSON.stringify(exerciseTests); const source = `${editor.value}\n;const __scriptlyCases=${checks};const __scriptlyResults=await Promise.all(__scriptlyCases.map(async test=>{try{const fn=eval(test.functionName);if(typeof fn!=="function")return false;const actual=await fn(...test.arguments);return JSON.stringify(actual)===JSON.stringify(test.expected)}catch{return false}}));console.log("SCRIPTLY_CHECK:"+JSON.stringify(__scriptlyResults));`;
    runCode(`#${editorId}`, '#lesson-output', event.currentTarget, (result) => { const line = result.lines.find((value) => value.startsWith('SCRIPTLY_CHECK:')); let results = []; try { results = JSON.parse(line.slice('SCRIPTLY_CHECK:'.length)); } catch { /* Report the execution error below. */ } const passed = results.length === exerciseTests.length && results.every(Boolean); const score = exerciseTests.length ? Math.round(results.filter(Boolean).length / exerciseTests.length * 100) : 0; const message = result.message?.startsWith('Error:') ? result.message : `${results.filter(Boolean).length} of ${exerciseTests.length} checks passed.`; content.querySelector('#lesson-code-feedback').textContent = passed ? `All ${exerciseTests.length} checks passed. ${message}` : message; const attempt = { title: lessonTitleFromPage(content), exerciseId: `${exerciseContext.courseId}:${exerciseContext.lessonId}`, courseId: exerciseContext.courseId, lessonId: exerciseContext.lessonId, passed, score, testCount: exerciseTests.length, code: editor.value, completedAt: new Date().toISOString() }; try { const history = JSON.parse(localStorage.getItem('scriptly-exercise-history') || '[]'); history.unshift(attempt); localStorage.setItem('scriptly-exercise-history', JSON.stringify(history.slice(0, 50))); } catch { /* Preserve feedback even when storage is disabled. */ } api('/api/exercise-attempts', { method: 'POST', body: JSON.stringify({ exerciseId: attempt.exerciseId, courseId: attempt.courseId, lessonId: attempt.lessonId, passed, score, testCount: exerciseTests.length, code: editor.value }) }).catch(() => {}); }, source);
  });
  content.querySelector('[data-reset-example]')?.addEventListener('click', () => {
    if (!confirm('Replace your current lesson draft with the starter example?')) return;
    content.querySelector(`#${editorId}`).value = starter;
    content.querySelector(`#${editorId}`).refreshLineNumbers?.();
    try { localStorage.removeItem(draftKey); } catch { /* Ignore disabled storage. */ }
    content.querySelector('#lesson-code-feedback').textContent = 'Starter code restored.';
  });
  content.querySelector('[data-copy-code]')?.addEventListener('click', () => copyEditorCode(content, `#${editorId}`, '#lesson-code-feedback'));
  content.querySelector('[data-download-lesson-code]')?.addEventListener('click', () => { const file = new Blob([editor.value], { type: 'text/javascript;charset=utf-8' }); const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = `${location.search.match(/lesson=([^&]+)/)?.[1] || 'lesson'}.js`; link.click(); URL.revokeObjectURL(link.href); });
}

function lessonTitleFromPage(content) { return content.querySelector('.lesson-heading .title')?.textContent || 'Lesson exercise'; }

async function loadBookmarks(content) {
  try {
    const { bookmarks: rows } = await api('/api/bookmarks');
    content.innerHTML = `<div class="k">YOUR REFERENCE SHELF</div><h1 class="title">Saved lessons</h1><p class="muted">Keep useful explanations close and jump back into the lesson when you are ready.</p><div class="grid">${rows.map((row) => `<article class="card bookmark-card"><span class="tag">${safe(row.courseTitle)}</span><h2>${safe(row.lessonTitle)}</h2><p class="muted">${safe(row.objective || '')}</p><div class="row"><a class="btn" href="lesson.html?course=${encodeURIComponent(row.courseId)}&lesson=${encodeURIComponent(row.lessonId)}">Open lesson →</a><button class="ghost" type="button" data-remove-bookmark data-course="${safe(row.courseId)}" data-lesson="${safe(row.lessonId)}">Remove</button></div></article>`).join('') || '<div class="card"><h2>No saved lessons yet</h2><p class="muted">Use “Save lesson” while learning to build your own review shelf.</p><a class="btn" href="courses.html">Browse courses →</a></div>'}</div>`;
    content.querySelectorAll('[data-remove-bookmark]').forEach((button) => button.onclick = async () => { try { await api(`/api/bookmarks/${encodeURIComponent(button.dataset.course)}/${encodeURIComponent(button.dataset.lesson)}`, { method: 'PUT', body: JSON.stringify({ saved: false }) }); button.closest('.bookmark-card').remove(); if (!content.querySelector('.bookmark-card')) await loadBookmarks(content); } catch (error) { announce(error.message, button.closest('.bookmark-card')); } });
  } catch (error) { showPageError(content, error); if (error.message.includes('sign in')) location.href = 'login.html'; }
}

async function setupLessonExtras(content, course, lesson, starter, user) {
  const heading = content.querySelector('.lesson-heading');
  const tools = document.createElement('div'); tools.className = 'lesson-quick-tools';
  tools.innerHTML = '<button type="button" class="ghost" id="lesson-bookmark">☆ Save lesson</button> <a class="ghost" href="bookmarks.html">Saved lessons</a>';
  heading?.append(tools);
  const bookmark = tools.querySelector('#lesson-bookmark');
  try { const data = await api('/api/bookmarks'); const saved = data.bookmarks.some((item) => item.courseId === course.id && item.lessonId === lesson.id); bookmark.textContent = saved ? '★ Saved' : '☆ Save lesson'; bookmark.setAttribute('aria-pressed', String(saved)); bookmark.onclick = async () => { bookmark.disabled = true; try { const next = await api(`/api/bookmarks/${encodeURIComponent(course.id)}/${encodeURIComponent(lesson.id)}`, { method: 'PUT', body: JSON.stringify({ saved: bookmark.getAttribute('aria-pressed') !== 'true' }) }); bookmark.textContent = next.saved ? '★ Saved' : '☆ Save lesson'; bookmark.setAttribute('aria-pressed', String(next.saved)); } catch (error) { announce(error.message, tools); } finally { bookmark.disabled = false; } }; }
  catch (error) { bookmark.textContent = 'Sign in to save'; bookmark.onclick = () => { location.href = `login.html?next=${encodeURIComponent(`lesson.html${location.search}`)}`; }; }

  const practice = content.querySelector('.lesson-practice');
  if (practice) {
    const hint = document.createElement('details'); hint.className = 'practice-hint'; hint.innerHTML = `<summary>Need a hint?</summary><p>${safe(lesson.hint || 'Break the task into one small step. Write down what the function should return, then use the example above to guide your first attempt.')}</p>`;
    practice.querySelector('label[for="code"]')?.before(hint);
    const playground = document.createElement('section'); playground.className = 'lesson-section playground-card'; playground.innerHTML = '<span class="lesson-step">PLAYGROUND</span><h2>Build with HTML, CSS, and JavaScript</h2><p>Experiment in three files. The preview runs in a sandbox. Drafts save automatically to your account.</p><div class="playground-tabs" role="tablist" aria-label="Code files"><button type="button" role="tab" aria-selected="true" data-play-tab="html">HTML</button><button type="button" role="tab" aria-selected="false" data-play-tab="css">CSS</button><button type="button" role="tab" aria-selected="false" data-play-tab="javascript">JavaScript</button></div><textarea class="editor playground-editor" data-play-editor="html" aria-label="HTML editor" spellcheck="false"></textarea><textarea class="editor playground-editor" data-play-editor="css" aria-label="CSS editor" spellcheck="false" hidden></textarea><textarea class="editor playground-editor" data-play-editor="javascript" aria-label="JavaScript editor" spellcheck="false" hidden></textarea><div class="lesson-actions"><button type="button" class="btn" data-preview-run>Run preview</button><button type="button" class="ghost" data-play-save>Save draft</button><button type="button" class="ghost" data-play-share>Copy share link</button><span class="muted" data-play-feedback role="status" aria-live="polite">Loading your saved draft…</span></div><iframe class="playground-preview" title="HTML, CSS and JavaScript preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>';
    practice.after(playground);
    for (const asset of lesson.assets || []) { const image = document.createElement('img'); image.src = asset; image.alt = `Reference image for ${lesson.title}`; image.loading = 'lazy'; image.className = 'lesson-asset'; content.querySelector('.lesson-walkthrough')?.append(image); }
    const defaults = { html: '<main><h1>Hello, JavaScript learner!</h1><button id="hello">Click me</button><p id="message"></p></main>', css: 'body { font-family: sans-serif; padding: 2rem; color: #222; }\nbutton { padding: .6rem 1rem; cursor: pointer; }', javascript: "document.querySelector('#hello').addEventListener('click', () => {\n  document.querySelector('#message').textContent = 'It works!';\n});" };
    const fields = Object.fromEntries(['html','css','javascript'].map((key) => [key, playground.querySelector(`[data-play-editor="${key}"]`)])); const feedback = playground.querySelector('[data-play-feedback]');
    Object.values(fields).forEach(addEditorGutter);
    try { const { workspace } = await api(`/api/workspaces/${encodeURIComponent(course.id)}/${encodeURIComponent(lesson.id)}`); for (const key of Object.keys(fields)) fields[key].value = workspace?.[key] ?? defaults[key]; feedback.textContent = workspace ? 'Saved draft restored.' : 'Starter project loaded.'; }
    catch (error) { for (const key of Object.keys(fields)) fields[key].value = defaults[key]; feedback.textContent = `${error.message} · Draft stays in this browser.`; }
    Object.values(fields).forEach((field) => field.refreshLineNumbers?.());
    playground.querySelectorAll('[data-play-tab]').forEach((tab) => tab.onclick = () => { playground.querySelectorAll('[data-play-tab]').forEach((item) => item.setAttribute('aria-selected', String(item === tab))); Object.entries(fields).forEach(([key, field]) => { field.parentElement.hidden = key !== tab.dataset.playTab; if (key === tab.dataset.playTab) field.focus(); }); });
    const previewKey = crypto.randomUUID(); const previewConsole = document.createElement('pre'); previewConsole.className = 'output playground-console'; previewConsole.setAttribute('aria-live', 'polite'); previewConsole.textContent = 'Preview console output appears here.'; playground.append(previewConsole);
    window.addEventListener('message', (event) => { if (event.source !== playground.querySelector('iframe').contentWindow || event.data?.playgroundKey !== previewKey) return; const line = String(event.data.value).slice(0, 2000); previewConsole.textContent = `${previewConsole.textContent === 'Preview console output appears here.' ? '' : `${previewConsole.textContent}\n`}${line}`.slice(-10000); });
    const preview = () => {
      const frame = playground.querySelector('iframe'); previewConsole.textContent = '';
      const openTag = '<scr' + 'ipt>'; const closeTag = '</scr' + 'ipt>';
      const bridgeCode = '(()=>{const key=' + JSON.stringify(previewKey) + ';const show=(level,args)=>parent.postMessage({playgroundKey:key,value:level+": "+args.map(x=>{try{return typeof x==="string"?x:JSON.stringify(x)}catch{return String(x)}}).join(" ")},"*");for(const level of ["log","info","warn","error"]){const original=console[level];console[level]=(...args)=>{show(level,args);original.apply(console,args)}}addEventListener("error",event=>show("error",[event.message]))})()';
      const bridge = openTag + bridgeCode + closeTag;
      const userScript = fields.javascript.value.replace(/<\/script/gi, '<\\/script');
      const policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
      frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '"><style>' + fields.css.value + '</style>' + fields.html.value + bridge + openTag + userScript + closeTag;
      feedback.textContent = 'Preview refreshed in an isolated frame. External network access is blocked.';
    };
    let saveTimer; const save = async (quiet = false) => { try { await api(`/api/workspaces/${encodeURIComponent(course.id)}/${encodeURIComponent(lesson.id)}`, { method: 'PUT', body: JSON.stringify(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]))) }); feedback.textContent = 'Draft saved to your account.'; } catch (error) { feedback.textContent = user ? error.message : 'Sign in to sync drafts across devices.'; } };
    Object.values(fields).forEach((field) => field.addEventListener('input', () => { feedback.textContent = 'Unsaved changes…'; clearTimeout(saveTimer); saveTimer = setTimeout(() => save(true), 900); }));
    playground.querySelector('[data-play-save]').onclick = () => save(); playground.querySelector('[data-preview-run]').onclick = preview;
    playground.querySelector('[data-play-share]').onclick = async () => { const packed = btoa(unescape(encodeURIComponent(JSON.stringify(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value])))))); if (packed.length > 12000) { feedback.textContent = 'This draft is too large for a share link. Save it to your account instead.'; return; } const link = `${location.origin}${location.pathname}${location.search}#draft=${packed}`; try { await navigator.clipboard.writeText(link); feedback.textContent = 'Share link copied. Anyone with it can see the code in the URL.'; } catch { feedback.textContent = link; } };
    const shared = location.hash.match(/draft=([^&]+)/); if (shared) { try { const value = JSON.parse(decodeURIComponent(escape(atob(shared[1])))); for (const key of Object.keys(fields)) if (typeof value[key] === 'string') { fields[key].value = value[key]; fields[key].refreshLineNumbers?.(); } feedback.textContent = 'Shared draft loaded. Save it to keep a private copy.'; } catch { feedback.textContent = 'This share link is invalid.'; } }
    preview();
    playground.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); preview(); } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); } if (event.key === 'Tab' && event.target.matches('textarea')) { event.preventDefault(); const field = event.target, start = field.selectionStart; field.setRangeText('  ', start, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); } });
  }

  const discussion = content.querySelector('.lesson-discussion');
  if (!discussion) {
    const section = document.createElement('section'); section.className = 'lesson-section lesson-discussion'; section.innerHTML = '<span class="lesson-step">LEARN TOGETHER</span><h2>Lesson discussion</h2><div data-lesson-comments aria-live="polite"></div><form class="card" data-lesson-comment-form><label for="lesson-comment-input">Ask a question or share an explanation</label><textarea class="editor" id="lesson-comment-input" name="body" maxlength="4000" required></textarea><button class="btn">Post to this lesson</button><p class="muted" role="status"></p></form>';
    content.querySelector('.lesson-main .lesson-bottom')?.before(section);
  }
  await loadLessonComments(content, course, lesson);
}

async function loadLessonComments(content, course, lesson) {
  const section = content.querySelector('.lesson-discussion'); if (!section) return;
  const list = section.querySelector('[data-lesson-comments]'); const form = section.querySelector('[data-lesson-comment-form]');
  try {
    const { comments } = await api(`/api/courses/${encodeURIComponent(course.id)}/lessons/${encodeURIComponent(lesson.id)}/comments`);
    list.innerHTML = comments.map((comment) => `<article class="card lesson-comment"><b>${safe(comment.name)}</b><small>${safe(new Date(comment.createdAt).toLocaleString())}</small><p>${safe(comment.body)}</p>${(comment.replies || []).map((reply) => `<p class="lesson-comment-reply"><b>${safe(reply.name)}:</b> ${safe(reply.body)}</p>`).join('')}<form data-comment-reply="${comment.id}" class="row"><input class="field" name="body" maxlength="2000" placeholder="Reply helpfully…" required><button class="ghost">Reply</button></form></article>`).join('') || '<p class="muted">No questions yet. Start the discussion with a thoughtful question.</p>';
    list.querySelectorAll('[data-comment-reply]').forEach((replyForm) => replyForm.onsubmit = async (event) => { event.preventDefault(); try { await api(`/api/lesson-comments/${replyForm.dataset.commentReply}/replies`, { method: 'POST', body: JSON.stringify({ body: new FormData(replyForm).get('body') }) }); await loadLessonComments(content, course, lesson); } catch (error) { announce(error.message, replyForm); } });
  } catch (error) { list.textContent = error.message; }
  form.onsubmit = async (event) => { event.preventDefault(); const message = form.querySelector('[role=status]'); try { await api(`/api/courses/${encodeURIComponent(course.id)}/lessons/${encodeURIComponent(lesson.id)}/comments`, { method: 'POST', body: JSON.stringify({ body: new FormData(form).get('body') }) }); form.reset(); message.textContent = 'Your question was posted.'; await loadLessonComments(content, course, lesson); } catch (error) { message.textContent = error.message; } };
}

async function copyEditorCode(host, editorSelector, feedbackSelector) {
  const editor = host.querySelector(editorSelector), feedback = host.querySelector(feedbackSelector);
  try {
    await navigator.clipboard.writeText(editor.value);
    feedback.textContent = 'Code copied. Paste it anywhere you want to keep or share it.';
  } catch {
    editor.focus(); editor.select();
    feedback.textContent = 'Code selected. Press Ctrl+C (or ⌘C) to copy it.';
  }
}

async function loadDashboard(content) {
  try {
    const [me, { courses }] = await Promise.all([api('/api/me'), api('/api/courses')]);
    const { user, enrollments = [], quizAttempts = [], certificates = [], points = 0 } = me;
    if (!user) {
      content.innerHTML = '<div class="k">LEARNING SPACE</div><h1 class="title">Sign in to track your learning</h1><p class="muted">Create an account to save course progress, project submissions, and community activity.</p><a class="btn" href="login.html">Log in</a> <a class="ghost" href="signup.html">Create account</a>';
      return;
    }
    const [bookmarkData, submissionData, exerciseData] = await Promise.all([api('/api/bookmarks'), api('/api/assignments/mine'), api('/api/exercise-attempts')]);
    const exerciseHistory = exerciseData.attempts || [];
    const totalLessons = enrollments.reduce((sum, item) => sum + (item.completedLessons?.length || 0), 0);
    const quizPasses = new Set(quizAttempts.filter((attempt) => attempt.passed).map((attempt) => `${attempt.courseId}:${attempt.chapterId}`)).size;
    const activeCourses = enrollments.map((enrollment) => ({ enrollment, course: courses.find((item) => item.id === enrollment.courseId) })).filter((item) => item.course);
    const reviewAttempt = quizAttempts.find((attempt) => !attempt.passed) || quizAttempts[quizAttempts.length - 1];
    const reviewCourse = reviewAttempt && courses.find((course) => course.id === reviewAttempt.courseId);
    const stats = [['COURSES ENROLLED', enrollments.length], ['LESSONS COMPLETED', totalLessons], ['CHAPTER QUIZZES PASSED', quizPasses], ['PRACTICE CHECKS', exerciseHistory.length], ['PROJECTS SHARED', submissionData.submissions.length], ['SAVED LESSONS', bookmarkData.bookmarks.length], ['CERTIFICATES EARNED', certificates.length]];
    const courseCards = activeCourses.length ? activeCourses.map(({ enrollment, course }) => {
      const completed = enrollment.completedLessons?.length || 0;
      const percent = Math.round(completed / Math.max(1, course.lessonCount) * 100);
      const nextLesson = course.chapters?.flatMap((chapter) => chapter.lessons || []).find((lesson) => !enrollment.completedLessons?.includes(lesson.id));
      return `<article class="card dashboard-course"><span class="tag">${safe(course.level)} · ${percent}% COMPLETE</span><h3>${safe(course.title)}</h3><p class="muted">${completed} of ${course.lessonCount} lessons complete</p><div class="progress" role="progressbar" aria-label="${safe(course.title)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div><p class="next-step">${nextLesson ? `Next: ${safe(nextLesson.title)}` : 'Course lessons complete'}</p><a class="btn" href="${nextLesson ? `lesson.html?course=${encodeURIComponent(course.id)}&lesson=${encodeURIComponent(nextLesson.id)}` : `course.html?id=${encodeURIComponent(course.id)}`}" aria-label="${nextLesson ? `Continue ${safe(course.title)} at ${safe(nextLesson.title)}` : `Review ${safe(course.title)}`}">${nextLesson ? 'Continue learning →' : 'Review course →'}</a></article>`;
    }).join('') : '<article class="card"><h3>Your first course starts here</h3><p class="muted">Choose a path to see its chapters and begin your first lesson.</p><a class="btn" href="courses.html">Browse courses →</a></article>';
    const bookmarkLinks = bookmarkData.bookmarks.map((bookmark) => `<a class="item" href="lesson.html?course=${encodeURIComponent(bookmark.courseId)}&lesson=${encodeURIComponent(bookmark.lessonId)}">${safe(bookmark.courseTitle)} · ${safe(bookmark.lessonTitle)} →</a>`).join('');
    content.innerHTML = `<section class="dashboard-welcome"><div><div class="k">YOUR LEARNING SPACE</div><h1 class="title">Welcome back, ${safe(user.name)}.</h1><p class="muted">Pick up where you left off, or explore the next skill in your path.</p></div><a class="btn" href="${activeCourses.length ? 'course.html?id='+encodeURIComponent(activeCourses[0].course.id) : 'courses.html'}">${activeCourses.length ? 'Resume learning →' : 'Choose a course →'}</a></section><div class="dashboard-points"><span>Learning points</span><strong>${points}</strong></div><div class="grid dashboard-stats">${stats.map(([label, value]) => `<article class="card"><span class="tag">${label}</span><h2>${value}</h2></article>`).join('')}</div><h2 class="section-title">Your learning path</h2><div class="grid">${courseCards}</div>${reviewCourse ? `<section class="card review-suggestion"><span class="tag">A GOOD NEXT STEP</span><h2>Review ${safe(reviewCourse.title)}</h2><p class="muted">Revisit ${reviewAttempt.passed ? 'a recent chapter quiz' : 'a chapter quiz you can strengthen'} and practice the ideas again.</p><a class="btn" href="course.html?id=${encodeURIComponent(reviewCourse.id)}#chapter-quiz-${encodeURIComponent(reviewAttempt.chapterId)}">Review chapter quiz →</a></section>` : ''}<section class="card dashboard-bookmarks"><h2>Saved lessons</h2>${bookmarkLinks || '<p class="muted">Bookmark a lesson to keep it close at hand.</p>'}<a class="ghost" href="bookmarks.html">Manage saved lessons</a></section><article class="card dashboard-practice"><div><span class="tag">PRACTICE</span><h3>Build confidence with a short challenge</h3><p class="muted">Solve a short challenge in the browser and run your code to check the result.</p></div><a class="btn" href="practice.html">Open practice lab →</a></article>`;
  } catch (error) { showPageError(content, error); }
}

function addLessonCompletion(content) {
  const codeCard = content.querySelector('#code')?.closest('.card');
  if (!codeCard) return;
  const params = new URLSearchParams(location.search);
  const course = params.get('course') || 'javascript-foundations';
  const lesson = params.get('lesson') || 'beginner-lesson-1-1';
  const button = document.createElement('button'); button.className = 'ghost'; button.textContent = 'Mark lesson complete';
  const message = document.createElement('span'); message.className = 'muted'; message.style.marginLeft = '12px';
  button.onclick = async () => {
    try { await api(`/api/courses/${encodeURIComponent(course)}/lessons/${encodeURIComponent(lesson)}/complete`, { method: 'POST', body: '{}' }); message.textContent = 'Saved to your learning progress.'; }
    catch (error) { message.textContent = error.message; if (error.message.includes('sign in')) setTimeout(() => { location.href = 'login.html'; }, 900); }
  };
  codeCard.append(button, message);
}

async function loadCommunityPage(content) {
  let user;
  try { ({ user } = await api('/api/me')); }
  catch (error) { showPageError(content, error); return; }
  if (!user) {
    document.querySelector('#app').innerHTML = `<main class="community-public"><header class="community-public-header"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><a class="community-login" href="login.html">Log in</a></header><section class="community-public-intro"><div class="k">LEARN TOGETHER</div><h1 class="title">A place to learn out loud.</h1><p class="muted">See what learners are discussing. Sign in to post, reply, and join your course-level message group (messages refresh every eight seconds).</p></section><section class="community-public-compose"><h2>Join the conversation</h2><p class="muted">Have a question or a win to share? Sign in to post, reply, or message your learner group.</p><button type="button" class="field community-comment-prompt" aria-label="Sign in to write a comment">Write a comment or question…</button><a class="btn" href="login.html">Sign in to comment</a><span>New to Scriptly? <a href="signup.html">Create an account</a></span></section><section class="community-public-posts"><div class="section-heading"><div class="k">COMMUNITY PREVIEW</div><h2>Recent learner discussions</h2><p class="muted">A preview of the kinds of conversations you can join.</p></div><article class="card discussion"><div class="post-meta">EXAMPLE QUESTION <span>Sample discussion</span></div><h3>Why does returning a function differ from calling it?</h3><p>I am learning callbacks and keep mixing up returning a function and invoking it right away. Could someone explain with a small example?</p><div class="discussion-foot"><span>♡ 12 helpful</span><span>Example learner · 3 example replies</span></div></article><article class="card discussion"><div class="post-meta">EXAMPLE PROJECT <span>Sample discussion</span></div><h3>My first weather app is live</h3><p>I built a small weather app with fetch and async/await. I learned a lot about loading and error states.</p><div class="discussion-foot"><span>♡ 8 helpful</span><span>Example learner · 2 example replies</span></div></article><article class="card discussion"><div class="post-meta">EXAMPLE TIP <span>Sample discussion</span></div><h3>Use console.log to inspect one step at a time</h3><p>Printing intermediate values helped me understand why my array loop skipped an item.</p><div class="discussion-foot"><span>♡ 6 helpful</span><span>Example learner</span></div></article><p class="community-preview-note">Example discussions shown to visitors. Member posts, rankings, and level chat are private to signed-in learners.</p></section><footer class="site-footer public-footer"><div class="footer-brand"><a class="brand" href="index.html"><i>{ }</i>scriptly</a><p>Learn JavaScript by making things and understanding how they work.</p><small>© 2026 Scriptly</small><div class="footer-legal"><a href="privacy.html">Privacy</a><span aria-hidden="true">·</span><a href="terms.html">Terms</a></div></div><div class="footer-navigation"><nav class="footer-links footer-row-explore" aria-label="Explore"><h2>Explore</h2><a href="courses.html">Courses</a><a href="practice.html">Practice lab</a><a href="community.html">Community</a><a href="assignments.html">Projects &amp; quizzes</a></nav><nav class="footer-links footer-row-support" aria-label="Support"><h2>Support</h2><a href="about.html">Our method</a><a href="help.html">Help center</a><a href="contact.html#contact">Contact</a></nav></div></footer></main>`;
    refreshFooter('community');
    const intro = document.querySelector('.community-public-intro');
    const posts = document.querySelector('.community-public-posts');
    const composer = document.querySelector('.community-public-compose');
    const previewGrid = document.createElement('div'); previewGrid.className = 'community-public-grid';
    previewGrid.append(posts, composer); intro?.after(previewGrid);
    if (intro) intro.innerHTML = `<div><div class="k">SCRIPTLY LEARNER COMMUNITY</div><h1 class="title">Better questions.<br><span>Better JavaScript.</span></h1><p class="muted">A thoughtful space to get unstuck, share what you build, and learn with people on the same path.</p><div class="community-hero-tags"><span>Questions & answers</span><span>Project feedback</span><span>Level-based groups</span></div></div><div class="community-hero-aside"><span class="community-orbit" aria-hidden="true">{ JS }</span><b>Learn in public.</b><small>Build · Share · Improve</small></div>`;
    const groupPreview = document.createElement('section'); groupPreview.className = 'community-public-groups'; groupPreview.innerHTML = `<div><div class="k">FIND YOUR PEOPLE</div><h2>Small groups, built around your level.</h2><p class="muted">Join a room with learners working through the same stage of JavaScript.</p></div><div class="public-group-grid">${['beginner','intermediate','advanced'].map((level) => `<article class="public-group-card"><span class="group-level-dot" aria-hidden="true"></span><div><h3>${level[0].toUpperCase() + level.slice(1)}</h3><p><b data-level-count="${level}">…</b> learners · <span data-level-hearts="${level}">♡ …</span> helpful reactions</p></div></article>`).join('')}</div><p class="community-preview-count" data-completion-count>Loading learner activity…</p></section>`;
    const reflections = document.createElement('section'); reflections.className = 'community-reflections'; reflections.innerHTML = `<div class="section-heading"><div class="k">AFTER THE COURSE</div><h2>Learning feels better when you can see your progress.</h2><p class="muted">A preview of the kind of reflection learners can share when they finish a path.</p></div><div class="reflection-grid"><article class="reflection-card"><span>BEGINNER PATH · COMPLETED</span><p>“I finally understand how a function can take a value, transform it, and give something useful back.”</p><small>Example learner · Foundations</small></article><article class="reflection-card"><span>INTERMEDIATE PATH · COMPLETED</span><p>“Building the project made events and the DOM click for me. I can now explain each step instead of copying it.”</p><small>Example learner · Browser projects</small></article><article class="reflection-card"><span>ADVANCED PATH · COMPLETED</span><p>“The quizzes showed me what I needed to revisit, and finishing the final project gave me confidence to keep going.”</p><small>Example learner · Async JavaScript</small></article></div><p class="community-example-note">These are sample reflections for the preview. Learner conversations stay private to their groups.</p></section>`;
    previewGrid.before(groupPreview);
    previewGrid.after(reflections);
    api('/api/community/preview').then(({ learnerCounts, helpfulByLevel, totalLearners, completedCourses }) => {
      groupPreview.querySelectorAll('[data-level-count]').forEach((item) => { item.textContent = Number(learnerCounts?.[item.dataset.levelCount] || 0).toLocaleString(); });
      groupPreview.querySelectorAll('[data-level-hearts]').forEach((item) => { item.textContent = `♡ ${Number(helpfulByLevel?.[item.dataset.levelHearts] || 0).toLocaleString()}`; });
      groupPreview.querySelector('[data-completion-count]').textContent = `${totalLearners || 0} learners across all groups · ${completedCourses || 0} completed course${completedCourses === 1 ? '' : 's'} recorded`;
    }).catch(() => { groupPreview.querySelector('[data-completion-count]').textContent = 'Sign in to join a level group and meet other learners.'; });
    document.querySelector('.community-comment-prompt')?.addEventListener('click', () => { location.href = 'login.html'; });
    return;
  }
  content.innerHTML = `<div class="k">YOUR LEVEL COMMUNITY</div><h1 class="title">Learn together at ${safe(user.level)} level</h1><p class="muted">Ask questions, share projects, and learn with people on the same course path.</p><div class="community-head"><div><strong>Community guidelines</strong><p>Be kind, include code when asking for help, and say what you have tried.</p></div></div><section class="community-groups" aria-label="Learner groups"><div class="community-groups-heading"><div><span class="tag">LEARNER GROUPS</span><h2>Choose your study community</h2></div><p class="muted">Your current learning level determines which room you can chat in.</p></div><div id="community-group-list" class="community-group-list"><p class="muted">Loading groups…</p></div></section><section class="level-hub"><div class="level-hub-heading"><div><span class="tag">YOUR LEARNER GROUP</span><h2>${safe(user.level)} learners</h2><p>Live discussion refreshes every few seconds. Messages disappear after 24 hours unless pinned.</p></div><a class="community-level-link" href="courses.html">Explore your learning path <span aria-hidden="true">↗</span></a></div><div class="community-side-rail"><section class="card leaderboard-panel"><div class="community-panel-heading"><div><span class="tag">THIS LEVEL</span><h3>Leaderboard</h3></div></div><div id="leaderboard-list" aria-live="polite">Loading ranking…</div></section><aside class="community-mascot" aria-label="Your Scriptly study buddy"><div class="mascot-orbit mascot-orbit-one"></div><div class="mascot-orbit mascot-orbit-two"></div><svg class="study-bot" viewBox="0 0 180 190" role="img" aria-labelledby="study-bot-title"><title id="study-bot-title">A little robot waving hello</title><ellipse cx="90" cy="177" rx="48" ry="8" fill="#ff754f" opacity=".16"/><path class="robot-antenna" d="M90 30V18" fill="none" stroke="#ff9a79" stroke-width="4" stroke-linecap="round"/><circle class="robot-antenna-light" cx="90" cy="13" r="6" fill="#ff754f"/><rect x="37" y="42" width="106" height="79" rx="27" fill="#252827" stroke="#ff9a79" stroke-width="3"/><rect x="47" y="53" width="86" height="57" rx="19" fill="#111514"/><circle cx="70" cy="79" r="7" fill="#ffb399"/><circle cx="110" cy="79" r="7" fill="#ffb399"/><path d="M75 94Q90 105 105 94" fill="none" stroke="#ff9a79" stroke-width="4" stroke-linecap="round"/><rect x="27" y="69" width="12" height="27" rx="6" fill="#ff754f"/><rect x="141" y="69" width="12" height="27" rx="6" fill="#ff754f"/><path d="M71 122h38l13 39H58z" fill="#ff754f"/><path d="M78 133h24" stroke="#ffd1c2" stroke-width="4" stroke-linecap="round"/><path class="robot-wave-arm" d="M119 134l22-18 7-24" fill="none" stroke="#ff9a79" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="149" cy="88" r="8" fill="#ff754f"/><path d="M70 159l-7 14m45-14 8 14" stroke="#ff9a79" stroke-width="8" stroke-linecap="round"/><path d="M52 176h19m39 0h19" stroke="#ff754f" stroke-width="7" stroke-linecap="round"/></svg><p class="mascot-caption">One small step at a time.</p></aside></div><section class="card chat-panel" id="level-chat"><div class="community-panel-heading"><div><span class="tag">YOUR LEVEL · REFRESHES EVERY 4 SECONDS</span><h3>Group chat</h3></div><span class="chat-live"><i></i> Live</span></div><label class="chat-search"><span class="sr-only">Search group messages</span><input class="field" id="chat-search" type="search" placeholder="Search group messages…"></label><div id="chat-messages" class="chat-messages" role="log" aria-live="off">Loading messages…</div><div id="chat-replying" class="chat-replying" hidden><span></span><button type="button" data-cancel-chat-reply aria-label="Cancel reply">Cancel</button></div><form id="chat-form" class="chat-form"><label class="sr-only" for="community-message">Write a message to your level group</label><textarea id="community-message" class="field" name="body" maxlength="1500" rows="1" placeholder="Write a message…" required></textarea><input type="hidden" name="replyTo"><button class="btn">Send</button></form><p class="message-retention-note">Group messages disappear after 24 hours unless pinned by a group member.</p><p id="chat-feedback" class="muted" role="status" aria-live="polite"></p></section></section>`;
  const hub = content.querySelector('.level-hub');
  await Promise.all([loadLeaderboard(user.level, user.id), loadGroupChat(user.level, user.id), loadCommunityGroups(user.level)]);
  window.setInterval(() => { if (!document.hidden) loadGroupChat(user.level, user.id); }, 4000);
  const chatBox = hub.querySelector('#chat-messages');
  hub.querySelector('#chat-search').addEventListener('input', applyChatSearch);
  hub.querySelector('[data-cancel-chat-reply]').onclick = () => clearChatReply(hub);
  hub.querySelector('#community-message').addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); hub.querySelector('#chat-form').requestSubmit(); } });
  chatBox.onclick = async (event) => {
    const button = event.target.closest('button[data-chat-action]'); if (!button) return;
    const id = button.dataset.messageId, action = button.dataset.chatAction;
    try {
      if (action === 'contact') { button.disabled = true; await api('/api/community/conversation-requests', { method: 'POST', body: JSON.stringify({ userId: Number(button.dataset.userId) }) }); const feedback = hub.querySelector('#chat-feedback'); if (feedback) feedback.textContent = 'Request sent. Continue the conversation from Messages when they accept.'; await loadGroupChat(user.level, user.id); return; }
      if (action === 'pin') { await api(`/api/community/chat/${encodeURIComponent(user.level)}/${id}/pin`, { method: 'PATCH', body: JSON.stringify({ pinned: button.dataset.pinned !== 'true' }) }); await loadGroupChat(user.level, user.id); return; }
      if (action === 'reply') { const message = button.closest('.chat-message'); hub.querySelector('[name="replyTo"]').value = id; const quote = hub.querySelector('#chat-replying'); quote.hidden = false; quote.querySelector('span').textContent = `Replying to ${message.dataset.messageName}: ${message.dataset.messageBody.slice(0, 90)}`; hub.querySelector('#community-message').focus(); return; }
      if (action === 'react') await api(`/api/community/chat/${encodeURIComponent(user.level)}/${id}/reactions`, { method: 'POST', body: JSON.stringify({ emoji: button.dataset.emoji }) });
      if (action === 'edit') { const article = button.closest('.chat-message'); article.querySelector('.chat-message-body').outerHTML = `<div class="chat-message-edit"><textarea class="field chat-inline-editor" data-chat-edit-input maxlength="1500" aria-label="Edit message">${safe(article.dataset.messageBody)}</textarea><div class="chat-message-tools"><button type="button" data-chat-action="save-edit" data-message-id="${id}">Save edit</button><button type="button" data-chat-action="cancel-edit" data-message-id="${id}">Cancel</button></div></div>`; article.querySelector('[data-chat-edit-input]').focus(); return; }
      if (action === 'save-edit') { const body = button.closest('.chat-message').querySelector('[data-chat-edit-input]')?.value; if (!body?.trim()) return; await api(`/api/community/chat/${encodeURIComponent(user.level)}/${id}`, { method: 'PATCH', body: JSON.stringify({ body }) }); }
      if (action === 'cancel-edit') { await loadGroupChat(user.level, user.id); return; }
      if (action === 'delete') { if (!confirm('Delete this message for everyone in the group?')) return; await api(`/api/community/chat/${encodeURIComponent(user.level)}/${id}`, { method: 'DELETE' }); }
      await loadGroupChat(user.level, user.id);
    } catch (error) { showToast(error.message); }
  };
  hub.querySelector('#chat-form').onsubmit = async (event) => {
    event.preventDefault(); const input = event.currentTarget.elements.body;
    const feedback = hub.querySelector('#chat-feedback');
    try { await api(`/api/community/chat/${encodeURIComponent(user.level)}`, { method: 'POST', body: JSON.stringify({ body: input.value, replyTo: event.currentTarget.elements.replyTo.value || null }) }); input.value = ''; clearChatReply(hub); if (feedback) feedback.textContent = 'Message sent.'; await loadGroupChat(user.level, user.id); }
    catch (error) { if (feedback) feedback.textContent = error.message; }
  };

}

async function loadLeaderboard(level, currentUserId) {
  const box = document.querySelector('#leaderboard-list'); if (!box) return;
  try {
    const { leaderboard } = await api('/api/community/leaderboard');
    box.innerHTML = leaderboard.length ? `<ol class="ranking-list">${leaderboard.map((entry) => `<li class="${entry.userId === currentUserId ? 'is-current' : ''}"><span><i>#${entry.rank}</i>${safe(entry.name)}${entry.userId === currentUserId ? '<small>You</small>' : ''}</span><b>${entry.points} pts</b></li>`).join('')}</ol>` : '<p class="muted">Be the first learner on this ranking.</p>';
  } catch (error) { box.textContent = error.message; }
}

async function loadCommunityGroups(currentLevel) {
  const list = document.querySelector('#community-group-list'); if (!list) return;
  try {
    const { groups } = await api('/api/community/groups');
    list.innerHTML = groups.map((group) => {
      const current = group.level === currentLevel;
      return `<article class="community-group-card ${current ? 'is-current' : 'is-locked'}"><span class="group-level-dot" aria-hidden="true"></span><div><span class="tag">${current ? 'YOUR ROOM' : 'LEVEL ROOM'}</span><h3>${safe(group.level[0].toUpperCase() + group.level.slice(1))}</h3><p>${group.learnerCount} ${group.learnerCount === 1 ? 'learner' : 'learners'} · ♡ ${group.helpful} helpful reactions</p></div>${current ? '<a href="#level-chat">Open group chat ↓</a>' : '<span class="group-access-note">Chat opens when your profile reaches this level</span>'}</article>`;
    }).join('');
  } catch (error) { list.innerHTML = `<p class="muted">${safe(error.message)}</p>`; }
}

async function loadGroupChat(level, currentUserId) {
  const box = document.querySelector('#chat-messages'); if (!box) return;
  const refreshToken = String((Number(box.dataset.refreshToken) || 0) + 1);
  box.dataset.refreshToken = refreshToken;
  try {
    const { messages } = await api(`/api/community/chat/${encodeURIComponent(level)}`);
    if (box.dataset.refreshToken !== refreshToken) return;
    const previousScrollTop = box.scrollTop;
    const wasNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
    box.innerHTML = messages.length ? messages.map((message) => {
      const initials = String(message.name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
      const reactionButtons = ['👍', '❤️', '🎉', '🤔'].map((emoji) => { const users = message.reactions?.[emoji] || []; return `<button type="button" data-chat-action="react" data-message-id="${message.id}" data-emoji="${emoji}" class="${users.includes(currentUserId) ? 'is-active' : ''}" aria-label="React ${emoji}">${emoji}${users.length ? ` ${users.length}` : ''}</button>`; }).join('');
      const ownActions = message.userId === currentUserId ? `<button type="button" class="chat-own-action" data-chat-action="edit" data-message-id="${message.id}">Edit</button><button type="button" class="chat-own-action" data-chat-action="delete" data-message-id="${message.id}">Delete</button>` : '';
      const contactAction = message.userId === currentUserId ? '' : message.contactStatus === 'accepted'
        ? `<a class="chat-contact-add" href="messages.html?conversation=${message.contactRequestId}" aria-label="Message ${safe(message.name)}" title="Open conversation">↗</a>`
        : message.contactStatus === 'pending' && message.contactRequestIncoming
          ? `<a class="chat-contact-add" href="messages.html?request=${message.contactRequestId}" aria-label="Respond to ${safe(message.name)}'s contact request" title="Respond to request">!</a>`
          : message.contactStatus === 'pending'
            ? '<span class="chat-contact-pending" title="Contact request pending">…</span>'
            : `<button type="button" class="chat-contact-add" data-chat-action="contact" data-user-id="${message.userId}" aria-label="Add ${safe(message.name)} as a contact" title="Add contact">+</button>`;
      const pinned = message.pinnedBy?.length > 0, pinnedByMe = message.pinnedBy?.includes(currentUserId);
      return `<article class="chat-message ${message.userId === currentUserId ? 'is-mine' : ''} ${pinned ? 'is-pinned' : ''}" data-message-id="${message.id}" data-message-name="${safe(message.name)}" data-message-body="${safe(message.body)}"><span class="chat-avatar-wrap"><span class="chat-avatar" aria-hidden="true">${safe(initials)}</span>${contactAction}</span><div class="chat-message-main"><div class="chat-message-head"><b>${safe(message.name)}${message.userId === currentUserId ? ' · You' : ''}${pinned ? '<span class="message-pin-label">Pinned</span>' : ''}</b><time datetime="${safe(message.createdAt)}">${safe(new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${message.editedAt ? ' · edited' : ''}</time></div>${message.replyTo ? `<blockquote class="chat-reply-context"><b>${safe(message.replyTo.name)}:</b> ${safe(message.replyTo.body)}</blockquote>` : ''}<p class="chat-message-body">${safe(message.body)}</p><div class="chat-message-tools"><button type="button" data-chat-action="reply" data-message-id="${message.id}">Reply</button>${reactionButtons}<button type="button" data-chat-action="pin" data-message-id="${message.id}" data-pinned="${pinnedByMe}">${pinnedByMe ? 'Unpin' : 'Pin'}</button>${ownActions}</div></div></article>`;
    }).join('') : '<p class="muted">No messages yet. Say hello to your group.</p>';
    box.scrollTop = wasNearBottom ? box.scrollHeight : previousScrollTop;
    applyChatSearch();
  } catch (error) { box.textContent = error.message; }
}

function clearChatReply(hub) { hub.querySelector('[name="replyTo"]').value = ''; hub.querySelector('#chat-replying').hidden = true; hub.querySelector('#chat-replying span').textContent = ''; }
function applyChatSearch() { const query = (document.querySelector('#chat-search')?.value || '').trim().toLowerCase(); document.querySelectorAll('#chat-messages .chat-message').forEach((message) => { message.hidden = Boolean(query) && !message.textContent.toLowerCase().includes(query); }); }

async function loadMessagesPage(content) {
  try {
    const { user } = await api('/api/me');
    if (!user) {
      content.innerHTML = '<div class="k">LEARNER MESSAGES</div><h1 class="title">Sign in to message learners</h1><p class="muted">Your contacts, requests, and private conversations are available after you sign in.</p><a class="btn" href="login.html?next=messages.html">Sign in</a> <a class="ghost" href="signup.html">Create account</a>';
      return;
    }
    content.innerHTML = `<div class="k">YOUR INBOX</div><h1 class="title">Messages</h1><p class="muted messages-intro">Your learner conversations, requests, and new messages in one place.</p><section class="private-messaging card" id="private-messaging"><header class="dm-inbox-header"><div><span class="tag">PRIVATE MESSAGES</span><p class="muted">Messages expire after 24 hours unless pinned.</p></div><button type="button" class="btn dm-new-message" data-open-contact-search><span aria-hidden="true">＋</span> New message</button></header><section class="private-contact-search" aria-label="Find a learner" hidden><div class="dm-search-heading"><div><h2>Find a learner</h2><p class="muted">Search by username or display name.</p></div><button type="button" class="ghost" data-close-contact-search aria-label="Close learner search">Close</button></div><label class="sr-only" for="private-user-search">Search by username or name</label><input class="field" id="private-user-search" type="search" autocomplete="off" placeholder="Search @username or name…" aria-controls="learner-search-results"><div id="learner-search-results" class="learner-search-results" aria-live="polite"><p class="muted">Enter at least 2 characters to find learners.</p></div><p id="conversation-request-feedback" class="muted" role="status" aria-live="polite"></p></section><div class="dm-inbox"><aside class="dm-sidebar"><div class="dm-tabs" role="tablist" aria-label="Inbox folders"><button type="button" class="dm-tab is-active" role="tab" aria-selected="true" data-inbox-tab="chats">Chats <span id="dm-chat-count"></span></button><button type="button" class="dm-tab" role="tab" aria-selected="false" data-inbox-tab="requests">Requests <span id="dm-request-count"></span></button></div><section class="dm-list-panel" data-inbox-panel="chats"><div id="conversation-list" class="dm-conversation-list" aria-live="polite">Loading conversations…</div></section><section class="dm-list-panel" data-inbox-panel="requests" hidden><div id="conversation-requests" class="dm-request-list" aria-live="polite">Loading requests…</div></section></aside><section class="dm-chat-panel" aria-label="Conversation"><div class="dm-empty-state" id="dm-empty-state"><span class="dm-empty-icon" aria-hidden="true">✉</span><h2>Your messages</h2><p class="muted">Choose a conversation to pick up where you left off, or start a new one.</p><button type="button" class="ghost" data-open-contact-search>Start a conversation</button></div><section id="private-thread" class="private-thread" hidden><div class="private-thread-heading"><span class="private-contact-avatar" id="private-thread-avatar" aria-hidden="true">?</span><div><h2 id="private-thread-title">Private conversation</h2><p class="muted">Private conversation</p></div><button type="button" class="ghost" data-close-private-thread aria-label="Back to conversations">Back</button></div><div id="private-thread-messages" class="private-thread-messages" role="log" aria-live="off"></div><form id="private-thread-form" class="private-thread-form"><label class="sr-only" for="private-message-input">Write a private message</label><textarea class="field" id="private-message-input" name="body" maxlength="3000" rows="2" placeholder="Write a message…" required></textarea><button class="btn" aria-label="Send message">Send</button></form><p class="message-retention-note">Messages expire after 24 hours unless pinned.</p><p class="muted" id="private-thread-feedback" role="status" aria-live="polite"></p></section></section></div></section>`;
    await loadPrivateMessaging(content, user);
  } catch (error) { showPageError(content, error); if (error.message.includes('sign in')) location.href = 'login.html?next=messages.html'; }
}

async function loadPrivateMessaging(content, user) {
  const panel = content.querySelector('#private-messaging'); if (!panel) return;
  try {
    const { requests = [], conversations = [] } = await api('/api/community/private');
    const requestList = panel.querySelector('#conversation-requests');
    const visibleRequests = requests.filter((item) => item.status === 'pending');
    requestList.innerHTML = visibleRequests.length ? visibleRequests.map((item) => item.toUserId === user.id
      ? `<article class="private-list-item" data-conversation-request="${item.id}"><span class="private-contact-avatar" aria-hidden="true">${safe(item.fromName.slice(0, 1).toUpperCase())}</span><div><b>${safe(item.fromName)}</b><small>Wants to start a private conversation · ${safe(new Date(item.createdAt).toLocaleString())}</small><div class="private-request-actions"><button class="btn" type="button" data-request-action="accepted" data-request-id="${item.id}">Accept</button><button class="ghost" type="button" data-request-action="declined" data-request-id="${item.id}">Decline</button></div></div></article>`
      : `<article class="private-list-item"><div><b>${safe(item.toName)}</b><small>Request sent · waiting for a response</small></div><span class="tag">PENDING</span></article>`).join('') : '<p class="muted">No pending conversation requests.</p>';
    const conversationList = panel.querySelector('#conversation-list');
    conversationList.innerHTML = conversations.length ? conversations.map((conversation) => `<button type="button" class="private-conversation-link" data-open-conversation="${conversation.id}" data-conversation-name="${safe(conversation.otherName)}"><span class="private-contact-avatar" aria-hidden="true">${safe(conversation.otherName.slice(0, 1).toUpperCase())}</span><span class="dm-conversation-copy"><b>${safe(conversation.otherName)}${conversation.unreadCount ? ` <i class="private-unread">${conversation.unreadCount} new</i>` : ''}</b><small>${conversation.lastMessage ? safe(conversation.lastMessage.body) : 'Start a conversation'}</small></span><time>${conversation.lastMessage ? safe(new Date(conversation.lastMessage.createdAt).toLocaleDateString()) : ''}</time></button>`).join('') : '<div class="dm-list-empty"><p>No conversations yet.</p><button class="ghost" type="button" data-open-contact-search>Find a learner</button></div>';
    panel.querySelector('#dm-chat-count').textContent = conversations.length ? `(${conversations.length})` : '';
    panel.querySelector('#dm-request-count').textContent = visibleRequests.length ? `(${visibleRequests.length})` : '';
    panel.querySelectorAll('[data-inbox-tab]').forEach((tab) => tab.onclick = () => {
      panel.querySelectorAll('[data-inbox-tab]').forEach((item) => { const active = item === tab; item.classList.toggle('is-active', active); item.setAttribute('aria-selected', String(active)); });
      panel.querySelectorAll('[data-inbox-panel]').forEach((section) => { section.hidden = section.dataset.inboxPanel !== tab.dataset.inboxTab; });
    });
    panel.querySelectorAll('[data-open-contact-search]').forEach((button) => button.onclick = () => { const searchPanel = panel.querySelector('.private-contact-search'); searchPanel.hidden = false; searchPanel.querySelector('#private-user-search').focus(); });
    panel.querySelector('[data-close-contact-search]').onclick = () => { panel.querySelector('.private-contact-search').hidden = true; };
    requestList.onclick = async (event) => {
      const button = event.target.closest('[data-request-action]'); if (!button) return;
      button.disabled = true;
      const peerName = button.closest('.private-list-item').querySelector('b').textContent;
      try { await api(`/api/community/conversation-requests/${button.dataset.requestId}`, { method: 'PATCH', body: JSON.stringify({ status: button.dataset.requestAction }) }); await loadPrivateMessaging(content, user); if (button.dataset.requestAction === 'accepted') { history.replaceState(null, '', `messages.html?conversation=${button.dataset.requestId}`); await openPrivateConversation(panel, button.dataset.requestId, peerName, user.id); } }
      catch (error) { showToast(error.message); button.disabled = false; }
    };
    conversationList.onclick = (event) => { const button = event.target.closest('[data-open-conversation]'); if (button) openPrivateConversation(panel, button.dataset.openConversation, button.dataset.conversationName, user.id); };
    const search = panel.querySelector('#private-user-search'), results = panel.querySelector('#learner-search-results'), feedback = panel.querySelector('#conversation-request-feedback');
    let searchTimer;
    search.oninput = () => {
      clearTimeout(searchTimer);
      const query = search.value.trim();
      if (query.replace(/^@/, '').length < 2) { results.innerHTML = '<p class="muted">Enter at least 2 characters to find learners.</p>'; return; }
      results.innerHTML = '<p class="muted">Searching learners…</p>';
      searchTimer = setTimeout(async () => {
        try {
          const { learners = [] } = await api(`/api/community/learners?q=${encodeURIComponent(query)}`);
          if (!learners.length) { results.innerHTML = '<p class="muted">No learners match that search.</p>'; return; }
          const connected = new Set(conversations.map((item) => item.otherUserId));
          const pending = new Set(requests.filter((item) => item.status === 'pending').map((item) => item.fromUserId === user.id ? item.toUserId : item.fromUserId));
          results.innerHTML = learners.map((learner) => {
            const status = connected.has(learner.id) ? 'Connected' : pending.has(learner.id) ? 'Request pending' : '';
            const avatar = learner.avatar ? `<img class="private-contact-avatar" src="${safe(learner.avatar)}" alt="">` : `<span class="private-contact-avatar" aria-hidden="true">${safe(learner.name.slice(0, 1).toUpperCase())}</span>`;
            return `<article class="learner-search-result">${avatar}<span class="learner-search-identity"><b>${safe(learner.name)}</b><small>@${safe(learner.username)} · ${safe(learner.level)}</small></span>${status ? `<span class="tag">${status}</span>` : `<button class="add-contact-button" type="button" data-add-contact="${learner.id}" aria-label="Add ${safe(learner.name)} as a contact" title="Add contact">+</button>`}</article>`;
          }).join('');
        } catch (error) { results.innerHTML = `<p class="muted">${safe(error.message)}</p>`; }
      }, 220);
    };
    results.onclick = async (event) => {
      const button = event.target.closest('[data-add-contact]'); if (!button) return;
      button.disabled = true; feedback.textContent = '';
      try { await api('/api/community/conversation-requests', { method: 'POST', body: JSON.stringify({ userId: button.dataset.addContact }) }); feedback.textContent = 'Request sent. You can message after it is accepted.'; await loadPrivateMessaging(content, user); panel.querySelector('#private-user-search')?.dispatchEvent(new Event('input', { bubbles: true })); }
      catch (error) { feedback.textContent = error.message; button.disabled = false; }
    };
    panel.querySelector('[data-close-private-thread]').onclick = () => { panel.querySelector('#private-thread').hidden = true; panel.querySelector('#dm-empty-state').hidden = false; panel.querySelectorAll('[data-open-conversation]').forEach((item) => item.classList.remove('is-active')); clearInterval(window.scriptlyPrivateChatPoll); window.scriptlyPrivateChatPoll = null; };
    const query = new URLSearchParams(location.search), openId = query.get('conversation');
    if (openId && conversations.some((item) => String(item.id) === openId)) { const conversation = conversations.find((item) => String(item.id) === openId); await openPrivateConversation(panel, openId, conversation.otherName, user.id); }
    if (query.has('request')) { panel.querySelector('[data-inbox-tab="requests"]')?.click(); const request = [...panel.querySelectorAll('[data-conversation-request]')].find((item) => item.dataset.conversationRequest === query.get('request')); if (request) request.classList.add('has-request-focus'); }
  } catch (error) { panel.querySelector('#conversation-requests').textContent = error.message; }
}
async function openPrivateConversation(panel, conversationId, otherName, currentUserId) {
  const thread = panel.querySelector('#private-thread'); thread.hidden = false; panel.querySelector('#dm-empty-state').hidden = true; panel.querySelectorAll('[data-open-conversation]').forEach((item) => item.classList.toggle('is-active', item.dataset.openConversation === String(conversationId))); thread.dataset.conversationId = conversationId;
  panel.querySelector('#private-thread-title').textContent = `Conversation with ${otherName}`;
  panel.querySelector('#private-thread-avatar').textContent = String(otherName || '?').slice(0, 1).toUpperCase();
  const messagesBox = panel.querySelector('#private-thread-messages'); messagesBox.innerHTML = '<p class="muted">Loading messages…</p>';
  clearInterval(window.scriptlyPrivateChatPoll); window.scriptlyPrivateChatPoll = null;
  messagesBox.onclick = async (event) => {
    const button = event.target.closest('[data-private-pin]'); if (!button) return;
    button.disabled = true;
    try { await api(`/api/community/conversations/${conversationId}/messages/${button.dataset.messageId}/pin`, { method: 'PATCH', body: JSON.stringify({ pinned: button.dataset.pinned !== 'true' }) }); await refreshPrivateConversation(panel, conversationId, currentUserId); }
    catch (error) { panel.querySelector('#private-thread-feedback').textContent = error.message; }
    finally { button.disabled = false; }
  };
  await refreshPrivateConversation(panel, conversationId, currentUserId);
  window.scriptlyPrivateChatPoll = window.setInterval(() => {
    if (!document.hidden && !thread.hidden && thread.dataset.conversationId === String(conversationId)) refreshPrivateConversation(panel, conversationId, currentUserId);
  }, 4000);
  panel.querySelector('#private-thread-form').onsubmit = async (event) => {
    event.preventDefault(); const form = event.currentTarget, input = form.elements.body, feedback = panel.querySelector('#private-thread-feedback');
    try { await api(`/api/community/conversations/${conversationId}/messages`, { method: 'POST', body: JSON.stringify({ body: input.value }) }); input.value = ''; feedback.textContent = ''; await refreshPrivateConversation(panel, conversationId, currentUserId, true); }
    catch (error) { feedback.textContent = error.message; }
  };
  thread.scrollIntoView({ behavior: document.documentElement.classList.contains('reduce-motion') ? 'auto' : 'smooth', block: 'nearest' });
}

async function refreshPrivateConversation(panel, conversationId, currentUserId, scrollToBottom = false) {
  const messagesBox = panel.querySelector('#private-thread-messages');
  const refreshToken = String((Number(messagesBox.dataset.refreshToken) || 0) + 1);
  messagesBox.dataset.refreshToken = refreshToken;
  try {
    const { messages } = await api(`/api/community/conversations/${conversationId}/messages`);
    if (messagesBox.dataset.refreshToken !== refreshToken) return;
    const previousScrollTop = messagesBox.scrollTop;
    const wasNearBottom = messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight < 48;
    messagesBox.innerHTML = messages.length ? messages.map((message) => {
      const initials = String(message.name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
      const pinned = message.pinnedBy?.length > 0, pinnedByMe = message.pinnedBy?.includes(currentUserId);
      return `<article class="private-message ${message.userId === currentUserId ? 'is-mine' : ''} ${pinned ? 'is-pinned' : ''}"><span class="chat-avatar" aria-hidden="true">${safe(initials)}</span><div class="private-message-main"><div><b>${safe(message.name)}${message.userId === currentUserId ? ' · You' : ''}${pinned ? '<span class="message-pin-label">Pinned</span>' : ''}</b><time datetime="${safe(message.createdAt)}">${safe(new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</time></div><p>${safe(message.body)}</p><button class="message-pin-action" type="button" data-private-pin data-message-id="${message.id}" data-pinned="${pinnedByMe}">${pinnedByMe ? 'Unpin' : 'Pin'}</button></div></article>`;
    }).join('') : '<p class="muted">This is the start of your private conversation.</p>';
    messagesBox.scrollTop = wasNearBottom || scrollToBottom ? messagesBox.scrollHeight : previousScrollTop;
    panel.querySelector(`[data-open-conversation="${conversationId}"] .private-unread`)?.remove();
  } catch (error) { messagesBox.textContent = error.message; }
}

async function loadAssignments(content) {
  try {
    const [{ quizzes, projects }, mine] = await Promise.all([
      api('/api/learning-catalog'),
      api('/api/assignments/mine').catch(() => ({ submissions: [] }))
    ]);
    const levelName = (level) => ({ beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' }[String(level || '').toLowerCase()] || 'Beginner');
    const quizRows = quizzes.map((quiz) => `<article class="catalog-row"><div class="catalog-title"><h3>${safe(quiz.title)}</h3><span class="catalog-level level-${safe(quiz.level)}">${safe(levelName(quiz.level))}</span></div><span class="catalog-count">${Number(quiz.solvedBy) || 0} learners passed</span><a class="catalog-open" href="course.html?id=${encodeURIComponent(quiz.courseId)}">Open course →</a></article>`).join('');
    const projectRows = projects.map((project) => {
      const submission = mine.submissions.find((entry) => entry.assignmentId === project.id);
      return `<details class="catalog-project"><summary class="catalog-row"><span class="catalog-title"><h3>${safe(project.title)}</h3><span class="catalog-level level-${safe(project.level)}">${safe(levelName(project.level))}</span></span><span class="catalog-count">${Number(project.solvedBy) || 0} learners completed</span><span class="catalog-open">${submission ? 'Your work · ' + safe(submission.status) : 'View project +'}</span></summary><div class="catalog-project-detail"><p>${safe(project.description)}</p>${submission?.feedback ? `<p class="project-feedback"><b>Mentor feedback</b><br>${safe(submission.feedback)}</p>` : ''}<form class="assignment-form" data-assignment="${safe(project.id)}"><label>Project URL (optional)<input class="field" name="url" type="url" value="${safe(submission?.url || '')}" placeholder="https://your-project.example"></label><label>What did you build or learn?<textarea class="editor" name="notes" placeholder="Describe your approach or a challenge you solved.">${safe(submission?.notes || '')}</textarea></label><button class="btn">${submission ? 'Save project update' : 'Submit project'}</button></form></div></details>`;
    }).join('');
    content.innerHTML = `<div class="k">PRACTICE & BUILD</div><h1 class="title">Projects & quizzes</h1><p class="muted projects-intro">Choose a challenge by its title and difficulty. Counts show learners who passed a quiz or earned a passing project review.</p><section class="catalog-section"><div class="catalog-heading"><h2>Chapter quizzes</h2><span>${quizzes.length} quizzes</span></div><div class="catalog-list">${quizRows || '<p class="muted">Quizzes will appear here as courses are added.</p>'}</div></section><section class="catalog-section"><div class="catalog-heading"><h2>Projects</h2><span>${projects.length} projects</span></div><div class="catalog-list">${projectRows || '<p class="muted">New projects are on the way.</p>'}</div></section>`;
    content.querySelectorAll('.assignment-form').forEach((form) => form.onsubmit = async (event) => {
      event.preventDefault(); const values = Object.fromEntries(new FormData(form));
      try { await api(`/api/assignments/${form.dataset.assignment}/submissions`, { method: 'POST', body: JSON.stringify(values) }); await loadAssignments(content); }
      catch (error) { showToast(error.message); if (error.message.includes('sign in')) location.href = 'login.html'; }
    });
  } catch (error) { showPageError(content, error); }
}

async function loadNotifications(content) {
  try {
    const { notifications } = await api('/api/notifications');
    content.innerHTML = `<div class="k">MESSAGES & ACTIVITY</div><h1 class="title">Notifications</h1><p class="muted">Replies, reactions, private messages, and conversation requests. Select an update to continue the conversation.</p>${notifications.length ? notifications.map((item) => `<article class="card notification ${item.read ? 'is-read' : ''}"><a class="notification-open" data-notification-open="${item.id}" href="${safe(item.href)}">${safe(item.message)} <span aria-hidden="true">↗</span></a><time class="muted" datetime="${safe(item.createdAt)}">${safe(new Date(item.createdAt).toLocaleString())}</time>${item.read ? '' : `<button class="ghost" data-read="${item.id}">Mark read</button>`}</article>`).join('') : '<div class="card"><h3>You are all caught up</h3><p class="muted">Replies, reactions, and private conversation updates will appear here.</p><a href="messages.html">Open Messages →</a></div>'}`;
    content.querySelectorAll('[data-notification-open]').forEach((link) => link.onclick = async (event) => {
      event.preventDefault();
      try { await api(`/api/notifications/${link.dataset.notificationOpen}/read`, { method: 'PATCH', body: '{}' }); } catch { /* Continue to the relevant message even if marking it read fails. */ }
      location.href = link.href;
    });
    content.querySelectorAll('[data-read]').forEach((button) => button.onclick = async () => {
      try { await api(`/api/notifications/${button.dataset.read}/read`, { method: 'PATCH', body: '{}' }); button.closest('.notification').classList.add('is-read'); button.remove(); }
      catch (error) { showToast(error.message); }
    });
    clearInterval(window.scriptlyNotificationPoll);
    window.scriptlyNotificationPoll = window.setInterval(() => { if (!document.hidden && content.isConnected) loadNotifications(content); }, 15000);
  } catch (error) { showPageError(content, error); if (error.message.includes('sign in')) location.href = 'login.html'; }
}

async function loadProfile(content) {
  try {
    const [{ user, settings }, progress, { courses }, leaderboard, exerciseData] = await Promise.all([api('/api/profile'), api('/api/me'), api('/api/courses'), api('/api/community/leaderboard'), api('/api/exercise-attempts')]);
    const courseProgress = courses.map((course) => {
      const enrollment = progress.enrollments.find((item) => item.courseId === course.id);
      const count = enrollment?.completedLessons.length || 0;
      const total = Number(course.lessonCount) || course.lessons?.length || 1;
      const percent = Math.round(count / total * 100);
      const quizCount = new Set(progress.quizAttempts.filter((attempt) => attempt.courseId === course.id && attempt.passed).map((attempt) => attempt.chapterId)).size;
      return `<article class="card"><h3>${safe(course.title)}</h3><p>${count}/${total} lessons · ${percent}% complete · ${quizCount}/${course.chapterCount || 0} chapter quizzes passed</p><div class="progress"><i style="width:${percent}%"></i></div><a href="course.html?id=${encodeURIComponent(course.id)}">Continue course →</a></article>`;
    }).join('');
    const certificates = progress.certificates.length ? progress.certificates.map((cert) => `<article class="certificate" id="certificate-${safe(cert.id)}"><div class="k">SCRIPTLY CERTIFICATE OF COMPLETION</div><h2>${safe(cert.courseTitle)}</h2><p>This certifies that</p><h1>${safe(cert.learnerName)}</h1><p>passed the final examination with a score of at least 80%.</p><small>Certificate ID: ${safe(cert.id)} · Issued ${safe(new Date(cert.issuedAt).toLocaleDateString())}</small><p><button class="ghost" onclick="window.print()">Print certificate</button> <a href="/api/certificates/${encodeURIComponent(cert.id)}" target="_blank" rel="noopener">Verify certificate</a></p></article>`).join('') : '<div class="card"><p class="muted">Pass a course final exam to earn your first certificate.</p></div>';
    const examHistory = progress.examAttempts.length ? `<div class="card"><h3>Final exam history</h3>${progress.examAttempts.map((attempt) => `<p>${safe(courses.find((course) => course.id === attempt.courseId)?.title || attempt.courseId)} · ${attempt.score}% · ${attempt.passed ? 'Passed' : 'Try again'}</p>`).join('')}</div>` : '';
    const rank = leaderboard.leaderboard.find((entry) => entry.userId === user.id);
    let localPracticeHistory = []; try { localPracticeHistory = JSON.parse(localStorage.getItem('scriptly-exercise-history') || '[]'); if (!Array.isArray(localPracticeHistory)) localPracticeHistory = []; } catch { localPracticeHistory = []; }
    const practiceHistory = exerciseData.attempts?.length ? exerciseData.attempts : localPracticeHistory;
    content.innerHTML = `<div class="k">YOUR LEARNING RECORD</div><h1 class="title">Profile</h1><div class="profile-summary"><div class="card"><span class="tag">CURRENT LEVEL</span><h2>${safe(user.level)}</h2></div><div class="card"><span class="tag">LEARNING POINTS</span><h2>${progress.points}</h2></div><div class="card"><span class="tag">LEVEL RANK</span><h2>${rank ? `#${rank.rank}` : '—'}</h2></div></div><form id="profile-form" class="card"><h3>Account details</h3><p class="muted profile-username">Your learner username: <b>@${safe(user.username)}</b> · Share it so others can find you.</p><div class="profile-edit"><div class="profile-avatar-wrap">${user.avatar ? `<img id="profile-avatar-preview" class="profile-avatar" src="${safe(user.avatar)}" alt="Profile photo preview">` : '<div id="profile-avatar-preview" class="profile-avatar-placeholder" aria-label="No profile photo selected">Add photo</div>'}<label class="avatar-upload">Choose profile photo<input class="field" name="avatarFile" type="file" accept="image/png,image/jpeg,image/webp"></label><small>PNG, JPG, or WebP · up to 300 KB</small></div><div class="profile-fields"><label>Name<input class="field" name="name" value="${safe(user.name)}" required maxlength="80"></label><label>Email<input class="field" value="${safe(user.email)}" disabled></label><label>About you<textarea class="editor" name="bio" maxlength="500" placeholder="What are you learning?">${safe(user.bio || '')}</textarea></label></div></div><button class="btn">Save profile</button><p class="muted" aria-live="polite"></p></form><form id="password-form" class="card"><h3>Change password</h3><label>Current password<input class="field" name="currentPassword" type="password" autocomplete="current-password" required></label><label>New password<input class="field" name="newPassword" type="password" minlength="8" autocomplete="new-password" required></label><button class="ghost">Update password</button><p class="muted" role="status" aria-live="polite"></p></form><h2 class="section-title">Course progress</h2>${courseProgress}<h2 class="section-title">Quiz & exam history</h2><div class="card"><h3>Chapter quizzes</h3>${progress.quizAttempts.length ? progress.quizAttempts.slice().reverse().map((attempt) => `<p>${safe(courses.find((course) => course.id === attempt.courseId)?.title || attempt.courseId)} · ${safe(attempt.chapterId)} · ${attempt.score}% · ${attempt.passed ? 'Passed' : 'Review and retry'}</p>`).join('') : '<p class="muted">Chapter quiz scores will appear here.</p>'}</div>${examHistory}<h2 class="section-title">Practice history</h2><div class="card">${practiceHistory.length ? practiceHistory.map((attempt) => `<p>${safe(attempt.title)} · ${safe(new Date(attempt.completedAt).toLocaleString())} · ${attempt.passed ? 'Passed' : 'Try again'}</p>`).join('') : '<p class="muted">Practice check attempts are recorded in this browser.</p>'}</div><h2 class="section-title">Certificates</h2>${certificates}<p class="muted"><a href="settings.html">Accessibility preferences</a> · <a href="bookmarks.html">Saved lessons</a> · <a href="community.html">Open your ${safe(user.level)} community</a></p>`;
    content.querySelector('#profile-form').elements.avatarFile.addEventListener('change', (event) => {
      const file = event.currentTarget.files?.[0]; if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 300000) { event.currentTarget.value = ''; showToast('Choose a PNG, JPG, or WebP image smaller than 300 KB.'); return; }
      const reader = new FileReader(); reader.onload = () => { const old = content.querySelector('#profile-avatar-preview'); const image = document.createElement('img'); image.id = 'profile-avatar-preview'; image.className = 'profile-avatar'; image.alt = 'Profile photo preview'; image.src = reader.result; old.replaceWith(image); }; reader.readAsDataURL(file);
    });
    content.querySelector('#profile-form').onsubmit = async (event) => {
      event.preventDefault(); const form = event.currentTarget; const message = form.querySelector('.muted');
      try { let avatar = user.avatar || ''; const file = form.elements.avatarFile.files[0]; if (file) { if (file.size > 300000) throw new Error('Choose an image smaller than 300 KB.'); avatar = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); }); } const result = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ name: form.elements.name.value, bio: form.elements.bio.value, avatar }) }); message.textContent = `Saved. Welcome, ${result.user.name}.`; const accountLink = document.querySelector('.top a[href="profile.html"]'); if (accountLink) accountLink.textContent = result.user.name; }
      catch (error) { message.textContent = error.message; }
    };
    content.querySelector('#password-form').onsubmit = async (event) => { event.preventDefault(); const form = event.currentTarget; const message = form.querySelector('[role=status]'); try { await api('/api/profile/password', { method: 'PUT', body: JSON.stringify(Object.fromEntries(new FormData(form))) }); form.reset(); message.textContent = 'Password updated. Other sessions were signed out.'; } catch (error) { message.textContent = error.message; } };
  } catch (error) { showPageError(content, error); if (error.message.includes('sign in')) location.href = 'login.html'; }
}

async function loadSettings(content) {
  const options = [['reduceMotion','Reduce motion'],['largerText','Larger text']];
  try {
    const { settings } = await api('/api/profile');
    applyPreferences(settings);
    content.innerHTML = `<div class="k">ACCESSIBILITY</div><h1 class="title">Reading preferences</h1><form id="settings-form" class="card"><h3>Accessibility options</h3>${options.map(([key,label]) => `<label class="setting-row"><input type="checkbox" name="${key}" ${settings[key] ? 'checked' : ''}> ${label}</label>`).join('')}<p class="muted">Change between dark and light mode anytime with the sun or moon button in the header.</p><button class="btn">Save preferences</button><p class="muted" aria-live="polite"></p></form>`;
    content.querySelector('#settings-form').onsubmit = async (event) => {
      event.preventDefault(); const form = event.currentTarget; const message = form.querySelector('[aria-live]');
      const values = Object.fromEntries(options.map(([key]) => [key, form.elements[key].checked]));
      try { const result = await api('/api/settings', { method: 'PUT', body: JSON.stringify(values) }); applyPreferences(result.settings); message.textContent = 'Preferences saved and applied.'; }
      catch (error) { message.textContent = error.message; }
    };
  } catch (error) { showPageError(content, error); if (error.message.includes('sign in')) location.href = 'login.html'; }
}

function applyPreferences(settings = {}) {
  let storedDarkMode = null; try { storedDarkMode = localStorage.getItem('scriptly-dark-mode'); } catch { /* Use the default theme. */ }
  const darkMode = typeof settings.darkMode === 'boolean' ? settings.darkMode : storedDarkMode !== 'false';
  try { localStorage.setItem('scriptly-dark-mode', String(darkMode)); } catch { /* Keep the applied preference for this page. */ }
  document.body.classList.toggle('theme-light', !darkMode);
  document.documentElement.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
  document.documentElement.classList.toggle('larger-text', Boolean(settings.largerText));
}

function showPageError(target, error) {
  const note = document.createElement('section'); note.className = 'role-notice page-feedback'; note.setAttribute('role', 'alert');
  const heading = document.createElement('strong'); heading.textContent = 'This page could not load.';
  const detail = document.createElement('p'); detail.textContent = error.message || 'Check your connection and try again.';
  const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'ghost'; retry.textContent = 'Try again'; retry.onclick = () => location.reload();
  note.replaceChildren(heading, detail, retry); target.replaceChildren(note);
}







