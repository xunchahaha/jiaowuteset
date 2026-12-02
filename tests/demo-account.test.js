// 内置测试账号（123456 / 123456）：纯本地数据，页面原有的解析逻辑都能吃下；首页 / 登录页不显示学习助手
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const demo = require('../miniprogram/utils/demo');
const coursePlan = require('../miniprogram/utils/course-plan');
const examData = require('../miniprogram/utils/exam-data');
const { pickCurrentSemesterItem } = require('../miniprogram/utils/semester');

const root = path.resolve(__dirname, '../miniprogram');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function fakeApi() {
  const calls = [];
  const api = { isConnectivityError: () => false };
  ['login', 'checkToken', 'getGrades', 'getMaxUnit', 'getCourseTables', 'getExamTasks', 'getSemesters',
    'getUserDetail', 'getCampusBuildings', 'getBuildingRoomSchedules', 'searchRoomsByName', 'getRoomOccupancy',
    'getRoomTables', 'getLessonStudents', 'getSemesterLessons', 'getMyPlan', 'getPlanCourseDetail',
    'getTextbookSemesters', 'getTextbooks', 'getTextbookDetail', 'somethingNew'].forEach((name) => {
    api[name] = (...args) => { calls.push(name); return Promise.resolve({ real: name, args }); };
  });
  return { api: demo.install(api), calls };
}

async function demoAuth(api) {
  const data = await api.login('123456', '123456');
  return { token: data.token, secret: data.secret, userInfo: data.user_info, bizTypes: [{ id: '1' }] };
}

function fmt(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

test('测试账号登录和所有教务接口都不发请求；其它账号原样转发', async () => {
  const { api, calls } = fakeApi();
  const auth = await demoAuth(api);
  assert.equal(auth.userInfo.user_code, '123456');
  assert.ok(demo.isDemoAuth(auth));
  await api.checkToken(auth);
  await api.getGrades(auth, '1', 'all');
  await api.getSemesters(auth, '1');
  await assert.rejects(api.somethingNew(auth), /测试账号暂不支持/);
  assert.deepEqual(calls, []);

  assert.equal((await api.login('123456', 'wrong')).real, 'login');
  assert.equal((await api.getGrades({ token: 'real' }, '1')).real, 'getGrades');
  assert.deepEqual(calls, ['login', 'getGrades']);
  assert.equal(demo.install(api), api, '重复 install 不再包一层');
});

test('学期首尾相接：一年里任何一天都落在某个学期里，课表那一周有课', async () => {
  for (const text of ['2026-01-20', '2026-02-20', '2026-07-30', '2026-08-31', '2026-12-02', '2027-05-01']) {
    const now = new Date(text + 'T10:00:00');
    const ctx = demo.buildTerms(now);
    assert.ok(ctx.current.start <= now && now <= new Date(ctx.current.end.getTime() + 86400000), text);
    assert.ok([4, 5].includes(ctx.current.index), '测试账号一直读大三上 / 下');
    const monday = new Date(now);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    const rows = await demo.respond('getCourseTables', ['1', ctx.current.id, fmt(monday), fmt(sunday)], now);
    assert.ok(rows.length >= 8, text + ' 这周应该有课');
    rows.forEach((r) => assert.ok(r.start_unit >= 1 && r.end_unit <= 12 && r.rooms[0].name && r.teachers[0].name));
  }
});

test('学期列表能挑出当前学期；成绩只有之前的学期', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const semesters = await demo.respond('getSemesters', ['1'], now);
  const current = pickCurrentSemesterItem(semesters, fmt(now));
  assert.equal(current.code, '2026-2027-1');
  const grades = await demo.respond('getGrades', ['1', 'all'], now);
  assert.deepEqual(grades.semester_lessons.map((s) => s.code), ['2025-2026-2', '2025-2026-1', '2024-2025-2', '2024-2025-1']);
  grades.semester_lessons.forEach((s) => s.lessons.forEach((l) => {
    assert.ok(Number(l.score_text) >= 60);
    assert.equal(l.exam_grades.length, 3);
  }));
  assert.ok(Number(grades.total_gp) > 2 && Number(grades.total_gp) < 5);
});

test('本学期考试有已考也有待考；以前学期都考完了', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const ctx = demo.buildTerms(now);
  const exams = examData.extractExamList(await demo.respond('getExamTasks', ['1', ctx.current.id], now));
  assert.ok(exams.some((e) => e.finished) && exams.some((e) => !e.finished));
  const old = await demo.respond('getExamTasks', ['1', ctx.terms[1].id], now);
  assert.ok(old.length && old.every((e) => e.finished));
});

test('学期全部课程 + 培养方案：考试 / 考查 / 公选课标签都有', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const ctx = demo.buildTerms(now);
  const lessons = coursePlan.normalizeSemesterLessons(await demo.respond('getSemesterLessons', ['1', ctx.current.id], now));
  const plan = coursePlan.flattenPlan(await demo.respond('getMyPlan', ['1'], now));
  const details = {};
  for (const c of plan.courses) {
    details[c.id] = coursePlan.parsePlanCourseDetail(await demo.respond('getPlanCourseDetail', [c.id, 'major'], now));
  }
  const result = coursePlan.buildSemesterCourses(lessons, plan, details);
  assert.ok(result.counts.exam > 0 && result.counts.check > 0 && result.counts.elective === 1);
  assert.equal(result.counts.unknown, 0);
  assert.ok(lessons.some((l) => !l.arranged), '有不排课的课（形势与政策）');
});

test('教室：搜索、空闲占用和教室课表是同一份数据', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const rooms = await demo.respond('searchRoomsByName', ['A', 1, 50], now);
  assert.equal(rooms.length, 40);
  const day = (await demo.respond('getRoomOccupancy', ['2026-12-02', '2026-12-02', '', 'A', 1, 100], now))[0];
  assert.equal(day.rooms.data.length, 40);
  for (const room of day.rooms.data.slice(0, 10)) {
    const rows = await demo.respond('getRoomTables', ['1', '', room.room_id, 13, '2026-12-02', '2026-12-02'], now);
    const bits = '000000000000'.split('');
    rows.forEach((r) => { for (let u = r.start_unit; u <= r.end_unit; u += 1) bits[u - 1] = '1'; });
    assert.equal(bits.join(''), room.occupy_units, room.room_name);
  }
});

test('教材、个人信息、上课学生', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const ctx = demo.buildTerms(now);
  const books = await demo.respond('getTextbooks', ['1', ctx.current.id], now);
  assert.ok(books.length >= 4);
  const detail = await demo.respond('getTextbookDetail', [books[0].id], now);
  assert.equal(detail[0].content[0].content, books[0].name);
  assert.ok(/^978\d{10}$/.test(books[0].isbn));
  const profile = await demo.respond('getUserDetail', ['1'], now);
  assert.equal(profile[0].content[0].content, '123456');
  const tables = await demo.respond('getCourseTables', ['1', ctx.current.id, '2026-11-30', '2026-12-06'], now);
  const students = await demo.respond('getLessonStudents', [tables[0].lesson_id], now);
  assert.equal(students.length, tables[0].teachclass_std_count);
  assert.ok(students.some((s) => s.code === '123456'));
});

test('测试账号首页不显示学习助手和通知中心，也不查次数、不拉云端公告', () => {
  let page;
  const storage = { auth: { token: 'demo-token-123456', userInfo: { user_name: '陈思远' } } };
  let cloudCalls = 0;
  vm.runInNewContext(read('pages/home/home.js'), {
    Page: (definition) => { page = definition; },
    wx: { getStorageSync: (k) => storage[k], reLaunch() {} },
    require: (name) => {
      if (name.endsWith('/demo')) return demo;
      if (name.endsWith('/notices')) return { getBannerNotice: () => null, getLatestNotice: () => null, getNotice: () => null, refreshNotices: () => { cloudCalls += 1; return Promise.resolve(false); } };
      if (name.endsWith('/update-notice')) return { openPendingAnnouncement: () => false };
      if (name.endsWith('/payment')) return { balance: () => { cloudCalls += 1; return Promise.resolve({ balance: 3 }); } };
      if (name.endsWith('/study')) return { isOrderOpen: () => true };
      return { withPageShare: (p) => p };
    }
  });
  page.setData = (data) => Object.assign(page.data, data);
  page.onShow();
  assert.equal(page.data.demo, true);
  assert.equal(cloudCalls, 0);
  const wxml = read('pages/home/home.wxml');
  assert.match(wxml, /wx:if="\{\{!demo\}\}" class="service-entry"[^>]*bindtap="goStudy"/);
  assert.match(wxml, /wx:if="\{\{!demo\}\}" class="notification-card"/);
});

test('登录过测试账号的手机，登录页也不显示学习助手；真实账号登录后恢复', () => {
  const storage = {};
  global.wx = {
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: (k) => { delete storage[k]; },
    getStorageSync: (k) => storage[k]
  };
  try {
    demo.markDevice({ token: 'demo-token-123456' });
    assert.equal(demo.isDemoDevice(), true);
    demo.markDevice({ token: 'real-token' });
    assert.equal(demo.isDemoDevice(), false);
  } finally {
    delete global.wx;
  }
  assert.match(read('pages/login/login.wxml'), /<block wx:if="\{\{!hideStudy\}\}">[\s\S]*goStudy[\s\S]*<\/block>/);
});

test('未来学期没有考试、教材、课表（考试 / 教材页从最新学期往前找，要落在当前学期）', async () => {
  const now = new Date('2026-12-02T10:00:00');
  const ctx = demo.buildTerms(now);
  const future = ctx.terms[ctx.current.index + 1];
  assert.deepEqual(await demo.respond('getExamTasks', ['1', future.id], now), []);
  assert.deepEqual(await demo.respond('getTextbooks', ['1', future.id], now), []);
  assert.deepEqual(await demo.respond('getCourseTables', ['1', future.id, '2027-03-01', '2027-03-07'], now), []);
});

test('测试账号看不到学习助手相关公告（内置和云端缓存里的都过滤）', () => {
  const storage = {
    auth: { token: 'demo-token-123456' },
    cloudNotices: { notices: [
      { id: 'n1', title: '学习助手上线啦', summary: '', paragraphs: [] },
      { id: 'n2', title: '课表支持导出', summary: '', paragraphs: [] },
      { id: 'study-x', title: '活动', summary: '', paragraphs: [] }
    ] }
  };
  global.wx = { getStorageSync: (k) => storage[k] };
  try {
    delete require.cache[require.resolve('../miniprogram/utils/notices')];
    const notices = require('../miniprogram/utils/notices');
    assert.deepEqual(notices.getNotices().map((n) => n.id), ['n2']);
    assert.equal(notices.getNotice('study-maintenance-20261022'), null);
    storage.auth = { token: 'real' };
    assert.deepEqual(notices.getNotices().map((n) => n.id), ['n1', 'n2', 'study-x']);
  } finally {
    delete global.wx;
  }
});
