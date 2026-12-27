# 大学生期末刷刷计划 · 实施计划

> 历史实施计划存档。文中的「背题自评 / 空格翻答案 / 1·2·3」是 v0.1.0 的初始实现；2026-12-27 已按用户新要求改为「背题同样直接作答、自动判对错，题目旁提供百分百会按钮」。当前规则以 [修订后的设计定稿](../specs/2026-12-27-final-sprint-design.md) 与 README 为准。

**Goal:** 交付可离线使用、可安装、可开源的刷题 PWA，完整实现设计定稿的及格线与增强项。

**Architecture:** React + TypeScript + Vite 单页应用；HashRouter 适配静态托管；Dexie/IndexedDB 本地优先；纯函数领域层（判分、状态、统计、解析）与 UI/仓储分离；PWA 预缓存静态资源，OCR 资源本地按需加载。

**Tech Stack:** React 19、Vite、TypeScript、Dexie、xlsx、mammoth、JSZip、pdfjs-dist、tesseract.js、lucide-react、Vitest、Playwright（本机 Edge）。

---

### 任务 1：基建与设计系统
- 初始化 `final-sprint` 仓库、package.json、tsconfig、vite 配置、PWA manifest。
- 建立样式令牌、全局布局、图标、Toast/Modal 等基础组件。
- 验收：`npm run build` 空壳通过。

### 任务 2：领域纯逻辑（先测后写）
- `src/lib/grading.ts`：归一化、判分、答案格式化。
- `src/lib/questionState.ts`：作答写回/回滚、背题三档、掌握与订正状态。
- `src/lib/stats.ts`：总览、分科、章节、七日活跃、错题排行。
- `src/lib/selection.ts`：常规练习/背题库筛选与错题组卷池。
- 先写 Vitest 失败测试，确认失败再实现并通过。

### 任务 3：IndexedDB 数据层
- `src/db.ts` + `src/lib/repository.ts`：科目章节 CRUD、导入落库/覆盖策略、会话与作答事务、背题、重组卷快照、删除、改名、清空。
- `src/lib/backup.ts`：JSON 备份生成、校验与恢复。
- `src/lib/demo.ts` + 示例 JSON：加载演示题库。

### 任务 4：多格式导入
- `src/lib/parsers/textParser.ts`：通用题块解析。
- `src/lib/parsers/table.ts`：Excel/CSV 行映射。
- `src/lib/parsers/documents.ts`：docx/pptx/pdf 文本、OCR 适配与兜底。
- 测试覆盖常见文本、行内选项、判断题、多选、填空、多答案、缺答案警告。
- 生成可下载模板与示例 xlsx。

### 任务 5：前端页面与会话
- 首页、题库、开始练习、活动会话（顺序/延迟/背题/试卷）、结果回顾。
- 错题本、重组卷生成/列表/预览/重做。
- 数据页（统计、历史、Excel/PDF/JSON 导出、恢复、清空）、导入向导、打印版错题本。

### 任务 6：PWA 与响应式
- 图标、manifest、Service Worker、离线访问；OCR 模型本地化；手机底部导航与各页窄屏布局。

### 任务 7：验证与交付
- `npx vitest run`、`tsc --noEmit`、`npm run build`。
- Playwright 真实构建 E2E：导入、判分/改判、背题三类评价、百分百会首次说明及隐藏/恢复/取消、错题重组快照、导出/备份恢复、移动端。
- 启动本地预览；完善 README、LICENSE、示例与截图；最终交付说明。
