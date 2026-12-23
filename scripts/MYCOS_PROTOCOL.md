# 麦可思登录与待评价课程协议原型

目标站点固定为 `https://tsguas.mycospxk.com`。使用 HTTP 客户端，不依赖浏览器进程，不包含评价填写或提交。

## 使用

环境依赖声明在 `scripts/requirements-mycos-protocol.txt`；当前开发机已安装，无需补装。

```powershell
python scripts/mycos_protocol.py --account TEST_ACCOUNT
python -m unittest discover -s tests -p test_mycos_protocol.py -v
```

密码通过隐藏输入读取，默认结果输出到被 Git 忽略的 `api-output/mycos/pending-courses.json`。结果不含密码或会话令牌。

服务端集成时导入 `MycosClient`，依次调用 `initialize()`、`login(account, password)`、`read_pending()`；同一实例维护一个账号的会话，使用完调用 `close()`。`context` 内含会话令牌，应保留在后端，不发给小程序或写入业务日志。本原型不实现生产会话缓存和刷新调度。

## 已核对的请求链路

| 用途 | 请求 |
| --- | --- |
| 站点信息 | `POST /apiservice/University/GetCurrentUniversityInfo` |
| 正常登录公钥 | `POST /apiservice/Login/GetPublicKey` |
| 账号登录 | `POST /apiservice/Login/GetEntity` |
| 未完成任务 | `POST /service/apis.do?ApiName=Mycos.JP.MyTask.MyTask.GetMyTaskItemByAnswerStatus` |
| 期末待评课程 | `POST /questionnaire/FinalMyTask/GetMyTaskItemDetailAsync` |

按原站现有格式生成 `SystemParams`、`RequestParams`，保留原有请求加密与公钥密码加密，使用标准密码库完成互操作。登录态通过后续请求的 `SystemParams.Token` 传递；分页参数位于 `SystemParams.PageContext`。

任务查询使用 `Status=UnFinished`。期末详情接口的 `EvaType`、`EvaCode` 命名与任务返回字段相反，客户端按原站页面调用方式映射。本次正常协议登录未携带滑块轨迹或挑战令牌，且登录与两个读取接口均成功；这是当前站点版本的实测，不推断所有麦可思部署均相同。

## 范围与边界

- 已实测一个学生测试账号的正常登录、当前学期待评任务、期末待评课程及多教师字段。
- 仅实现期末评价详情；发现其他类型时明确报错，避免遗漏后却报告完整。
- 账号密码只验证了 ASCII 字符输入，其他字符集尚未做互操作验证。
- 会话有效期、长期续期、账号切换冲突、并发容量和生产部署尚未验证。
- 账号密码错误、HTTP 错误和业务错误均不当成登录成功；不自动重试登录。
- 不包含小程序页面或云函数部署改动，未提交任何评价。
