// 做课程作业的展示映射：缺字段不白屏、排序、计费口径。
const assert = require('node:assert/strict');
const { test } = require('node:test');
const hv = require('../miniprogram/utils/homework-view');

test('remainText：分钟 / 小时 / 天，没写剩余时间为空', () => {
  assert.equal(hv.remainText(25), '剩 25 分钟');
  assert.equal(hv.remainText(185), '剩 3 小时');
  assert.equal(hv.remainText(34848 * 60), '剩 1452 天');
  assert.equal(hv.remainText(null), '');
});

test('decorateWorkList：没有 workId 的丢掉，未知状态不能选', () => {
  const list = hv.decorateWorkList([{ title: '坏数据' }, { workId: '1', title: '?', status: '奇怪状态' }]);
  assert.equal(list.length, 1);
  assert.equal(list[0].selectable, false);
  assert.equal(list[0].remainText, '');
});

test('decorateHomeworkTask：空报文、排队、全部失败', () => {
  const empty = hv.decorateHomeworkTask(null);
  assert.equal(empty.headline, '排队中');
  assert.equal(empty.canCancel, true);
  assert.equal(empty.hasQuestions, false);

  const running = hv.decorateHomeworkTask({ status: 'running', works: [
    { status: 'submitted' }, { status: 'running', phase: 'answer' }, { status: 'queued' }] });
  assert.equal(running.subline, '已完成 1/3 份');
  assert.equal(running.works[1].statusText, '答题中');

  const failed = hv.decorateHomeworkTask({ status: 'failed', error: '超星登录失败: 密码错误', chargedWorks: 0,
    works: [{ status: 'failed', error: '超星登录失败: 密码错误' }] });
  assert.equal(failed.headline, '没做成');
  assert.equal(failed.costText, '本单未消耗次数');
  assert.equal(failed.works[0].note, '超星登录失败: 密码错误');
});

test('decorateQuestion：本人作答的题带原因，未知来源按没答上', () => {
  const own = hv.decorateQuestion({ id: 'x', source: 'own', reason: '要录音/上传' }, 0);
  assert.equal(own.tone, 'own');
  assert.equal(own.reason, '要录音/上传');
  assert.equal(hv.decorateQuestion({ source: 'weird' }, 2).tone, 'none');
  assert.equal(hv.decorateQuestion({ source: 'weird' }, 2).no, 3);
});

test('decorateWork：交完等老师批的显示「等老师批阅」，有分数显示分数', () => {
  assert.equal(hv.decorateWork({ status: 'submitted', review: 'pending', score: null }, 0).scoreText, '等老师批阅');
  assert.equal(hv.decorateWork({ status: 'submitted', review: 'graded', score: 90 }, 0).scoreText, '90 分');
  assert.equal(hv.decorateWork({ status: 'saved', review: 'pending' }, 0).scoreText, '');
});

test('decorateQuestion：主观题有 AI 草稿的标「待审核」', () => {
  const q = hv.decorateQuestion({ source: 'own', answer: '一份草稿', reason: 'AI 写的草稿，审核后再提交' }, 0);
  assert.equal(q.sourceText, '待审核');
  assert.equal(q.tone, 'own');
  assert.equal(hv.decorateQuestion({ source: 'own', reason: '要录音/上传' }, 0).sourceText, '需本人作答');
});
