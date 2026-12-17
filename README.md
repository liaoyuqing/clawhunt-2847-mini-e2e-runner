# 小程序自动化执行机与 CI 接入（mini-e2e runner）

一台上机即用的 Windows/macOS 小程序自动化执行机：装好微信开发者工具 → 开启服务端口 → 用
`cli auto --project <项目> --auto-port 9420` 以自动化模式打开项目 → 用手写 Jest 用例驱动
`miniprogram-automator` 跑通全部小程序用例 → 产出 JUnit XML 与失败截图 → 注册为自托管 runner
（标签 `mini-e2e`）接入 GitHub Actions，夜间与手动触发。

仓库内自带一个**可运行的会员空间演示小程序**（微信原生，纯虚构数据），用来当被测对象；
换成真实小程序只需把 `--project` 指过去，用例按页面调整。

## 1. 这套东西解决什么问题

| 风险 | 本仓库的处理 |
| --- | --- |
| 登录态过期，脚本没跑却"绿"了 | 门禁先 `cli islogin`，只认明确 `{"login":true}`；否则以 `登录态` 字样失败，退出码 5 |
| 服务端口没开，自动化连不上 | 先 TCP 探测自动化端口，再按策略 `cli auto` 拉起；仍不通则以「服务端口未开启」失败，退出码 4 |
| 执行机离线，夜间报告看起来"通过" | 汇总只看**产物**：完全没有产物 → 「未执行」(2)；有失败记录 → 「失败」(1)，多旧都是失败；通过记录超过 26 小时 → 「需重跑」(1)，不写「通过」 |
| 用例失败没有现场 | 断言失败即截图（`miniprogram-automator` 的 `screenshot`），并让 JUnit 记一条 failure |
| 测试环境地址写死在业务代码里 | 构建期注入 `config/env.js`（从环境变量读），业务源码零改动 |

## 2. 目录

```text
scripts/
  install-runner.ps1   Windows 执行机一键准备（CLI 定位 / 端口 / 登录态 / 依赖 / runner 服务）
  install-runner.sh    macOS 同流程
  lib/devtools.mjs     CLI 定位、端口探测、islogin 解析、CLI 调用
  preflight.mjs        门禁：CLI → 端口 → 登录态（退出码 3/4/5）
  inject-env.mjs       构建注入：MINI_API_BASE / MINI_ENV_NAME / MINI_RUN_TAG → miniprogram/config/env.js
  run-mini-e2e.mjs     job 主链路：门禁 → 注入 → Jest → JUnit + 截图 → run-record.json
  summary.mjs          夜间汇总：通过 / 失败 / 需重跑 / 未执行（退出码 0/1/1/2）
  mode-detect.mjs      模式自检：打印 real 与 stub 两种驱动实际解析到的 CLI
  show-results.mjs     把 JUnit 与运行记录打印成文本证据
  capture-evidence.mjs 一键重跑全部取证命令并落盘 docs/checks
e2e/
  jest.config.cjs      单 worker、jest-junit 输出 artifacts/junit.xml
  jest.stub.config.cjs 离线驱动：moduleNameMapper 把 automator 换成本地替身
  helpers/session.js   自动化会话、页面重试、失败截图
  mini/                3 个用例文件、9 条用例（首页 / 会员卡 / 资源对接）
  negative/            反向对照：故意失败，验证截图与 JUnit 失败记录确实产生
miniprogram/           演示小程序（微信原生，虚构数据）
.github/workflows/
  mini-e2e.yml         自托管 runner、夜间 cron + workflow_dispatch
  mini-nightly-summary.yml  独立在 ubuntu 上跑，执行机离线也能出「未执行」
docs/checks/           每条命令的原始日志（含命令行、时间、退出码）
docs/evidence/         当次真实产物：junit.xml、run-record.json、preflight.json、jest.log、失败截图
tests/                 汇总判定单元测试 + 受控 CLI 替身
```

## 3. 执行机安装（Windows，约 10 分钟）

前置：Node 18+、微信开发者工具（官方安装包，需登录）、能访问 GitHub 的网络。

```powershell
# 3.1 依赖与门禁（不需要注册 runner 时也能单独跑）
npm ci
node scripts/preflight.mjs --project miniprogram
# 输出 PASS exit=0 表示 CLI 可用、端口在听、登录态有效

# 3.2 注册为自托管 runner（标签 mini-e2e）
$env:RUNNER_TOKEN = "<Settings → Actions → Runners → New self-hosted runner 生成的令牌>"
powershell -ExecutionPolicy Bypass -File scripts/install-runner.ps1 -RepoUrl https://github.com/<owner>/<repo>
```

macOS 用 `./scripts/install-runner.sh https://github.com/<owner>/<repo>`（令牌同样走 `RUNNER_TOKEN`）。

装完在仓库 **Settings → Variables** 设 `MINI_API_BASE_TEST`（测试环境接口地址，例如
`https://api-test.example.internal/v1`），然后手动触发一次 `mini-e2e`。

### 3.1 服务端口配置

开发者工具「设置 → 安全设置」里开启**服务端口**（HTTP 端口，默认 9420；`scripts/lib/devtools.mjs`
会从 `User Data/<profile>/Default/.ide` 读实际端口）。自动化端口默认 **9420**，与订单写的
`cli auto --auto-port 9420` 一致；需要换端口时用 `--auto-port <端口>` 或 `WX_AUTO_PORT` 覆盖。

排查顺序：

```powershell
# 端口有没有人听
Test-NetConnection 127.0.0.1 -Port 9420
# 手工以自动化模式拉起（IDE 未启动时也会顺带启动它）
& "<安装目录>\cli.bat" auto --project miniprogram --auto-port 9420
# 只看登录态
& "<安装目录>\cli.bat" islogin
```

### 3.2 登录态与续期

- 登录态属于**物理账号 + 这台机器**，有效期由平台决定；过期后 `cli islogin` 返回 `{"login":false}`。
- 续期：打开开发者工具主窗口 → 左下角头像 → 重新扫码登录；成功后 `cli islogin` 恢复 `true`，
  不需要重启 runner 服务。
- 建议：把「每周一 09:00 在开发者工具里确认一次登录态」写进值班表；或让 `mini-e2e` 的失败告警
  直接派给当天值班人（门禁失败会在 job 日志首行打出 `登录态` 字样）。
- 门禁失败**不会**自动跳过用例：job 直接失败并告警，不会出现「没跑=通过」。

## 4. CI 接入

`mini-e2e.yml`：`runs-on: [self-hosted, mini-e2e]`，`schedule` 每天 18:00 UTC（次日 02:00 UTC+8）
+ `workflow_dispatch`。步骤：检出 → Node 20 → `npm ci` → `node scripts/run-mini-e2e.mjs` →
汇总 → 上传 `artifacts/latest`（JUnit、失败截图、run-record）→ 失败告警。

`mini-nightly-summary.yml`：在 ubuntu-latest 上独立运行（**不依赖执行机**），用 `gh` 找到最近一次
已完成的 `mini-e2e` 运行、下载产物、跑 `scripts/summary.mjs`，把 Markdown 表写进 job summary：

| 场景 | 汇总表状态 | summary.mjs 退出码 | workflow 结果 |
| --- | --- | --- | --- |
| 26 小时内全部用例通过 | 通过 | 0 | 绿 |
| 有用例失败 / 门禁失败（无论多久之前） | 失败 | 1 | 红 |
| 最近一次通过但记录超过 26 小时 | 需重跑 | 1 | 红（过期不能冒充当前状态） |
| 执行机离线、完全没有产物 | 未执行 | 2 | 黄（只告警，不冒充通过） |

## 5. 本地跑一遍（不接 CI 也能复现全部证据）

```powershell
$env:MINI_API_BASE = "https://api-test.example.internal/v1"
$env:MINI_ENV_NAME = "test"
$env:MINI_RUN_TAG  = "run-manual-1"
node scripts/run-mini-e2e.mjs --project miniprogram      # 门禁 + 注入 + Jest
# 换真实项目：$env:WX_PROJECT_PATH = "D:\work\real-miniprogram"; node scripts/run-mini-e2e.mjs
node scripts/show-results.mjs --input artifacts/latest     # 看 JUnit 与运行记录
node scripts/summary.mjs --input artifacts/latest          # 通过/失败/未执行
node --test tests/unit                                     # 汇总判定单元测试
node scripts/capture-evidence.mjs                          # 一键重跑全部取证并落盘 docs/checks
```

反向对照（验证失败截图确实会生成）：

```powershell
node node_modules/jest/bin/jest.js --config e2e/jest.negative.config.cjs --runInBand --ci
```

## 6. 失败路径与错误文本

| 场景 | 复现命令 | 退出码 | 错误文本（截断） |
| --- | --- | --- | --- |
| 登录态失效 | 受控 CLI 替身返回 `login=false`：`WX_DEVTOOLS_CLI=tests/fixtures/fake-devtools/fake-cli.bat`、`FAKE_LOGIN=0` | 5 | `微信开发者工具登录态失效（cli islogin 返回 login=false）` |
| 端口未开 | `node scripts/preflight.mjs --auto-port 9431 --no-launch` | 4 | `微信开发者工具服务端口未开启（自动化端口 9431 未监听，且本次禁止自动拉起）` |
| 执行机离线 | `node scripts/summary.mjs --input tests/fixtures/summary/offline-empty` | 2 | 汇总表 `小程序 e2e（mini-e2e）｜未执行｜无运行记录（执行机离线或 mini-e2e job 未产出产物）` |
| 结果过期 | `node scripts/summary.mjs --input tests/fixtures/summary/stale` | 1 | 汇总表 `需重跑｜最近一次结果已过期（43.0 小时前，阈值 26 小时），需重跑夜间任务` |

关于「登录态失效」的取证方式：物理账号在这台机器上是真实登录的，强行登出会破坏执行机本身，
所以用一个**只实现 `islogin` / `auto` 的受控 CLI 替身**（`tests/fixtures/fake-devtools/`）返回
`{"login":false}`，走的是同一份 `scripts/preflight.mjs` 判定代码与同一条 job 链路；替身不启动
开发者工具、不写端口文件。真实执行机上把 `WX_DEVTOOLS_CLI` 去掉即回到真 CLI。

## 6.1 离线复现（不需要开发者工具）

没有装开发者工具、没有登录态的机器（评审、CI 之外的沙箱）也能跑通同一条 job 入口：

```powershell
$env:MINI_API_BASE = "https://api-test.member-space-demo.invalid/v1"
$env:FAKE_LOGIN = "1"                    # 受控 CLI 替身返回 {"login":true}
npm run e2e:offline                      # = node scripts/run-mini-e2e.mjs --driver=stub
```

它与真实运行的差别只有两处，都在 fixtures 里、不改用例：

| 层 | 真实运行 | 离线复现 |
| --- | --- | --- |
| 开发者工具进程 | cli.bat + IDE + 已登录账号 | `tests/fixtures/fake-devtools` 受控 CLI（islogin/auto）+ 端口探测记为 skipped |
| automator | 连 ws://127.0.0.1:9420 | `jest.stub.config.cjs` 把 `miniprogram-automator` 映射到 `tests/fixtures/mock-automator`（固定页面模型） |

门禁、注入、Jest 用例、JUnit 报告、截图、run-record 都是同一份代码，只有驱动层被替换：

- 通过记录：`docs/evidence/offline-pass/`（JUnit 9 用例、`run-record.json`、`screenshots/member-card.png` 7988 字节 / 320x200 真 PNG）
- 失败记录：`docs/evidence/offline-fail/`（1 failed、exit 1、失败截图同为 7988 字节）
- 注入证据：`docs/checks/inject-diff.log`（注入前无 env.js、注入后 213 字节、业务源码 `git status` 为空）
- 原始日志：`docs/checks/offline-e2e.log`

stub 覆盖「页面渲染结果」这一层，不覆盖真机上的端口、登录态与渲染差异——这三类断言仍须在装了开发者工具的执行机上跑 `npm run e2e`。

两种模式在 `run-record.json` 里互斥，事后可核对某次结果到底跑在哪：

| 字段 | 真机 | 离线演练 |
| --- | --- | --- |
| `driver` | `real` | `stub` |
| `devtoolsSource` | `env:WX_DEVTOOLS_CLI` 或 `auto-detect` | `stub-driver` |
| `devtoolsPath` | `<devtools-cli>`（安装路径不落盘） | `tests/fixtures/fake-devtools/fake-cli.bat` |

同一命令只切换驱动时的解析结果见 `docs/checks/mode-detect.log`（`node scripts/mode-detect.mjs`）。

两种模式在 `run-record.json` 里互斥，事后可核对某次结果到底跑在哪：

| 字段 | 真机 | 离线演练 |
| --- | --- | --- |
| `driver` | `real` | `stub` |
| `devtoolsSource` | `env:WX_DEVTOOLS_CLI` 或 `auto-detect` | `stub-driver` |
| `devtoolsPath` | `<devtools-cli>`（安装路径不落盘） | `tests/fixtures/fake-devtools/fake-cli.bat` |

同一命令只切换驱动时的解析结果见 `docs/checks/mode-detect.log`（`node scripts/mode-detect.mjs`）。

## 7. 实测结果（本机 Windows，Node 20 为 workflow 指定版本；实测机为 v22.22.2）

| 项 | 实测值 | 证据 |
| --- | --- | --- |
| 门禁 | PASS，服务端口 10086、自动化端口 9420、`login=true` | `docs/checks/preflight-ok.log` |
| Jest 用例（真机） | 9 条全部通过，0 失败，JUnit time 14.652s | `docs/checks/e2e-run.log`、`docs/evidence/junit.xml` |
| job 全链路（真机） | exit=0，17.4s，`driver=real`，截图 0（无失败） | `docs/checks/junit-evidence.log` |
| 构建注入 | `env.js` 212 字节，页面断言 `apiBase` 与注入值一致 | `docs/checks/e2e-run.log` |
| 失败截图 | 反向对照 1 条失败 → 生成 58394 字节 PNG + JUnit failure | `docs/checks/negative-failure.log`、`docs/evidence/screenshots/` |
| 登录态失效 | exit=5，含「登录态」 | `docs/checks/ac2-login-expired.log`、`ac2-job-login-expired.log` |
| 端口未开启 | exit=4 | `docs/checks/ac2-port-closed.log` |
| 离线汇总 | `未执行`，exit=2 | `docs/checks/ac3-offline-summary.log` |
| 汇总单元测试 | 7 通过 0 失败（含 stale+failed / stale+passed / fresh+failed / empty） | `docs/checks/unit-tests.log` |
| 离线端到端（stub 驱动） | 9 通过 0 失败，JUnit 9 用例 1727 字节，截图 7988 字节 | `docs/checks/offline-e2e.log`、`docs/evidence/offline-pass/` |
| 模式区分 | `driver=real/devtoolsSource=env:WX_DEVTOOLS_CLI` 与 `driver=stub/devtoolsSource=stub-driver` 两行解析结果 | `docs/checks/mode-detect.log`、两份 run-record.json |

日志中的本机绝对路径统一脱敏为 `<repo>`，命令行、时间戳与输出其余内容未改。

## 8. 换到真实小程序

1. `--project`（或环境变量 `WX_PROJECT_PATH`）指向真实小程序目录（含 `project.config.json`，appid 用真实项目自己的）；
2. `e2e/mini/` 用例按页面元素改写，保留 `step()` 包裹以获得失败截图；
3. 真实小程序的接口地址同样只从 `MINI_API_BASE` 注入，业务代码读 `getApp().globalData.env.apiBase`；
4. 打包体积/小程序 appid 差异不影响本链路（appid 写在 `miniprogram/project.config.json`）。

## 9. 已知限制

- 开发者工具必须运行在有图形界面的机器上；纯 Linux 容器跑不了（这也是要自托管执行机的原因）。
- 截图由 `miniprogram-automator` 的 `screenshot` 产出；开发者工具本身没有录屏导出能力，本仓库未附视频。
- runner 注册、Actions 触发属于执行机侧动作，需在目标仓库的管理员权限下执行，本仓库只提供脚本与
  workflow；本机取证用的是同一条脚本链路（`run-mini-e2e.mjs`）而不是托管的 Actions 运行。
- 夜间汇总的 26 小时窗口是经验值：每日跑一次时，昨天的产物不会冒充今天的通过（判「需重跑」而不是「未执行」）。
- 离线复现用 `--driver=stub`，产物里的 `driver="stub"` 标明它是演练记录；真机记录是 `driver="real"`，两者在 run-record 里不会混淆。
