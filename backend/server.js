const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const store = require('./store');
const securityHeaders = require('./middleware/security-headers');

const app = express();
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3002);
const COOKIE = 'scriptly_session';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LIMIT = 8;
const RESET_WINDOW_MS = 60 * 60 * 1000;
const RESET_LIMIT = 5;
const passwordResetAttempts = new Map();

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.use(securityHeaders);
app.use(express.json({ limit: '1mb' }));
app.use((req, _res, next) => {
  req.cookies = Object.fromEntries((req.headers.cookie || '').split(';').map((item) => {
    const i = item.indexOf('='); if (i < 0) return ['', ''];
    try { return [item.slice(0, i).trim(), decodeURIComponent(item.slice(i + 1).trim())]; } catch { return ['', '']; }
  }).filter(([key]) => key));
  next();
});

const hashPassword = (value, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.pbkdf2Sync(value, salt, 240000, 32, 'sha256').toString('hex')}`;
function verifyPassword(value, saved) {
  const [salt, expected] = (saved || '').split(':');
  if (!salt || !expected) return false;
  const actual = Buffer.from(hashPassword(value, salt).split(':')[1], 'hex');
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && crypto.timingSafeEqual(actual, target);
}
const usernameBase = (name) => String(name || 'learner').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'learner';
const safeUser = ({ id, name, email, role, level, bio, username }) => ({ id, name, email, role, level, username: username || `${usernameBase(name)}${id}`, bio: bio || '' });
const parseBoolean = (value, fallback = true) => value === undefined ? fallback : value === true || value === 'true' || value === 'on' || value === 1;
function userFor(req) {
  const token = req.cookies[COOKIE];
  const tokenHash = token ? crypto.createHash('sha256').update(token).digest('hex') : '';
  const session = store.get().sessions.find((item) => item.tokenHash === tokenHash);
  if (!session || session.expiresAt < Date.now()) {
    if (session) { const data = store.get(); data.sessions = data.sessions.filter((item) => item.tokenHash !== tokenHash); store.save(); }
    return null;
  }
  return store.get().users.find((user) => user.id === session.userId) || null;
}
function auth(req, res, next) {
  req.user = userFor(req);
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}
function role(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have permission to do that.' });
}
function startSession(res, user, status = 200) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const data = store.get(); data.sessions = data.sessions.filter((item) => item.expiresAt > Date.now() && item.userId !== user.id);
  data.sessions.push({ tokenHash, userId: user.id, expiresAt: Date.now() + 7 * 86400000 }); store.save();
  res.cookie(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 7 * 86400000 });
  return res.status(status).json({ user: safeUser(user) });
}
const findCourse = (id) => store.get().courses.find((course) => course.id === id);
function notify(userId, message, href, kind = '', entityId = null) {
  const data = store.get();
  data.notifications.push({ id: data.nextNotificationId++, userId, message, href, kind, entityId, read: false, createdAt: new Date().toISOString() });
}
const COMMUNITY_MESSAGE_TTL_MS = 24 * 60 * 60 * 1000;
function pruneExpiredCommunityMessages(data = store.get(), now = Date.now()) {
  let removed = 0;
  for (const key of ['chatMessages', 'privateMessages']) {
    const messages = Array.isArray(data[key]) ? data[key] : [];
    data[key] = messages.filter((message) => {
      if (message.pinnedBy?.length) return true;
      const createdAt = Date.parse(message.createdAt || '');
      const keep = !Number.isFinite(createdAt) || now - createdAt < COMMUNITY_MESSAGE_TTL_MS;
      if (!keep) removed += 1;
      return keep;
    });
  }
  if (removed) store.save();
  return removed;
}

app.get('/api/health', (_req, res) => {
  const courses = store.get().courses;
  return res.json({ ok: true, service: 'scriptly-express', courseCount: courses.length, lessonCount: courses.reduce((sum, course) => sum + (course.lessons?.length || 0), 0) });
});
app.get('/api/community/preview', (_req, res) => {
  const data = store.get();
  const learnerCounts = Object.fromEntries(['beginner', 'intermediate', 'advanced'].map((level) => [level, data.users.filter((user) => user.role === 'learner' && user.level === level).length]));
  const helpfulByLevel = Object.fromEntries(['beginner', 'intermediate', 'advanced'].map((level) => [level, data.posts.filter((post) => post.level === level).reduce((sum, post) => sum + (Number(post.helpful) || 0), 0)]));
  const completedCourses = data.certificates.length;
  return res.json({ learnerCounts, helpfulByLevel, totalLearners: Object.values(learnerCounts).reduce((sum, count) => sum + count, 0), completedCourses });
});
app.get('/api/me', (req, res) => {
  const user = userFor(req);
  if (!user) return res.json({ user: null });
  const data = store.get();
  const enrollments = data.enrollments.filter((item) => item.userId === user.id);
  const quizAttempts = data.quizAttempts.filter((item) => item.userId === user.id);
  const examAttempts = (data.examAttempts || []).filter((item) => item.userId === user.id);
  const certificates = data.certificates.filter((item) => item.userId === user.id);
  const bestQuizScores = new Map();
  for (const attempt of quizAttempts) {
    const key = `${attempt.courseId}:${attempt.chapterId}`;
    bestQuizScores.set(key, Math.max(bestQuizScores.get(key) || 0, Number(attempt.correct) || 0));
  }
  const points = enrollments.reduce((sum, item) => sum + (item.completedLessons?.length || 0) * 10, 0) + [...bestQuizScores.values()].reduce((sum, correct) => sum + correct * 5, 0);
  return res.json({ user: safeUser(user), settings: data.settings[user.id] || {}, enrollments, quizAttempts, examAttempts, certificates, points });
});

app.post('/api/signup', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
  const password = String(req.body.password || '');
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter your name and a valid email.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const accountType = String(req.body.accountType || 'student');
  let role = 'learner';
  if (accountType === 'admin') {
    const invite = String(req.body.adminInvite || '');
    const configured = String(process.env.SCRIPTLY_ADMIN_INVITE || '');
    const supplied = Buffer.from(invite), expected = Buffer.from(configured);
    if (!configured || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(403).json({ error: 'Administrator registration requires a valid server-issued invite.' });
    role = 'admin';
  } else if (accountType !== 'student') return res.status(400).json({ error: 'Choose a student account or use an administrator invite.' });
  const data = store.get();
  if (data.users.some((user) => user.email === email)) return res.status(409).json({ error: 'An account with that email already exists.' });
  const baseUsername = usernameBase(name);
  const usedUsernames = new Set(data.users.map((item) => String(item.username || '').toLowerCase()));
  let username = baseUsername, suffix = 2;
  while (usedUsernames.has(username)) username = `${baseUsername}${suffix++}`;
  const user = { id: data.nextUserId++, name, username, email, passwordHash: hashPassword(password), role, level: 'beginner', bio: '', avatar: '', createdAt: new Date().toISOString() };
  data.users.push(user); data.settings[user.id] = {}; store.save();
  return startSession(res, user, 201);
});
app.post('/api/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const key = crypto.createHash('sha256').update(`${req.ip}:${email}`).digest('hex'); const now = Date.now();
  const data = store.get(); data.loginAttempts ||= {};
  for (const [attemptKey, times] of Object.entries(data.loginAttempts)) {
    const recent = Array.isArray(times) ? times.filter((time) => now - time < LOGIN_WINDOW_MS) : [];
    if (recent.length) data.loginAttempts[attemptKey] = recent; else delete data.loginAttempts[attemptKey];
  }
  const failures = data.loginAttempts[key] || [];
  if (failures.length >= LOGIN_LIMIT) return res.status(429).json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' });
  const user = store.get().users.find((item) => item.email === email);
  if (!user || !verifyPassword(String(req.body.password || ''), user.passwordHash)) { failures.push(now); data.loginAttempts[key] = failures; store.save(); return res.status(401).json({ error: 'Email or password is incorrect.' }); }
  delete data.loginAttempts[key]; store.save();
  return startSession(res, user);
});
app.post('/api/logout', (req, res) => {
  const tokenHash = crypto.createHash('sha256').update(req.cookies[COOKIE] || '').digest('hex');
  const data = store.get(); data.sessions = data.sessions.filter((item) => item.tokenHash !== tokenHash); store.save();
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', path: '/' });
  return res.json({ ok: true });
});
app.get('/api/notifications', auth, (req, res) => {
  const data = store.get();
  const messageKinds = new Set(['conversation_request', 'conversation_response', 'private_message', 'chat_reaction', 'post_reply', 'post_reaction']);
  const notifications = data.notifications.filter((item) => item.userId === req.user.id && messageKinds.has(item.kind)).slice(-100).reverse().map((item) => {
    if (item.kind === 'conversation_request' || item.kind === 'conversation_response') {
      const request = data.conversationRequests.find((entry) => entry.id === item.entityId);
      return { ...item, requestStatus: request?.status || 'unavailable', href: request?.status === 'accepted' ? `messages.html?conversation=${request.id}` : request?.status === 'pending' ? `messages.html?request=${request.id}` : 'messages.html' };
    }
    if (item.kind === 'private_message') return { ...item, href: `messages.html?conversation=${item.entityId}` };
    if (item.kind === 'chat_reaction') return { ...item, href: 'community.html#level-chat' };
    return { ...item, href: `community.html?post=${item.entityId}#post-${item.entityId}` };
  });
  return res.json({ notifications });
});
app.get('/api/certificates/:id', (req, res) => {
  const certificate = store.get().certificates.find((item) => item.id === req.params.id);
  if (!certificate) return res.status(404).json({ valid: false, error: 'Certificate not found.' });
  return res.json({ valid: true, certificate: { id: certificate.id, learnerName: certificate.learnerName, courseTitle: certificate.courseTitle, issuedAt: certificate.issuedAt } });
});
app.patch('/api/notifications/:id/read', auth, (req, res) => {
  const notification = store.get().notifications.find((item) => item.id === Number(req.params.id) && item.userId === req.user.id);
  if (!notification) return res.status(404).json({ error: 'Notification not found.' });
  notification.read = true; store.save(); return res.json({ notification });
});

app.post('/api/password/forgot', async (req, res) => {
  const now = Date.now();
  const ipKey = crypto.createHash('sha256').update(String(req.ip || 'unknown')).digest('hex');
  const recentAttempts = (passwordResetAttempts.get(ipKey) || []).filter((time) => now - time < RESET_WINDOW_MS);
  if (recentAttempts.length >= RESET_LIMIT) return res.status(429).json({ error: 'Too many recovery requests. Try again in an hour.' });
  recentAttempts.push(now);
  passwordResetAttempts.set(ipKey, recentAttempts);
  if (passwordResetAttempts.size > 5000) {
    for (const [key, times] of passwordResetAttempts) {
      const active = times.filter((time) => now - time < RESET_WINDOW_MS);
      if (active.length) passwordResetAttempts.set(key, active); else passwordResetAttempts.delete(key);
    }
  }

  const email = String(req.body.email || '').trim().toLowerCase();
  const user = store.get().users.find((item) => item.email === email);
  const token = crypto.randomBytes(32).toString('hex');
  const response = { message: 'If that email belongs to an account, a reset link is ready.' };
  if (user) {
    const baseUrl = String(process.env.PUBLIC_BASE_URL || (process.env.NODE_ENV === 'production' ? '' : `${req.protocol}://${req.get('host')}`)).replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/reset-password.html?token=${encodeURIComponent(token)}`;
    if (process.env.NODE_ENV === 'production') {
      const emailUrl = process.env.PASSWORD_RESET_EMAIL_URL;
      const emailToken = process.env.PASSWORD_RESET_EMAIL_TOKEN;
      if (!baseUrl.startsWith('https://') || !emailUrl?.startsWith('https://') || !emailToken) return res.status(503).json({ error: 'Password recovery is not configured. Contact the site administrator.' });
      try {
        const delivery = await fetch(emailUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${emailToken}` },
          body: JSON.stringify({ to: email, subject: 'Reset your Scriptly password', text: `Use this link within 30 minutes to reset your password: ${resetUrl}` }),
          signal: AbortSignal.timeout(8000)
        });
        if (!delivery.ok) throw new Error(`Email delivery failed (${delivery.status}).`);
      } catch (error) {
        console.error('Password recovery email delivery failed:', error.message);
        return res.status(503).json({ error: 'We could not send a recovery email right now. Please try again later.' });
      }
    } else {
      response.resetUrl = resetUrl;
    }

    const data = store.get();
    data.passwordResets = data.passwordResets.filter((item) => item.expiresAt > now);
    data.passwordResets.push({ userId: user.id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: now + 30 * 60 * 1000 });
    store.save();
  }
  return res.json(response);
});
app.post('/api/password/reset', (req, res) => {
  const token = String(req.body.token || ''); const password = String(req.body.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const data = store.get(); const record = data.passwordResets.find((item) => item.tokenHash === tokenHash && item.expiresAt > Date.now());
  if (!record) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  const user = data.users.find((item) => item.id === record.userId); if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  user.passwordHash = hashPassword(password);
  data.passwordResets = data.passwordResets.filter((item) => item !== record);
  data.sessions = data.sessions.filter((item) => item.userId !== user.id);
  store.save();
  return startSession(res, user);
});
app.put('/api/profile/password', auth, (req, res) => {
  const current = String(req.body.currentPassword || ''), next = String(req.body.newPassword || '');
  if (!verifyPassword(current, req.user.passwordHash)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  req.user.passwordHash = hashPassword(next);
  const data = store.get(); data.sessions = data.sessions.filter((item) => item.userId !== req.user.id); store.save();
  return startSession(res, req.user);
});

app.get('/api/courses', (_req, res) => res.json({ courses: store.get().courses.map((course) => {
  const lessons = Array.isArray(course.lessons) ? course.lessons : [];
  const chapters = Array.isArray(course.chapters) ? course.chapters : [];
  const lessonCount = lessons.length || chapters.reduce((total, chapter) => total + (Array.isArray(chapter.lessons) ? chapter.lessons.length : 0), 0) || Number(course.lessonCount || course.lesson_count || 0);
  const { lessons: _lessons, chapters: _chapters, finalExam: _finalExam, ...summary } = course;
  const chapterOutline = chapters.map((chapter) => ({
    title: chapter.title,
    lessons: (chapter.lessons || []).map((lesson) => ({ title: lesson.title, minutes: lesson.minutes }))
  }));
  return { ...summary, lessonCount, chapterCount: chapters.length || Number(course.chapterCount || course.chapter_count || 0), chapters: chapterOutline };
}) }));
app.get('/api/search', (req, res) => {
  const query = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  if (query.length < 2) return res.json({ results: [] });
  const results = store.get().courses.flatMap((course) => course.lessons.filter((lesson) => `${course.title} ${lesson.title} ${lesson.objective || ''} ${lesson.body || ''} ${lesson.exercise || ''} ${lesson.walkthrough || ''}`.toLowerCase().includes(query)).map((lesson) => ({ courseId: course.id, courseTitle: course.title, level: course.level, lessonId: lesson.id, lessonTitle: lesson.title, objective: lesson.objective || '' }))).slice(0, 25);
  return res.json({ results });
});
app.get('/api/courses/:id', auth, (req, res) => {
  const course = findCourse(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: `Earn your ${req.user.level} course certificate before opening the ${course.level} learning path.` });
  const safeCourse = JSON.parse(JSON.stringify(course));
  if (req.user.role === 'learner' && !store.get().enrollments.some((item) => item.userId === req.user.id && item.courseId === course.id)) return res.status(403).json({ error: 'Enroll in this course before opening the lessons.' });
  safeCourse.chapters = Array.isArray(safeCourse.chapters) ? safeCourse.chapters : [];
  safeCourse.lessons = Array.isArray(safeCourse.lessons) ? safeCourse.lessons : [];
  if (!safeCourse.lessons.length) safeCourse.lessons = safeCourse.chapters.flatMap((chapter) => Array.isArray(chapter.lessons) ? chapter.lessons : []);
  safeCourse.finalExamCount = Array.isArray(safeCourse.finalExam) ? safeCourse.finalExam.length : 0;
  delete safeCourse.finalExam;
  for (const chapter of safeCourse.chapters) chapter.quiz = (Array.isArray(chapter.quiz) ? chapter.quiz : []).map(({ answer, answerText, explanation, ...question }) => question);
  return res.json({ course: safeCourse });
});
app.get('/api/courses/:id/exam', auth, (req, res) => {
  const course = findCourse(req.params.id); if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: 'This course is not available at your current level.' });
  const data = store.get(); const enrollment = data.enrollments.find((item) => item.userId === req.user.id && item.courseId === course.id);
  const lessonsDone = course.lessons.every((lesson) => enrollment?.completedLessons.includes(lesson.id));
  const quizzesPassed = course.chapters.every((chapter) => data.quizAttempts.some((attempt) => attempt.userId === req.user.id && attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed));
  if (!lessonsDone || !quizzesPassed) return res.status(403).json({ error: 'Complete every lesson and pass each chapter quiz before the final exam.' });
  return res.json({ exam: course.finalExam.map(({ answer, explanation, ...question }) => question) });
});
app.post('/api/courses/:id/enroll', auth, (req, res) => {
  const course = findCourse(req.params.id); if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: `Complete a ${req.user.level} course certificate before moving to the ${course.level} group.` });
  if (req.user.role === 'learner' && course.level !== 'beginner' && !store.get().certificates.some((item) => item.userId === req.user.id && item.courseId === store.get().courses.find((prior) => prior.level === ({ intermediate: 'beginner', advanced: 'intermediate' }[course.level]))?.id)) return res.status(403).json({ error: 'Earn the previous level certificate before enrolling.' });
  const data = store.get(); let enrollment = data.enrollments.find((item) => item.userId === req.user.id && item.courseId === course.id);
  if (!enrollment) { enrollment = { userId: req.user.id, courseId: course.id, completedLessons: [], enrolledAt: new Date().toISOString() }; data.enrollments.push(enrollment); }
  store.save();
  return res.json({ enrollment });
});
app.post('/api/courses/:id/lessons/:lessonId/complete', auth, (req, res) => {
  const course = findCourse(req.params.id); if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: `Earn a ${course.level} course certificate before completing lessons at this level.` });
  if (!store.get().enrollments.some((item) => item.userId === req.user.id && item.courseId === course.id)) return res.status(403).json({ error: 'Enroll in this course before completing lessons.' });
  if (!course.lessons.some((lesson) => lesson.id === req.params.lessonId)) return res.status(404).json({ error: 'Lesson not found.' });
  const data = store.get(); let enrollment = data.enrollments.find((item) => item.userId === req.user.id && item.courseId === course.id);
  if (!enrollment) { enrollment = { userId: req.user.id, courseId: course.id, completedLessons: [], enrolledAt: new Date().toISOString() }; data.enrollments.push(enrollment); }
  if (!enrollment.completedLessons.includes(req.params.lessonId)) enrollment.completedLessons.push(req.params.lessonId);
  if (enrollment.completedLessons.length === course.lessons.length && !enrollment.completedAt) {
    enrollment.completedAt = new Date().toISOString(); notify(req.user.id, `Completed ${course.title}`, 'dashboard.html');
  }
  store.save(); return res.json({ enrollment });
});
app.post('/api/quizzes/:courseId/:chapterId/submit', auth, (req, res) => {
  const course = findCourse(req.params.courseId); if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: 'This course is not available at your current level.' });
  if (!store.get().enrollments.some((item) => item.userId === req.user.id && item.courseId === course.id)) return res.status(403).json({ error: 'Enroll in this course before taking its quizzes.' });
  const chapter = course.chapters.find((item) => item.id === req.params.chapterId); if (!chapter) return res.status(404).json({ error: 'Chapter not found.' });
  const enrollment = store.get().enrollments.find((item) => item.userId === req.user.id && item.courseId === course.id);
  if (!chapter.lessons.every((lesson) => enrollment.completedLessons.includes(lesson.id))) return res.status(403).json({ error: 'Complete this chapter’s lessons before taking its quiz.' });
  const answers = req.body.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return res.status(400).json({ error: 'Quiz answers are required.' });
  const isCorrect = (question, value) => question.type === 'short' ? String(value || '').trim().toLowerCase() === String(question.answerText || '').trim().toLowerCase() : Number(value) === question.answer;
  if (Object.entries(answers).some(([id, value]) => { const question = chapter.quiz.find((item) => item.id === id); return !question || (question.type === 'short' ? typeof value !== 'string' || value.length > 200 : !Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) >= question.options.length); })) return res.status(400).json({ error: 'One or more quiz answers are invalid.' });
  const correct = chapter.quiz.reduce((count, question) => count + (isCorrect(question, answers[question.id]) ? 1 : 0), 0);
  const total = chapter.quiz.length; const score = Math.round(correct / total * 100); const passed = score >= 67;
  const data = store.get();
  const attempt = { userId: req.user.id, courseId: course.id, chapterId: chapter.id, correct, total, score, passed, completedAt: new Date().toISOString() };
  data.quizAttempts.push(attempt);
  if (passed) notify(req.user.id, `Chapter quiz passed: ${chapter.title}`, `course.html?id=${encodeURIComponent(course.id)}`);
  store.save(); return res.json({ correct, total, score, passed, explanations: chapter.quiz.map((question) => ({ questionId: question.id, correct: isCorrect(question, answers[question.id]), correctOption: question.type === 'short' ? question.answerText : question.options[question.answer], explanation: question.explanation })) });
});
app.post('/api/exams/:courseId/submit', auth, (req, res) => {
  const course = findCourse(req.params.courseId); if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: 'This course is not available at your current level.' });
  const data = store.get(); const enrollment = data.enrollments.find((item) => item.userId === req.user.id && item.courseId === course.id);
  const complete = course.lessons.every((lesson) => enrollment?.completedLessons.includes(lesson.id)) && course.chapters.every((chapter) => data.quizAttempts.some((attempt) => attempt.userId === req.user.id && attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed));
  if (!complete) return res.status(403).json({ error: 'Complete all lessons and pass all chapter quizzes first.' });
  const questions = course.finalExam; const answers = req.body.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return res.status(400).json({ error: 'Exam answers are required.' });
  if (Object.entries(answers).some(([id, value]) => { const question = questions.find((item) => item.id === id); return !question || !Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) >= question.options.length; })) return res.status(400).json({ error: 'One or more exam answers are invalid.' });
  const correct = questions.reduce((count, question) => count + (Number(answers[question.id]) === question.answer ? 1 : 0), 0);
  const total = questions.length; const score = Math.round(correct / total * 100); const passed = score >= 80;
  const attempt = { userId: req.user.id, courseId: course.id, score, correct, total, passed, completedAt: new Date().toISOString() };
  data.examAttempts ||= []; data.examAttempts.push(attempt);
  let certificate = null;
  if (passed) {
    certificate = data.certificates.find((item) => item.userId === req.user.id && item.courseId === course.id);
    if (!certificate) { certificate = { id: crypto.randomUUID(), userId: req.user.id, courseId: course.id, courseTitle: course.title, learnerName: req.user.name, issuedAt: new Date().toISOString() }; data.certificates.push(certificate); }
    notify(req.user.id, `Certificate earned: ${course.title}`, 'profile.html');
    const nextLevel = { beginner: 'intermediate', intermediate: 'advanced', advanced: 'advanced' }[course.level];
    req.user.level = nextLevel;
  }
  store.save(); return res.json({ score, correct, total, passed, certificate });
});

app.get('/api/assignments', (_req, res) => res.json({ assignments: store.get().assignments }));
app.get('/api/learning-catalog', (_req, res) => {
  const data = store.get();
  const quizzes = data.courses.flatMap((course) => (course.chapters || []).map((chapter) => ({
    id: `${course.id}:${chapter.id}`, courseId: course.id, chapterId: chapter.id,
    title: `${chapter.title} quiz`, level: course.level,
    solvedBy: new Set(data.quizAttempts.filter((attempt) => attempt.courseId === course.id && attempt.chapterId === chapter.id && attempt.passed).map((attempt) => attempt.userId)).size
  })));
  const projects = data.assignments.map((project) => ({
    ...project,
    level: data.courses.find((course) => course.id === project.courseId)?.level || 'beginner',
    solvedBy: new Set(data.submissions.filter((submission) => submission.assignmentId === project.id && submission.status === 'graded' && Number(submission.score) >= 70).map((submission) => submission.userId)).size
  }));
  return res.json({ quizzes, projects });
});
app.post('/api/assignments/:id/submissions', auth, (req, res) => {
  const assignment = store.get().assignments.find((item) => item.id === req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found.' });
  const url = String(req.body.url || '').trim().slice(0, 2000);
  const notes = String(req.body.notes || '').trim().slice(0, 4000);
  if (!url && !notes) return res.status(400).json({ error: 'Add a project URL or submission notes.' });
  if (url) { try { const parsed = new URL(url); if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(); } catch { return res.status(400).json({ error: 'Project links must use http:// or https://.' }); } }
  const data = store.get();
  let submission = data.submissions.find((item) => item.assignmentId === assignment.id && item.userId === req.user.id);
  const isNew = !submission;
  if (submission) Object.assign(submission, { url, notes, submittedAt: new Date().toISOString(), status: 'submitted' });
  else { submission = { id: data.nextSubmissionId++, assignmentId: assignment.id, userId: req.user.id, url, notes, submittedAt: new Date().toISOString(), status: 'submitted', feedback: null, score: null }; data.submissions.push(submission); }
  if (isNew) notify(req.user.id, `Submission received: ${assignment.title}`, 'assignments.html');
  store.save(); return res.status(isNew ? 201 : 200).json({ submission });
});
app.get('/api/assignments/mine', auth, (req, res) => res.json({ submissions: store.get().submissions.filter((item) => item.userId === req.user.id) }));
app.get('/api/exercise-attempts', auth, (req, res) => {
  const attempts = (store.get().exerciseAttempts || []).filter((item) => item.userId === req.user.id).slice(-100).reverse();
  return res.json({ attempts: req.query.includeCode === '1' ? attempts : attempts.map(({ code, ...item }) => item) });
});
app.post('/api/exercise-attempts', auth, (req, res) => {
  const exerciseId = String(req.body.exerciseId || '').trim().slice(0, 160), code = String(req.body.code || '');
  const score = Number(req.body.score), testCount = Number(req.body.testCount);
  if (!exerciseId || code.length > 50000 || !Number.isInteger(score) || score < 0 || score > 100 || !Number.isInteger(testCount) || testCount < 0 || testCount > 100 || typeof req.body.passed !== 'boolean') return res.status(400).json({ error: 'Provide a valid exercise, code draft, score, and check result.' });
  const courseId = String(req.body.courseId || ''), lessonId = String(req.body.lessonId || '');
  if (courseId || lessonId) {
    const course = findCourse(courseId), lesson = course?.lessons.find((item) => item.id === lessonId);
    if (!course || !lesson) return res.status(404).json({ error: 'The lesson exercise was not found.' });
    if (req.user.role === 'learner' && (course.level !== req.user.level || !store.get().enrollments.some((item) => item.userId === req.user.id && item.courseId === course.id))) return res.status(403).json({ error: 'Enroll in this course before saving an exercise attempt.' });
  } else if (exerciseId !== 'array-detective') return res.status(404).json({ error: 'The practice challenge was not found.' });
  const data = store.get(); data.exerciseAttempts ||= [];
  const attempt = { id: crypto.randomUUID(), userId: req.user.id, exerciseId, courseId: courseId || '', lessonId: lessonId || '', code, score, testCount, passed: req.body.passed, createdAt: new Date().toISOString() };
  data.exerciseAttempts.push(attempt);
  const learnerAttempts = data.exerciseAttempts.filter((item) => item.userId === req.user.id); if (learnerAttempts.length > 200) { const ids = new Set(learnerAttempts.slice(0, learnerAttempts.length - 200).map((item) => item.id)); data.exerciseAttempts = data.exerciseAttempts.filter((item) => !ids.has(item.id)); }
  store.save(); return res.status(201).json({ attempt: { ...attempt, code: undefined } });
});

app.get('/api/profile', auth, (req, res) => res.json({ user: { ...safeUser(req.user), avatar: req.user.avatar || '' }, settings: store.get().settings[req.user.id] || {} }));
app.put('/api/profile', auth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80); if (!name) return res.status(400).json({ error: 'Name cannot be empty.' });
  const bio = String(req.body.bio || '').trim().slice(0, 500);
  const avatar = String(req.body.avatar || '').slice(0, 450000);
  if (avatar && !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)) return res.status(400).json({ error: 'Profile image must be a PNG, JPEG, or WebP image.' });
  req.user.name = name; req.user.bio = bio; req.user.avatar = avatar; store.save(); return res.json({ user: safeUser(req.user) });
});
app.get('/api/bookmarks', auth, (req, res) => {
  const bookmarks = store.get().bookmarks.filter((item) => item.userId === req.user.id).map((item) => {
    const course = findCourse(item.courseId); const lesson = course?.lessons.find((entry) => entry.id === item.lessonId);
    return { ...item, courseTitle: course?.title || item.courseId, lessonTitle: lesson?.title || item.lessonId, objective: lesson?.objective || '' };
  });
  return res.json({ bookmarks });
});
app.put('/api/bookmarks/:courseId/:lessonId', auth, (req, res) => {
  const course = findCourse(req.params.courseId); const lesson = course?.lessons.find((item) => item.id === req.params.lessonId);
  if (!course || !lesson) return res.status(404).json({ error: 'Lesson not found.' });
  if (req.user.role === 'learner' && course.level !== req.user.level) return res.status(403).json({ error: 'This lesson is not available at your current level.' });
  const data = store.get(); const index = data.bookmarks.findIndex((item) => item.userId === req.user.id && item.courseId === course.id && item.lessonId === lesson.id);
  if (req.body.saved === false) { if (index >= 0) data.bookmarks.splice(index, 1); store.save(); return res.json({ saved: false }); }
  if (index < 0) data.bookmarks.push({ userId: req.user.id, courseId: course.id, lessonId: lesson.id, createdAt: new Date().toISOString() });
  store.save(); return res.json({ saved: true });
});
app.get('/api/workspaces/:courseId/:lessonId', auth, (req, res) => {
  const item = store.get().workspaces.find((row) => row.userId === req.user.id && row.courseId === req.params.courseId && row.lessonId === req.params.lessonId);
  return res.json({ workspace: item || null });
});
app.put('/api/workspaces/:courseId/:lessonId', auth, (req, res) => {
  const values = ['html', 'css', 'javascript']; const draft = Object.fromEntries(values.map((key) => [key, String(req.body[key] || '')]));
  if (Object.values(draft).some((value) => value.length > 50000)) return res.status(400).json({ error: 'Code drafts must be under 50 KB per language.' });
  const data = store.get(); let item = data.workspaces.find((row) => row.userId === req.user.id && row.courseId === req.params.courseId && row.lessonId === req.params.lessonId);
  if (item) Object.assign(item, draft, { updatedAt: new Date().toISOString() });
  else { item = { userId: req.user.id, courseId: req.params.courseId, lessonId: req.params.lessonId, ...draft, updatedAt: new Date().toISOString() }; data.workspaces.push(item); }
  store.save(); return res.json({ workspace: item });
});
app.get('/api/courses/:courseId/lessons/:lessonId/comments', auth, (req, res) => {
  const course = findCourse(req.params.courseId); if (!course?.lessons.some((item) => item.id === req.params.lessonId)) return res.status(404).json({ error: 'Lesson not found.' });
  return res.json({ comments: store.get().lessonComments.filter((item) => item.courseId === course.id && item.lessonId === req.params.lessonId).slice(-100) });
});
app.post('/api/courses/:courseId/lessons/:lessonId/comments', auth, (req, res) => {
  const course = findCourse(req.params.courseId); if (!course?.lessons.some((item) => item.id === req.params.lessonId)) return res.status(404).json({ error: 'Lesson not found.' });
  const body = String(req.body.body || '').trim().slice(0, 4000); if (!body) return res.status(400).json({ error: 'Comment cannot be empty.' });
  const data = store.get(); const comment = { id: data.nextCommentId++, courseId: course.id, lessonId: req.params.lessonId, userId: req.user.id, name: req.user.name, body, replies: [], createdAt: new Date().toISOString() };
  data.lessonComments.push(comment); store.save(); return res.status(201).json({ comment });
});
app.post('/api/lesson-comments/:id/replies', auth, (req, res) => {
  const comment = store.get().lessonComments.find((item) => item.id === Number(req.params.id)); if (!comment) return res.status(404).json({ error: 'Comment not found.' });
  const body = String(req.body.body || '').trim().slice(0, 2000); if (!body) return res.status(400).json({ error: 'Reply cannot be empty.' });
  const reply = { id: crypto.randomUUID(), userId: req.user.id, name: req.user.name, body, createdAt: new Date().toISOString() }; comment.replies.push(reply); store.save(); return res.status(201).json({ reply });
});
app.post('/api/contact', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80), email = String(req.body.email || '').trim().toLowerCase().slice(0, 254), message = String(req.body.message || '').trim().slice(0, 4000);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 10) return res.status(400).json({ error: 'Enter your name, a valid email, and a message of at least 10 characters.' });
  const data = store.get(); data.contactRequests.push({ id: data.nextContactId++, name, email, message, createdAt: new Date().toISOString(), status: 'new' }); store.save();
  return res.status(201).json({ message: 'Your request has been saved for the site administrator.' });
});
app.get('/api/support/messages', auth, (req, res) => {
  const data = store.get();
  const messages = req.user.role === 'admin'
    ? data.supportMessages.slice(-250).map((item) => ({ ...item, learner: data.users.find((user) => user.id === item.userId)?.name || 'Learner' }))
    : data.supportMessages.filter((item) => item.userId === req.user.id).slice(-100);
  return res.json({ messages });
});
app.post('/api/support/messages', auth, (req, res) => {
  const userId = req.user.role === 'admin' ? Number(req.body.userId) : req.user.id;
  if (!store.get().users.some((user) => user.id === userId)) return res.status(404).json({ error: 'Support conversation not found.' });
  const body = String(req.body.body || '').trim().slice(0, 2000); if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
  const data = store.get(); const message = { id: data.nextSupportId++, userId, senderId: req.user.id, senderName: req.user.name, senderRole: req.user.role, body, createdAt: new Date().toISOString() };
  data.supportMessages.push(message);
  if (req.user.role === 'admin') notify(userId, 'Support replied to your message', 'help.html#support-chat');
  store.save(); return res.status(201).json({ message });
});
app.put('/api/settings', auth, (req, res) => {
  const allowed = ['darkMode', 'reduceMotion', 'largerText', 'emailNotifications'];
  const settings = Object.fromEntries(allowed.filter((key) => typeof req.body[key] === 'boolean').map((key) => [key, req.body[key]]));
  store.get().settings[req.user.id] = { ...(store.get().settings[req.user.id] || {}), ...settings }; store.save();
  return res.json({ settings: store.get().settings[req.user.id] });
});

app.get('/api/posts', auth, (req, res) => {
  const posts = store.get().posts.filter((post) => post.level === req.user.level).slice(-100).reverse().map((post) => ({ ...post, viewerVoted: Boolean(post.votedBy?.includes(req.user.id)) }));
  return res.json({ posts });
});
app.post('/api/posts', auth, (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 160), body = String(req.body.body || '').trim().slice(0, 8000), category = String(req.body.category || 'Question').slice(0, 40);
  if (!title || !body) return res.status(400).json({ error: 'A title and details are required.' });
  const data = store.get(); const post = { id: data.nextPostId++, title, body, category, level: req.user.level, helpful: 0, replies: [], votedBy: [], name: req.user.name, userId: req.user.id, created_at: new Date().toISOString() };
  data.posts.push(post); store.save(); return res.status(201).json({ post });
});
app.post('/api/posts/:id/replies', auth, (req, res) => {
  const data = store.get(); const post = data.posts.find((item) => item.id === Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.level !== req.user.level) return res.status(403).json({ error: 'This post belongs to another level group.' });
  const body = String(req.body.body || '').trim().slice(0, 3000); if (!body) return res.status(400).json({ error: 'Reply cannot be empty.' });
  post.replies ||= []; const reply = { id: data.nextReplyId++, userId: req.user.id, name: req.user.name, body, createdAt: new Date().toISOString() };
  post.replies.push(reply); if (post.userId !== req.user.id) notify(post.userId, `${req.user.name} replied to your post`, 'community.html', 'post_reply', post.id); store.save(); return res.status(201).json({ reply });
});
app.post('/api/posts/:id/vote', auth, (req, res) => {
  const data = store.get(); const post = data.posts.find((item) => item.id === Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.level !== req.user.level) return res.status(403).json({ error: 'This post belongs to another level group.' });
  if (post.userId === req.user.id) return res.status(400).json({ error: 'You cannot vote for your own post.' });
  post.votedBy ||= []; const index = post.votedBy.indexOf(req.user.id);
  if (index < 0) post.votedBy.push(req.user.id); else post.votedBy.splice(index, 1);
  if (index < 0 && post.userId !== req.user.id) notify(post.userId, `${req.user.name} found your discussion helpful`, 'community.html', 'post_reaction', post.id);
  post.helpful = post.votedBy.length; store.save(); return res.json({ helpful: post.helpful, voted: index < 0 });
});
app.get('/api/community/leaderboard', auth, (req, res) => {
  const data = store.get(); const level = req.user.level;
  const scores = new Map();
  for (const user of data.users.filter((item) => item.level === level)) {
    const lessonPoints = data.enrollments.filter((item) => item.userId === user.id).reduce((sum, item) => sum + item.completedLessons.length * 10, 0);
    const bestQuizzes = new Map();
    for (const attempt of data.quizAttempts.filter((item) => item.userId === user.id)) {
      const key = `${attempt.courseId}:${attempt.chapterId}`;
      bestQuizzes.set(key, Math.max(bestQuizzes.get(key) || 0, attempt.correct));
    }
    const quizPoints = [...bestQuizzes.values()].reduce((sum, correct) => sum + correct * 5, 0);
    const authoredPosts = data.posts.filter((post) => post.userId === user.id && post.level === level);
    const replyCount = data.posts.filter((post) => post.level === level).reduce((sum, post) => sum + (post.replies || []).filter((reply) => reply.userId === user.id).length, 0);
    const helpfulCount = authoredPosts.reduce((sum, post) => sum + (post.helpful || 0), 0);
    const communityPoints = Math.min(authoredPosts.length, 5) * 5 + Math.min(helpfulCount, 25) * 2 + Math.min(replyCount, 20) * 2;
    scores.set(user.id, { userId: user.id, name: user.name, points: lessonPoints + quizPoints + communityPoints, lessons: data.enrollments.filter((item) => item.userId === user.id).reduce((sum, item) => sum + item.completedLessons.length, 0) });
  }
  const leaderboard = [...scores.values()].sort((a, b) => b.points - a.points).slice(0, 20).map((item, index) => ({ rank: index + 1, ...item }));
  return res.json({ level, leaderboard });
});
app.get('/api/community/groups', auth, (_req, res) => {
  const learners = store.get().users.filter((user) => user.role === 'learner');
  const data = store.get();
  const groups = ['beginner', 'intermediate', 'advanced'].map((level) => ({ level, learnerCount: learners.filter((user) => user.level === level).length, helpful: data.posts.filter((post) => post.level === level).reduce((sum, post) => sum + (Number(post.helpful) || 0), 0) }));
  return res.json({ groups });
});
app.get('/api/community/chat/:level', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const data = store.get(); pruneExpiredCommunityMessages(data);
  const messages = data.chatMessages.filter((item) => item.level === req.user.level).slice(-100).map((item) => {
    if (item.userId === req.user.id) return item;
    const request = data.conversationRequests.filter((entry) => entry.status !== 'declined' && ((entry.fromUserId === req.user.id && entry.toUserId === item.userId) || (entry.toUserId === req.user.id && entry.fromUserId === item.userId))).sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))[0];
    return { ...item, contactStatus: request?.status || '', contactRequestId: request?.id || null, contactRequestIncoming: request?.toUserId === req.user.id };
  });
  return res.json({ level: req.user.level, messages });
});
app.post('/api/community/chat/:level', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const body = String(req.body.body || '').trim().slice(0, 1500); if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
  const data = store.get();
  pruneExpiredCommunityMessages(data);
  const replyToId = req.body.replyTo ? Number(req.body.replyTo) : null;
  const replyToMessage = replyToId ? data.chatMessages.find((item) => item.id === replyToId && item.level === req.user.level) : null;
  if (replyToId && !replyToMessage) return res.status(400).json({ error: 'The message you are replying to is no longer available.' });
  const message = { id: data.nextChatId++, level: req.user.level, userId: req.user.id, name: req.user.name, body, createdAt: new Date().toISOString(), replyTo: replyToMessage ? { id: replyToMessage.id, name: replyToMessage.name, body: replyToMessage.body.slice(0, 180) } : null, reactions: {}, pinnedBy: [] };
  data.chatMessages.push(message); store.save(); return res.status(201).json({ message });
});
app.patch('/api/community/chat/:level/:id', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const data = store.get(); const message = data.chatMessages.find((item) => item.id === Number(req.params.id) && item.level === req.user.level);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  if (message.userId !== req.user.id) return res.status(403).json({ error: 'You can edit only your own messages.' });
  const body = String(req.body.body || '').trim().slice(0, 1500); if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
  message.body = body; message.editedAt = new Date().toISOString(); store.save(); return res.json({ message });
});
app.delete('/api/community/chat/:level/:id', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const data = store.get(); const index = data.chatMessages.findIndex((item) => item.id === Number(req.params.id) && item.level === req.user.level);
  if (index < 0) return res.status(404).json({ error: 'Message not found.' });
  if (data.chatMessages[index].userId !== req.user.id) return res.status(403).json({ error: 'You can delete only your own messages.' });
  data.chatMessages.splice(index, 1); store.save(); return res.json({ ok: true });
});
app.post('/api/community/chat/:level/:id/reactions', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const message = store.get().chatMessages.find((item) => item.id === Number(req.params.id) && item.level === req.user.level);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  const allowed = ['👍', '❤️', '🎉', '🤔']; const emoji = String(req.body.emoji || '');
  if (!allowed.includes(emoji)) return res.status(400).json({ error: 'Choose a supported reaction.' });
  message.reactions ||= {}; message.reactions[emoji] ||= [];
  const index = message.reactions[emoji].indexOf(req.user.id);
  if (index < 0) message.reactions[emoji].push(req.user.id); else message.reactions[emoji].splice(index, 1);
  if (index < 0 && message.userId !== req.user.id) notify(message.userId, `${req.user.name} reacted ${emoji} to your group message`, 'community.html#level-chat', 'chat_reaction', message.id);
  store.save(); return res.json({ reactions: Object.fromEntries(Object.entries(message.reactions).map(([key, users]) => [key, { count: users.length, selected: users.includes(req.user.id) }])) });
});
app.patch('/api/community/chat/:level/:id/pin', auth, (req, res) => {
  if (req.params.level !== req.user.level) return res.status(403).json({ error: 'Chat is available only for your current level group.' });
  const message = store.get().chatMessages.find((item) => item.id === Number(req.params.id) && item.level === req.user.level);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  message.pinnedBy ||= [];
  const index = message.pinnedBy.indexOf(req.user.id);
  const pinned = req.body.pinned === true;
  if (pinned && index < 0) message.pinnedBy.push(req.user.id);
  if (!pinned && index >= 0) message.pinnedBy.splice(index, 1);
  store.save(); return res.json({ pinned, pinnedBy: message.pinnedBy.length });
});

app.get('/api/community/private', auth, (req, res) => {
  const data = store.get(); pruneExpiredCommunityMessages(data);
  const requests = data.conversationRequests.filter((item) => item.fromUserId === req.user.id || item.toUserId === req.user.id).map((item) => ({
    ...item,
    fromName: data.users.find((user) => user.id === item.fromUserId)?.name || 'Learner',
    toName: data.users.find((user) => user.id === item.toUserId)?.name || 'Learner'
  })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const conversations = data.conversationRequests.filter((item) => item.status === 'accepted' && (item.fromUserId === req.user.id || item.toUserId === req.user.id)).map((item) => {
    const otherId = item.fromUserId === req.user.id ? item.toUserId : item.fromUserId;
    const lastMessage = data.privateMessages.filter((message) => message.conversationId === item.id).at(-1) || null;
    const lastReadAt = item.lastReadAt?.[req.user.id];
    const unreadCount = data.privateMessages.filter((message) => message.conversationId === item.id && message.userId !== req.user.id && (!lastReadAt || new Date(message.createdAt) > new Date(lastReadAt))).length;
    return { id: item.id, otherUserId: otherId, otherName: data.users.find((user) => user.id === otherId)?.name || 'Learner', updatedAt: item.updatedAt || item.acceptedAt || item.createdAt, unreadCount, lastMessage: lastMessage ? { body: lastMessage.body, createdAt: lastMessage.createdAt, userId: lastMessage.userId } : null };
  }).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const learners = data.users.filter((user) => user.id !== req.user.id && user.role === 'learner').map((user) => ({ id: user.id, name: user.name, level: user.level }));
  return res.json({ learners, requests, conversations });
});
app.get('/api/community/learners', auth, (req, res) => {
  const query = String(req.query.q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 60);
  if (query.length < 2) return res.json({ learners: [] });
  const learners = store.get().users.filter((user) => user.id !== req.user.id && user.role === 'learner').map((user) => ({
    id: user.id,
    name: user.name,
    username: user.username || `${usernameBase(user.name)}${user.id}`,
    level: user.level || 'beginner',
    avatar: user.avatar || ''
  })).filter((user) => `${user.name} ${user.username}`.toLowerCase().includes(query)).slice(0, 20);
  return res.json({ learners });
});
app.post('/api/community/conversation-requests', auth, (req, res) => {
  if (req.user.role !== 'learner') return res.status(403).json({ error: 'Private learner conversations are for learner accounts.' });
  const recipientId = Number(req.body.userId); const data = store.get();
  const recipient = data.users.find((user) => user.id === recipientId && user.role === 'learner');
  if (!recipient || recipient.id === req.user.id) return res.status(404).json({ error: 'Choose another learner to contact.' });
  const existing = data.conversationRequests.find((item) => item.status !== 'declined' && ((item.fromUserId === req.user.id && item.toUserId === recipient.id) || (item.fromUserId === recipient.id && item.toUserId === req.user.id)));
  if (existing) return res.status(409).json({ error: existing.status === 'accepted' ? 'You already have a private conversation with this learner.' : existing.toUserId === req.user.id ? 'This learner has already requested a conversation. Accept their request below.' : 'Your request is already waiting for a response.' });
  const conversation = { id: data.nextConversationRequestId++, fromUserId: req.user.id, toUserId: recipient.id, status: 'pending', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastReadAt: {} };
  data.conversationRequests.push(conversation); notify(recipient.id, `${req.user.name} wants to start a private conversation`, `community.html?request=${conversation.id}`, 'conversation_request', conversation.id); store.save();
  return res.status(201).json({ request: conversation });
});
app.patch('/api/community/conversation-requests/:id', auth, (req, res) => {
  const data = store.get(); const conversation = data.conversationRequests.find((item) => item.id === Number(req.params.id));
  if (!conversation) return res.status(404).json({ error: 'Conversation request not found.' });
  if (conversation.toUserId !== req.user.id) return res.status(403).json({ error: 'Only the learner who received this request can respond.' });
  if (conversation.status !== 'pending') return res.status(409).json({ error: 'This request has already been answered.' });
  const status = String(req.body.status || ''); if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: 'Choose accept or decline.' });
  conversation.status = status; conversation.updatedAt = new Date().toISOString();
  data.notifications.forEach((item) => { if (item.userId === req.user.id && item.kind === 'conversation_request' && item.entityId === conversation.id) item.read = true; });
  if (status === 'accepted') { conversation.acceptedAt = conversation.updatedAt; conversation.lastReadAt = { [conversation.fromUserId]: null, [conversation.toUserId]: conversation.updatedAt }; }
  const responder = req.user.name; notify(conversation.fromUserId, `${responder} ${status === 'accepted' ? 'accepted' : 'declined'} your private conversation request`, status === 'accepted' ? `community.html?conversation=${conversation.id}` : 'community.html', 'conversation_response', conversation.id);
  store.save(); return res.json({ request: conversation });
});
app.get('/api/community/conversations/:id/messages', auth, (req, res) => {
  const data = store.get(); pruneExpiredCommunityMessages(data); const conversation = data.conversationRequests.find((item) => item.id === Number(req.params.id) && item.status === 'accepted');
  if (!conversation) return res.status(404).json({ error: 'Private conversation not found.' });
  if (![conversation.fromUserId, conversation.toUserId].includes(req.user.id)) return res.status(403).json({ error: 'You do not have access to this conversation.' });
  const messages = data.privateMessages.filter((item) => item.conversationId === conversation.id).slice(-200);
  const lastReadAt = conversation.lastReadAt?.[req.user.id];
  const hasUnreadMessage = messages.some((message) => message.userId !== req.user.id && (!lastReadAt || new Date(message.createdAt) > new Date(lastReadAt)));
  let changed = false;
  if (hasUnreadMessage) { conversation.lastReadAt ||= {}; conversation.lastReadAt[req.user.id] = new Date().toISOString(); changed = true; }
  data.notifications.forEach((item) => { if (item.userId === req.user.id && item.kind === 'private_message' && item.entityId === conversation.id && !item.read) { item.read = true; changed = true; } });
  if (changed) store.save();
  return res.json({ conversationId: conversation.id, messages });
});
app.post('/api/community/conversations/:id/messages', auth, (req, res) => {
  const data = store.get(); pruneExpiredCommunityMessages(data); const conversation = data.conversationRequests.find((item) => item.id === Number(req.params.id) && item.status === 'accepted');
  if (!conversation) return res.status(404).json({ error: 'Private conversation not found.' });
  if (![conversation.fromUserId, conversation.toUserId].includes(req.user.id)) return res.status(403).json({ error: 'You do not have access to this conversation.' });
  const body = String(req.body.body || '').trim().slice(0, 3000); if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
  const message = { id: data.nextPrivateMessageId++, conversationId: conversation.id, userId: req.user.id, name: req.user.name, body, createdAt: new Date().toISOString(), pinnedBy: [] };
  data.privateMessages.push(message); conversation.updatedAt = message.createdAt;
  const otherId = conversation.fromUserId === req.user.id ? conversation.toUserId : conversation.fromUserId;
  notify(otherId, `${req.user.name} sent you a private message`, `community.html?conversation=${conversation.id}`, 'private_message', conversation.id);
  store.save(); return res.status(201).json({ message });
});
app.patch('/api/community/conversations/:id/messages/:messageId/pin', auth, (req, res) => {
  const data = store.get(); pruneExpiredCommunityMessages(data);
  const conversation = data.conversationRequests.find((item) => item.id === Number(req.params.id) && item.status === 'accepted');
  if (!conversation) return res.status(404).json({ error: 'Private conversation not found.' });
  if (![conversation.fromUserId, conversation.toUserId].includes(req.user.id)) return res.status(403).json({ error: 'You do not have access to this conversation.' });
  const message = data.privateMessages.find((item) => item.id === Number(req.params.messageId) && item.conversationId === conversation.id);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  message.pinnedBy ||= [];
  const index = message.pinnedBy.indexOf(req.user.id);
  const pinned = req.body.pinned === true;
  if (pinned && index < 0) message.pinnedBy.push(req.user.id);
  if (!pinned && index >= 0) message.pinnedBy.splice(index, 1);
  store.save(); return res.json({ pinned, pinnedBy: message.pinnedBy.length });
});

app.get('/api/instructor/submissions', auth, role('instructor', 'admin'), (_req, res) => {
  const data = store.get();
  const submissions = data.submissions.map((item) => ({ ...item, assignmentTitle: data.assignments.find((a) => a.id === item.assignmentId)?.title || item.assignmentId, learnerName: data.users.find((u) => u.id === item.userId)?.name || 'Learner', learnerEmail: data.users.find((u) => u.id === item.userId)?.email || '' })).reverse();
  return res.json({ submissions });
});
app.patch('/api/instructor/submissions/:id', auth, role('instructor', 'admin'), (req, res) => {
  const data = store.get(); const submission = data.submissions.find((item) => item.id === Number(req.params.id));
  if (!submission) return res.status(404).json({ error: 'Submission not found.' });
  const score = Number(req.body.score); const feedback = String(req.body.feedback || '').trim().slice(0, 3000);
  if (!Number.isInteger(score) || score < 0 || score > 100 || !feedback) return res.status(400).json({ error: 'Enter a score from 0 to 100 and feedback.' });
  Object.assign(submission, { score, feedback, status: 'graded', gradedAt: new Date().toISOString() });
  notify(submission.userId, `Assignment graded: ${data.assignments.find((a) => a.id === submission.assignmentId)?.title || submission.assignmentId}`, 'assignments.html');
  store.save(); return res.json({ submission });
});
app.get('/api/admin/overview', auth, role('admin'), (_req, res) => {
  const data = store.get();
  const bookmarkCounts = new Map(); for (const item of data.bookmarks) bookmarkCounts.set(`${item.courseId}:${item.lessonId}`, (bookmarkCounts.get(`${item.courseId}:${item.lessonId}`) || 0) + 1);
  const popularBookmarks = [...bookmarkCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, count]) => { const [courseId, lessonId] = key.split(':'); const course = data.courses.find((row) => row.id === courseId); const lesson = course?.lessons.find((row) => row.id === lessonId); return { courseId, courseTitle: course?.title || courseId, lessonId, lessonTitle: lesson?.title || lessonId, count }; });
  return res.json({ stats: { users: data.users.length, students: data.users.filter((user) => user.role === 'learner').length, courses: data.courses.length, submissions: data.submissions.length, exerciseAttempts: (data.exerciseAttempts || []).length, openSubmissions: data.submissions.filter((item) => item.status !== 'graded').length, contactRequests: data.contactRequests.length, lessonComments: data.lessonComments.length, recentActivity: [...data.notifications].reverse().slice(0, 10) }, popularBookmarks });
});
app.get('/api/admin/courses', auth, role('admin'), (_req, res) => res.json({ courses: store.get().courses }));
app.post('/api/admin/courses', auth, role('admin'), (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 120), level = String(req.body.level || 'beginner');
  if (!title || !['beginner', 'intermediate', 'advanced'].includes(level)) return res.status(400).json({ error: 'Enter a course title and valid difficulty level.' });
  const data = store.get(); const base = String(req.body.id || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'course';
  if (data.courses.some((item) => item.id === base)) return res.status(409).json({ error: 'A course with that ID already exists.' });
  const course = { id: base, title, description: String(req.body.description || '').trim().slice(0, 1000), level, category: String(req.body.category || 'JavaScript').trim().slice(0, 80), estimatedMinutes: Math.max(0, Number(req.body.estimatedMinutes) || 0), free: parseBoolean(req.body.free, true), chapters: [], lessons: [], finalExam: [] };
  data.courses.push(course); store.save(); return res.status(201).json({ course });
});
app.put('/api/admin/courses/:id', auth, role('admin'), (req, res) => {
  const course = findCourse(req.params.id); if (!course) return res.status(404).json({ error: 'Course not found.' });
  const title = String(req.body.title || '').trim().slice(0, 120); const description = String(req.body.description || '').trim().slice(0, 1000);
  const level = String(req.body.level || course.level); if (!title || !['beginner', 'intermediate', 'advanced'].includes(level)) return res.status(400).json({ error: 'Enter a course title and valid difficulty level.' });
  Object.assign(course, { title, description, level, category: String(req.body.category || course.category || 'JavaScript').trim().slice(0, 80), estimatedMinutes: Math.max(0, Number(req.body.estimatedMinutes ?? course.estimatedMinutes) || 0), free: parseBoolean(req.body.free, course.free !== false) });
  store.save(); return res.json({ course });
});
app.put('/api/admin/courses/:id/structure', auth, role('admin'), (req, res) => {
  const course = findCourse(req.params.id); if (!course) return res.status(404).json({ error: 'Course not found.' });
  const chapters = req.body.chapters;
  if (!Array.isArray(chapters) || chapters.length > 40) return res.status(400).json({ error: 'Provide up to 40 chapters.' });
  const ids = new Set();
  let assetBytes = 0;
  for (const chapter of chapters) {
    if (!chapter || typeof chapter.title !== 'string' || !chapter.title.trim() || !Array.isArray(chapter.lessons) || !Array.isArray(chapter.quiz) || chapter.quiz.length < 1 || chapter.quiz.length > 30) return res.status(400).json({ error: 'Each chapter needs a title, lessons list, and 1 to 30 quiz questions.' });
    chapter.id = String(chapter.id || crypto.randomUUID()).slice(0, 100);
    if (ids.has(chapter.id)) return res.status(400).json({ error: 'Chapter IDs must be unique.' }); ids.add(chapter.id);
    chapter.title = chapter.title.trim().slice(0, 160);
    for (const lesson of chapter.lessons) {
      if (!lesson || typeof lesson.title !== 'string' || !lesson.title.trim()) return res.status(400).json({ error: 'Every lesson needs a title.' });
      lesson.id = String(lesson.id || crypto.randomUUID()).slice(0, 100); lesson.chapterId = chapter.id; lesson.title = lesson.title.trim().slice(0, 160);
      for (const key of ['body', 'exercise', 'example', 'objective', 'walkthrough', 'expected']) lesson[key] = String(lesson[key] || '').slice(0, 20000);
      lesson.hint = String(lesson.hint || '').slice(0, 2000);
      if (!Array.isArray(lesson.tests)) lesson.tests = [];
      if (lesson.tests.length > 20 || lesson.tests.some((test) => !test || typeof test.functionName !== 'string' || !/^[$A-Z_a-z][$\w]*$/.test(test.functionName) || !Array.isArray(test.arguments) || test.expected === undefined || JSON.stringify(test.arguments).length > 5000 || JSON.stringify(test.expected).length > 5000)) return res.status(400).json({ error: 'Exercise checks need a function name, JSON arguments, and expected JSON value. Add no more than 20 checks.' });
      lesson.tests = lesson.tests.map((test) => ({ functionName: test.functionName, arguments: test.arguments, expected: test.expected }));
      lesson.minutes = Math.max(1, Math.min(240, Number(lesson.minutes) || 12));
      if (!Array.isArray(lesson.assets)) lesson.assets = [];
      if (lesson.assets.length > 3 || lesson.assets.some((asset) => typeof asset !== 'string' || asset.length > 85000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(asset))) return res.status(400).json({ error: 'Lesson assets must be up to three PNG, JPEG, or WebP images under 64 KB each.' });
      assetBytes += lesson.assets.reduce((sum, asset) => sum + Buffer.byteLength(asset), 0); if (assetBytes > 1000000) return res.status(400).json({ error: 'Course lesson images must total less than 1 MB.' });
      if (ids.has(lesson.id)) return res.status(400).json({ error: 'Lesson and chapter IDs must be unique.' }); ids.add(lesson.id);
    }
    for (const question of chapter.quiz) {
      const type = ['short', 'true_false'].includes(question?.type) ? question.type : 'multiple_choice';
      if (!question || typeof question.prompt !== 'string' || (type === 'short' ? typeof question.answerText !== 'string' || !question.answerText.trim() : !Array.isArray(question.options) || question.options.length < 2 || question.options.length > (type === 'true_false' ? 2 : 8) || !Number.isInteger(question.answer) || question.answer < 0 || question.answer >= question.options.length)) return res.status(400).json({ error: 'Quiz questions need a prompt, and either a short answer key or valid answer options.' });
      question.type = type; question.id = String(question.id || crypto.randomUUID()).slice(0, 100); question.prompt = question.prompt.trim().slice(0, 1000); question.options = type === 'short' ? [] : type === 'true_false' ? ['True', 'False'] : question.options.map((option) => String(option).slice(0, 500)); question.answerText = type === 'short' ? question.answerText.trim().slice(0, 200) : ''; question.explanation = String(question.explanation || '').slice(0, 1000);
      if (question.options.some((option) => !option.trim())) return res.status(400).json({ error: 'Quiz answer options cannot be empty.' });
    }
  }
  course.chapters = chapters; course.lessons = chapters.flatMap((chapter) => chapter.lessons); store.save(); return res.json({ course });
});
app.delete('/api/admin/courses/:id', auth, role('admin'), (req, res) => {
  const data = store.get(); const index = data.courses.findIndex((item) => item.id === req.params.id); if (index < 0) return res.status(404).json({ error: 'Course not found.' });
  if (data.enrollments.some((item) => item.courseId === req.params.id) || data.submissions.some((item) => data.assignments.find((assignment) => assignment.id === item.assignmentId)?.courseId === req.params.id)) return res.status(409).json({ error: 'This course has learner records. Archive it instead of deleting it.' });
  data.courses.splice(index, 1); store.save(); return res.json({ ok: true });
});
app.get('/api/admin/users', auth, role('admin'), (_req, res) => res.json({ users: store.get().users.map(safeUser) }));
app.patch('/api/admin/users/:id/role', auth, role('admin'), (req, res) => {
  const user = store.get().users.find((item) => item.id === Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (!['learner', 'instructor', 'admin'].includes(req.body.role)) return res.status(400).json({ error: 'Role must be learner, instructor, or admin.' });
  user.role = req.body.role; store.save(); return res.json({ user: safeUser(user) });
});
app.get('/api/admin/users/:id/progress', auth, role('admin'), (req, res) => {
  const user = store.get().users.find((item) => item.id === Number(req.params.id)); if (!user) return res.status(404).json({ error: 'User not found.' });
  const data = store.get(); return res.json({ user: safeUser(user), enrollments: data.enrollments.filter((item) => item.userId === user.id), quizAttempts: data.quizAttempts.filter((item) => item.userId === user.id), examAttempts: data.examAttempts.filter((item) => item.userId === user.id), exerciseAttempts: (data.exerciseAttempts || []).filter((item) => item.userId === user.id).map(({ code, ...item }) => item), certificates: data.certificates.filter((item) => item.userId === user.id), submissions: data.submissions.filter((item) => item.userId === user.id) });
});
app.post('/api/admin/users/:id/reset-progress', auth, role('admin'), (req, res) => {
  const id = Number(req.params.id); if (!store.get().users.some((item) => item.id === id)) return res.status(404).json({ error: 'User not found.' });
  const data = store.get(); data.enrollments = data.enrollments.filter((item) => item.userId !== id); data.quizAttempts = data.quizAttempts.filter((item) => item.userId !== id); data.examAttempts = data.examAttempts.filter((item) => item.userId !== id); data.exerciseAttempts = (data.exerciseAttempts || []).filter((item) => item.userId !== id); data.certificates = data.certificates.filter((item) => item.userId !== id); data.submissions = data.submissions.filter((item) => item.userId !== id); data.bookmarks = data.bookmarks.filter((item) => item.userId !== id); store.save(); return res.json({ ok: true });
});
app.get('/api/admin/contact', auth, role('admin'), (_req, res) => res.json({ requests: store.get().contactRequests.slice().reverse() }));

app.use((req, res, next) => {
  if (req.path === '/practice.html' && !userFor(req)) return res.redirect(302, '/login.html?next=practice.html');
  return next();
});

app.use((req, res, next) => {
  const pages = new Set(['index.html','dashboard.html','courses.html','course.html','lesson.html','practice.html','community.html','messages.html','profile.html','assignments.html','notifications.html','settings.html','bookmarks.html','reset-password.html','contact.html','instructor.html','admin.html','login.html','signup.html','about.html','help.html','privacy.html','terms.html']);
  const isPublic = req.path === '/' || pages.has(req.path.slice(1)) || (req.path.startsWith('/assets/') && !req.path.includes('..'));
  return isPublic ? next() : res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
});
app.use(express.static(PUBLIC, {
  index: 'index.html', dotfiles: 'deny',
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true, lastModified: true,
  setHeaders(res, filePath) {
    if (/\.(?:css|js|svg|png|jpe?g|webp|woff2?)$/i.test(filePath)) res.setHeader('Cache-Control', process.env.NODE_ENV === 'production' ? 'public, max-age=86400' : 'no-cache');
  }
}));
app.use((error, _req, res, _next) => {
  console.error(error.stack || error);
  if (!res.headersSent) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    res.status(status).json({ error: status === 400 ? 'Request body is invalid. Check that the JSON is well formed.' : 'Server error. Check the backend terminal.' });
  }
});

let server = null;
if (require.main === module) server = app.listen(PORT, () => {
  pruneExpiredCommunityMessages();
  const communityExpiryTimer = setInterval(() => pruneExpiredCommunityMessages(), 60 * 1000);
  communityExpiryTimer.unref();
  const courses = store.get().courses;
  const lessonCount = courses.reduce((sum, course) => sum + (course.lessons?.length || 0), 0);
  console.log(`Scriptly running at http://localhost:${PORT} (Node + Express) · ${courses.length} courses / ${lessonCount} lessons`);
});
server?.on('error', (error) => {
  if (error.code === 'EADDRINUSE') console.error(`Port ${PORT} is already occupied. Stop the older Scriptly server, then run npm run dev again.`);
  else console.error('Scriptly could not start:', error.message);
  process.exitCode = 1;
});
module.exports = { app, server };

