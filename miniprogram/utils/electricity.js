const config = require('./electricity-config');

const DEFAULT_TIMEOUT_MS = 10000;
const QUERY_TIMEOUT_MS = 30000; // 首查要下钻+逐表绑定，留足时间

let initialized = false;

function call(type, params = {}, options = {}) {
  if (!config.cloudEnvId) {
    return Promise.reject(new Error('电费服务尚未配置云开发环境'));
  }
  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.callFunction !== 'function') {
    return Promise.reject(new Error('请升级微信后再使用电费查询'));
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
      reject(new Error('电费服务响应超时，请稍后重试'));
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
      success: (response) => {
        const result = response && response.result;
        if (!result || !result.success) {
          done(reject, new Error((result && result.errMsg) || '电费服务返回异常'));
        } else {
          done(resolve, result.data || {});
        }
      },
      fail: () => done(reject, new Error('电费服务连接失败，请检查网络后重试'))
    });
  });
}

/**
 * 列出某区域下级（楼栋/区/层/房间）。
 * @param {Array<string>} pathIds 到当前父级的完整 id 路径（空=顶层楼栋）。
 *   微微校下钻有状态，后端要在同一会话里按这条路径重走一遍才能稳定列出下级（否则偶发「没有数据」）。
 */
function areas(pathIds, options) {
  const path = Array.isArray(pathIds) ? pathIds.filter(Boolean) : [];
  // 同时带 areaId（= 路径末级），兼容尚未部署新逻辑的后端：新后端用 path 重走更稳，老后端退回单级 areaId。
  const params = path.length ? { path, areaId: path[path.length - 1] } : {};
  return call('areas', params, options);
}

/**
 * 查一个宿舍的电表余额。
 * @param {Array<{id,name}>} path 逐级选好的路径（末级为房间）
 * @param {string} xgh 学工号
 * @param {string} name 姓名
 * @param {{force?:boolean}} opts
 */
function query(path, xgh, name, opts = {}) {
  return call('query', { path, xgh, name, force: !!opts.force }, { timeoutMs: QUERY_TIMEOUT_MS });
}

module.exports = { areas, query };
