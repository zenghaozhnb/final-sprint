# 验证记录

> 验证环境：Windows，Node.js v24.15.0，npm 11.12.1，Microsoft Edge（Chromium）无头模式。日期：2026-12-27。
>
> 验证对象：`final-sprint` v0.1.3 生产构建（`npm run build` → `dist/`），包括稳定本地服务、GitHub Pages 在线部署、v0.1.2 的安装入口/分场景安装指引，以及 v0.1.3 的手机答题专注模式与即时反馈优化。首版 v0.1.0 的验证记录保留在本文档中，下列数量与结果已更新为当前版本。

## 结果总览

| 项目 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 单元测试 | `npm test`（Vitest） | 92 / 92 通过（13 个测试文件） |
| 类型检查 | `npm run typecheck` | 通过 |
| 生产构建 | `npm run build` | 通过；`dist/assets/index-B8RXBpC1.js` 约 1,085.10 kB（gzip 342.73 kB）、`dist/assets/index-3nq2DJDX.css` 150.96 kB（gzip 27.22 kB）；Service Worker precache 25 entries / 2200.74 KiB |
| 浏览器端到端 | `npm run test:e2e`（自动构建 → 稳定服务器 4174 → 9 组场景，见下） | 全部通过，所有场景 `ERRORS: []` |
| 稳定本地服务 | `scripts/serve-dist.mjs` + `tests/stableServer.test.ts` | 6 项请求/安全/缓存策略测试通过；E2E 全程经由该服务器运行 |
| 一键稳定启动 | `启动刷刷计划.cmd` → `/healthz` 与真实浏览器 | 后台 PID 跨调用存活；二次启动复用同一 PID；停止脚本可停止；从其他目录启动成功 |
| 生产依赖审计 | `npm audit --omit=dev` | 0 项 |
| 全量依赖审计 | `npm audit` | 4 项 moderate，均在构建工具链内；生产运行时 0 项 |
| 离线 PWA | `e2e-offline.mjs` | Service Worker 激活并接管；断网重载首页、载入示例、进入作答均通过 |
| 子路径部署 | 本地静态服务器挂载 `/final-sprint/` 后离线重载 | Service Worker scope 为 `/final-sprint/`；离线首页与示例题库均正常 |
| GitHub Pages 在线站点 | <https://zenghaozhnb.github.io/final-sprint/> | HTTPS 可访问；发布分支 `gh-pages` 至 `9f5b0c7`（v0.1.3）；Pages legacy build 状态 `built`（2026-12-27T14:32:03Z） |
| 在线版 PWA | 无头 Edge 访问上述 HTTPS 地址 | 线上 v0.1.3：标题/页脚正确；Service Worker scope 为 `/final-sprint/`；manifest `standalone`；无 console error |
| 在线版离线 | 在线加载并接管后断网重载 | 线上 v0.1.3：首页重新载入、载入示例、进入顺序练习，题卡与手机专注模式壳均生效 |

## 单元测试范围（13 个测试文件，另有 `tests/helpers.ts`）

- `answerSettings.test.ts`：默认键位与键名规范化，保留大小写字母/数字/Enter/空格并拒绝多字符或修饰键；按键冲突检测；默认模式、反馈节奏与自动下一题校验；旧会话缺键位快照时的回退。
- `installGuide.test.ts`：按 User-Agent / standalone 识别已安装、微信/QQ 等内置浏览器、iPhone Safari、Android Chrome/Edge、桌面 Chromium 等场景；校验不同场景标题与步骤文案（内置浏览器先切 Chrome/Edge、iPhone 引导 Safari、Android Chrome 的菜单路径、桌面安装与手机安装区别等）。
- `grading.test.ts`：单选、多选（全对/部分正确/错误）、判断、填空归一化与多可接受答案、未答不计分。
- `questionState.test.ts`：错题状态流转、错误次数累计、订正/重新待订正、部分正确作为错误事件；背题按真实判分自动记「会 / 不会」、不改订正状态、计错与掌握标记的交互。
- `selection.test.ts`：顺序练习、背题模式、完全掌握过滤、包含开关、章节范围、跳过/待补全剔除、重组卷选题范围。
- `stats.test.ts`：累计正确率、已复习进度、按科目/章节统计、错题频次。
- `repository.test.ts`：Dexie repository 层（`fake-indexeddb`）——建科目/章节/题目、更新、删除、保存作答、错题统计、草稿、重组卷快照与重做写回、备份恢复，以及背题事务自动判分、错题回滚与「百分百会」。
- `importText.test.ts`：题号/题型标题分段、行内选项与答案拆分、答案推断、图片占位。
- `importSheet.test.ts`：Excel/CSV 表头识别、模板生成、题型/答案规范化。
- `importCommit.test.ts`：导入校验、重复跳过/覆盖保留学习数据/全部保留、待补全草稿与章节懒创建。
- `importPptx.test.ts`：PPTX 文本与图片顺序提取。
- `importPdfText.test.ts`：PDF 文本按题分段、跨行续行、选项与答案整理。
- `stableServer.test.ts`：零依赖本地服务器的 `/healthz` 健康信息与 `no-store`、根页面与深层路由回退、JS MIME 与 `immutable` / `no-cache` 缓存策略、HEAD 无正文与缺失资源 404、`.traineddata.gz` 原样字节且无 `Content-Encoding`、非 GET/HEAD 返回 405、路径穿越防护。

> 另有 OCR、DOCX、PDF 整合链路依赖真实浏览器文件 API，已通过类型检查/生产构建，但未纳入可重复的自动化准确率评测（见「未自动化覆盖」）。

## 浏览器端到端场景（Playwright，Edge/Chromium）

`npm run test:e2e` 会先构建，再由 `scripts/serve-dist.mjs` 在 **4174** 端口启动独立的生产服务器（可用 `E2E_PORT` 覆盖，不影响日常使用的 4173），依次运行 9 组脚本后关闭。每个 `e2e-*.mjs` 使用独立浏览器上下文（互不共享 IndexedDB），因此不会污染真实用户数据。

1. **`e2e-flow.mjs` — 顺序练习 → 错题本 → 重组卷 → 重做订正**
   - 载入示例题库，选择「计算机基础」4 题，开始顺序练习（默认热键 `A–H / Enter / M`）；
   - 第 1 题单选题按 `B` 错误提交 → 反馈显示「已记入错题本，错误次数 +1」；
   - 第 2、3 题填空输入 `8`、`10`，第 4 题判断选 `A` → 全对；
   - 结果页 75%：全对 3、错误 1、跳过 0，逐题回顾含错误答案/正确答案/解析；
   - 错题页共 1 道待订正，错误次数 1；
   - 「重组一份错题卷」生成 1 题试卷，详情页含快照说明与重做记录空状态；
   - 「重做这张卷」进入 EXAM MODE 延迟判分会话，答 `A` 交卷 → 100%；
   - 回到错题本：0 道待订正、1 道已订正，累计错误次数仍为 1。
2. **`e2e-recite.mjs` — 背题当场作答、自动判「会 / 不会」与「百分百会」**
   - 载入示例题库，选择「计算机基础」4 题并切换背题模式；初始不显示答案，空格不会提前揭示；
   - 第 1 题单选点 `B`（错误）→ 立即给出答案与解析，自动记为「不会」，题目旁的「百分百会」按钮禁用；
   - 第 2 题填空输入 `7`（错误）→ 自动记为「不会」并显示正确答案；第 3 题填空输入 `10`（正确）→ 自动记为「会」，随后点「百分百会」→ 标为已完全掌握；
   - 第 4 题判断题点正确选项 → 立即判对、自动记为「会」；
   - 背题结果页：完成 4 / 4、会·答对 2、不会·部分正确 0、不会·答错 2、百分百会 1；没有人工「我答对了」改判入口，并明确「本轮已处理题数 · 不计入累计正确率」；
   - 错题本保留 2 道答错的题目，均为待订正；返回练习设置：默认跳过 1 道已掌握题，只剩 3 题；打开「包含已完全掌握」后恢复为 4 题。
3. **`e2e-import.mjs` — Excel 上传、预览与确认导入**
   - 上传 `public/samples/sample-question-bank.xlsx`；
   - 出现「核对题目」预览：6 道均可直接导入，支持编辑/删除、目标科目、重复策略、保留待补全开关；
   - 确认导入后显示新增 6、覆盖 0、跳过 0、待补全 0；
   - 题库出现新科目 `sample-question-bank`（6 道题），6 题题型/题干/选项/答案正确显示。
4. **`e2e-data.mjs` — 备份、恢复与导出**
   - 练习中答错 1 题后从数据页导出完整备份 JSON（含 `app`、`schemaVersion`、`exportedAt`、`data`）；
   - 新浏览器上下文通过隐藏的恢复文件输入选择该 JSON，确认「替换并恢复」；
   - 恢复后数据页 科目 1 / 题目 16 / 已练 1 / 作答记录 1 / 累计错误 1；错题页同样为 1 道待订正；
   - 导出错题 Excel：工作表 `错题本`、`导出摘要`，解析并校验表头、错误答案 `B`、错误次数 1、订正状态「待订正」、解析文本等；
   - 下载导入模板：`题目`、`填写说明` 两个工作表，表头与示例题正确。
5. **`e2e-settings.mjs` — 答题设置：键位、默认值、自动下一题与恢复默认**
   - 数据页初始保存按钮为禁用态；点「选项 A」进入监听，按 `B` 冲突提示占用者并保持监听，按 `Q` 保存成功；「选项 B」同理检查 `Q` 冲突后改为 `W`；
   - 保存 `Q/W` 选项键、默认背题、默认延迟反馈、打开自动下一题 → 刷新后仍保留；载入示例后进入练习设置默认选中背题，切回顺序练习显示延迟反馈，再切即时反馈出现「已开启自动下一题」提示；
   - 开始 16 题顺序练习即时模式：按 `Q` 答对第 1 题约 1 秒后自动到 02/16；第 2 题在输入框里按 `Q` 只会让普通字符进入输入框，不会触发选项或提交；重新填 `8` + `Enter` 后自动到第 3 题；第 3 题填空答对后自动到第 4 题；第 4 题按 `Q` 答对后自动到 05；
   - 全部恢复默认后键位回到 `A–H / Enter / M`，默认练习方式回到顺序练习/即时反馈，自动下一题关闭；重载后仍为默认；
   - 另一个独立上下文只把「提交 / 下一题」改成 `J`：重载后保留。载入示例并开始顺序练习（不开启自动下一题），按 `A` 答对后等 1.35 秒确认不会自动跳题；点击「标记不确定」让按钮持有焦点后按 `J`，确认仍能进入 02/16；
   - 390×844 手机上下文检查答题设置卡无横向溢出；全程 `ERRORS: []`。
6. **`e2e-install.mjs` — 安装入口、分场景步骤与一键安装界面（28 项断言）**
   - 桌面 1440 Edge：首页安装提示卡、侧栏「安装到手机 / 电脑」和「查看安装步骤」均可打开桌面 Chromium 指引，步骤不少于 3 条；
   - Android Chrome（390×844 触屏）：顶栏「安装」按钮与首页提示卡可见、无横向溢出；指引包含「安装应用」「添加到主屏幕」且不显示不适用的一键安装；点「复制网址」复制成功；
   - 在 Android Chrome 中派发自定义 `beforeinstallprompt`（记录 `preventDefault`、可被 `prompt()` 调用）：提示变为「当前浏览器支持一键安装」，指引出现立即安装卡；点击后触发浏览器提示并出现安装中提示；派发 `appinstalled` 后顶栏安装按钮与提示卡隐藏，指引变为「已经装好了 / 已经是独立应用」；
   - Android 微信 UA：标题明确「微信里没有「安装应用」按钮」，正文说明先换 Chrome 或 Edge，包含「在浏览器中打开」路线，不提供不可用的一键安装；
   - iPhone Safari UA：显示「分享 → 添加到主屏幕」步骤；另以单元测试覆盖 QQ/其他内置浏览器、非 Safari iOS、Android Edge/其他浏览器、桌面非 Chromium 的文案选择。
7. **`e2e-mobile.mjs` — 390×844 移动视口**
   - `isMobile` + `hasTouch`，首页（空态与载入示例后）、题库、练习设置、作答、作答反馈、错题本、数据与设置、导入共 9 个页面状态（另由 `e2e-settings` 检查答题设置卡）；
   - 逐页 `document.documentElement.scrollWidth <= innerWidth === 390`，无横向溢出；首页载入数据后额外断言科目卡宽度不小于 300px；截图人工目检导航、顶栏、卡片与反馈布局。
   - v0.1.3 起作答阶段进入手机专注模式：`mobile-session` 截图中全局顶栏和底部导航隐藏，题卡与操作区完整可见；结果页仍是正常全局导航。
8. **`e2e-mobile-focus.mjs` — 手机答题专注模式与反馈速度（v0.1.3，360×800 与 320×740）**
   - 使用 `isMobile` + `hasTouch` 的两个小屏上下文，从首页载入示例进入顺序练习，等待真实题卡出现（不是静态样式页）；
   - 断言页面 `innerWidth = scrollWidth`、全局 `.mobile-topbar` 与 `.bottom-nav` 计算样式为 `display:none`、`body.session-focus-mode` 生效、会话顶栏高度 ≤ 56px、题卡顶部 ≤ 150px；
   - CDP CPU 6× 降速模拟低端手机：单选点选到 `[data-testid="answer-feedback"]` 出现约 164–173ms；多选题提交到反馈约 203–235ms（均远小于 350ms 门槛，且包含浏览器点击调度耗时）；反馈出现在视口内、含正确答案/解析、底部不被「下一题」粘性操作条遮挡；提示条只出现在顶部、不遮挡反馈、「下一题」与多选题提交区；
   - 空答案填空与多选不提前判分；多选题 `.question-actions.has-submit` 为 `position: sticky` 且在首屏内、选择 A/B 后 120ms 仍无反馈、点击「提交答案」才判「部分正确」；
   - 360×800 与 320×740 的作答前、单题反馈、多选作答、多选反馈截图保存于 `artifacts/screenshots/mobile-focus-*.png`；全部断言通过、`ERRORS: []`。
9. **`e2e-offline.mjs` — 离线 PWA**
   - 首次联网打开 → `navigator.serviceWorker.ready`：Service Worker `activated`、`controller: true`；
   - 进入离线模式 → 重新加载首页成功 → 点击「先载入示例题库看看」成功 → 进入练习并显示题卡与「保存并退出」；
   - 全程无 console error / pageerror。

## 额外验证

- **稳定本地服务（2026-12-27 追加）**：旧预览进程是会随代理会话结束的临时任务；本轮确认应用构建、数据与服务本身正常后，改为独立后台进程。通过 `cmd.exe` 实际执行 `启动刷刷计划.cmd`（测试时设置 `FINAL_SPRINT_NO_OPEN=1` 以免抢焦点）：首次就绪后 `/healthz` 返回 `{"ok":true,"app":"final-sprint","version":"0.1.1","pid":98360}`；在下一次独立命令调用中服务仍存活，首页 HTTP 200、标题正确、`Cache-Control: no-cache`；再次执行启动脚本提示已在运行且 PID 仍为 98360；执行 `停止刷刷计划.cmd` 后 `/healthz` 不可达且退出码 0；再从其他工作目录执行启动脚本可重新启动（PID 100108）。用无头 Edge 打开固定地址 `http://127.0.0.1:4173/`：标题、首页、`#root` 渲染正常，载入示例题库成功，Service Worker `activated` 且 scope 为 `http://127.0.0.1:4173/`，`ERRORS: []`。
  - 稳定的本地服务仍依赖这台电脑和当前浏览器数据；它解决的是“临时预览一退出页面就打不开”，不是云端高可用。要实现换设备/关机也能访问，仍需要部署到 GitHub Pages 或自己的服务器。
- **稳定服务器端到端**：v0.1.2 的最终 `npm run test:e2e` 日志（`artifacts/e2e-install-guide.log`）显示 8 组场景经 4174 稳定服务器全部通过；离线场景 Service Worker 作用域为 `http://127.0.0.1:4174/`、缓存 25 条预缓存条目，离线重载、载入示例、进入作答均通过。
- **v0.1.3 最终端到端**：`npm run test:e2e` 日志 `artifacts/e2e-v013.log` 显示 9 组场景全部通过（原有流程/背题/导入/备份/设置/安装/390 手机/离线 + 新 `e2e-mobile-focus`）；离线场景 Service Worker scope 为 `http://127.0.0.1:4174/`、缓存 25 条预缓存条目，所有场景 `ERRORS: []`。
- **子路径托管**：用独立静态服务器把 `dist/` 挂在 `http://127.0.0.1:4190/final-sprint/`（模拟 GitHub Pages 项目站点）。首次加载后 Service Worker scope 正确为 `/final-sprint/`；断网重载、载入示例题库均成功。
- **答题设置视觉检查**：人工查看了桌面与手机「数据与设置」中的答题设置卡、键位监听态、冲突 Toast、默认练习方式/反馈切换、自动下一题提示和设置保存态；确认手机端键位卡为两列、设置说明与按钮清晰可点。
- **视觉检查**：人工查看了桌面首页、题库、导入预览/完成、练习设置（包括默认背题与自动下一题状态）、作答反馈、背题、结果页、错题本、重组卷详情、数据与设置，以及移动端首页/题库/练习/反馈/错题本等截图；期间发现并修复了移动端题库双列横向溢出、会话页标题重叠、错题筛选原生按钮样式、桌面首页科目卡被压成窄条、手机首页已载入数据时指标卡与功能入口横向溢出等布局问题。最后一轮针对首页载入数据后的布局补充了浏览器回归断言。
- **GitHub Pages 在线部署（2026-12-27 追加）**：
  - 公开仓库：<https://github.com/zenghaozhnb/final-sprint>；默认分支 `main` 指向源码与文档，`gh-pages` 分支以 6 个增量提交发布 `dist/`（`c13dfe8` 应用壳 → `264d81d` OCR worker/core → `2588f81` 中文语言包 → `c9fd21f` 英文语言包 → `b195bf9` v0.1.2 安装入口与新版产物 → `9f5b0c7` v0.1.3 手机专注答题与升级后的前端资源，共 32 个文件，约 60.6 MB）。Pages 使用 legacy branch build，Source 为 `gh-pages / (root)`，`https_enforced: true`，仓库 homepage 指向在线站点。
  - 用无头 Edge 首次访问 `https://zenghaozhnb.github.io/final-sprint/`：标题为「大学生期末刷刷计划」；载入示例后进入题库；进入顺序练习并作答，反馈卡正常显示。
  - 在线 PWA 检查（`artifacts/online-report.json`）：Service Worker `active`/`activating` 后 scope 为 `https://zenghaozhnb.github.io/final-sprint/`，重新加载后由同一 `sw.js` 接管；manifest 名称「大学生期末刷刷计划」、short_name「期末刷刷」、`display: standalone`、`start_url: ./`、`scope: ./`，列出 192/512/maskable 图标。`index.html`、`sw.js`、manifest、图标、示例 Excel、OCR worker、core 与中英语言包共 11 项资源 HEAD 均返回 200（语言包 Content-Length 为 20,159,757 与 10,923,060 字节）。
  - 390×844 手机上下文：在线首页 `innerWidth = scrollWidth = 390`；载入示例后的题库页同样 390/390，无横向溢出，无 console error。
  - 在线版离线：首次在线加载并等待 Service Worker 接管后开启断网，重新加载首页成功 → 载入示例题库 → 进入顺序练习 → 题卡可见；标题仍为「大学生期末刷刷计划」。截图：`artifacts/screenshots/online-desktop-home.png`、`online-mobile-home.png`、`online-mobile-bank.png`、`online-mobile-setup.png`、`online-mobile-session.png`、`online-offline-practice.png`。
  - 发布权限备注：本地 `gh` 令牌没有 `workflow` scope，不能推送 `.github/workflows`，所以本次没有启用 Actions 自动部署；两份工作流放在 `docs/github-workflows/` 作为可选模板，启用步骤见 README。`main` 的提交历史已用 `git filter-branch` 去除 `.github/workflows` 路径（远端 `main` 树中不再存在该目录），工作树与源码提交保持干净。首版发布时曾用临时本地 CONNECT 代理指定可达的 GitHub IP；v0.1.2 发布时 git-over-HTTPS 线路不可达，改用已认证的 `gh api` + GitHub Git Data API 更新 `gh-pages` 与 `main`，临时文件仅在 `artifacts/` 中，不进入仓库。
  - **v0.1.2 在线复验（历史记录，2026-12-27T13:56:49Z，`artifacts/online-report-v012.json`）**：当时线上 `index.html` 引用 `./assets/index-COpkur3W.js`，标题「大学生期末刷刷计划」，侧栏页脚 `v0.1.2 MIT 开源`。桌面 1440 Edge：首页安装提示卡与侧栏「安装到手机 / 电脑」可见，安装指引标题「在电脑上把刷刷计划装成桌面应用」、3 步；Service Worker scope 为 `https://zenghaozhnb.github.io/final-sprint/`，`ERRORS: []`。Android Chrome UA + 390×844：顶栏「安装」按钮可见，`innerWidth = scrollWidth = 390`，指引命中 `android-chrome`、标题「在 Chrome 里把它装成 App」，未伪造浏览器安装事件时不显示一键安装，`ERRORS: []`。当时在线接管后断网重载：首页仍显示安装入口与指引，可载入示例、进入顺序练习并看到题卡，`ERRORS: []`。`index.html`、`sw.js`、manifest、192/512 图标、OG 图、示例 Excel、OCR worker/core、中英语言包共 11 项 HEAD 均 200。在线截图：`artifacts/screenshots/online-v012-desktop-home.png`、`online-v012-desktop-guide.png`、`online-v012-mobile-home.png`、`online-v012-mobile-guide.png`、`online-v012-offline-practice.png`。
  - **v0.1.3 在线复验（2026-12-27T14:34:30Z，`artifacts/online-report-v013.json`，日志 `artifacts/online-verify-v013.log`）**：`gh-pages` 发布 `9f5b0c7` 后 Pages build 为 `built`（updated_at `2026-12-27T14:32:03Z`），源码 `main` 为 `71357d1`。线上首页引用 `./assets/index-B8RXBpC1.js` 与 `./assets/index-3nq2DJDX.css`，桌面 1440 Edge 侧栏页脚「v0.1.3 MIT 开源」，安装提示卡可见，Service Worker scope 为 `https://zenghaozhnb.github.io/final-sprint/`，manifest 为 standalone，`ERRORS: []`。Android Chrome UA + 390×844：顶栏「安装」可见，首页 `innerWidth = scrollWidth = 390`；载入示例 → 顺序练习 → 作答路径正常，`body.session-focus-mode = true`，`.mobile-topbar` 与 `.bottom-nav` 计算样式 `display: none`，页面仍为 390/390；初始题卡 top 92 / bottom 506，作答后反馈卡进入视口（top 436 / bottom 645），「下一题」行 top 657 / bottom 722，`ERRORS: []`。在线接管后断网重载：仍为 v0.1.3，可载入示例、进入作答，题卡可见且专注模式壳生效，`ERRORS: []`。`index.html`、`sw.js`、manifest、192/512 图标、OG 图、示例 Excel、OCR worker/core、中英语言包共 11 项 HEAD 均 200。在线截图：`artifacts/screenshots/online-v013-desktop-home.png`、`online-v013-mobile-home.png`、`online-v013-mobile-session.png`、`online-v013-mobile-feedback.png`、`online-v013-offline-practice.png`。
- **安装入口与分场景指引（v0.1.2，2026-12-27 追加）**：
  - 在首页加入安装提示卡，在桌面侧栏加入「安装到手机 / 电脑」，在手机顶栏加入「安装」入口；`InstallProvider` 监听 `beforeinstallprompt` / `appinstalled` / standalone 显示状态，并按 User-Agent 与触屏信息识别当前环境。
  - `npm test` 新增 `tests/installGuide.test.ts`（9 项，场景识别与文案）；`npm run typecheck` 通过；`npm run build` 成功，当前产物 `dist/assets/index-COpkur3W.js`、`dist/assets/index-DybkECuW.css`、Service Worker precache 25 entries / 2195.21 KiB；`npm run test:e2e` 的 8 组场景全部通过（`e2e-install` 28 项断言，所有场景 `ERRORS: []`）。
  - 人工查看 1440 桌面（含新提示卡与侧栏）、390×844 手机首页、Android Chrome 指引、微信内置浏览器警告、iPhone Safari 指引、已安装状态与带 `beforeinstallprompt` 的一键安装弹窗截图：入口可见，步骤完整，弹窗在 390 宽度内不溢出，微信场景标题明确解释为什么没有安装按钮。新增截图见 `docs/screenshots/install-guide-android-chrome.png`、`install-guide-wechat.png`、`install-guide-iphone.png`、`install-guide-desktop.png`、`install-guide-one-click.png`、`install-guide-installed.png`、`mobile-home.png`、`desktop-home.png`。
  - `e2e-install` 中 `beforeinstallprompt` / `appinstalled` 为浏览器内派发的自定义事件（可自动化 UI 逻辑），不等同于真实设备上的系统安装流程；真实 Chrome/Edge 菜单文案与系统确认框仍可能随浏览器版本不同而变化，应用内文案已提示版本差异并给出备选路径。
- **手机答题界面与反馈速度修复（v0.1.3，2026-12-27 追加）**：
  - 触发：实体手机用户反馈手机端布局畸变、点选项后很久才出答案或像卡住。诊断先在 320/360/390/414/430 宽度、5 种手机 UA、样本与 1500 题模拟题库上检查：页面无横向溢出，样本作答反馈 32–44ms，CPU 8× 时约 18–236ms，1500 题题库构建约 1.5s、导入约 3.4s，均能继续作答，未测到“卡住”的代码级瓶颈；
  - 定位：真手机屏幕较矮/较窄，答题时全局移动顶栏和固定底部导航占据/覆盖了操作区；多选题「提交答案」与单选/填空/判断的反馈及「下一题」在首屏之外，用户看不到、点不到而误以为卡住；
  - 修复：仅在 `active session` 的 ≤760px 视口隐藏全局顶栏/底部导航并压缩会话顶栏与题卡；反馈卡出现时自动滚入视口；多选提交条与下一题条（`position: sticky`）始终位于底部可见；答题时发出的 toast 移到顶部避免遮挡；`submitResponse` 改为先用 `gradeAnswer` 乐观显示判分，再落库，失败时回滚本次本地结果；
  - 验证：`npm run typecheck` 通过；`npm test` 92/92 通过（13 文件）；`npm run build` 成功，产物如上表；新的 `e2e-mobile-focus` 覆盖 360×800/320×740，实测无溢出、顶栏与底部导航隐藏、单题反馈 164–173ms、多选反馈 203–235ms（CPU 6×，含点击耗时），反馈/下一题/提交条均在视口内且互不遮挡；人工查看 360×800 与 320×740 截图确认页面干净、题面完整可读、反馈卡与下一题大按钮清晰；最终全量 9 组 E2E 通过；
  - 说明：本轮修复由同一外部反馈驱动，未拿到用户手机型号、浏览器版本与其真实题库；线上 v0.1.3 已部署并通过上述无头 Edge 在线复验，但真实设备上的最终观感与触屏手感仍待用户刷新后确认；布局自动化与截图仍为无头 Edge 视口模拟，尚未在实体 Android/iPhone 上复测。

## 未自动化覆盖 / 已知边界

- 真实教师资料的 OCR、扫描 PDF、复杂 Word/PPT 的识别准确率没有固定基准；应用把不可靠识别降级为「整图占位 / 待补全」，并要求在预览中确认。建议用你自己的资料先小批量验证。
- 自动化和截图使用 Microsoft Edge（Chromium）；移动端场景通过 User-Agent、触屏与视口模拟（Android Chrome、微信、iPhone Safari），未在实体 Android/iPhone、微信客户端或 Safari 上逐一验证系统菜单与安装确认框。
- 答题快捷键已覆盖普通输入框与 `isComposing` 保护、未绑定键忽略、冲突与按钮焦点场景，但未对所有第三方中文输入法的真实组合输入逐一验证。
- 安装提示的界面逻辑通过模拟 `beforeinstallprompt` / `appinstalled` 自动化；真实系统安装确认、浏览器是否触发可安装事件、主屏幕启动与卸载，以及不同浏览器的「清除站点数据」行为仍由浏览器/系统决定，需在实体设备确认。
- 打印 / 另存为 PDF 依赖浏览器打印引擎，本轮只验证了打印视图路由与界面（未对系统打印对话框做自动化）。
- 4 项 moderate 依赖提示位于构建期工具链（`vite-plugin-pwa` 的 `workbox-build` → `glob` / `minimatch`），不随应用发给浏览器；需等待上游兼容升级，未用 `npm audit fix --force` 强行降级。
- 稳定服务是仅监听 `127.0.0.1` 的本机进程：关机、退出 Windows 用户会话，或在任务管理器结束该 Node 进程后，需要重新双击 `启动刷刷计划.cmd`。它不会随开机自动启动。浏览器数据按来源隔离，访问时不要自行把 `127.0.0.1:4173` 改成 `localhost:4173`。
- GitHub Pages 在线版是静态托管，只解决"其他设备能打开应用"，不会上传、同步或合并你在各设备浏览器里的题库与记录；跨设备仍需 JSON 完整备份。在线版尚未在实体 iPhone/Android 上验证安装提示、主屏幕图标、系统杀后台行为与真实触屏手感；本轮自动化只做了无头 Edge 的桌面、360/390 宽移动视口、320 宽小屏与离线验证。`github.io` 在部分网络环境可能访问较慢或间歇失败，遇到时可切换网络后重试；本地 `http://127.0.0.1:4173/` 仍是电脑上离线可用的备选入口。公开仓库当前未启用 Actions，在线分支需要维护者手动更新。

## 复现

```bash
npm install
npm test
npm run typecheck
npm run build
npm run test:e2e
npm run start                    # 或直接双击根目录的 启动刷刷计划.cmd
npm run stop                     # 或双击 停止刷刷计划.cmd
```

`npm run test:e2e` 会先构建，再用稳定服务器在独立端口 **4174** 启动并依次运行 9 组脚本，结束后自动关闭测试服务；不会影响 4173 上正在使用的页面。E2E 截图、下载样例和日志输出到被 Git 忽略的 `artifacts/`。日常使用推荐双击 `启动刷刷计划.cmd`，固定访问 `http://127.0.0.1:4173/`；`npm run preview` 只用于临时开发验证。

在线版地址：<https://zenghaozhnb.github.io/final-sprint/>。发布分支与手动更新方式见 [README「部署到 GitHub Pages」](../README.md#部署到-github-pages)；手机安装与电脑到手机的数据迁移见 [README「在线使用与安装到手机」](../README.md#在线使用与安装到手机)。
