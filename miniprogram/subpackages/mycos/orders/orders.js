const task = require('../../../utils/task');
const payment = require('../../../utils/payment');
const study = require('../../../utils/study');
const mycos = require('../../../utils/mycos');

/** 充值订单状态：已到账 / 已退款 / 部分退款 / 未到账（付了但还没确认）/ 未支付 */
function orderState(o) {
  if (o.status === 'paid') return { text: '已到账', tone: 'ok' };
  if (o.status === 'refunded') return { text: '已退款', tone: 'muted' };
  if (o.status === 'partially_refunded') return { text: '部分退款', tone: 'warn' };
  if (o.attempted) return { text: '未到账', tone: 'danger' };
  return { text: '未支付', tone: 'muted' };
}

Page({
  data: {
    tab: 'records',          // records | orders

    walletLoaded: false,
    available: 0,
    debt: 0,
    reserved: 0,
    products: [],
    buying: '',

    records: [],
    recordsLoading: true,
    recordsError: '',

    orders: [],
    ordersLoading: true,
    ordersError: '',
    unpaidCount: 0,

    showRules: false
  },

  onLoad() {
    this._ready = true;
  },

  onShow() {
    if (!this._ready) return;
    this._alive = true;
    this.loadWallet();
    this.loadRecords();
    this.loadOrders();
  },

  onHide() { this._alive = false; },
  onUnload() { this._alive = false; this._destroyed = true; },

  onPullDownRefresh() {
    Promise.all([this.loadWallet(), this.loadRecords(), this.loadOrders()])
      .then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onSwitchTab(e) { this.setData({ tab: e.currentTarget.dataset.tab }); },
  onToggleRules() { this.setData({ showRules: !this.data.showRules }); },

  onGoEval() {
    wx.navigateBack({ fail: () => wx.redirectTo({ url: '/subpackages/mycos/index/index' }) });
  },

  // ---------- 钱包 / 充值（与刷课同一份次数和套餐） ----------
  async loadWallet() {
    try {
      const [w, b] = await Promise.all([task.wallet(), payment.balance()]);
      if (this._destroyed) return;
      this.setData({
        walletLoaded: true,
        available: Math.max(0, Number((w && w.available) || 0)),
        debt: Number((w && w.debt) || 0),
        reserved: Number((w && w.reserved) || 0),
        products: study.decorateProducts((b && b.products) || [], {
          ios: payment.isIOS(),
          iosMinPrice: b && b.iosMinPrice,
          closed: !study.isOrderOpen()
        })
      });
    } catch (e) { /* 余额读不到不阻塞记录与订单 */ }
  },

  async onBuy(e) {
    const p = (this.data.products || []).find(x => x.key === e.currentTarget.dataset.key);
    if (!p || this.data.buying) return;
    if (p.disabled) {
      wx.showToast({ title: study.isOrderOpen() ? '该套餐暂不可购买' : '暂不支持下单', icon: 'none' });
      return;
    }
    this.setData({ buying: p.key });
    try {
      const r = await payment.buy(p.key);
      await this.loadWallet();
      if (r.delivered) {
        wx.showToast({ title: '已到账 ' + p.credits + ' 次', icon: 'success' });
      } else {
        wx.showModal({
          title: '支付已受理',
          content: '还没查到到账，最迟 24 小时内自动补发。可以在「充值订单」里点「刷新到账」。',
          showCancel: false
        });
      }
    } catch (err) {
      const msg = (err && err.message) || '支付未完成';
      if (!/cancel/i.test(msg)) wx.showModal({ title: '支付未完成', content: msg, showCancel: false });
    } finally {
      if (!this._destroyed) this.setData({ buying: '' });
      this.loadOrders();
    }
  },

  // ---------- 教评记录（xpay_receipts 扣费回执） ----------
  async loadRecords() {
    try {
      const r = await mycos.history();
      if (this._destroyed) return;
      const now = Date.now();
      const records = ((r && r.records) || []).map((row, index) => {
        const names = (row.courseNames || []).filter(Boolean);
        const codes = (row.courseCodes || []).filter(Boolean);
        const title = names.length ? names.join('、') : (codes.length ? codes.join('、') : '教评');
        const parts = [];
        if (row.targets) parts.push(row.targets + ' 位教师');
        parts.push('消耗 ' + (row.cost || 0) + ' 次');
        return {
          key: String(row.createdAt || 0) + '_' + index,
          title,
          meta: parts.join(' · '),
          timeText: study.formatTime(row.createdAt || 0, now)
        };
      });
      this.setData({ recordsLoading: false, recordsError: '', records });
    } catch (e) {
      if (!this._destroyed) this.setData({ recordsLoading: false, recordsError: (e && e.message) || '记录读取失败' });
    }
  },

  onRetryRecords() {
    this.setData({ recordsLoading: true, recordsError: '' });
    this.loadRecords();
  },

  // ---------- 充值订单（与刷课共用，云开发不缓存） ----------
  async loadOrders() {
    try {
      const r = await payment.listOrders(20);
      if (this._destroyed) return;
      const now = Date.now();
      const orders = ((r && r.orders) || []).map(o => {
        const st = orderState(o);
        return {
          outTradeNo: o.outTradeNo,
          name: o.kind === 'tiku' ? (o.credits + ' 题题库券') : (o.credits + ' 次'),
          priceText: study.yuan(o.price),
          stateText: st.text,
          tone: st.tone,
          timeText: study.formatTime(o.paidAt || o.createdAt, now),
          canRefresh: o.status === 'created' && !!o.attempted
        };
      });
      this.setData({
        ordersLoading: false,
        ordersError: '',
        orders,
        unpaidCount: orders.filter(o => o.canRefresh).length
      });
    } catch (e) {
      if (!this._destroyed) this.setData({ ordersLoading: false, ordersError: (e && e.message) || '订单读取失败' });
    }
  },

  async onRefreshOrder(e) {
    const id = e.currentTarget.dataset.id;
    wx.showLoading({ title: '正在查询' });
    const r = await payment.confirmDelivery(id, { tries: 1 });
    wx.hideLoading();
    wx.showToast({ title: r.delivered ? '已到账' : '还没到账，稍后会自动补发', icon: r.delivered ? 'success' : 'none' });
    this.loadWallet();
    this.loadOrders();
  },

  onCopyOrder(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.setClipboardData({ data: String(id) });
  },

  onContact() {
    wx.navigateTo({ url: '/subpackages/announcements/detail/detail?id=study-maintenance-20261022' });
  },

  onRetryOrders() {
    this.setData({ ordersLoading: true, ordersError: '' });
    this.loadOrders();
  }
});
