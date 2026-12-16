/**
 * 刷课进度的展示映射（纯函数，可单测）：服务端报文 -> 页面直接渲染的结构。
 * 对缺字段一律兼容退化，绝不因旧报文白屏。
 */
const study = require('./study');

const TERMINAL = ['done', 'failed', 'cancelled'];

/** tone 对应 study.wxss 里的 .tone-xxx 配色 */
const TASK_STATUS = {
  queued: { text: '排队中', tone: 'muted' },
  running: { text: '学习中', tone: 'brand' },
  done: { text: '已完成', tone: 'ok' },
  failed: { text: '部分失败', tone: 'danger' },
  cancelled: { text: '已取消', tone: 'muted' },
  paused_tiku: { text: '已暂停', tone: 'warn' }
};

const COURSE_STATUS = {
  queued: { text: '排队中', tone: 'muted' },
  running: { text: '学习中', tone: 'brand' },
  done: { text: '已完成', tone: 'ok' },
  failed: { text: '失败', tone: 'danger' },
  cancelled: { text: '已取消', tone: 'muted' },
  paused_tiku: { text: '已暂停', tone: 'warn' }
};

/** 每门课最多展示几条「正在处理的章节」 */
const MAX_ACTIVES = 3;

function taskStatus(s) { return TASK_STATUS[s] || TASK_STATUS.queued; }
function courseStatus(s) { return COURSE_STATUS[s] || COURSE_STATUS.queued; }
function isTerminal(s) { return TERMINAL.indexOf(s) >= 0; }

function clampPercent(v) {
  const n = Number(v);
  if (!isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** 秒 -> 「3:05」「1:02:09」 */
function clock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = v => String(v).padStart(2, '0');
  return (h ? h + ':' + p(m) : String(m)) + ':' + p(s % 60);
}

/** 一条在跑章节 -> { key, kind, title, detail, percent }（percent<0 表示不画进度条） */
function decorateActive(a, idx) {
  const kind = (a && a.kind) || 'other';
  const chapter = (a && a.chapter) || '';
  const out = { key: kind + ':' + chapter + ':' + idx, kind, title: chapter || '章节', detail: '准备中…', percent: -1 };
  if (kind === 'video') {
    const v = (a && a.video) || {};
    const total = Number(v.total) || 0;
    const played = Number(v.played) || 0;
    out.title = v.name || chapter || '视频';
    out.percent = (v.percent == null || Number(v.percent) < 0)
      ? (total ? clampPercent(played * 100 / total) : 0)
      : clampPercent(v.percent);
    out.detail = '视频 ' + clock(played) + ' / ' + clock(total);
  } else if (kind === 'work') {
    const w = (a && a.work) || {};
    const total = Number(w.total) || 0;
    const answered = Number(w.answered) || 0;
    if (w.submitted) {
      const hasScore = w.score !== undefined && w.score !== null && w.score !== '';
      out.detail = '测验已提交 · ' + answered + '/' + total + ' 题' +
        (hasScore ? ' · ' + Math.round(Number(w.score)) + ' 分' : '');
      out.percent = 100;
    } else {
      out.detail = '正在答题' + (total ? '（共 ' + total + ' 题）' : '…');
      out.percent = total ? clampPercent(answered * 100 / total) : -1;
    }
  }
  return out;
}

/**
 * 只保存没提交、要本人补完再交的章节检测（服务端 courses[].ownWorks）-> { key, title, text }。
 * media 几题要录音 / 上传，open 几题题库只有评分说明（开放题），blank 另有几题没答上；
 * 2026-12-17 之前的老记录三个数都是 0，只说「有题要你自己做」。
 */
function decorateOwnWork(w, idx) {
  const n = k => Math.max(0, Math.floor(Number(w && w[k]) || 0));
  const media = n('media'), open = n('open'), blank = n('blank');
  const title = (w && w.chapter) || '章节检测';
  const key = 'own:' + title + ':' + idx;
  if (!media && !open) return { key, title, text: '有题要你自己做，补完自己提交' };
  const parts = [];
  if (media) parts.push(media + ' 题要你上传');
  if (open) parts.push(open + ' 道开放题要你自己写');
  if (blank) parts.push(blank + ' 题没答上');
  const filled = n('total') - media - open - blank;
  const finish = blank || (media && open) ? '补完' : (media ? '传完' : '写完');
  return { key, title, text: parts.join('、') + (filled > 0 ? '，其余已填好' : '') + '，' + finish + '自己提交' };
}

/** 「无需刷」的课：引擎记 done + skipped，不扣次数；标签直接写原因 */
const SKIPPED_STATUS = {
  empty: { text: '没有章节', tone: 'muted' },
  complete: { text: '早已完成', tone: 'muted' }
};

function decorateCourse(c) {
  const skipped = !!c.skipped && c.status === 'done';
  const st = skipped ? (SKIPPED_STATUS[c.skipReason] || SKIPPED_STATUS.complete) : courseStatus(c.status);
  let actives = (Array.isArray(c.actives) ? c.actives : []).map(decorateActive);
  // 旧报文没有 actives：用单值视频字段 / 当前章节退化出一条
  if (!actives.length && c.status === 'running') {
    const vt = Number(c.videoTotal) || 0;
    if (vt > 0) {
      actives = [decorateActive({ kind: 'video', chapter: c.currentChapter,
        video: { name: c.videoName, played: c.videoPlayed, total: vt, percent: c.videoPercent } }, 0)];
    } else if (c.currentChapter) {
      actives = [decorateActive({ kind: 'other', chapter: c.currentChapter }, 0)];
    }
  }
  const total = Number(c.total) || 0;
  const done = Number(c.done) || 0;
  return {
    key: c.courseId + '|' + (c.clazzId || ''),
    title: c.title || '未命名课程',
    teacher: c.teacher || '',
    status: c.status,
    skipped,
    statusText: st.text,
    tone: st.tone,
    percent: c.status === 'done' ? 100 : clampPercent(c.percent != null ? c.percent : (total ? done * 100 / total : 0)),
    progressText: total ? done + '/' + total + ' 章' : '',
    answered: !!c.answered,
    ownWorks: (Array.isArray(c.ownWorks) ? c.ownWorks : []).map(decorateOwnWork),
    actives: actives.slice(0, MAX_ACTIVES),
    activesMore: Math.max(0, actives.length - MAX_ACTIVES),
    error: c.status === 'failed' ? (c.lastError || '') : ''
  };
}

/** 进度页整体视图 */
function decorateTask(p) {
  const payload = p || {};
  const status = payload.status || 'queued';
  const st = taskStatus(status);
  const courses = (payload.courses || []).map(decorateCourse);
  // 在跑的排前面，同状态里有检测要你自己交的排前面，其余保持提交顺序
  const order = { running: 0, paused_tiku: 1, queued: 2, failed: 3, done: 4, cancelled: 5 };
  const rank = c => (order[c.status] == null ? 9 : order[c.status]) * 2 + (c.ownWorks.length ? 0 : 1);
  courses.sort((a, b) => rank(a) - rank(b));
  const total = Number(payload.totalCourses) || courses.length;
  const done = Number(payload.doneCourses) || 0;
  const failed = Number(payload.failedCourses) || 0;
  const running = courses.filter(c => c.status === 'running').length;
  const cost = study.taskCost({
    doneCourses: done, skippedCourses: payload.skippedCourses,
    answeredDoneCourses: payload.answeredDoneCourses, useTiku: payload.useTiku
  });
  const skippedText = cost.skipped ? '，' + cost.skipped + ' 门无需学习（不扣次数）' : '';

  let headline = st.text;
  let subline = '';
  if (status === 'queued') {
    headline = '排队中';
    subline = '马上开始，可以先退出，完成后会通知你';
  } else if (status === 'running') {
    headline = '学习中';
    subline = '已完成 ' + done + '/' + total + ' 门' + (running > 1 ? ' · ' + running + ' 门同时在学' : '');
  } else if (status === 'done') {
    headline = '全部完成';
    subline = cost.skipped
      ? (cost.skipped >= total ? '选的课都无需学习（没有章节或早已完成），未扣次数'
        : (total - cost.skipped) + ' 门课已完成' + skippedText)
      : total + ' 门课已完成';
  } else if (status === 'failed') {
    headline = done ? '部分课程失败' : '学习失败';
    subline = payload.error || ('完成 ' + done + ' 门，失败 ' + failed + ' 门（失败的不扣次数）' + skippedText);
  } else if (status === 'cancelled') {
    headline = '已取消';
    subline = done ? '取消前已完成 ' + done + ' 门' : '未完成的课程不扣次数';
  } else if (status === 'paused_tiku') {
    headline = '已暂停';
    subline = '答题次数达到上限，已完成部分保留';
  }

  const terminal = isTerminal(status);
  return {
    status,
    statusText: st.text,
    tone: st.tone,
    headline,
    subline,
    percent: status === 'done' ? 100 : clampPercent(payload.overallPercent),
    total,
    done,
    failed,
    useTiku: !!payload.useTiku,
    courses,
    isTerminal: terminal,
    isPaused: status === 'paused_tiku',
    canCancel: !terminal,
    costText: terminal
      ? (cost.total
        ? '本单消耗 ' + cost.total + ' 次' + (cost.answered ? '（课程 ' + cost.done + ' + 答题 ' + cost.answered + '）' : '')
        : '本单未消耗次数')
      : ''
  };
}

/** 记录列表的一条 */
function decorateRecord(t, now) {
  const st = taskStatus(t.status);
  const titles = (t.titles || []).filter(Boolean);
  const total = Number(t.totalCourses) || titles.length;
  const homework = t.kind === 'homework';
  const unit = homework ? ' 份' : ' 门';
  const name = titles.length
    ? titles.slice(0, 2).join('、') + (total > 2 ? ' 等 ' + total + unit : '')
    : total + (homework ? ' 份作业' : ' 门课程');
  const cost = study.taskCost(t);
  return {
    taskId: String(t.taskId),
    name,
    statusText: st.text,
    tone: st.tone,
    percent: t.status === 'done' ? 100 : clampPercent(t.overallPercent),
    progressText: homework ? total + ' 份作业' : (Number(t.doneCourses) || 0) + '/' + total + ' 门',
    timeText: study.formatTime(t.createdAt, now),
    costText: isTerminal(t.status) ? (cost.total ? '消耗 ' + cost.total + ' 次' : '未扣次数') : '',
    active: !isTerminal(t.status)
  };
}

module.exports = {
  TERMINAL,
  taskStatus,
  courseStatus,
  isTerminal,
  clock,
  decorateActive,
  decorateOwnWork,
  decorateCourse,
  decorateTask,
  decorateRecord
};
