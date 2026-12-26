# 验证记录

> 验证环境：Windows，Node.js v24.15.0，npm 11.12.1，Microsoft Edge（Chromium）无头模式。日期：2026-12-27。
>
> 验证对象：`final-sprint` v0.1.0 生产构建（`npm run build` → `dist/`）。

## 结果总览

| 项目 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 单元测试 | `npm test`（Vitest） | 66 / 66 通过 |
| 类型检查 | `npm run typecheck` | 通过 |
| 生产构建 | `npm run build` | 通过；Service Worker precache 25 entries |
| 浏览器端到端 | `npm run test:e2e`（6 组场景，见下） | 全部通过，所有场景 `ERRORS: []` |
| 生产依赖审计 | `npm audit --omit=dev` | 0 项 |
| 全量依赖审计 | `npm audit` | 4 项 moderate，均在构建工具链内；生产运行时 0 项 |
| 离线 PWA | `e2e-offline.mjs` | Service Worker 激活并接管；断网重载首页、载入示例、进入作答均通过 |
| 子路径部署 | 本地静态服务器挂载 `/final-sprint/` 后离线重载 | Service Worker scope 为 `/final-sprint/`；离线首页与示例题库均正常 |

## 单元测试范围（10 个测试文件，另有 `tests/helpers.ts`）

- `grading.test.ts`：单选、多选（全对/部分正确/错误）、判断、填空归一化与多可接受答案、未答不计分。
- `questionState.test.ts`：错题状态流转、错误次数累计、订正/重新待订正、部分正确作为错误事件、背题自评不改正确率/订正状态、掌握标记与自评交互。
- `selection.test.ts`：顺序练习、背题模式、完全掌握过滤、包含开关、章节范围、跳过/待补全剔除、重组卷选题范围。
- `stats.test.ts`：累计正确率、已复习进度、按科目/章节统计、错题频次。
- `repository.test.ts`：Dexie repository 层（`fake-indexeddb`）——建科目/章节/题目、更新、删除、保存作答、错题统计、草稿、重组卷快照与重做写回、备份恢复。
- `importText.test.ts`：题号/题型标题分段、行内选项与答案拆分、答案推断、图片占位。
- `importSheet.test.ts`：Excel/CSV 表头识别、模板生成、题型/答案规范化。
- `importCommit.test.ts`：导入校验、重复跳过/覆盖保留学习数据/全部保留、待补全草稿与章节懒创建。
- `importPptx.test.ts`：PPTX 文本与图片顺序提取。
- `importPdfText.test.ts`：PDF 文本按题分段、跨行续行、选项与答案整理。

> 另有 OCR、DOCX、PDF 整合链路依赖真实浏览器文件 API，已通过类型检查/生产构建，但未纳入可重复的自动化准确率评测（见「未自动化覆盖」）。

## 浏览器端到端场景（Playwright，Edge/Chromium）

每个 `e2e-*.mjs` 使用独立浏览器上下文（互不共享 IndexedDB），因此不会污染真实用户数据。

1. **`e2e-flow.mjs` — 顺序练习 → 错题本 → 重组卷 → 重做订正**
   - 载入示例题库，选择「计算机基础」4 题，开始顺序练习；
   - 第 1 题单选题按 `B` 错误提交 → 反馈显示「已记入错题本，错误次数 +1」；
   - 第 2、3 题填空输入 `8`、`10`，第 4 题判断选 `A` → 全对；
   - 结果页 75%：全对 3、错误 1、跳过 0，逐题回顾含错误答案/正确答案/解析；
   - 错题页共 1 道待订正，错误次数 1；
   - 「重组一份错题卷」生成 1 题试卷，详情页含快照说明与重做记录空状态；
   - 「重做这张卷」进入 EXAM MODE 延迟判分会话，答 `A` 交卷 → 100%；
   - 回到错题本：0 道待订正、1 道已订正，累计错误次数仍为 1。
2. **`e2e-recite.mjs` — 背题模式与「百分百会」**
   - 选择「数据结构」4 题，切换背题模式并开始；
   - 初始不显示答案，按 `Space` 后显示正确答案、解析与三个自评；
   - 第 1 题按 `3 百分百会` → 提示并自动下一题；第 2 题按 `2 不会`；第 3、4 题按 `1 会`；
   - 背题结果页：1 百分百会、2 会、1 不会，不显示正确率；
   - 返回练习设置：数据结构可练数由 4 → 3，提示「当前范围内有 1 道已完全掌握……」，按钮「开始练习 · 15 题」；错题本保留 1 道不会的题。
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
5. **`e2e-mobile.mjs` — 390×844 移动视口**
   - `isMobile` + `hasTouch`，首页、题库、练习设置、作答、作答反馈、错题本、数据与设置、导入共 8 个页面；
   - 逐页 `document.documentElement.scrollWidth === innerWidth === 390`，无横向溢出；截图人工目检导航、顶栏、卡片与反馈布局。
6. **`e2e-offline.mjs` — 离线 PWA**
   - 首次联网打开 → `navigator.serviceWorker.ready`：Service Worker `activated`、`controller: true`；
   - 进入离线模式 → 重新加载首页成功 → 点击「先载入示例题库看看」成功 → 进入练习并显示题卡与「保存并退出」；
   - 全程无 console error / pageerror。

## 额外验证

- **子路径托管**：用独立静态服务器把 `dist/` 挂在 `http://127.0.0.1:4190/final-sprint/`（模拟 GitHub Pages 项目站点）。首次加载后 Service Worker scope 正确为 `/final-sprint/`；断网重载、载入示例题库均成功。
- **视觉检查**：人工查看了桌面首页、题库、导入预览/完成、练习设置、作答反馈、背题、结果页、错题本、重组卷详情、数据与设置，以及移动端首页/题库/练习/反馈/错题本等截图；期间发现并修复了移动端题库双列横向溢出、会话页标题重叠、错题筛选原生按钮样式等布局问题。

## 未自动化覆盖 / 已知边界

- 真实教师资料的 OCR、扫描 PDF、复杂 Word/PPT 的识别准确率没有固定基准；应用把不可靠识别降级为「整图占位 / 待补全」，并要求在预览中确认。建议用你自己的资料先小批量验证。
- 仅对 Microsoft Edge（Chromium）做了本轮自动化与目检；Safari/Firefox/移动端真机安装提示未逐一验证。
- PWA 安装提示与不同浏览器的「清除站点数据」行为由浏览器决定，未做自动化。
- 打印 / 另存为 PDF 依赖浏览器打印引擎，本轮只验证了打印视图路由与界面（未对系统打印对话框做自动化）。
- 4 项 moderate 依赖提示位于构建期工具链（`vite-plugin-pwa` 的 `workbox-build` → `glob` / `minimatch`），不随应用发给浏览器；需等待上游兼容升级，未用 `npm audit fix --force` 强行降级。

## 复现

```bash
npm install
npm test
npm run typecheck
npm run build
npm run test:e2e
```

`npm run test:e2e` 会先构建，再启动 preview（默认 `127.0.0.1:4173`），依次运行 6 组脚本；截图、下载样例和日志输出到被 Git 忽略的 `artifacts/`。若 4173 端口已被其他进程占用，请先停止那个 preview 再运行。
