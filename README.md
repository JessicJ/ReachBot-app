# ReachBot

## 让 AI 一句话安装到 MAH

Mac 上已安装 [MAH](https://mah.bot/download) 时，把下面这句话发给能操作本机终端的 Codex、Claude Code 等 AI 助手。

```text
请按 https://github.com/JessicJ/ReachBot/blob/main/INSTALL.md 将 ReachBot 安装到我本机的 MAH，并验证安装结果。
```

核对项目来源和可能出现的升级提示，确认后在 MAH 侧栏选择 **ReachBot**。安装无需授权邮箱。

**[手动安装](https://github.com/JessicJ/ReachBot#install-manually)**　登录 MAH，在 **Open Existing Project → Repository Address** 中粘贴主仓地址 `https://github.com/JessicJ/ReachBot.git`。MAH 会自动获取本仓库的应用组件，无需单独导入。工作台需要 Node.js 24.22.1 或更新版本及 npm。

## 应用组件与开发说明

当前后端保留基础能力、官网资料、媒体发现、编辑部账本、投稿写作、受控提交、回信与一次跟进、启停预算、不可变日报和端到端受控验证。四页渠道工作台通过唯一适配层复用这些业务事实，日常界面为收件与待办、分发任务、产品与素材、设置。95 项建设目录、十一项历史及完整模拟验证能力保留在后端公开投影与验证入口，生产页面不再承载旧三页和工程建设面板。受控提交始终隔离。真实候选通过独立的 [Gmail 设置与授权](docs/gmail.md) 投递，默认关闭。

从顶栏新增或切换产品，填写官网、领域、受众和署名。进入「分发任务」的「发现真实渠道」，核对公开搜索词和市场后点击「立即发现」。展开媒体候选可查看原报道、查找并保存投稿入口、编辑草稿、标记已选中、跳过或已人工提交。官网同步和每日发现由 MAH 分别调度。关闭工作台后仍可执行，需 MAH 项目后台已登记且工作台服务运行。服务停止时，重启后每类只核对最新一次触发，已领取的任务不会重复执行。发现和保存候选不会触发投递。

在「设置」的「运行额度」中查看当前产品今天已用和剩余的调用次数，修改每日、每轮调用上限以及每轮搜索请求数和搜索时长后保存。用量按产品运行时区划分日期，降低限额不会清空历史。启用筛选后，搜索和重试会为入口核验与批量评分合计留出 2 至 9 次调用，多市场日程还会为后续市场留出次数。预留不提前扣费，只有实际发起调用才记入用量。剩余次数不足以完成搜索、核验和评分时，会显示额度不足。

公开查询与受控媒体日程独立。进入「产品与素材」采集当前官网，上传图片和视频。确认档案后，在「分发任务」发现市场和渠道，按渠道准备邮件、查看依据并审稿。需要发送时，在设置中连接 Gmail 并开启发信，核对邮件、附件和收件人后确认。收件页查收关联回复或取消跟进。可以新建和编辑多渠道分发任务，也可以手动归档表单回执。保存任务或归档回执不会自动发信或提交表单。四语界面与页签偏好仅保存于按项目隔离的浏览器偏好；业务状态不在浏览器中持久化。

需要 Node 24.22.1 或更新版本，无第三方依赖。建议使用专用、权限为 0700 的仓库外数据目录：

```sh
DOMORE_PROJECT_ID=your-project-id DOMORE_DATA_PATH=/private/application-data/domore/state.sqlite node src/server.mjs
node --test test/*.test.mjs
node scripts/build.mjs
```

服务只监听 `127.0.0.1`，默认端口 4317。可用 `PORT` 指定端口。配置保存后保持关闭；收件与待办、分发任务、产品与素材、设置四页共用同库只读状态，所有业务请求收口于唯一适配层；现有配置通过完整版本封套保存。业务历史及显式受控测试能力保留在后端及验证入口，生产界面不再承载旧建设详情面板。项目身份与数据库必须明确绑定，归属不明的旧库不会自动认领。两项定时任务默认关闭。手动采集和立即发现不启用日程。

构建输出默认 `dist`，可以重复执行，已有文件须与自身清单及摘要一致且无额外文件；自定义目录须为空，也可 `node scripts/build.mjs /path/to/new-artifact`。产物包含启动入口、页面、目录与摘要。构建 Git 程序可由 `MAH_GIT_EXECUTABLE` 注入；MAH 任务使用其绑定的 Git guard。发布适配器由独立脚本负责，构建本身不证明已经发布。

边界、接口和验证范围见 [基础验证说明](docs/foundation.md) 、[官网资料说明](docs/official-materials.md) 与 [媒体发现说明](docs/media-discovery.md) 、[去重与市场进度说明](docs/editorial-ledger.md) 、[投稿写作说明](docs/local-writing.md) 与 [发信与表单说明](docs/submission.md) 与 [回信与跟进说明](docs/reply-followup.md) 、[启停与预算说明](docs/run-control.md) 与 [日报说明](docs/daily-report.md)。

阶段08独立交付前检查：`node scripts/verify-profile.mjs submission-run-control`。该配置验证模拟和隔离开发边界，不代表正式启用、真实邮箱、自然触发或发布后R-01已通过。

阶段09独立交付前检查：`node scripts/verify-profile.mjs submission-daily-report`。按配置选择首页或历史位置，选择业务日期生成并查看已保存快照；旧日报不会随后续查收和账本更新而改写。新生成的过去日期报告明确标注生成时状态，不冒充过去已知的事实。日报不触发搜索、查收、模型调用或发送。

阶段10统一受控验收入口：`node scripts/verify-profile.mjs submission-controlled-acceptance`。九场景和十二项逐项依据见[端到端受控验收与能力矩阵](docs/controlled-acceptance.md)；开发受控结果、发布后运行、真实授权与正式开启分别记录。交付前配置完整覆盖九业务场景、四项隔离检查和受控定时；日报HTTP对账不代表浏览器观察。发布后 `submission-runtime` 使用独立只读入口，仅核对规范开发发布完整身份与产物、观察已有服务的固定GET接口；不执行受控场景或导入目标业务模块。当前自然记录缺少产生时发布身份，即使存在记录也明确未就绪（退出2），不继承历史R-01。

渠道运营实现与交付前验证边界见[四页工作台说明](docs/channel-operations.md)。专项入口：`node scripts/verify-profile.mjs channel-operations-source`。本步骤页面冒烟不替代后续独立四页、侧边栏入口或开发版整体验收。

在 Project Git 根目录运行源码项目入口：`npm --prefix components/app run project-entry -- --project-root /absolute/project/root --port 4317`。MAH 的“渠道运营”入口使用同一准备器，前台等待项目、源码和页面资源核验后退出，并在主窗口内部打开；不会打开系统浏览器。独立 Node 也可直接运行 `scripts/project-entry.mjs --project-root /absolute/project/root`。运行目录、端口、复用和失败恢复见[项目入口说明](docs/project-entry.md)。该入口从源码运行，不改变发布构建合同。
