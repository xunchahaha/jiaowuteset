/**
 * 期末教评服务：教评账号本机记忆（按教务账号隔离）+ 云函数调用封装。
 *
 * 密码只存这台手机（与学习助手同一套边界）：页面上有「记住密码」开关，关掉即清除；
 * 绝不进分享路径 / query；云函数每次调用现用现丢，不写库。
 */
const config = require('./mycos-config');

const DEFAULT_TIMEOUT_MS = 20000;
// 读取待评课程要登录 + 逐个课程取教师目标，云函数可能跑 10~30 秒
const READ_TIMEOUT_MS = 90000;
// 单门课程：登录 + 问卷 + 逐位教师提交
const EVALUATE_TIMEOUT_MS = 90000;

let initialized = false;

/**
 * 调用教评云函数。wx.cloud.callFunction 自身没有超时，这里统一加客户端兜底。
 */
function call(type, params = {}, options = {}) {
  if (!config.cloudEnvId) {
    return Promise.reject(new Error('期末教评尚未配置云开发环境'));
  }
  if (!wx.cloud || typeof wx.cloud.callFunction !== 'function') {
    return Promise.reject(new Error('请升级微信后再使用期末教评'));
  }
  if (!initialized) {
    wx.cloud.init({ env: config.cloudEnvId, traceUser: false });
    initialized = true;
  }
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('教评服务响应超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒），请稍后重试'));
    }, timeoutMs);
    const done = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(arg);
    };
    wx.cloud.callFunction({
      name: config.functionName,
      data: Object.assign({}, params, { type }),
      success: response => {
        const result = response && response.result;
        if (!result || !result.success) {
          done(reject, new Error((result && result.errMsg) || '教评服务返回异常'));
        } else {
          done(resolve, result.data || {});
        }
      },
      fail: () => done(reject, new Error('教评服务连接失败，请检查网络后重试'))
    });
  });
}

function pending(account, password, options) {
  return call('pending', { account, password }, Object.assign({ timeoutMs: READ_TIMEOUT_MS }, options || {}));
}

function evaluate(payload, options) {
  return call('evaluate', payload, Object.assign({ timeoutMs: EVALUATE_TIMEOUT_MS }, options || {}));
}

// ---------- 本机账号记忆（按教务账号隔离，换账号不串号） ----------
function scopeKey(auth) {
  const info = (auth && auth.userInfo) || {};
  const code = String(info.user_code || info.userCode || '').trim() || 'guest';
  return 'mycos:account:' + code;
}

function loadAccount(auth) {
  try {
    return wx.getStorageSync(scopeKey(auth)) || null;
  } catch (e) {
    return null;
  }
}

function saveAccount(auth, payload) {
  const src = payload || {};
  const out = {
    account: String(src.account || '').trim(),
    remember: src.remember !== false,
    updatedAt: Date.now()
  };
  if (out.remember) out.password = String(src.password || '');
  try {
    wx.setStorageSync(scopeKey(auth), out);
  } catch (e) { /* 存储满时忽略 */ }
  return out;
}

function clearAccount(auth) {
  try { wx.removeStorageSync(scopeKey(auth)); } catch (e) { /* noop */ }
}

/** 教评账号一般是学号；默认用当前教务账号预填 */
function defaultAccount(auth) {
  const info = (auth && auth.userInfo) || {};
  return String(info.user_code || info.userCode || '').trim();
}

module.exports = {
  call, pending, evaluate,
  loadAccount, saveAccount, clearAccount, defaultAccount
};
