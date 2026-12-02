/**
 * 做课程作业的展示映射（纯函数，可单测）：作业列表、作业任务进度。
 *
 * 服务端报文见刷课引擎 server/homework_service.py：
 *   列表 works: [{ workId, answerId, enc, title, status(平台原文), state(todo|done|closed), remainMinutes }]
 *   任务 { kind:'homework', status, works: [{ status, phase, title, courseTitle, score, note, error,
 *         total, answered, counts, charged, questions: [{ typeName, title, options, picked, answer, source, reason, mark }] }],
 *         totalWorks, chargedWorks, doneWorks, overallPercent }
 * 缺字段一律退化，不白屏。
 */

/** 每份作业扣几次（与云函数 logic.WORK_UNITS 一致） */
const WORK_UNITS = 2;
const URGENT_MINUTES = 24 * 60;

const TERMINAL = ['done', 'failed', 'cancelled'];

function clampPercent(v) {
  const n = Number(v);
  if (!isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** 分钟 -> 「剩 25 分钟」「剩 3 小时」「剩 12 天」 */
function remainText(mins) {
  if (mins == null || mins === '') return '';
  const m = Math.max(0, Math.floor(Number(mins) || 0));
  if (m < 60) return '剩 ' + m + ' 分钟';
  if (m < URGENT_MINUTES) return '剩 ' + Math.floor(m / 60) + ' 小时';
  return '剩 ' + Math.floor(m / URGENT_MINUTES) + ' 天';
}

const LIST_ORDER = { todo: 0, done: 1, closed: 2 };

/** 作业列表：能做的在前（快截止的更靠前），交过的、截止的置灰沉底 */
function decorateWorkList(works) {
  const list = (works || []).filter(w => w && w.workId).map((w, i) => {
    const state = w.state || 'closed';
    const mins = w.remainMinutes == null ? null : Number(w.remainMinutes);
    return {
      key: String(w.workId),
      workId: String(w.workId),
      answerId: String(w.answerId || ''),
      enc: String(w.enc || ''),
      title: w.title || '未命名作业',
      statusText: w.status || '',
      selectable: state === 'todo',
      urgent: state === 'todo' && mins != null && mins < URGENT_MINUTES,
      remainText: state === 'todo' ? remainText(mins) : '',
      _state: state,
      _mins: mins == null ? Infinity : mins,
      _i: i
    };
  });
  list.sort((a, b) => (LIST_ORDER[a._state] - LIST_ORDER[b._state]) ||
    (a._state === 'todo' ? a._mins - b._mins : 0) || a._i - b._i);
  return list.map(w => {
    const out = Object.assign({}, w);
    delete out._state; delete out._mins; delete out._i;
    return out;
  });
}

const WORK_STATUS = {
  queued: { text: '排队中', tone: 'muted' },
  running: { text: '处理中', tone: 'brand' },
  submitted: { text: '已提交', tone: 'ok' },
  saved: { text: '已保存', tone: 'warn' },
  skipped: { text: '已跳过', tone: 'muted' },
  failed: { text: '没做成', tone: 'danger' }
};
const PHASE_TEXT = { open: '打开作业', answer: '答题中', submit: '提交中' };

/** 题号方块的配色：题库 / AI / 没答上 / 本人作答 */
const SOURCE = {
  bank: { text: '题库', tone: 'bank' },
  ai: { text: 'AI', tone: 'ai' },
  none: { text: '没答上', tone: 'none' },
  unsupported: { text: '暂不支持', tone: 'none' },
  own: { text: '需本人作答', tone: 'own' }
};

function decorateQuestion(q, idx) {
  const src = SOURCE[q.source] || SOURCE.none;
  const picked = String(q.picked || '');
  return {
    key: String(q.id || idx),
    no: idx + 1,
    typeName: q.typeName || '',
    title: q.title || '',
    options: (q.options || []).map(o => ({ key: o.key, text: o.text, on: picked.indexOf(o.key) >= 0 })),
    answer: q.answer || '',
    tone: src.tone,
    // 主观题 AI 写了草稿（只保存给本人审核）
    sourceText: q.source === 'own' && q.answer ? '待审核' : src.text,
    reason: q.reason || '',
    mark: q.mark || ''
  };
}

function decorateWork(w, idx) {
  const st = WORK_STATUS[w.status] || WORK_STATUS.queued;
  const counts = w.counts || {};
  const questions = (w.questions || []).map(decorateQuestion);
  const parts = [];
  if (counts.bank) parts.push('题库 ' + counts.bank);
  if (counts.ai) parts.push('AI ' + counts.ai);
  const missing = (counts.none || 0) + (counts.unsupported || 0) + (counts.own || 0);
  if (missing) parts.push('未答 ' + missing);
  const hasScore = w.score !== undefined && w.score !== null && w.score !== '';
  return {
    key: String(w.workId || idx),
    index: idx,
    title: w.title || '作业',
    courseTitle: w.courseTitle || '',
    status: w.status || 'queued',
    statusText: w.status === 'running' ? (PHASE_TEXT[w.phase] || st.text) : st.text,
    tone: st.tone,
    // 有主观题的作业交完要等老师批，平台不给分数和对错
    scoreText: hasScore ? String(Math.round(Number(w.score) * 10) / 10) + ' 分' : (w.status === 'submitted' && w.review === 'pending' ? '等老师批阅' : ''),
    countText: parts.join(' · '),
    coverage: w.total ? clampPercent((Number(w.answered) || 0) * 100 / Number(w.total)) : 0,
    note: w.status === 'failed' ? (w.error || '') : (w.note || ''),
    questions
  };
}

/** 作业任务进度页整体视图 */
function decorateHomeworkTask(p) {
  const payload = p || {};
  const status = payload.status || 'queued';
  const works = (payload.works || []).map(decorateWork);
  const total = Number(payload.totalWorks) || works.length;
  const finished = works.filter(w => ['submitted', 'saved', 'skipped', 'failed'].indexOf(w.status) >= 0).length;
  const n = s => works.filter(w => w.status === s).length;
  const charged = Number(payload.chargedWorks) || 0;
  const terminal = TERMINAL.indexOf(status) >= 0;

  let headline = '排队中';
  let subline = '马上开始，可以先退出，完成后会通知你';
  let tone = 'muted';
  if (status === 'running') {
    headline = '作业进行中';
    subline = '已完成 ' + finished + '/' + total + ' 份';
    tone = 'brand';
  } else if (status === 'done') {
    headline = n('saved') || n('failed') ? '已处理完' : '全部完成';
    const bits = [];
    if (n('submitted')) bits.push('提交 ' + n('submitted') + ' 份');
    if (n('saved')) bits.push('保存未提交 ' + n('saved') + ' 份');
    if (n('skipped')) bits.push('跳过 ' + n('skipped') + ' 份');
    if (n('failed')) bits.push('没做成 ' + n('failed') + ' 份');
    subline = bits.join(' · ');
    tone = n('saved') || n('failed') ? 'warn' : 'ok';
  } else if (status === 'failed') {
    headline = '没做成';
    subline = payload.error || '没有扣次数';
    tone = 'danger';
  } else if (status === 'cancelled') {
    headline = '已取消';
    subline = charged ? '取消前已完成 ' + charged + ' 份' : '没有扣次数';
  }

  return {
    kind: 'homework',
    status,
    tone,
    headline,
    subline,
    percent: status === 'done' ? 100 : clampPercent(payload.overallPercent),
    total,
    works,
    hasQuestions: works.some(w => w.questions.length),
    metaText: '共 ' + total + ' 份 · 完成 ' + finished,
    isTerminal: terminal,
    isPaused: false,
    canCancel: !terminal,
    costText: terminal ? (charged ? '本单消耗 ' + charged * WORK_UNITS + ' 次' : '本单未消耗次数') : ''
  };
}

module.exports = {
  WORK_UNITS,
  remainText,
  decorateWorkList,
  decorateQuestion,
  decorateWork,
  decorateHomeworkTask
};
