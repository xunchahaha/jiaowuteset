// 刷课分包四个页面的冒烟测试：在假 wx 环境里跑真实页面 JS，走通完整用户流程。
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../miniprogram');
const AUTH = { token: 't', secret: 's', userInfo: { user_code: 'u1' } };
// 下面的流程测试都按「下单开放」跑；关闭态单独测
const study = require(path.join(root, 'utils/study'));
study.isOrderOpen = () => true;

async function withOrderClosed(fn) {
  study.isOrderOpen = () => false;
  try { await fn(); } finally { study.isOrderOpen = () => true; }
}

const tick = () => new Promise(r => setTimeout(r, 0));
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await tick(); };

function makeWx(storage = {}, auth = AUTH) {
  const calls = { navigateTo: [], redirectTo: [], toast: [], modal: [], emitted: [] };
  const wx = {
    calls,
    getStorageSync: k => (k === 'auth' ? auth : storage[k]),
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: k => { delete storage[k]; },
    navigateTo: o => {
      calls.navigateTo.push(o.url);
      if (o.success) o.success({ eventChannel: { emit: (n, d) => calls.emitted.push([n, d]) } });
    },
    redirectTo: o => calls.redirectTo.push(o.url),
    navigateBack: () => {},
    reLaunch: o => calls.redirectTo.push(o.url),
    showToast: o => calls.toast.push(o.title),
    showModal: o => { calls.modal.push(o); if (o.success) o.success({ confirm: true }); },
    showLoading: () => {}, hideLoading: () => {},
    stopPullDownRefresh: () => {}, pageScrollTo: () => {}, setClipboardData: () => {},
    getSystemInfoSync: () => ({ platform: 'android' })
  };
  return wx;
}

function loadPage(rel, { wx, task, payment, channel }) {
  let def;
  const real = name => require(path.join(root, 'utils', path.basename(name)));
  const sandboxRequire = name => {
    const base = path.basename(name);
    if (base === 'share') return { withPageShare: d => d };
    if (base === 'task') return task;
    if (base === 'payment') return payment;
    return real(name);
  };
  global.wx = wx;   // utils（study / cache）里直接用全局 wx
  vm.runInNewContext(fs.readFileSync(path.join(root, rel), 'utf8'), {
    require: sandboxRequire, wx, console, setTimeout, clearTimeout, Promise, Date, Math, JSON,
    Page: d => { def = d; }
  });
  const page = Object.assign({}, def);
  page.data = JSON.parse(JSON.stringify(def.data));
  page.setData = patch => Object.assign(page.data, patch);
  page.getOpenerEventChannel = () => ({ on: (n, fn) => { if (channel) fn(channel); } });
  return page;
}

const PRODUCTS = [
  { key: 'course_1', price: 150, credits: 1, kind: 'course' },
  { key: 'course_10', price: 1390, credits: 10, kind: 'course' }
];

function baseTask(over) {
  return Object.assign({
    config: { maxCoursesPerTask: 20, pollIntervalMs: 999999, templates: { progress: 'p', credit: 'c' } },
    newRequestId: () => 'req_test_0000000001',
    wallet: async () => ({ balance: 5, debt: 0, reserved: 0, available: 5 }),
    listTasks: async () => ({ tasks: [] }),
    getAccount: async () => ({ username: '' }),
    grantSubscribe: async () => ({ accepted: ['p'] })
  }, over);
}
const basePayment = over => Object.assign({
  isIOS: () => false,
  balance: async () => ({ balance: 5, tikuBalance: 0, products: PRODUCTS, iosMinPrice: 100 }),
  listOrders: async () => ({ orders: [] })
}, over);

test('选课页：读取课程 → 勾选 → 下一步把密码走内存通道传给确认页', async () => {
  const wx = makeWx({ 'study:account:u1': { username: '13800000000', password: 'pw', remember: true } });
  const task = baseTask({
    scanCourses: async () => ({ courses: [
      { courseId: '1', clazzId: '9', title: '数据结构', teacher: '张', needUnlock: false, jobCount: 12 },
      { courseId: '2', clazzId: '9', title: '操作系统', needUnlock: true, jobCount: 8 }
    ] })
  });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  await flush();
  assert.equal(page.data.available, 5);

  page.onScan();
  await flush();
  page.stopScanTimer();
  assert.equal(page.data.scanned, true);
  assert.equal(page.data.scanning, false);
  assert.equal(page.data.maskedUser, '138****0000');
  assert.equal(page.data.courses.length, 2);

  page.onToggleAll();
  assert.equal(page.data.selectedCount, 2);
  assert.equal(page.data.allSelected, true);
  assert.equal(page.data.unlockSelected, 1);

  page.onNext();
  assert.equal(wx.calls.navigateTo[0], '/subpackages/study/confirm/confirm');
  const [name, payload] = wx.calls.emitted[0];
  assert.equal(name, 'studyDraft');
  assert.equal(payload.password, 'pw');
  // 草稿落盘但绝不含密码
  assert.equal(JSON.stringify(wx.getStorageSync('study:draft:u1')).includes('pw'), false);
  page.onUnload();
});

test('选课页：0 章节的空壳课、章节已全部完成的课不能选，放最后（全选也不带上）', async () => {
  const wx = makeWx({ 'study:account:u1': { username: '13800000000', password: 'pw', remember: true } });
  const task = baseTask({
    scanCourses: async () => ({ courses: [
      { courseId: '1', clazzId: '9', title: '26级高等数学I（A）', jobCount: 0, finishedCount: 0, scanState: 'ok' },
      { courseId: '2', clazzId: '9', title: '26级高等数学I', jobCount: 30, finishedCount: 3, scanState: 'ok' },
      { courseId: '3', clazzId: '9', title: '军事理论', jobCount: 45, finishedCount: 45, scanState: 'ok' },
      { courseId: '4', clazzId: '9', title: '读失败的课', jobCount: 0, scanState: 'error' },
      { courseId: '5', clazzId: '9', title: '老服务器', jobCount: 8 }
    ] })
  });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  await flush();
  page.onScan();
  await flush();
  page.stopScanTimer();

  assert.deepEqual(page.data.courses.map(c => c.title),
    ['26级高等数学I', '读失败的课', '老服务器', '26级高等数学I（A）', '军事理论']);
  const byTitle = Object.fromEntries(page.data.courses.map(c => [c.title, c]));
  assert.equal(byTitle['26级高等数学I（A）'].blockedTag, '没有章节');
  assert.equal(byTitle['军事理论'].blockedTag, '已全部完成');
  assert.equal(byTitle['读失败的课'].blockedTag, '', '没读成功的不能当成 0 章节');
  assert.equal(byTitle['老服务器'].blockedTag, '');

  page.onToggleCourse({ currentTarget: { dataset: { key: '1|9' } } });
  assert.equal(page.data.selectedCount, 0);
  assert.match(wx.calls.toast[wx.calls.toast.length - 1], /没有章节/);

  page.onToggleAll();
  assert.equal(page.data.selectedCount, 3);
  assert.equal(page.data.allSelected, true);
  page.onNext();
  const [, payload] = wx.calls.emitted[0];
  assert.deepEqual(payload.courses.map(c => c.courseId), ['2', '4', '5']);
  page.onUnload();
});

test('没登录教务也能刷课：不跳登录页，本机数据存游客作用域', async () => {
  const storage = {};
  const wx = makeWx(storage, null);
  const task = baseTask({ scanCourses: async () => ({ courses: [{ courseId: '1', clazzId: '9', title: 'A' }] }) });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  page.onUsername({ detail: { value: '13800000000' } });
  page.onPassword({ detail: { value: 'pw' } });
  page.onScan();
  await flush();
  page.stopScanTimer();
  assert.equal(wx.calls.redirectTo.length, 0, '不能被踢回登录页');
  assert.equal(page.data.courses.length, 1);
  assert.equal(storage['study:account:guest'].username, '13800000000');
  page.onToggleAll();
  page.onNext();
  assert.equal(wx.calls.navigateTo[0], '/subpackages/study/confirm/confirm');

  // 确认 / 进度 / 我的 三页同样不拦截
  for (const rel of ['confirm/confirm', 'progress/progress', 'orders/orders']) {
    const w = makeWx({}, null);
    const p = loadPage('subpackages/study/' + rel + '.js', {
      wx: w,
      task: baseTask({ getProgress: async () => ({ status: 'running', courses: [] }) }),
      payment: basePayment()
    });
    p.onLoad({ taskId: 't' });
    if (p.onShow) p.onShow();
    await flush();
    assert.equal(w.calls.redirectTo.length, 0, rel + ' 不能要求登录教务');
    if (p.onUnload) p.onUnload();
  }
  page.onUnload();
});

test('选课页：读取失败显示可读原因，按钮复位', async () => {
  const wx = makeWx({ 'study:account:u1': { username: '138', password: 'x' } });
  const task = baseTask({ scanCourses: async () => { throw new Error('超星登录失败: 密码错误'); } });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad();
  page.onScan();
  await flush();
  page.stopScanTimer();
  assert.equal(page.data.scanning, false);
  assert.equal(page.data.scanError, '学习通登录失败：密码错误');
  page.onUnload();
});

test('确认页：次数不够 → 支付 → 到账后自动以 v2 计费提交 → 跳进度页', async () => {
  const wx = makeWx({});
  let available = 2;                         // 够刷 2 门，但开了答题要预留 4 次
  const submitted = [];
  const task = baseTask({
    wallet: async () => ({ balance: available, debt: 0, reserved: 0, available }),
    submitTask: async p => { submitted.push(p); return { taskId: 't_new' }; }
  });
  const payment = basePayment({ buy: async key => { available += key === 'course_1' ? 1 : 10; return { delivered: true, outTradeNo: 'o1' }; } });
  const channel = { username: '13800000000', password: 'pw', courses: [
    { courseId: '1', clazzId: '9', title: '数据结构', needUnlock: false },
    { courseId: '2', clazzId: '9', title: '操作系统', needUnlock: true }
  ] };
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task, payment, channel });
  page.onLoad();
  await flush();

  assert.equal(page.data.forceAnswer, true);
  assert.equal(page.data.answering, true);
  assert.equal(page.data.step, 'buy');
  assert.equal(page.data.product.key, 'course_1');
  assert.equal(page.data.times, 2);
  assert.equal(page.data.ctaText, '支付 ¥1.5 ×2');

  await page.onPrimary();                    // 第一笔：到账 1 次，仍差 1 次
  assert.equal(submitted.length, 0);
  assert.equal(page.data.shortfall, 1);
  await page.onPrimary();                    // 第二笔：够了，自动提交
  await flush();
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].billing, 'v2');
  assert.equal(submitted[0].useTiku, true);
  assert.equal(submitted[0].password, 'pw');
  assert.deepEqual(submitted[0].courseIds, ['1', '2']);
  assert.equal(wx.calls.redirectTo[0], '/subpackages/study/progress/progress?taskId=t_new');
});

test('确认页：服务端拒绝时原因常驻页面、按钮复位、换新 requestId', async () => {
  const wx = makeWx({});
  let n = 0;
  const ids = [];
  const task = baseTask({
    newRequestId: () => 'req_test_' + String(++n).padStart(10, '0'),
    submitTask: async p => { ids.push(p.requestId); throw new Error('单次最多提交 20 门课'); }
  });
  const channel = { username: '138', password: 'pw', courses: [{ courseId: '1', clazzId: '9', title: 'A' }] };
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task, payment: basePayment(), channel });
  page.onLoad();
  await flush();
  assert.equal(page.data.step, 'submit');
  await page.onPrimary();
  assert.equal(page.data.busy, false);
  assert.match(page.data.error, /单次最多提交 20 门课/);
  await page.onPrimary();
  assert.notEqual(ids[0], ids[1]);
});

test('确认页：页面被回收没拿到密码 → 本页补填后提交', async () => {
  const wx = makeWx({ 'study:draft:u1': { username: '138', courses: [{ courseId: '1', clazzId: '9', title: 'A' }] } });
  const submitted = [];
  const task = baseTask({ submitTask: async p => { submitted.push(p); return { taskId: 't' }; } });
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task, payment: basePayment() });
  page.onLoad();
  await flush();
  assert.equal(page.data.needPassword, true);
  await page.onPrimary();
  assert.match(page.data.error, /密码/);
  page.onPasswordInput({ detail: { value: 'pw2' } });
  await page.onPrimary();
  assert.equal(submitted[0].password, 'pw2');
});

test('进度页：加载 → 取消 → 终态显示消耗', async () => {
  const wx = makeWx({});
  let status = 'running';
  const task = baseTask({
    getProgress: async () => ({ taskId: 't', status, totalCourses: 1, doneCourses: status === 'running' ? 0 : 0,
      overallPercent: 30, courses: [{ courseId: '1', clazzId: '9', title: 'A', status: status === 'running' ? 'running' : 'cancelled' }] }),
    cancelTask: async () => { status = 'cancelled'; return { status }; }
  });
  const page = loadPage('subpackages/study/progress/progress.js', { wx, task, payment: basePayment() });
  page.onLoad({ taskId: 't' });
  await flush();
  assert.equal(page.data.loading, false);
  assert.equal(page.data.t.canCancel, true);

  page.onCancel();                            // showModal 自动确认
  await flush(10);
  assert.equal(page.data.canceling, false);
  assert.equal(page.data.t.status, 'cancelled');
  assert.equal(page.data.t.costText, '本单未消耗次数');
  page.onUnload();
});

test('我的页：钱包、记录、订单都能渲染', async () => {
  const wx = makeWx({});
  const task = baseTask({
    wallet: async () => ({ balance: 3, debt: 1, reserved: 0, available: 3 }),
    listTasks: async () => ({ tasks: [{ taskId: 't1', status: 'done', totalCourses: 1, doneCourses: 1,
      titles: ['数据结构'], createdAt: Date.now() }] })
  });
  const payment = basePayment({ listOrders: async () => ({ orders: [
    { outTradeNo: 'o1', price: 1390, credits: 10, kind: 'course', status: 'paid', createdAt: Date.now() },
    { outTradeNo: 'o2', price: 150, credits: 1, kind: 'course', status: 'created', attempted: true, createdAt: Date.now() }
  ] }) });
  const page = loadPage('subpackages/study/orders/orders.js', { wx, task, payment });
  page.onLoad(); page.onShow();
  await flush();
  assert.equal(page.data.available, 3);
  assert.equal(page.data.debt, 1);
  assert.equal(page.data.products.length, 2);
  assert.equal(page.data.records[0].name, '数据结构');
  assert.equal(page.data.orders[0].name, '10 次');
  assert.equal(page.data.unpaidCount, 1);
});

test('确认页：打开自动答题前先弹效果说明，不同意就保持关闭；同意后本页不再反复弹', async () => {
  const wx = makeWx({});
  let agree = false;
  wx.showModal = o => { wx.calls.modal.push(o); o.success({ confirm: agree, cancel: !agree }); };
  const channel = { username: '138', password: 'pw', courses: [{ courseId: '1', clazzId: '9', title: 'A' }] };
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task: baseTask(), payment: basePayment(), channel });
  page.onLoad();
  await flush();
  assert.equal(page.data.answering, false);
  assert.match(page.data.answerNotice, /无法保证 100% 正确/);      // 开关下常驻的说明
  assert.match(page.data.answerNotice, /约 90%/);

  page.onToggleAnswer({ detail: { value: true } });               // 点「暂不开启」
  assert.equal(wx.calls.modal.length, 1);
  assert.match(wx.calls.modal[0].content, /无法保证 100% 正确/);
  assert.ok(wx.calls.modal[0].confirmText.length <= 4 && wx.calls.modal[0].cancelText.length <= 4, '按钮文案最多 4 个字');
  assert.equal(page.data.answering, false);

  agree = true;
  page.onToggleAnswer({ detail: { value: true } });               // 点「我已了解」
  assert.equal(wx.calls.modal.length, 2);
  assert.equal(page.data.answering, true);
  assert.equal(page.data.estMax, 2);                              // 费用预估跟着更新（答题最多 +1 次/门）

  page.onToggleAnswer({ detail: { value: false } });              // 关掉不需要确认
  assert.equal(page.data.answering, false);
  page.onToggleAnswer({ detail: { value: true } });               // 再打开：已经确认过，不再弹
  assert.equal(wx.calls.modal.length, 2);
  assert.equal(page.data.answering, true);
});

test('下单关闭：选课页不读课程、仍能看到进行中的任务', () => withOrderClosed(async () => {
  const wx = makeWx({ 'study:account:u1': { username: '13800000000', password: 'pw', remember: true } });
  let scanned = 0;
  const task = baseTask({
    scanCourses: async () => { scanned++; return { courses: [] }; },
    listTasks: async () => ({ tasks: [{ taskId: 't_run', status: 'running' }] })
  });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  await flush();
  assert.equal(page.data.orderOpen, false);
  assert.equal(page.data.runningTaskId, 't_run');
  page.onScan();
  await flush();
  assert.equal(scanned, 0);
  page.onGoRunning();
  assert.equal(wx.calls.navigateTo[0], '/subpackages/study/progress/progress?taskId=t_run');
  page.onUnload();
}));

test('下单关闭：确认页按钮显示暂不支持且不提交，套餐都标「暂不支持」', () => withOrderClosed(async () => {
  const wx = makeWx();
  const submitted = [];
  const task = baseTask({ submitTask: async p => { submitted.push(p); return { taskId: 't' }; } });
  const page = loadPage('subpackages/study/confirm/confirm.js', {
    wx, task, payment: basePayment(),
    channel: { username: '13800000000', password: 'pw', courses: [{ courseId: '1', clazzId: '9', title: 'A' }] }
  });
  page.onLoad();
  await flush();
  assert.equal(page.data.step, 'blocked');
  assert.equal(page.data.ctaText, '暂不支持下单');
  assert.ok(page.data.products.every(p => p.disabled && p.disabledText === '暂不支持'));
  await page.onPrimary();
  assert.equal(submitted.length, 0);
  page.onUnload();
}));

test('确认页：WXML 里展示了自动答题的效果说明', () => {
  const wxml = fs.readFileSync(path.join(root, 'subpackages/study/confirm/confirm.wxml'), 'utf8');
  assert.match(wxml, /class="opt-note">\{\{answerNotice\}\}/);
});

test('WXML 标签配对 + 模板引用存在', () => {
  const files = ['submit/submit', 'works/works', 'confirm/confirm', 'progress/progress', 'orders/orders', 'invite/invite']
    .map(p => 'subpackages/study/' + p + '.wxml').concat(['subpackages/study/common/ui.wxml']);
  const templates = fs.readFileSync(path.join(root, 'subpackages/study/common/ui.wxml'), 'utf8');
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\{\{[\s\S]*?\}\}/g, 'X');
    const stack = [];
    for (const m of src.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
      const [, close, tag, , self] = m;
      if (self || tag === 'import') continue;
      if (close) {
        const top = stack.pop();
        assert.equal(top, tag, rel + ': </' + tag + '> 与 <' + top + '> 不配对');
      } else stack.push(tag);
    }
    assert.deepEqual(stack, [], rel + ': 未闭合 ' + stack.join(','));
    for (const m of fs.readFileSync(path.join(root, rel), 'utf8').matchAll(/<template is="(\w+)"/g)) {
      assert.ok(templates.includes('<template name="' + m[1] + '"'), rel + ' 引用了不存在的模板 ' + m[1]);
    }
  }
});

// ---------- 邀请助力 ----------
const INVITE_CFG = {
  active: true, enabled: true, orderOpen: true, popup: true, version: '1', reward: 1, maxRewards: 2,
  title: '邀请好友助力，免费领刷课次数', desc: 'd', popupText: '每邀请 1 位好友送 1 次', shareTitle: '帮我点一下', rules: ['r1']
};
const inviteRes = over => Object.assign({
  config: INVITE_CFG,
  me: { code: '0123456789abcdef', rewarded: 0, left: 2, helped: 0, helpers: [] },
  invitedBy: null, visiting: null
}, over);

test('选课页：活动开着时进页弹一次活动弹窗，入口常驻；换一版配置再弹', async () => {
  const storage = {};
  const wx = makeWx(storage);
  const task = baseTask({ inviteStatus: async () => inviteRes() });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  await flush();
  assert.equal(page.data.invitePopup, true);
  assert.equal(page.data.invite.maxRewards, 2);
  assert.equal(page.data.invite.slots.length, 2);
  page.onCloseInvitePopup();
  page.onShow();
  await flush();
  assert.equal(page.data.invitePopup, false, '同一页再 onShow 不重复弹');
  page.onUnload();

  const again = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  again.onLoad(); again.onShow();
  await flush();
  assert.equal(again.data.invitePopup, false, '这一版看过了不再弹');
  again.onGoInvite();
  assert.equal(wx.calls.navigateTo.pop(), '/subpackages/study/invite/invite');
  again.onUnload();

  const v2 = baseTask({ inviteStatus: async () => inviteRes({ config: Object.assign({}, INVITE_CFG, { version: '2' }) }) });
  const third = loadPage('subpackages/study/submit/submit.js', { wx, task: v2, payment: basePayment() });
  third.onLoad(); third.onShow();
  await flush();
  assert.equal(third.data.invitePopup, true, '看板改了版本号重新弹');
  third.onUnload();
});

test('选课页：活动关着 / 已领满不弹窗也不显示入口；帮好友助力的新同学不弹窗', async () => {
  for (const [res, invite] of [
    [inviteRes({ config: Object.assign({}, INVITE_CFG, { active: false }) }), null],
    [inviteRes({ me: { code: 'x', rewarded: 2, helpers: [] } }), 'full'],
    [inviteRes({ invitedBy: { status: 'bound' } }), 'helping']
  ]) {
    const wx = makeWx({});
    const page = loadPage('subpackages/study/submit/submit.js', { wx, task: baseTask({ inviteStatus: async () => res }), payment: basePayment() });
    page.onLoad(); page.onShow();
    await flush();
    assert.equal(page.data.invitePopup, false);
    if (invite === null) assert.equal(page.data.invite, null);
    if (invite === 'full') assert.equal(page.data.invite.full, true);
    if (invite === 'helping') assert.equal(page.data.inviteHelping, true);
    page.onUnload();
  }
});

test('选课页：读课程带回助力成功 → 弹「助力成功」，可去领自己的', async () => {
  const wx = makeWx({ 'study:account:u1': { username: '138', password: 'pw' } });
  const task = baseTask({
    inviteStatus: async () => inviteRes({ invitedBy: { status: 'bound' } }),
    scanCourses: async () => ({ courses: [{ courseId: '1', clazzId: '9', title: 'A' }], invite: { status: 'done', reward: 1 } })
  });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad(); page.onShow();
  await flush();
  page.onScan();
  await flush();
  page.stopScanTimer();
  assert.equal(wx.calls.modal[0].title, '助力成功');
  assert.equal(wx.calls.navigateTo.pop(), '/subpackages/study/invite/invite');
  page.onUnload();

  const w2 = makeWx({ 'study:account:u1': { username: '138', password: 'pw' } });
  const p2 = loadPage('subpackages/study/submit/submit.js', { wx: w2, task: baseTask({
    scanCourses: async () => ({ courses: [], invite: { status: 'no_course', reward: 0 } })
  }), payment: basePayment() });
  p2.onLoad(); p2.onShow(); await flush();
  p2.onScan(); await flush(); p2.stopScanTimer();
  assert.equal(p2.data.inviteNotice.tone, 'warn');
  assert.equal(w2.calls.modal.length, 0);
  p2.onUnload();
});

test('活动页：我的助力位、分享路径带自己的邀请码', async () => {
  const wx = makeWx({});
  const task = baseTask({ inviteStatus: async () => inviteRes({
    me: { code: '0123456789abcdef', rewarded: 1, helped: 1, helpers: [{ status: 'done', reward: 1, at: 1 }, { status: 'bound', reward: 0, at: 2 }] }
  }) });
  const page = loadPage('subpackages/study/invite/invite.js', { wx, task, payment: basePayment() });
  page.onLoad({});
  await flush();
  assert.equal(page.data.mode, 'mine');
  assert.deepEqual(page.data.v.slots.map(s => s.filled), [true, false]);
  assert.equal(page.data.v.needMore, 1);
  assert.equal(page.data.v.helpers[0].text, '助力成功 +1 次');
  assert.equal(page.data.v.helpers[1].tone, 'warn');
  const share = page.getShareConfig();
  assert.equal(share.path, '/subpackages/study/invite/invite?code=0123456789abcdef');
  assert.equal(share.title, '帮我点一下');
  assert.equal(page.getShareCard().headline, '帮我助力一下');
});

test('活动页：好友点开卡片 → 帮 TA 助力 → 去刷课页登录学习通；不能助力时说明原因', async () => {
  const wx = makeWx({});
  const accepted = [];
  const task = baseTask({
    inviteStatus: async code => inviteRes({ visiting: code ? { valid: true, self: false } : null }),
    inviteAccept: async code => { accepted.push(code); return { status: 'bound' }; }
  });
  const page = loadPage('subpackages/study/invite/invite.js', { wx, task, payment: basePayment() });
  page.onLoad({ code: 'fedcba9876543210' });
  await flush();
  assert.equal(page.data.mode, 'visit');
  await page.onAccept();
  assert.deepEqual(accepted, ['fedcba9876543210']);
  assert.equal(wx.calls.navigateTo.pop(), '/subpackages/study/submit/submit?from=invite');
  assert.equal(page.data.visitBound, true);
  page.onSwitchMine();
  assert.equal(page.data.mode, 'mine');

  const w2 = makeWx({});
  const p2 = loadPage('subpackages/study/invite/invite.js', { wx: w2, task: baseTask({
    inviteStatus: async () => inviteRes({ visiting: { valid: true, self: false } }),
    inviteAccept: async () => ({ status: 'old_user' })
  }), payment: basePayment() });
  p2.onLoad({ code: 'fedcba9876543210' });
  await flush();
  await p2.onAccept();
  assert.match(p2.data.visitText, /用过学习助手/);
  assert.equal(w2.calls.navigateTo.length, 0);

  // 已经帮别人助力过：直接说明，不给按钮
  const p3 = loadPage('subpackages/study/invite/invite.js', { wx: makeWx({}), task: baseTask({
    inviteStatus: async () => inviteRes({ visiting: { valid: true, self: false }, invitedBy: { status: 'done' } })
  }), payment: basePayment() });
  p3.onLoad({ code: 'fedcba9876543210' });
  await flush();
  assert.match(p3.data.visitText, /只能助力一次/);

  // 无效码：显示自己的活动并提示
  const p4 = loadPage('subpackages/study/invite/invite.js', { wx: makeWx({}), task: baseTask({
    inviteStatus: async () => inviteRes({ visiting: { valid: false, self: false } })
  }), payment: basePayment() });
  p4.onLoad({ code: 'fedcba9876543210' });
  await flush();
  assert.equal(p4.data.mode, 'mine');
  assert.match(p4.data.notice, /无效/);
});

// ---------- 做课程作业 ----------
const HW_WORKS = [
  { workId: '7', answerId: '8', enc: 'e7', title: '第一章作业', status: '待批阅', state: 'done' },
  { workId: '1', answerId: '2', enc: 'e1', title: '作业20261129', status: '未交', state: 'todo', remainMinutes: 500000 },
  { workId: '3', answerId: '4', enc: 'e3', title: '快到期', status: '待重做', state: 'todo', remainMinutes: 185 },
  { workId: '5', answerId: '6', enc: 'e5', title: '过期了', status: '已截止', state: 'closed' }
];

test('选课页：切到「作业」→ 点课程进作业列表，密码走内存通道', async () => {
  const wx = makeWx({ 'study:account:u1': { username: '13800000000', password: 'pw', remember: true } });
  const task = baseTask({ scanCourses: async () => ({ courses: [
    { courseId: '1', clazzId: '9', title: '数据结构', teacher: '张', jobCount: 0, scanState: 'ok' }
  ] }) });
  const page = loadPage('subpackages/study/submit/submit.js', { wx, task, payment: basePayment() });
  page.onLoad({ mode: 'homework' });
  assert.equal(page.data.mode, 'homework');
  page.onMode({ currentTarget: { dataset: { mode: 'course' } } });
  assert.equal(page.data.mode, 'course');
  page.onMode({ currentTarget: { dataset: { mode: 'homework' } } });
  page.onScan();
  await flush();
  page.stopScanTimer();
  // 0 章节的课刷课不能选，但可能有作业：作业模式照样能点进去
  page.onOpenWorks({ currentTarget: { dataset: { key: '1|9' } } });
  assert.equal(wx.calls.navigateTo[0], '/subpackages/study/works/works?courseId=1&clazzId=9&title=%E6%95%B0%E6%8D%AE%E7%BB%93%E6%9E%84');
  assert.equal(JSON.stringify(wx.calls.emitted[0]), JSON.stringify(['studyAccount', { username: '13800000000', password: 'pw' }]));
  page.onUnload();
});

test('作业列表页：能做的在前（快截止的更前）、交过 / 截止的不能选；下一步带上作业去确认页', async () => {
  const wx = makeWx({});
  const asked = [];
  const task = baseTask({ listWorks: async (c, z, force) => { asked.push([c, z, force]); return { works: HW_WORKS }; } });
  const page = loadPage('subpackages/study/works/works.js', { wx, task, payment: basePayment(),
    channel: { username: '13800000000', password: 'pw' } });
  page.onLoad({ courseId: '1', clazzId: '9', title: encodeURIComponent('数据结构') });
  await flush();
  assert.deepEqual(asked[0], ['1', '9', false]);
  assert.equal(page.data.courseTitle, '数据结构');
  assert.deepEqual(page.data.works.map(w => w.title), ['快到期', '作业20261129', '第一章作业', '过期了']);
  assert.equal(page.data.works[0].urgent, true);
  assert.equal(page.data.works[0].remainText, '剩 3 小时');

  page.onToggle({ currentTarget: { dataset: { key: '7' } } });      // 待批阅：不能选
  assert.equal(page.data.selectedCount, 0);
  assert.match(wx.calls.toast[0], /待批阅/);
  page.onToggle({ currentTarget: { dataset: { key: '3' } } });
  page.onToggle({ currentTarget: { dataset: { key: '1' } } });
  assert.equal(page.data.selectedCount, 2);

  page.onNext();
  assert.equal(wx.calls.navigateTo[0], '/subpackages/study/confirm/confirm?kind=homework');
  const [name, draft] = wx.calls.emitted[0];
  assert.equal(name, 'studyDraft');
  assert.equal(draft.kind, 'homework');
  assert.equal(draft.password, 'pw');
  assert.deepEqual(draft.works.map(w => [w.workId, w.answerId, w.enc, w.courseId, w.clazzId]),
    [['3', '4', 'e3', '1', '9'], ['1', '2', 'e1', '1', '9']]);
  assert.equal(JSON.stringify(wx.getStorageSync('study:workDraft:u1')).includes('pw'), false);
});

test('作业列表页：读取失败显示原因，可以重试', async () => {
  const wx = makeWx({});
  let fail = true;
  const task = baseTask({ listWorks: async () => { if (fail) throw new Error('学习通提示操作太频繁，请过 5 分钟再试'); return { works: [] }; } });
  const page = loadPage('subpackages/study/works/works.js', { wx, task, payment: basePayment() });
  page.onLoad({ courseId: '1', clazzId: '9', title: 'x' });
  await flush();
  assert.match(page.data.error, /操作太频繁/);
  fail = false;
  page.onRefresh();
  await flush();
  assert.equal(page.data.error, '');
  assert.equal(page.data.works.length, 0);
});

test('确认页（作业）：每份 2 次，够了直接提交，关掉「直接提交」就只保存', async () => {
  const wx = makeWx({});
  const submitted = [];
  const task = baseTask({
    wallet: async () => ({ balance: 10, debt: 0, reserved: 0, available: 10 }),
    submitTask: async p => { submitted.push(p); return { taskId: 't_hw' }; }
  });
  const channel = { kind: 'homework', username: '13800000000', password: 'pw', works: [
    { courseId: '1', clazzId: '9', courseTitle: '数据结构', workId: '3', answerId: '4', enc: 'e3', title: '快到期' },
    { courseId: '1', clazzId: '9', courseTitle: '数据结构', workId: '1', answerId: '2', enc: 'e1', title: '作业20261129' }
  ] };
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task, payment: basePayment(), channel });
  page.onLoad({ kind: 'homework' });
  await flush();
  assert.equal(page.data.kind, 'homework');
  assert.equal(page.data.courseCount, 2);
  assert.equal(page.data.step, 'submit');
  assert.equal(page.data.estMax, 4);
  assert.equal(page.data.ctaText, '开始作业辅导');
  assert.match(page.data.ctaSub, /预留 4 次/);

  page.onToggleSubmitNow({ detail: { value: false } });
  await page.onPrimary();
  await flush();
  assert.equal(submitted.length, 1);
  const p = submitted[0];
  assert.equal(p.kind, 'homework');
  assert.equal(p.submitMode, 'save');
  assert.equal(p.password, 'pw');
  assert.deepEqual(p.works.map(w => w.workId), ['3', '1']);
  assert.equal(p.courseIds, undefined);
  assert.equal(wx.calls.redirectTo[0], '/subpackages/study/progress/progress?taskId=t_hw');
});

test('确认页（作业）：次数不够每份 2 次时先买', async () => {
  const wx = makeWx({});
  const task = baseTask({ wallet: async () => ({ balance: 3, debt: 0, reserved: 0, available: 3 }) });
  const channel = { kind: 'homework', username: 'u', password: 'pw', works: [
    { courseId: '1', clazzId: '9', workId: '3', answerId: '4', enc: 'e3', title: 'A' },
    { courseId: '1', clazzId: '9', workId: '1', answerId: '2', enc: 'e1', title: 'B' }
  ] };
  const page = loadPage('subpackages/study/confirm/confirm.js', { wx, task, payment: basePayment(), channel });
  page.onLoad({ kind: 'homework' });
  await flush();
  assert.equal(page.data.step, 'buy');
  assert.equal(page.data.shortfall, 1);
});

test('进度页（作业）：每份作业的状态、题号方块，点开看详情', async () => {
  const wx = makeWx({});
  wx.setNavigationBarTitle = () => {};
  const task = baseTask({ getProgress: async () => ({
    taskId: 't_hw', kind: 'homework', status: 'done', totalWorks: 2, chargedWorks: 2, overallPercent: 100,
    works: [
      { workId: '1', title: '作业20261129', courseTitle: '数据结构', status: 'submitted', score: 83.4, total: 2, answered: 2,
        counts: { bank: 1, ai: 1 }, charged: true, questions: [
          { id: 'a', typeName: '单选题', title: '这题选a', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }], picked: 'A', answer: 'A. 1', source: 'bank', mark: 'right' },
          { id: 'b', typeName: '简答题', title: '随便写写', options: [], answer: '一段话', source: 'ai', mark: '' }
        ] },
      { workId: '3', title: '快到期', status: 'saved', total: 2, answered: 1, counts: { bank: 1, none: 1 }, charged: true,
        note: '有 1 道题没答上，已保存未提交', questions: [] }
    ] }) });
  const page = loadPage('subpackages/study/progress/progress.js', { wx, task, payment: basePayment() });
  page.onLoad({ taskId: 't_hw' });
  await flush();
  const t = page.data.t;
  assert.equal(t.kind, 'homework');
  assert.equal(t.costText, '本单消耗 4 次');
  assert.equal(t.headline, '已处理完');
  assert.equal(t.subline, '提交 1 份 · 保存未提交 1 份');
  assert.equal(t.works[0].scoreText, '83.4 分');
  assert.equal(t.works[0].countText, '题库 1 · AI 1');
  assert.deepEqual(t.works[0].questions.map(q => q.tone), ['bank', 'ai']);
  assert.equal(t.works[1].statusText, '已保存');
  page.onOpenQuestion({ currentTarget: { dataset: { w: 0, q: 0 } } });
  assert.equal(page.data.detail.title, '这题选a');
  assert.deepEqual(page.data.detail.options.map(o => o.on), [true, false]);
  page.onCloseQuestion();
  assert.equal(page.data.detail, null);
  page.onGoSubmit();
  assert.equal(wx.calls.redirectTo[0], '/subpackages/study/submit/submit?mode=homework');
  page.onUnload();
});

test('记录列表：作业任务按份数显示、按每份 2 次算消耗', () => {
  const view = require(path.join(root, 'utils/study-view'));
  const r = view.decorateRecord({ taskId: 't', kind: 'homework', status: 'done', totalCourses: 3, doneCourses: 2,
    titles: ['作业一', '作业二', '作业三'], createdAt: Date.now() });
  assert.equal(r.name, '作业一、作业二 等 3 份');
  assert.equal(r.progressText, '3 份作业');
  assert.equal(r.costText, '消耗 4 次');
});
