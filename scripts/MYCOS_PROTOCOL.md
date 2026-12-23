# 麦可思登录、待评价课程与期末教评协议

目标站点固定为 `https://tsguas.mycospxk.com`。使用 HTTP 客户端，不依赖浏览器进程。

## 使用

环境依赖声明在 `scripts/requirements-mycos-protocol.txt`；当前开发机已安装，无需补装。

```powershell
python scripts/mycos_protocol.py --account TEST_ACCOUNT
python scripts/mycos_protocol.py --account TEST_ACCOUNT --evaluate 43B103082
python scripts/mycos_protocol.py --account TEST_ACCOUNT --evaluate-all --dry-run
python -m unittest discover -s tests -p test_mycos_protocol.py -v
```

密码通过隐藏输入读取，默认结果输出到被 Git 忽略的 `api-output/mycos/pending-courses.json`。结果不含密码或会话令牌。

- `--evaluate COURSE_CODE`：按课程代码提交教评，可重复。
- `--evaluate-all`：提交当前全部待评课程。
- `--dry-run`：只构造并根据页数校验答卷，不提交。

服务端集成时导入 `MycosClient`，依次调用 `initialize()`、`login(account, password)`、`read_pending()`；同一实例维护一个账号的会话，使用完调用 `close()`。`context` 内含会话令牌，应保留在后端，不发给小程序或写入业务日志。`final_header` / `final_questionnaire` / `evaluate_course` 按课程和教师返回的 `DetailId` 驱动教评：同一门课有几位老师就循环提交几次，已答（`AnswerStatus == 2`）的跳过。

## 已核对的请求链路

| 用途 | 请求 |
| --- | --- |
| 站点信息 | `POST /apiservice/University/GetCurrentUniversityInfo` |
| 正常登录公钥 | `POST /apiservice/Login/GetPublicKey` |
| 账号登录 | `POST /apiservice/Login/GetEntity` |
| 未完成任务 | `POST /service/apis.do?ApiName=Mycos.JP.MyTask.MyTask.GetMyTaskItemByAnswerStatus` |
| 期末待评课程 | `POST /questionnaire/FinalMyTask/GetMyTaskItemDetailAsync` |
| 课程+教师评价目标 | `POST /questionnaire/FinalTaskAndQuestionnaire/GetFinalQuestionnaireHeaderAsync` |
| 期末问卷题目 | `POST /questionnaire/FinalTaskAndQuestionnaire/GetFinalQuestionnaireAsync` |
| 提交某位教师评价 | `POST /service/apis.do?ApiName=Mycos.JP.Questionnaire.SaveAnswer` |

按原站现有格式生成 `SystemParams`、`RequestParams`，保留原有请求加密与公钥密码加密，使用标准密码库完成互操作。登录态通过后续请求的 `SystemParams.Token` 传递；分页参数位于 `SystemParams.PageContext`。

任务查询使用 `Status=UnFinished`。期末详情接口的 `EvaType`、`EvaCode` 命名与任务返回字段相反，客户端按原站页面调用方式映射。本次正常协议登录未携带滑块轨迹或挑战令牌，且登录与各读取接口均成功；这是当前站点版本的实测，不推断所有麦可思部署均相同。

教评提交：

- `GetFinalQuestionnaireHeaderAsync` 返回每门课的 `TeacherList`，每位教师有独立的 `DetailId` 与 `AnswerStatus`（0 未答 / 2 已答）。
- 单选题取 `SortNumber` 最大的可见选项（即“非常同意 / 十分了解”等最优项）；必填文本题统一填 `BEST_EVALUATION_COMMENT`。问卷若出现其他题型会直接报错，不会静默漏答。
- `SaveAnswer` 需要 `AuthKey`：用登录公钥按同一套分块 PKCS#1 v1.5 十六进制格式加密 `"{DetailId}&{PersonCode}"`。
- `IsFullMark` 为 1 时允许提交满分评价；同一问卷的多位教师使用同一份 `Subjects`，逐个 `DetailId` 提交。

## 范围与边界

- 已实测一个学生测试账号的正常登录、当前学期待评任务、期末待评课程及多教师字段。
- 实测两门课程：普通课「Java程序设计」（1 位教师）和「物理实验A2」（4 位教师），逐位教师提交均返回 `true`，教师状态 `0 → 2`，任务已答数同步增加。
- 仅实现期末评价详情与提交；发现其他类型时明确报错，避免遗漏后却报告完整。
- 账号密码只验证了 ASCII 字符输入，其他字符集尚未做互操作验证。
- 会话有效期、长期续期、账号切换冲突、并发容量和生产部署尚未验证。
- 账号密码错误、HTTP 错误和业务错误均不当成登录成功；不自动重试登录。
- 云函数 `mycosFunctions`（`cloudfunctions/mycosFunctions/mycos.js`）复用同一套请求格式，供小程序「期末教评」页面调用：`pending` 读取待评课程，`evaluate` 按课程提交全部未答教师。小程序端不接触会话令牌。
