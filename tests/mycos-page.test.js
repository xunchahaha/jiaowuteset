// 期末教评：云函数调用封装、计费（每 10 位教师 1 次）、账号记忆、页面选课/充值/提交流程与横幅入口。
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../miniprogram');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const flush = async (n = 10) => { for (let i = 0; i < n; i++) await tick(); };

function freshMycos() {
  const storage = {};
  global.wx = {
    getStorageSync: (key) => (key in storage ? storage[key] : ''),
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    cloud: { init() {}, callFunction() {} }
  };
  const modulePath = require.resolve('../miniprogram/utils/mycos');
  delete require.cache[modulePath];
  return { mycos: require(modulePath), storage };
}

const PRODUCTS = [
  { key: 'course_1', credits: 1, price: 150, priceText: '1.50', unitText: '¥1.50/次', disabled: false },
  { key: 'course_2', credits: 2, price: 290, priceText: '2.90', unitText: '¥1.45/次', disabled: false }
];

test('mycos util calls the cloud function and splits account storage per 教务账号', async () => {
  const { mycos } = freshMycos();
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
    options.success({ result: { success: false, errMsg: '次数不足：本次需要 1 次，可用 0 次' } });
  };
  await assert.rejects(() => mycos.evaluate({ courseCodes: ['x'] }), /次数不足/);
  global.wx.cloud.callFunction = (options) => options.fail(new Error('net'));
  await assert.rejects(() => mycos.evaluate({ courseCodes: ['x'] }), /连接失败/);
});

test('evaluateCost: 每 10 位教师 1 次，不足 10 位按 10 位算', () => {
  const { mycos } = freshMycos();
  assert.equal(mycos.TARGETS_PER_CREDIT, 10);
  assert.equal(mycos.evaluateCost(0), 0);
  assert.equal(mycos.evaluateCost(1), 1);
  assert.equal(mycos.evaluateCost(10), 1);
  assert.equal(mycos.evaluateCost(11), 2);
  assert.equal(mycos.evaluateCost(16), 2);
  assert.equal(mycos.evaluateCost(20), 2);
  assert.equal(mycos.evaluateCost(21), 3);
});

test('rechargePlan picks the same packages as 刷课 and respects pickedKey', () => {
  const { mycos } = freshMycos();
  const enough = mycos.rechargePlan({ cost: 2, available: 5, products: PRODUCTS });
  assert.equal(enough.step, 'submit');
  assert.equal(enough.shortfall, 0);
  const buy = mycos.rechargePlan({ cost: 2, available: 0, products: PRODUCTS });
  assert.equal(buy.step, 'buy');
  assert.equal(buy.shortfall, 2);
  assert.equal(buy.product.key, 'course_2');
  assert.equal(buy.times, 1);
  const picked = mycos.rechargePlan({ cost: 2, available: 0, products: PRODUCTS, pickedKey: 'course_1' });
  assert.equal(picked.product.key, 'course_1');
  assert.equal(picked.times, 2);
  const empty = mycos.rechargePlan({ cost: 0, available: 0, products: PRODUCTS });
  assert.equal(empty.step, 'empty');
  const blocked = mycos.rechargePlan({ cost: 1, available: 0, products: [] });
  assert.equal(blocked.step, 'blocked');
  const ids = mycos.newRequestId();
  assert(/^[a-zA-Z0-9_-]{16,80}$/.test(ids));
});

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

function makePage(mycos, wx, { payment, study, task }, file = 'subpackages/mycos/index/index.js') {
  let definition;
  const sandboxRequire = (name) => {
    if (name.endsWith('/mycos')) return mycos;
    if (name.endsWith('/payment')) return payment;
    if (name.endsWith('/study')) return study;
    if (name.endsWith('/task')) return task;
    if (name.endsWith('/demo')) return { isDemoSession: () => false };
    if (name.endsWith('/share')) return { withPageShare: (d) => d };
    throw new Error('Unexpected module: ' + name);
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), {
    require: sandboxRequire, wx, console, setTimeout, clearTimeout, Promise, Date, Math, JSON, String, Number, Array, Object,
    Page: (d) => { definition = d; }
  });
  const page = Object.assign({}, definition);
  page.data = JSON.parse(JSON.stringify(definition.data));
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function fakeWallet(state) {
  const payment = {
    balance: async () => ({
      balance: state.balance,
      products: PRODUCTS.map(p => Object.assign({}, p)),
      iosMinPrice: 100
    }),
    isIOS: () => false,
    buy: async (key) => {
      state.buys.push(key);
      const product = PRODUCTS.find(p => p.key === key);
      state.balance += product.credits;
      state.available += product.credits;
      return { delivered: true, outTradeNo: 'CX1' };
    },
    confirmDelivery: async () => ({ delivered: true }),
    listOrders: async () => ({ orders: [] })
  };
  const study = {
    decorateProducts: (list) => list.filter(p => p && p.kind !== 'tiku'),
    isOrderOpen: () => true,
    formatTime: (ms) => '2026-12-23 13:00',
    yuan: (fen) => (Number(fen || 0) / 100).toFixed(2)
  };
  const task = {
    wallet: async () => ({ available: state.available, debt: 0, reserved: 0 })
  };
  return { payment, study, task };
}

function fakeMycos(overrides = {}) {
  const real = freshMycos().mycos;
  const calls = { pending: [], evaluate: [] };
  const base = Object.assign({}, real, {
    loadAccount: () => null,
    saveAccount: () => ({}),
    defaultAccount: () => 'U1',
    pending: async (account, password) => {
      calls.pending.push({ account, password });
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
      return {
        alreadyDone: false, targets: 5, cost: 1, charged: true, balance: 2, submittedCount: 5,
        courses: [{ courseCode: '06B102029', submitted: ['吴刚'], skipped: [] }, { courseCode: '46B105013', submitted: ['陆小翠', '杨广武', '马增红', '高宗慧'], skipped: [] }]
      };
    }
  });
  return { mycos: Object.assign(base, overrides), calls };
}

test('教评页面：勾选课程按教师数算次数，次数够直接提交并刷新', async () => {
  const state = { balance: 3, available: 3, buys: [] };
  const { payment, study, task } = fakeWallet(state);
  const { mycos, calls } = fakeMycos();
  const wx = makeWx();
  const page = makePage(mycos, wx, { payment, study, task });
  page.onLoad();
  await flush();
  assert.equal(page.data.walletLoaded, true);
  assert.equal(page.data.available, 3);

  page.onPasswordInput({ detail: { value: 'p1' } });
  await page.onReadPending();
  assert.equal(page.data.loaded, true);
  assert.equal(page.data.courses.length, 2);
  assert.equal(page.data.courses[1].teacherText, '陆小翠、杨广武、马增红、高宗慧');
  assert.equal(page.data.selectedCount, 2);
  assert.equal(page.data.selectedTeachers, 5);
  assert.equal(page.data.cost, 1, '5 位教师按 10 位算 1 次');
  assert.equal(page.data.step, 'submit');
  assert.match(page.data.buttonText, /1 次/);

  // 取消选择 4 位教师的课 → 只剩 1 位教师仍算 1 次
  page.onToggleCourse({ currentTarget: { dataset: { index: 1 } } });
  assert.equal(page.data.selectedCount, 1);
  assert.equal(page.data.selectedTeachers, 1);
  assert.equal(page.data.cost, 1);
  // 清空后为 0 次
  page.onClearAll();
  assert.equal(page.data.step, 'empty');
  assert.equal(page.data.cost, 0);
  // 全选恢复
  page.onSelectAll();
  assert.equal(page.data.selectedCount, 2);

  await page.onPrimary();
  assert.equal(calls.evaluate.length, 1);
  assert.deepEqual(calls.evaluate[0].courseCodes, ['06B102029', '46B105013']);
  assert.equal(calls.evaluate[0].account, 'U1');
  assert.equal(typeof calls.evaluate[0].requestId, 'string');
  assert.match(page.data.summary, /已完成 2 门课程共 5 位教师的评价/);
  assert.match(page.data.summary, /消耗 1 次/);
  assert.deepEqual(wx.toasts, ['教评完成']);
  assert.equal(calls.pending.length, 2, '完成后重新读取待评列表');
});

test('教评页面：次数不足时先用同一套套餐充值，到账后自动提交', async () => {
  const state = { balance: 0, available: 0, buys: [] };
  const { payment, study, task } = fakeWallet(state);
  const { mycos, calls } = fakeMycos();
  const wx = makeWx();
  const page = makePage(mycos, wx, { payment, study, task });
  page.onLoad();
  await flush();
  page.onPasswordInput({ detail: { value: 'p1' } });
  await page.onReadPending();
  assert.equal(page.data.cost, 1);
  assert.equal(page.data.step, 'buy');
  assert.equal(page.data.shortfall, 1);
  assert.equal(page.data.product.key, 'course_1');
  assert.equal(page.data.buttonText, '支付 ¥1.50');

  await page.onPrimary();
  assert.deepEqual(state.buys, ['course_1'], '用刷课同一套套餐充值');
  assert.equal(state.balance, 1);
  assert.equal(state.available, 1);
  assert.equal(calls.evaluate.length, 1, '到账后自动提交');
  assert.equal(page.data.evaluating, false);
});

test('教评页面：失败保留 requestId 供重试；缺账号密码不发请求', async () => {
  const state = { balance: 5, available: 5, buys: [] };
  const { payment, study, task } = fakeWallet(state);
  const tries = [];
  const { mycos } = fakeMycos({
    evaluate: async (payload) => {
      tries.push(payload.requestId);
      if (tries.length === 1) throw new Error('教评平台连接失败，请稍后重试');
      return { alreadyDone: false, targets: 1, cost: 1, charged: false, balance: 4, submittedCount: 1, courses: [{ submitted: ['吴刚'] }] };
    }
  });
  const wx = makeWx();
  const page = makePage(mycos, wx, { payment, study, task });
  page.onLoad();
  await flush();
  page.onPasswordInput({ detail: { value: 'p1' } });
  await page.onReadPending();
  await page.onPrimary();
  assert.equal(page.data.evaluating, false);
  assert.match(page.data.error, /连接失败/);
  await page.onPrimary();
  assert.equal(tries.length, 2);
  assert.equal(tries[0], tries[1], '重试复用同一个操作标识，不重复扣次数');
  assert.match(page.data.summary, /重试未重复扣/);

  const { mycos: noAccount } = fakeMycos({ defaultAccount: () => '' });
  const page2 = makePage(noAccount, makeWx(), { payment, study, task });
  page2.onLoad();
  await flush();
  await page2.onReadPending();
  assert.equal(page2.data.error, '请输入教评账号');
});

test('教评个人中心：共用钱包、教评记录、充值订单与套餐购买', async () => {
  const state = { balance: 2, available: 2, buys: [] };
  const { payment, study, task } = fakeWallet(state);
  payment.listOrders = async () => ({ orders: [
    { outTradeNo: 'CX123', kind: 'course', credits: 2, price: 290, status: 'paid', createdAt: 1000, paidAt: 1000 },
    { outTradeNo: 'CX456', kind: 'course', credits: 1, price: 150, status: 'created', attempted: true, createdAt: 2000 }
  ] });
  const { mycos } = fakeMycos({
    history: async () => ({ records: [{
      createdAt: 1000, cost: 1, targets: 5,
      courseCodes: ['46B105013', '43B103082'], courseNames: ['物理实验A2', 'Java程序设计']
    }] })
  });
  const wx = makeWx();
  const page = makePage(mycos, wx, { payment, study, task }, 'subpackages/mycos/orders/orders.js');
  page.onLoad();
  page.onShow();
  await flush();
  assert.equal(page.data.walletLoaded, true);
  assert.equal(page.data.available, 2);
  assert.equal(page.data.records.length, 1);
  assert.match(page.data.records[0].title, /物理实验A2、Java程序设计/);
  assert.match(page.data.records[0].meta, /5 位教师 · 消耗 1 次/);
  assert.equal(page.data.orders.length, 2);
  assert.equal(page.data.orders[1].canRefresh, true);
  assert.equal(page.data.unpaidCount, 1);

  await page.onBuy({ currentTarget: { dataset: { key: 'course_1' } } });
  assert.deepEqual(state.buys, ['course_1']);
  assert.equal(page.data.available, 3);

  const evalPage = makePage(mycos, wx, { payment, study, task });
  evalPage.onGoWallet();
  assert(wx.navigations.includes('/subpackages/mycos/orders/orders'));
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
