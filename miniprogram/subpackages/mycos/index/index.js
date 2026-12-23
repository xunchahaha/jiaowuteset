const mycos = require('../../../utils/mycos');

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
    deadlineText: formatDeadline(raw.deadline)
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
    totalPending: 0,
    evaluating: false,
    progressText: '',
    summary: ''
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

  saveLocal() {
    mycos.saveAccount(this._auth, {
      account: this.data.account,
      password: this.data.remember ? this.data.password : '',
      remember: this.data.remember
    });
  },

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
    this.setData({
      loading: true,
      loadingText: '正在登录并读取待评课程',
      error: '',
      summary: preserveSummary ? this.data.summary : ''
    });
    return mycos.pending(account, password).then(result => {
      this.setData({
        courses: (result.courses || []).map(mapCourse),
        totalPending: Number(result.totalPending) || 0,
        loading: false,
        loadingText: '',
        loaded: true,
        editing: false
      });
    }).catch(err => {
      this.setData({
        loading: false,
        loadingText: '',
        error: (err && err.message) || '读取待评课程失败'
      });
    });
  },

  onEvaluateAll() {
    if (this.data.evaluating || this.data.loading) return;
    const account = String(this.data.account || '').trim();
    const password = this.data.password || '';
    const courses = this.data.courses.slice();
    if (!account || !password) {
      this.setData({ editing: true, error: '请重新登录教评账号' });
      return;
    }
    if (!courses.length) return;
    this.setData({
      evaluating: true,
      error: '',
      summary: '',
      progressText: '准备提交教评 0/' + courses.length
    });
    let doneCourses = 0;
    let doneTeachers = 0;
    let failed = null;
    const step = (index) => {
      if (index >= courses.length) return Promise.resolve();
      const course = courses[index];
      this.setData({
        progressText: '正在评价 ' + (index + 1) + '/' + courses.length + ' · ' + course.courseName
      });
      return mycos.evaluate({
        account,
        password,
        taskId: course.taskId,
        courseCode: course.courseCode,
        questionnaireId: course.questionnaireId
      }).then(result => {
        doneCourses += 1;
        doneTeachers += ((result && result.submitted) || []).length;
        return step(index + 1);
      }).catch(err => {
        failed = { courseName: course.courseName, message: (err && err.message) || '提交失败' };
        return null;
      });
    };
    return step(0).then(() => {
      const summary = doneCourses
        ? '已完成 ' + doneCourses + ' 门课程共 ' + doneTeachers + ' 位教师的评价'
        : '';
      if (failed) {
        const message = '「' + failed.courseName + '」评价失败：' + failed.message;
        this.setData({
          evaluating: false,
          progressText: '',
          summary,
          error: summary ? summary + '；' + message : message
        });
        return;
      }
      this.setData({ evaluating: false, progressText: '', summary });
      wx.showToast({ title: '教评完成', icon: 'success' });
      return this.readPending(true);
    });
  }
});
