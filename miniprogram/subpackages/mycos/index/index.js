const mycos = require('../../../utils/mycos');
const payment = require('../../../utils/payment');
const task = require('../../../utils/task');
const study = require('../../../utils/study');

function formatDeadline(value) {
  const text = String(value || '').trim();
  return text ? text.slice(0, 10) : '';
}

function mapCourse(raw) {
  const names = Array.isArray(raw.teacherNames) ? raw.teacherNames.filter(Boolean) : [];
  return {
    taskId: raw.taskId,
    courseCode: raw.courseCode,
    courseName: raw.courseName,
    questionnaireId: raw.questionnaireId,
    teacherNames: names,
    teacherText: names.join('、'),
    teacherCount: names.length,
    deadlineText: formatDeadline(raw.deadline),
    selected: true
  };
}

Page({
  data: {
    account: '',
    password: '',
    showPassword: false,
    remember: true,
    loading: false,
    loadingText: '',
    error: '',
    loaded: false,
    editing: true,

    courses: [],
    selectedCount: 0,
    selectedTeachers: 0,
    cost: 0,

    walletLoaded: false,
    walletError: '',
    available: 0,
    debt: 0,
    reserved: 0,
    products: [],
    pickedKey: '',
    step: 'empty',
    shortfall: 0,
    product: null,
    times: 0,

    evaluating: false,
    progressText: '',
    summary: '',
    pending: null,

    buttonText: '请选择课程',
    footerMain: '',
    footerSub: ''
  },

  onLoad() {
    const auth = wx.getStorageSync('auth') || {};
    this._auth = auth;
    const saved = mycos.loadAccount(auth) || {};
    this.setData({
      account: saved.account || mycos.defaultAccount(auth),
      password: saved.password || '',
      remember: saved.remember !== false,
      editing: true
    });
    this.loadWallet();
  },

  onAccountInput(e) {
    this.setData({ account: String((e.detail && e.detail.value) || '').trim() });
  },

  onPasswordInput(e) {
    this.setData({ password: (e.detail && e.detail.value) || '' });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  onToggleRemember(e) {
    const remember = !!(e.detail && e.detail.value);
    this.setData({ remember });
    mycos.saveAccount(this._auth, {
      account: this.data.account,
      password: remember ? this.data.password : '',
      remember
    });
  },

  onEditAccount() {
    this.setData({ editing: true, error: '' });
  },

  onGoWallet() {
    wx.navigateTo({ url: '/subpackages/mycos/orders/orders' });
  },

  saveLocal() {
    mycos.saveAccount(this._auth, {
      account: this.data.account,
      password: this.data.remember ? this.data.password : '',
      remember: this.data.remember
    });
  },

  // ---------- 待评课程 ----------
  onReadPending() {
    return this.readPending(false);
  },

  readPending(preserveSummary) {
    const account = String(this.data.account || '').trim();
    const password = this.data.password || '';
    if (this.data.loading) return Promise.resolve();
    if (!account) {
      this.setData({ error: '请输入教评账号' });
      return Promise.resolve();
    }
    if (!password) {
      this.setData({ error: '请输入教评密码' });
      return Promise.resolve();
    }
    this.saveLocal();
    this._requestId = null;
    this.setData({
      loading: true,
      loadingText: '正在登录并读取待评课程',
      error: '',
      summary: preserveSummary ? this.data.summary : ''
    });
    return mycos.pending(account, password).then(result => {
      this.setData({
        courses: (result.courses || []).map(mapCourse),
        loading: false,
        loadingText: '',
        loaded: true,
        editing: false
      });
      this.recompute();
    }).catch(err => {
      this.setData({
        loading: false,
        loadingText: '',
        error: (err && err.message) || '读取待评课程失败'
      });
    });
  },

  onRefreshAll() {
    this.loadWallet();
    return this.readPending(true);
  },

  onToggleCourse(e) {
    const index = Number(e.currentTarget.dataset.index);
    const courses = this.data.courses.slice();
    if (!(index >= 0 && index < courses.length) || this.data.evaluating) return;
    courses[index] = Object.assign({}, courses[index], { selected: !courses[index].selected });
    this._requestId = null;
    this.setData({ courses });
    this.recompute();
  },

  onSelectAll() {
    if (this.data.evaluating) return;
    const courses = this.data.courses.map(c => Object.assign({}, c, { selected: true }));
    this._requestId = null;
    this.setData({ courses });
    this.recompute();
  },

  onClearAll() {
    if (this.data.evaluating) return;
    const courses = this.data.courses.map(c => Object.assign({}, c, { selected: false }));
    this._requestId = null;
    this.setData({ courses });
    this.recompute();
  },

  // ---------- 钱包 / 充值（与刷课同一份次数与套餐） ----------
  loadWallet() {
    if (this._walletPromise) return this._walletPromise;
    this._walletPromise = Promise.all([task.wallet(), payment.balance()]).then(([w, b]) => {
      const products = study.decorateProducts((b && b.products) || [], {
        ios: payment.isIOS(),
        iosMinPrice: b && b.iosMinPrice,
        closed: !study.isOrderOpen()
      });
      const pickedKey = products.some(p => p.key === this.data.pickedKey && !p.disabled) ? this.data.pickedKey : '';
      this.setData({
        walletLoaded: true,
        walletError: '',
        available: Math.max(0, Number((w && w.available) || 0)),
        debt: Number((w && w.debt) || 0),
        reserved: Number((w && w.reserved) || 0),
        products,
        pickedKey
      });
      this.recompute();
      return true;
    }).catch(err => {
      this.setData({
        walletLoaded: true,
        walletError: '余额读取失败：' + ((err && err.message) || '请稍后重试')
      });
      this.recompute();
      return false;
    }).then(ok => {
      this._walletPromise = null;
      return ok;
    });
    return this._walletPromise;
  },

  onRetryWallet() {
    return this.loadWallet();
  },

  recompute() {
    const courses = this.data.courses || [];
    const selected = courses.filter(c => c.selected);
    const selectedCount = selected.length;
    const selectedTeachers = selected.reduce((n, c) => n + (Number(c.teacherCount) || 0), 0);
    const cost = mycos.evaluateCost(selectedTeachers);
    const available = Number(this.data.available) || 0;
    const plan = mycos.rechargePlan({
      cost,
      available,
      products: this.data.products || [],
      pickedKey: this.data.pickedKey
    });
    const step = this.data.walletLoaded ? plan.step : (cost ? 'loading' : 'empty');

    let buttonText = '请选择课程';
    let footerMain = '';
    let footerSub = '';
    if (this.data.evaluating) {
      buttonText = '正在评价';
      footerMain = this.data.progressText || '正在提交教评';
    } else if (!selectedCount) {
      buttonText = '请选择课程';
      footerSub = '至少选择一门课程';
    } else if (step === 'loading') {
      buttonText = '正在读取余额';
      footerMain = '消耗 ' + cost + ' 次';
    } else if (step === 'blocked') {
      buttonText = '暂时无法下单';
      footerMain = '消耗 ' + cost + ' 次';
      footerSub = '套餐暂不可购买，请联系开发者';
    } else if (step === 'buy') {
      buttonText = '支付 ¥' + plan.product.priceText + (plan.times > 1 ? ' ×' + plan.times : '');
      footerMain = '合计 ¥' + plan.product.priceText;
      footerSub = '还差 ' + plan.shortfall + ' 次 · 到账后自动开始';
    } else {
      buttonText = '一键完成教评（' + cost + ' 次）';
      footerMain = '消耗 ' + cost + ' 次';
      footerSub = '当前可用 ' + available + ' 次' + (this.data.reserved ? '（任务占用 ' + this.data.reserved + ' 次）' : '');
    }

    this.setData({
      selectedCount,
      selectedTeachers,
      cost,
      step,
      shortfall: plan.shortfall,
      product: plan.product,
      times: plan.times,
      buttonText,
      footerMain,
      footerSub
    });
  },

  onPickProduct(e) {
    const p = (this.data.products || []).find(x => x.key === e.currentTarget.dataset.key);
    if (!p) return;
    if (p.disabled) {
      wx.showToast({ title: '该套餐暂不可购买', icon: 'none' });
      return;
    }
    this.setData({ pickedKey: p.key });
    this.recompute();
  },

  async purchase(product) {
    this.setData({ evaluating: true, progressText: '正在拉起支付', error: '' });
    this.recompute();
    try {
      const r = await payment.buy(product.key);
      this.setData({ progressText: '正在确认到账' });
      this.recompute();
      await this.loadWallet();
      if (r.delivered) {
        this.setData({ pending: null });
        return 'delivered';
      }
      this.setData({ pending: { outTradeNo: r.outTradeNo } });
      return 'pending';
    } catch (err) {
      const msg = (err && err.message) || '支付未完成';
      if (!/cancel/i.test(msg)) this.setData({ error: '支付未完成：' + msg });
      return 'failed';
    } finally {
      this.setData({ evaluating: false, progressText: '' });
      this.recompute();
    }
  },

  async onRefreshDelivery() {
    const p = this.data.pending;
    if (!p || this.data.evaluating) return;
    this.setData({ evaluating: true, progressText: '正在查询到账' });
    const r = await payment.confirmDelivery(p.outTradeNo, { tries: 1 });
    await this.loadWallet();
    this.setData({ evaluating: false, progressText: '', pending: r.delivered ? null : p });
    this.recompute();
    wx.showToast({ title: r.delivered ? '次数已到账' : '还没到账，稍后会自动补发', icon: r.delivered ? 'success' : 'none' });
  },

  // ---------- 提交 ----------
  async onPrimary() {
    if (this.data.evaluating || this.data.loading) return;
    if (!this.data.selectedCount) {
      wx.showToast({ title: '请先选择要评价的课程', icon: 'none' });
      return;
    }
    const account = String(this.data.account || '').trim();
    const password = this.data.password || '';
    if (!account || !password) {
      this.setData({ editing: true, error: '请重新登录教评账号' });
      return;
    }
    if (!this.data.walletLoaded && !(await this.loadWallet())) return;
    if (this.data.step === 'loading') return;
    if (this.data.step === 'blocked') {
      this.setData({ error: '套餐暂不可购买，请联系开发者' });
      return;
    }
    if (this.data.step === 'buy') {
      const r = await this.purchase(this.data.product);
      if (r !== 'delivered') return;
      if (this.data.step === 'buy') {
        wx.showToast({ title: '已到账，还差 ' + this.data.shortfall + ' 次', icon: 'none' });
        return;
      }
    }
    return this.evaluateSelected();
  },

  async evaluateSelected() {
    if (this.data.evaluating) return;
    const account = String(this.data.account || '').trim();
    const password = this.data.password || '';
    const selected = this.data.courses.filter(c => c.selected);
    if (!selected.length) return;
    const requestId = this._requestId || (this._requestId = mycos.newRequestId());
    this.setData({ evaluating: true, progressText: '正在提交教评', error: '', summary: '' });
    this.recompute();
    try {
      const result = await mycos.evaluate({
        account,
        password,
        taskId: selected[0].taskId,
        courseCodes: selected.map(c => c.courseCode),
        requestId
      });
      this._requestId = null;
      const parts = [];
      const coursesDone = (result.courses || []).filter(c => (c.submitted || []).length).length;
      if (result.submittedCount) {
        parts.push('已完成 ' + coursesDone + ' 门课程共 ' + result.submittedCount + ' 位教师的评价');
      }
      if (result.cost) {
        parts.push('消耗 ' + result.cost + ' 次' + (result.charged === false ? '（重试未重复扣）' : ''));
      }
      if (result.alreadyDone && !result.submittedCount) parts.push('所选课程已完成评价');
      const summary = parts.join('，');
      this.setData({ evaluating: false, progressText: '', summary });
      this.recompute();
      wx.showToast({
        title: result.submittedCount ? '教评完成' : '无需评价',
        icon: result.submittedCount ? 'success' : 'none'
      });
      await Promise.all([this.loadWallet(), this.readPending(true)]);
    } catch (err) {
      const message = (err && err.message) || '提交失败，请稍后重试';
      this.setData({ evaluating: false, progressText: '', error: message });
      this.recompute();
      if (/次数不足/.test(message)) this.loadWallet();
    }
  }
});
