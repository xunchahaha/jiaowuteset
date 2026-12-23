// 期末教评：云函数调用封装、账号本机记忆、教评页面流程与两个横幅入口。
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../miniprogram');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await tick(); };

function freshMycos(callFunction) {
  const storage = {};
  const calls = [];
  global.wx = {
    getStorageSync: (key) => (key in storage ? storage[key] : ''),
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    cloud: callFunction ? {
      init() {},
      callFunction: (options) => callFunction(options)
    } : undefined
  };
  const modulePath = require.resolve('../miniprogram/utils/mycos');
  delete require.cache[modulePath];
  delete require.cache[require.resolve('../miniprogram/utils/mycos-config')];
  return { mycos: require(modulePath), storage, calls };
}

test('mycos util calls the cloud function and splits account storage per 教务账号', async () => {
  let reply = {};
  const { mycos, storage } = freshMycos((options) => {
    reply(options);
  });
  const seen = [];
  global.wx.cloud.callFunction = (options) => {
    seen.push(options);
    options.success({ result: { success: true, data: { courses: [] } } });
  };
  await mycos.pending('U1', 'p1');
  assert.equal(seen[0].name, 'mycosFunctions');
  assert.equal(seen[0].data.type, 'pending');
  assert.equal(seen[0].data.account, 'U1');

  const authA = { userInfo: { user_code: 'A' } };
  const authB = { userInfo: { user_code: 'B' } };
  mycos.saveAccount(authA, { account: 'A', password: 'secret', remember: true });
  assert.equal(mycos.loadAccount(authA).password, 'secret');
  assert.equal(mycos.loadAccount(authB), null, '账号之间不串号');
  mycos.saveAccount(authA, { account: 'A', password: 'secret', remember: false });
  assert.equal(mycos.loadAccount(authA).password, undefined, '关闭记住密码即清除密码');
  mycos.clearAccount(authA);
  assert.equal(mycos.loadAccount(authA), null);
  assert.equal(mycos.defaultAccount(authB), 'B');

  global.wx.cloud.callFunction = (options) => {
    options.success({ result: { success: false, errMsg: '用户名或密码错误' } });
  };
  await assert.rejects(() => mycos.pending('A', 'wrong'), /用户名或密码错误/);
  global.wx.cloud.callFunction = (options) => options.fail(new Error('net'));
  await assert.rejects(() => mycos.evaluate({}), /连接失败/);
});

function makePage(mycos, wx) {
  let definition;
  const sandboxRequire = (name) => {
    if (name.endsWith('/mycos')) return mycos;
    if (name.endsWith('/demo')) return { isDemoSession: () => false };
    if (name.endsWith('/share')) return { withPageShare: (d) => d };
    throw new Error('Unexpected module: ' + name);
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'subpackages/mycos/index/index.js'), 'utf8'), {
    require: sandboxRequire, wx, console, setTimeout, clearTimeout, Promise, Date, Math, JSON, String, Number, Array,
    Page: (d) => { definition = d; }
  });
  const page = Object.assign({}, definition);
  page.data = JSON.parse(JSON.stringify(definition.data));
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function fakeMycos(overrides = {}) {
  const calls = { pending: 0, evaluate: [] };
  return Object.assign({
    loadAccount: () => null,
    saveAccount: () => ({}),
    defaultAccount: () => 'U1',
    pending: async (account, password) => {
      calls.pending += 1;
      return {
        totalPending: 5,
        courses: [
          { taskId: '3', courseCode: '06B102029', courseName: '大学英语Ⅲ', questionnaireId: 3, teacherNames: ['吴刚'], deadline: '2027-01-15 23:59:59' },
          { taskId: '3', courseCode: '46B105013', courseName: '物理实验A2', questionnaireId: 5, teacherNames: ['陆小翠', '杨广武', '马增红', '高宗慧'], deadline: '2027-01-15 23:59:59' }
        ]
      };
    },
    evaluate: async (payload) => {
      calls.evaluate.push(payload);
      return { submitted: ['吴刚'], skipped: [] };
    }
  }, overrides, { calls });
}

function makeWx() {
  const toasts = [];
  const navigations = [];
  const storage = { auth: { token: 't', userInfo: { user_code: 'U1' } } };
  return {
    toasts,
    navigations,
    getStorageSync: (key) => storage[key] || '',
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    showToast: (opts) => toasts.push(opts.title),
    navigateTo: (opts) => navigations.push(opts.url)
  };
}

test('教评页面：读取待评课程、一键评价全部、自动刷新并显示总结', async () => {
  const mycos = fakeMycos();
  const wx = makeWx();
  const page = makePage(mycos, wx);
  page.onLoad();
  assert.equal(page.data.account, 'U1');
  page.onPasswordInput({ detail: { value: 'p1' } });
  await page.onReadPending();
  assert.equal(page.data.loaded, true);
  assert.equal(page.data.courses.length, 2);
  assert.equal(page.data.courses[1].teacherText, '陆小翠、杨广武、马增红、高宗慧');
  assert.equal(page.data.courses[1].teacherCount, 4);
  assert.equal(page.data.courses[1].deadlineText, '2027-01-15');
  assert.equal(page.data.totalPending, 5);

  await page.onEvaluateAll();
  assert.deepEqual(mycos.calls.evaluate.map((x) => x.courseCode), ['06B102029', '46B105013']);
  assert.equal(mycos.calls.evaluate[1].questionnaireId, 5);
  assert.equal(mycos.calls.evaluate[1].taskId, '3');
  assert.equal(mycos.calls.pending, 2, '完成后重新读取待评列表');
  assert.equal(page.data.evaluating, false);
  assert.match(page.data.summary, /已完成 2 门课程共 2 位教师的评价/);
  assert.deepEqual(wx.toasts, ['教评完成']);
});

test('教评页面：中途失败保留已完成总结并指出失败课程', async () => {
  let failed = false;
  const mycos = fakeMycos({
    evaluate: async (payload) => {
      if (payload.courseCode === '46B105013') throw new Error('教评平台连接失败，请稍后重试');
      return { submitted: ['吴刚'] };
    }
  });
  const page = makePage(mycos, makeWx());
  page.onLoad();
  page.onPasswordInput({ detail: { value: 'p1' } });
  await page.onReadPending();
  await page.onEvaluateAll();
  failed = true;
  assert.equal(page.data.evaluating, false);
  assert.match(page.data.error, /已完成 1 门课程共 1 位教师的评价/);
  assert.match(page.data.error, /物理实验A2/);
  assert.equal(page.data.courses.length, 2, '失败后保留列表供重试');
  assert.ok(failed);
});

test('教评页面：缺少账号或密码时不请求云函数', async () => {
  const mycos = fakeMycos({ defaultAccount: () => '' });
  const page = makePage(mycos, makeWx());
  page.onLoad();
  await page.onReadPending();
  assert.equal(page.data.error, '请输入教评账号');
  assert.equal(mycos.calls.pending, 0);
  page.onAccountInput({ detail: { value: 'U2' } });
  await page.onReadPending();
  assert.equal(page.data.error, '请输入教评密码');
  assert.equal(mycos.calls.pending, 0);
});

test('考试安排与成绩查询页都有教评横幅入口', () => {
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  assert(app.subPackages.some((group) => group.root === 'subpackages/mycos'));
  const examWxml = fs.readFileSync(path.join(root, 'pages/exam/exam.wxml'), 'utf8');
  const gradesWxml = fs.readFileSync(path.join(root, 'pages/grades/grades.wxml'), 'utf8');
  for (const markup of [examWxml, gradesWxml]) {
    assert(markup.includes('wx:if="{{showEvalBanner}}"'));
    assert(markup.includes('bindtap="goEval"'));
    assert(markup.includes('期末教评进行中'));
  }
  const examJs = fs.readFileSync(path.join(root, 'pages/exam/exam.js'), 'utf8');
  const gradesJs = fs.readFileSync(path.join(root, 'pages/grades/grades.js'), 'utf8');
  for (const source of [examJs, gradesJs]) {
    assert(source.includes("url: '/subpackages/mycos/index/index'"));
    assert(source.includes('showEvalBanner'));
  }
});
