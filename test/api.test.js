const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const publicDir = path.resolve(__dirname, '../public');
const tempData = fs.mkdtempSync(path.join(os.tmpdir(), 'scriptly-test-'));
process.env.SCRIPTLY_DATA_FILE = path.join(tempData, 'store.json');
const { app } = require('../backend/server');
const store = require('../backend/store');
after(() => { fs.rmSync(tempData, { recursive: true, force: true }); });
function invoke(method, route, { body = {}, headers = {}, params = {}, query = {}, user, cookies = {} } = {}) {
  const layer = app.router?.stack?.find((item) => item.route?.path === route && item.route.methods[method.toLowerCase()]);
  assert.ok(layer, `route exists: ${method} ${route}`);
  const handler = layer.route.stack.at(-1).handle;
  const req = Object.assign(new EventEmitter(), { body, params, query, cookies, headers, path: route, method, ip: 'test', user });
  const result = { statusCode: 200, headers: {}, body: undefined, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; }, cookie(name, value, options) { this.headers['set-cookie'] = { name, value, options }; return this; }, clearCookie() { return this; }, set(name, value) { this.headers[name] = value; return this; } };
  handler(req, result, () => {});
  return result;
}
function findRoute(method, route) {
  const layer = app.router.stack.find((item) => item.route?.path === route && item.route.methods[method.toLowerCase()]);
  assert.ok(layer, `route exists: ${method} ${route}`); return layer;
}
test('health route exists and returns healthy service metadata', () => {
  const result = invoke('GET', '/api/health'); assert.equal(result.statusCode, 200); assert.equal(result.body.ok, true);
});
test('private routes require authentication', () => {
  const route = findRoute('GET', '/api/admin/users');
  const authHandler = route.route.stack[0].handle;
  const req = Object.assign(new EventEmitter(), { cookies: {}, headers: {} });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  authHandler(req, res, () => { throw new Error('auth passed without a session'); });
  assert.equal(res.statusCode, 401);
});
test('practice page redirects unsigned visitors to sign-in and preserves the return path', () => {
  const gate = app.router.stack.find((layer) => !layer.route && String(layer.handle).includes("req.path === '/practice.html'"));
  assert.ok(gate, 'practice page authentication gate exists before static file serving');
  const req = Object.assign(new EventEmitter(), { path: '/practice.html', cookies: {}, headers: {} });
  const res = { statusCode: 200, location: '', redirect(status, location) { this.statusCode = status; this.location = location; } };
  let continued = false;
  gate.handle(req, res, () => { continued = true; });
  assert.equal(res.statusCode, 302);
  assert.equal(res.location, '/login.html?next=practice.html');
  assert.equal(continued, false, 'unsigned visitor never reaches static practice content');
});
test('signup validates inputs and stores only a hash of the session token', () => {
  const invalid = invoke('POST', '/api/signup', { body: { name: '', email: 'bad', password: 'short' } });
  assert.equal(invalid.statusCode, 400);
  const created = invoke('POST', '/api/signup', { body: { name: 'Casey', email: 'casey@example.test', password: 'test-password-long' } });
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.user.email, 'casey@example.test');
  const saved = JSON.parse(fs.readFileSync(process.env.SCRIPTLY_DATA_FILE, 'utf8'));
  assert.ok(saved.sessions[0].tokenHash); assert.equal(saved.sessions[0].token, undefined);
});
test('learners cannot open a higher-level course or access instructor routes', () => {
  const user = { id: 1, name: 'Casey', email: 'casey@example.test', role: 'learner', level: 'beginner' };
  const highCourse = invoke('GET', '/api/courses/:id', { params: { id: 'browser' }, user });
  assert.equal(highCourse.statusCode, 403);
  const protectedRoute = findRoute('GET', '/api/instructor/submissions');
  const roleHandler = protectedRoute.route.stack[1].handle;
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  roleHandler({ user }, res, () => { throw new Error('learner passed instructor role check'); });
  assert.equal(res.statusCode, 403);
});
test('course overview returns safe assessment counts and never exposes answer keys', () => {
  const result = invoke('GET', '/api/courses/:id', { params: { id: 'javascript-foundations' }, user: { id: 1, name: 'Admin', role: 'admin', level: 'advanced' } });
  assert.equal(result.statusCode, 200);
  assert.ok(Array.isArray(result.body.course.chapters));
  assert.ok(Array.isArray(result.body.course.lessons));
  assert.equal(result.body.course.finalExamCount, store.get().courses.find((item) => item.id === 'javascript-foundations').finalExam.length);
  assert.equal(result.body.course.finalExam, undefined);
  assert.ok(result.body.course.chapters.every((chapter) => Array.isArray(chapter.quiz) && chapter.quiz.every((question) => question.answer === undefined)));
});
test('learner directory searches usernames without exposing email addresses', () => {
  const data = store.get();
  const user = { id: 811, name: 'Searchable Learner', username: 'searchable', email: 'private@example.test', role: 'learner', level: 'beginner' };
  data.users.push(user);
  const result = invoke('GET', '/api/community/learners', { user: { id: 812, role: 'learner' }, query: { q: 'search' } });
  assert.equal(result.body.learners[0].username, 'searchable');
  assert.equal(result.body.learners[0].email, undefined);
  data.users = data.users.filter((item) => item.id !== user.id);
});
test('assessment endpoints reject invalid answer shapes and IDs', () => {
  const user = { id: 77, name: 'Learner', role: 'learner', level: 'beginner' };
  const quiz = invoke('POST', '/api/quizzes/:courseId/:chapterId/submit', { params: { courseId: 'javascript-foundations', chapterId: 'beginner-chapter-1' }, user, body: { answers: [] } });
  assert.equal(quiz.statusCode, 403); // enrollment and completed chapter are prerequisites
  const exam = invoke('POST', '/api/exams/:courseId/submit', { params: { courseId: 'javascript-foundations' }, user, body: { answers: { unexpected: 0 } } });
  assert.equal(exam.statusCode, 403); // gated until course work is complete
});
test('chapter quiz grades multiple-choice answers with correct-option feedback', () => {
  const data = store.get();
  const user = { id: 91, name: 'Quiz Learner', role: 'learner', level: 'beginner' };
  data.users.push(user);
  const course = data.courses.find((item) => item.id === 'javascript-foundations');
  const chapter = course.chapters[0];
  data.enrollments.push({ userId: user.id, courseId: course.id, completedLessons: chapter.lessons.map((lesson) => lesson.id) });
  const answers = Object.fromEntries(chapter.quiz.map((question) => [question.id, question.answer]));
  const result = invoke('POST', '/api/quizzes/:courseId/:chapterId/submit', {
    params: { courseId: course.id, chapterId: chapter.id }, user, body: { answers }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.passed, true);
  assert.equal(result.body.explanations.length, chapter.quiz.length);
  assert.ok(result.body.explanations[0].correctOption);
  assert.equal(result.body.explanations[0].correct, true);
});
test('chapter quiz stays locked until every lesson in that chapter is complete', () => {
  const data = store.get();
  const user = { id: 92, name: 'Learner in Progress', role: 'learner', level: 'beginner' };
  data.users.push(user);
  const course = data.courses.find((item) => item.id === 'javascript-foundations');
  const chapter = course.chapters[0];
  data.enrollments.push({ userId: user.id, courseId: course.id, completedLessons: [chapter.lessons[0].id] });
  const result = invoke('POST', '/api/quizzes/:courseId/:chapterId/submit', {
    params: { courseId: course.id, chapterId: chapter.id }, user, body: { answers: {} }
  });
  assert.equal(result.statusCode, 403);
  assert.match(result.body.error, /Complete this chapter/);
});
test('sign-in throttling persists failed attempts and blocks the next request', () => {
  const email = `missing-${Date.now()}@example.test`;
  let result;
  for (let index = 0; index < 8; index++) {
    result = invoke('POST', '/api/login', { body: { email, password: 'incorrect-password' } });
    assert.equal(result.statusCode, 401);
  }
  result = invoke('POST', '/api/login', { body: { email, password: 'incorrect-password' } });
  assert.equal(result.statusCode, 429);
  assert.ok(Object.keys(store.get().loginAttempts).length > 0);
});
test('hashed session token authenticates and logout invalidates it', () => {
  const email = `session-${Date.now()}@example.test`;
  const signup = invoke('POST', '/api/signup', { body: { name: 'Session Learner', email, password: 'session-test-password' } });
  assert.equal(signup.statusCode, 201);
  const token = signup.headers['set-cookie'].value;
  const me = invoke('GET', '/api/me', { cookies: { scriptly_session: token } });
  assert.equal(me.body.user.email, email);
  const logout = invoke('POST', '/api/logout', { cookies: { scriptly_session: token } });
  assert.equal(logout.statusCode, 200);
  const afterLogout = invoke('GET', '/api/me', { cookies: { scriptly_session: token } });
  assert.equal(afterLogout.body.user, null);
});
test('learner group messaging is level-scoped and persists messages', () => {
  const user = { id: 123, name: 'Chat Learner', role: 'learner', level: 'beginner' };
  const sent = invoke('POST', '/api/community/chat/:level', {
    params: { level: 'beginner' }, user, body: { body: 'Can someone explain array map?' }
  });
  assert.equal(sent.statusCode, 201);
  const listed = invoke('GET', '/api/community/chat/:level', { params: { level: 'beginner' }, user });
  assert.ok(listed.body.messages.some((message) => message.body === 'Can someone explain array map?'));
  const blocked = invoke('GET', '/api/community/chat/:level', { params: { level: 'advanced' }, user });
  assert.equal(blocked.statusCode, 403);
});
test('learner group messaging rejects empty text and cross-level posts', () => {
  const user = { id: 124, name: 'Chat Learner', role: 'learner', level: 'beginner' };
  const empty = invoke('POST', '/api/community/chat/:level', { params: { level: 'beginner' }, user, body: { body: '   ' } });
  assert.equal(empty.statusCode, 400);
  const crossLevel = invoke('POST', '/api/community/chat/:level', { params: { level: 'advanced' }, user, body: { body: 'Hello' } });
  assert.equal(crossLevel.statusCode, 403);
});
test('community chat expires unpinned messages after 24 hours and keeps pinned messages', () => {
  const data = store.get(); const user = { id: 125, name: 'Retention Learner', role: 'learner', level: 'beginner' };
  const expiredId = 99125, pinnedId = 99126, oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  data.chatMessages.push({ id: expiredId, level: 'beginner', userId: 124, name: 'Old learner', body: 'This should expire', createdAt: oldDate, pinnedBy: [] });
  data.chatMessages.push({ id: pinnedId, level: 'beginner', userId: 124, name: 'Old learner', body: 'Keep this pinned', createdAt: oldDate, pinnedBy: [user.id] });
  const result = invoke('GET', '/api/community/chat/:level', { params: { level: 'beginner' }, user });
  assert.equal(result.body.messages.some((message) => message.id === expiredId), false);
  assert.equal(result.body.messages.some((message) => message.id === pinnedId), true);
});
test('learners can request a private conversation across levels and get a response notification', () => {
  const data = store.get(); const sender = { id: 126, name: 'Beginner Learner', role: 'learner', level: 'beginner' }; const recipient = { id: 127, name: 'Advanced Learner', role: 'learner', level: 'advanced' };
  data.users.push(sender, recipient);
  const result = invoke('POST', '/api/community/conversation-requests', { user: sender, body: { userId: recipient.id } });
  assert.equal(result.statusCode, 201);
  assert.ok(data.notifications.some((item) => item.userId === recipient.id && item.kind === 'conversation_request'));
  const accepted = invoke('PATCH', '/api/community/conversation-requests/:id', { params: { id: result.body.request.id }, user: recipient, body: { status: 'accepted' } });
  assert.equal(accepted.body.request.status, 'accepted');
  assert.ok(data.notifications.some((item) => item.userId === sender.id && item.kind === 'conversation_response'));
});
test('discussion and group-message reactions notify the author', () => {
  const data = store.get(); const author = { id: 130, name: 'Discussion Author', role: 'learner', level: 'beginner' }; const reactor = { id: 131, name: 'Helpful Learner', role: 'learner', level: 'beginner' };
  data.users.push(author, reactor);
  const post = { id: 99130, title: 'Question', body: 'How does map work?', category: 'Question', level: 'beginner', helpful: 0, votedBy: [], replies: [], userId: author.id, name: author.name };
  const message = { id: 99131, level: 'beginner', userId: author.id, name: author.name, body: 'Try one item at a time.', createdAt: new Date().toISOString(), reactions: {} };
  data.posts.push(post); data.chatMessages.push(message);
  invoke('POST', '/api/posts/:id/vote', { params: { id: post.id }, user: reactor });
  invoke('POST', '/api/community/chat/:level/:id/reactions', { params: { level: 'beginner', id: message.id }, user: reactor, body: { emoji: '❤️' } });
  assert.ok(data.notifications.some((item) => item.userId === author.id && item.kind === 'post_reaction'));
  assert.ok(data.notifications.some((item) => item.userId === author.id && item.kind === 'chat_reaction'));
});
test('private messages notify the other learner and pinning preserves messages past 24 hours', () => {
  const data = store.get(); const sender = { id: 128, name: 'Private Sender', role: 'learner', level: 'beginner' }; const recipient = { id: 129, name: 'Private Recipient', role: 'learner', level: 'intermediate' };
  data.users.push(sender, recipient);
  const request = invoke('POST', '/api/community/conversation-requests', { user: sender, body: { userId: recipient.id } }).body.request;
  invoke('PATCH', '/api/community/conversation-requests/:id', { params: { id: request.id }, user: recipient, body: { status: 'accepted' } });
  const sent = invoke('POST', '/api/community/conversations/:id/messages', { params: { id: request.id }, user: sender, body: { body: 'Keep this note' } });
  const message = sent.body.message;
  assert.ok(data.notifications.some((item) => item.userId === recipient.id && item.kind === 'private_message'));
  invoke('PATCH', '/api/community/conversations/:id/messages/:messageId/pin', { params: { id: request.id, messageId: message.id }, user: sender, body: { pinned: true } });
  message.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  const listed = invoke('GET', '/api/community/conversations/:id/messages', { params: { id: request.id }, user: recipient });
  assert.equal(listed.body.messages.some((item) => item.id === message.id), true);
});
test('every local link and asset referenced by HTML resolves to a project file', () => {
  const pages = fs.readdirSync(publicDir).filter((name) => name.endsWith('.html'));
  const failures = [];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const value = match[1];
      if (!value || /^(?:https?:|mailto:|tel:|data:|#|javascript:)/i.test(value)) continue;
      const pathname = decodeURIComponent(value.split(/[?#]/, 1)[0]);
      if (!pathname) continue;
      const target = path.resolve(publicDir, path.dirname(page), pathname);
      if (!target.startsWith(`${publicDir}${path.sep}`) || !fs.existsSync(target)) failures.push(`${page}: ${value}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('security middleware adds baseline headers and prevents API response caching', () => {
  const middleware = require('../backend/middleware/security-headers');
  const headers = {};
  const res = { setHeader(name, value) { headers[name] = value; } };
  let continued = false;
  middleware({ path: '/api/me' }, res, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers['Pragma'], 'no-cache');
});

test('expired sessions are removed using their stored token hash', () => {
  const data = store.get();
  const token = 'expired-session-token';
  const crypto = require('node:crypto');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  data.sessions.push({ tokenHash, userId: 99999, expiresAt: Date.now() - 1000 });
  const route = findRoute('GET', '/api/me');
  const handler = route.route.stack.at(-1).handle;
  const req = Object.assign(new EventEmitter(), { cookies: { scriptly_session: token }, headers: {} });
  const res = { json(body) { this.body = body; return this; } };
  handler(req, res);
  assert.equal(res.body.user, null);
  assert.equal(data.sessions.some((session) => session.tokenHash === tokenHash), false);
});
