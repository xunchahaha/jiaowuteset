const { withPageShare } = require('../../../utils/share');
const task = require('../../../utils/task');
const study = require('../../../utils/study');
const hv = require('../../../utils/homework-view');

/** 一门课的作业列表：能做的（未交 / 待重做）可多选，交过的、截止的置灰 */
Page(withPageShare({
  data: {
    courseTitle: '',
    available: 0,
    unit: hv.WORK_UNITS,
    loading: true,
    refreshing: false,
    error: '',
    works: [],
    selected: {},
    selectedCount: 0
  },

  onLoad(options) {
    const o = options || {};
    this._auth = study.currentScope();
    this._course = {
      courseId: String(o.courseId || ''),
      clazzId: String(o.clazzId || ''),
      title: decodeURIComponent(o.title || '')
    };
    this.setData({ courseTitle: this._course.title || '作业' });
    // 账号密码只在内存里传（不进 query / 草稿）；页面被回收时退回本机记住的那份
    const acc = study.loadAccount(this._auth) || {};
    this._username = acc.username || '';
    this._password = acc.password || '';
    const ch = typeof this.getOpenerEventChannel === 'function' ? this.getOpenerEventChannel() : null;
    if (ch && ch.on) {
      ch.on('studyAccount', d => {
        if (d && d.username) this._username = d.username;
        if (d && d.password) this._password = d.password;
      });
    }
    if (!this._course.courseId) {
      this.setData({ loading: false, error: '缺少课程信息，请返回重选' });
      return;
    }
    this.load(false);
  },

  onShow() { this.refreshWallet(); },
  onUnload() { this._destroyed = true; },

  getShareConfig() {
    return { title: '作业辅导', path: '/subpackages/study/submit/submit?mode=homework' };
  },

  async refreshWallet() {
    try {
      const w = await task.wallet();
      if (!this._destroyed) this.setData({ available: w.available || 0 });
    } catch (e) { /* 余额读不到不影响选作业 */ }
  },

  async load(force) {
    const id = this._loadId = (this._loadId || 0) + 1;
    try {
      const data = await task.listWorks(this._course.courseId, this._course.clazzId, force);
      if (this._destroyed || id !== this._loadId) return;
      const works = hv.decorateWorkList((data && data.works) || []);
      if (data && data.course && data.course.title && !this._course.title) {
        this._course.title = data.course.title;
        this.setData({ courseTitle: data.course.title });
      }
      // 刷新后保留仍然能选的勾选
      const selected = {};
      works.forEach(w => { if (w.selectable && this.data.selected[w.key]) selected[w.key] = true; });
      this.setData({ loading: false, refreshing: false, error: '', works, selected });
      this.recount();
    } catch (err) {
      if (this._destroyed || id !== this._loadId) return;
      this.setData({ loading: false, refreshing: false, error: (err && err.message) || '读取作业失败，请重试' });
    }
  },

  onRefresh() {
    if (this.data.refreshing) return;
    this.setData({ refreshing: true, error: '', loading: !this.data.works.length });
    this.load(true);
  },

  onPullDownRefresh() {
    this.setData({ refreshing: true });
    this.load(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onToggle(e) {
    const w = this.data.works.find(x => x.key === e.currentTarget.dataset.key);
    if (!w) return;
    if (!w.selectable) {
      wx.showToast({ title: w.statusText ? '这份作业' + w.statusText + '，不能再做' : '这份作业不能做', icon: 'none' });
      return;
    }
    const selected = Object.assign({}, this.data.selected);
    if (selected[w.key]) delete selected[w.key]; else selected[w.key] = true;
    this.setData({ selected });
    this.recount();
  },

  recount() {
    this.setData({ selectedCount: this.data.works.filter(w => this.data.selected[w.key]).length });
  },

  onNext() {
    const picked = this.data.works.filter(w => this.data.selected[w.key] && w.selectable);
    if (!picked.length) return;
    const c = this._course;
    const works = picked.map(w => ({
      courseId: c.courseId, clazzId: c.clazzId, courseTitle: c.title,
      workId: w.workId, answerId: w.answerId, enc: w.enc, title: w.title
    }));
    const username = this._username;
    const password = this._password;
    // 草稿不含密码，只为确认页被系统回收后能恢复
    study.saveWorkDraft(this._auth, { username, works });
    wx.navigateTo({
      url: '/subpackages/study/confirm/confirm?kind=homework',
      success: res => res.eventChannel.emit('studyDraft', { kind: 'homework', username, password, works }),
      fail: () => wx.showToast({ title: '打开失败，请重试', icon: 'none' })
    });
  }
}));
