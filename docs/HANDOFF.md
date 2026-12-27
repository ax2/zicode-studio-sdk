# Studio SDK 跨机交接

[开发计划](PLAN.md) · [调试与架构说明](../README.md) · [稳定版本](https://github.com/ax2/zicode-studio-sdk/releases/latest) · [构建记录](https://github.com/ax2/zicode-studio-sdk/actions/workflows/release.yml)

## 从哪里开始

2026-12-27 核对的正式版本为 [v1.0.1](https://github.com/ax2/zicode-studio-sdk/releases/tag/v1.0.1)，发布提交 [13abbfd6fa](https://github.com/ax2/zicode-studio-sdk/commit/13abbfd6faa4e8bb4c32a16cebc2c27ddd864049)。新开发先获取远端 main，再确认对应 Issue 和 PR 的最新提交。复现已发布版本时使用标签。

由 Studio 主会话维护。修改公共模块时只改本仓，先读 [AGENTS.md](../AGENTS.md) 和 [计划](PLAN.md)。从 [Project #4](https://github.com/users/ax2/projects/4) 按 Repository 筛选 ax2/zicode-studio-sdk，核对模块、负责会话、优先级与依赖。无需复制另一台机器的会话、开发缓存或整套桌面仓库。

## Windows 独立启动

准备 Git、GitHub CLI、Node.js 22.13 或更高的 22.x 版本及 Bun 1.4.3。首次安装需要联网。以下命令适用于空目录。

~~~powershell
git clone --config core.longpaths=true https://github.com/ax2/zicode-studio-sdk.git
Set-Location -LiteralPath .\zicode-studio-sdk
git status --short --branch
gh issue list -R ax2/zicode-studio-sdk --state open --limit 100
gh pr list -R ax2/zicode-studio-sdk --state open --limit 100
bun install --frozen-lockfile
bun run dev
~~~

若已有检出，先查看本地差异、当前分支和上游，执行 `git fetch origin` 后再选择工作分支。不要覆盖未推送提交。开发入口为 `core/`、`shared/`、`dev/` 与 `tests/`。默认访问 [127.0.0.1:5190](http://127.0.0.1:5190/)，以终端实际地址为准。

## 最小验证

在示例中编辑一段文字、设置格式，移动到另一容器后刷新，再销毁并重新挂载。核对状态保留、事件清理及实例隔离。

按 [README](../README.md) 核对公共模块、示例、安装器和打包脚本。安装器变更需要单独评审。普通依赖升级只应用验证过的锁文件。SDK 的版本与桌面和应用独立。

结束调试后按改动范围运行以下检查，记录实际使用的提交、测试数据类型和仍未覆盖的场景。

~~~powershell
bun run verify
~~~

## 在途分支

核对时没有开放 PR。请在[当前分支列表](https://github.com/ax2/zicode-studio-sdk/branches)和[最新 PR](https://github.com/ax2/zicode-studio-sdk/pulls)检查交接后的工作，勿把归档或临时测试分支当成主线。

## 完成交接

将改动、验证和限制记录到本仓对应 Issue，提交到自己的分支。日常开发保持当前版本。正式发布时按 [README](../README.md) 和发布工作流生成带版本与摘要的源包。桌面使用已发布版本，仓库间只交换稳定源包与公开协议。
