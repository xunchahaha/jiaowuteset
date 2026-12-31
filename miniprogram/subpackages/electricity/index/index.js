const electricity = require('../../../utils/electricity');

const STORAGE_DORM = 'elecDorm'; // { path:[{id,name}], label }
const STORAGE_IDENTITY = 'elecIdentity'; // { xgh, name }
const LEVEL_TITLES = ['选择楼栋', '选择区域', '选择楼层', '选择房间', '选择'];

function labelOf(path) {
  return path.map((p) => p.name).join('-');
}

Page({
  data: {
    xgh: '',
    name: '',
    identityReady: false,
    editingIdentity: false,

    dorm: null,
    label: '',

    loading: false,
    error: '',
    room: '',
    meters: [],
    updatedAt: 0,
    updatedText: '',

    picking: false,
    pickLoading: false,
    pickTitle: '',
    pickOptions: [],
    pickPath: []
  },

  onLoad() {
    let xgh = '';
    let name = '';
    try {
      const auth = wx.getStorageSync('auth');
      const ui = (auth && auth.userInfo) || {};
      xgh = ui.user_code || ui.userCode || '';
      name = ui.user_name || ui.userName || '';
      const saved = wx.getStorageSync(STORAGE_IDENTITY);
      if (saved && saved.xgh) {
        xgh = xgh || saved.xgh;
        name = name || saved.name;
      }
    } catch (e) { /* ignore */ }

    let dorm = null;
    try {
      dorm = wx.getStorageSync(STORAGE_DORM) || null;
    } catch (e) { /* ignore */ }

    const identityReady = !!(xgh && name);
    this.setData({
      xgh,
      name,
      identityReady,
      editingIdentity: !identityReady,
      dorm,
      label: dorm ? dorm.label : ''
    });
    if (dorm && identityReady) this.doQuery(false);
  },

  onPullDownRefresh() {
    if (this.data.dorm && this.data.identityReady) {
      this.doQuery(true).then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
    } else {
      wx.stopPullDownRefresh();
    }
  },

  onXghInput(e) { this.setData({ xgh: e.detail.value }); },
  onNameInput(e) { this.setData({ name: e.detail.value }); },

  saveIdentity() {
    const xgh = String(this.data.xgh || '').trim();
    const name = String(this.data.name || '').trim();
    if (!xgh || !name) {
      wx.showToast({ title: '请填写学号和姓名', icon: 'none' });
      return;
    }
    try { wx.setStorageSync(STORAGE_IDENTITY, { xgh, name }); } catch (e) { /* ignore */ }
    this.setData({ xgh, name, identityReady: true, editingIdentity: false });
    if (this.data.dorm) this.doQuery(false);
  },

  editIdentity() { this.setData({ editingIdentity: true }); },

  // ---- 选宿舍 ----
  openPicker() {
    this.setData({ picking: true, pickPath: [], pickOptions: [], pickTitle: LEVEL_TITLES[0] });
    this.loadLevel(undefined, 0);
  },

  closePicker() { this.setData({ picking: false, pickLoading: false }); },

  loadLevel(areaId, level) {
    this.setData({ pickLoading: true });
    electricity.areas(areaId)
      .then((res) => {
        this.setData({
          pickLoading: false,
          pickOptions: (res && res.areas) || [],
          pickTitle: LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length - 1)]
        });
      })
      .catch((err) => {
        this.setData({ pickLoading: false });
        wx.showToast({ title: err.message || '加载失败', icon: 'none' });
      });
  },

  onPickItem(e) {
    const idx = e.currentTarget.dataset.index;
    const item = this.data.pickOptions[idx];
    if (!item) return;
    const pickPath = this.data.pickPath.concat([{ id: item.id, name: item.name }]);
    if (item.isEndLevel) {
      const dorm = { path: pickPath, label: labelOf(pickPath) };
      try { wx.setStorageSync(STORAGE_DORM, dorm); } catch (err) { /* ignore */ }
      this.setData({ dorm, label: dorm.label, picking: false, meters: [], room: '', error: '' });
      if (this.data.identityReady) this.doQuery(false);
      else this.setData({ editingIdentity: true });
      return;
    }
    this.setData({ pickPath });
    this.loadLevel(item.id, pickPath.length);
  },

  pickBack() {
    const pickPath = this.data.pickPath.slice(0, -1);
    this.setData({ pickPath });
    const parent = pickPath.length ? pickPath[pickPath.length - 1].id : undefined;
    this.loadLevel(parent, pickPath.length);
  },

  // ---- 查询 ----
  doQuery(force) {
    if (!this.data.dorm || !this.data.identityReady) return Promise.resolve();
    this.setData({ loading: true, error: '' });
    return electricity.query(this.data.dorm.path, this.data.xgh, this.data.name, { force })
      .then((res) => {
        const meters = (res.meters || []).map((m) => ({
          kind: m.kind,
          isAir: /空调/.test(m.kind),
          total: m.total == null ? '--' : m.total,
          unit: m.unit || '度',
          gift: m.gift,
          showGift: typeof m.gift === 'number' && m.gift > 0,
          status: m.status || '',
          abnormal: m.status ? !/正常/.test(m.status) : false,
          low: typeof m.total === 'number' && m.total <= 10
        }));
        this.setData({
          loading: false,
          room: res.room || this.data.label,
          meters,
          updatedAt: res.updatedAt || Date.now(),
          updatedText: this.formatTime(res.updatedAt || Date.now()) + (res.cached ? ' · 缓存' : '')
        });
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '查询失败' });
      });
  },

  refresh() { this.doQuery(true); },

  formatTime(ts) {
    const d = new Date(ts);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
});
