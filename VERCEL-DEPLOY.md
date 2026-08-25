# 部署到 Vercel

本项目已适配 Vercel（标准 Next.js 15 应用，零配置部署），题库数据在构建时自动从
[crac-amateur-radio-exam-questions-2025-csv](https://github.com/AlliotTech/crac-amateur-radio-exam-questions-2025-csv)
拉取生成，无需手工干预。

## 当前部署状态

| 项目 | 值 |
| --- | --- |
| Vercel 项目 | `suchstupid6s-projects/ham-exam-web` |
| 生产地址 | <https://ham-exam-web-ten.vercel.app> |
| 环境变量 | `NEXT_PUBLIC_SITE_URL` = 生产地址（Production） |

本机已完成 `vercel login` 与 `vercel link`（凭据保存在本机 `.vercel/` 与全局配置中，
均被 `.gitignore` 忽略，不会泄露）。

## 日常更新（用 Vercel 管理进度）

### 方式一：命令行直接部署

```bash
npm run deploy        # 预览部署（不影响生产）
npm run deploy:prod   # 生产部署
```

登录状态下走 Vercel 云端构建（Linux 环境），每次部署都会在 Vercel 控制台生成一条
部署记录，可随时回滚到任意历史版本。

### 方式二：连接 GitHub 仓库（推荐的进度管理方式）

把本仓库推送到你自己的 GitHub 账号下（Fork 或新建仓库后 `git push`），然后：

```bash
vercel git connect https://github.com/<你的用户名>/ham-exam-web
```

连接后即获得完整的 Git 工作流：

- 推送到 `main` 分支 → **自动生产部署**
- 推送到其他分支 / 提交 PR → **自动生成预览部署**（独立 URL，方便验证）
- Vercel 控制台的 Deployments 页面就是进度看板：每次提交对应一次部署，可一键回滚

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | 站点完整 URL，用于 SEO metadata / og:url / sitemap。绑定自定义域名后记得更新并重新部署 |
| `DATABASE_URL` | Postgres 连接串。通过 Vercel 控制台 Storage → Neon 集成创建后自动注入；本地开发写入 `.env.local` |
| `AUTH_SECRET` | 登录会话 JWT 签名密钥（≥16 字符随机串），需手动设置到 Production 与 Preview |

设置方法：`vercel env add <NAME> production`（或网页控制台 Settings →
Environment Variables）。Neon 集成会自动注入 `DATABASE_URL`。

## 数据库初始化

首次部署前对生产库执行一次（幂等，已部署过的库升级时也要重跑一次以应用新列）：

```bash
vercel env pull .env.production.local   # 拉取 Neon 注入的 DATABASE_URL
npm run db:init                          # 建表 + 迁移（FSRS 字段、用户算法设置列）
```

迁移说明：`review_cards` 新增 `stability`/`difficulty`/`learning_step` 列；
`users` 新增 `srs_algorithm` 列——存量用户自动置为 `sm2`（保持原行为），
新注册用户默认 `fsrs`（与新版 Anki 一致）。

本地开发可用 Docker 起一个 Postgres，把 `DATABASE_URL` 写进 `.env.local`。

## 记忆复习（Anki 式）模式

- 双调度算法（均忠实复刻 Anki，纯函数、无副作用）：
  - `src/lib/srs/sm2.ts` —— Anki V3 经典调度器（SM-2 变体，默认牌组参数）
  - `src/lib/srs/fsrs.ts` —— FSRS-6（ts-fsrs 提供记忆态数学，目标留存率 0.9）
  - 两者共用 Anki 式学习步进（1m/10m、再学习 10m）与间隔 fuzz（`fuzz.ts`）
- 用户可在复习页选择算法并随时切换，切换时按 Anki 官方公式自动换算进度
  （`convert.ts`，fsrs-rs `memory_state_from_sm2` 及其逆），不丢卡片
- `npm run test:srs` 运行单元测试（`src/lib/srs/`）
- 判卷在服务端完成（以部署包内题库 JSON 为准），卡片键 = 题号 + 题目内容哈希，
  题库版本更新后进度自动延续
- 离线可用：进度缓存到 localStorage，评分离线入队、联网自动同步（PWA）

## 中国大陆访问说明

`*.vercel.app` 域名在大陆网络存在 DNS 污染 / 连接阻断，部署与在线访问（控制台 API）
不受影响，但**直接访问站点**可能超时。解决办法：

1. **绑定自定义域名**（推荐）：Vercel 控制台 → 项目 → Settings → Domains 添加你自己的
   域名并按提示配置 CNAME。绑定后更新 `NEXT_PUBLIC_SITE_URL` 并重新部署。
2. 通过代理网络访问 `*.vercel.app`。

## Windows 本地构建临时部署（可选）

`vercel deploy --temporary`（匿名临时部署）会在**本地**构建，构建产物打包时需要创建
符号链接；Windows 未开启开发者模式时会报 `EPERM: symlink`。仓库内置了降级补丁
`scripts/vercel-symlink-patch.cjs`（符号链接失败时改为复制目录）：

```bash
# Git Bash
NODE_OPTIONS='--require ./scripts/vercel-symlink-patch.cjs' vercel deploy --temporary --yes
```

登录后的常规部署（`npm run deploy` / `npm run deploy:prod`）在云端构建，不受此问题影响。

## 与上游的差异

- 移除 `pnpm-lock.yaml`，统一使用 npm（`package-lock.json`），避免 Vercel 上 pnpm 9/10
  版本探测歧义；
- `package.json` 增加 `deploy` / `deploy:prod` 脚本；
- 新增本说明与 Windows 符号链接补丁脚本。

功能代码零改动：题库生成（`prebuild`）、PWA、页面逻辑与上游完全一致。
