# ZiCode Studio SDK

[开发计划](docs/PLAN.md) · [跨机交接](docs/HANDOFF.md) · [开放事项](https://github.com/ax2/zicode-studio-sdk/issues) · [待评审改动](https://github.com/ax2/zicode-studio-sdk/pulls)

[ZiCode Studio Desktop](https://github.com/ax2/zicode-studio-desktop) 与六个第一方应用共用的前端 SDK。生命周期、输入、编辑、搜索、工具和界面模块在这里维护。桌面和各应用独立选择已通过自身检查的发行版本。

[正式发布](https://github.com/ax2/zicode-studio-sdk/releases) · [发布检查](https://github.com/ax2/zicode-studio-sdk/actions/workflows/release.yml) · [接入记录](https://github.com/ax2/zicode-studio-desktop/issues/1725) · [MIT 许可](LICENSE)

## 本地共享设置

开发服务器和独立工作台使用 studioSettingsPlugin(app) 或 studioSettingsHandler(app)，仅在 127.0.0.1 提供同源接口。loadStudioSettings() 读取主题、语言、默认模型和本应用选择。showStudioSettings() 只允许保存本应用的选择，不能修改 Studio 目录。旧宿主缺少快照时不推断共享模型可用性。ZICODE_STUDIO_SCENE 默认 programming，ZICODE_STUDIO_SETTINGS_ROOT 可指定隔离用户的 system 目录。

## 模型别名与独立配置（1.1）

Studio 按场景维护文本、图像、视频、多模态、向量、音频和重排目录。每类可以有多个别名，至多一个首选。应用默认跟随同类首选，文本还可以继承 Studio 的默认对话模型。旧应用显式选择继续生效，直到用户切回跟随。选择别名时保存提供方与模型 ID，改名不会切换目标，隐藏或失效会阻止调用。

独立调试可使用 standaloneModels()，博客与视觉中心可再注入 standaloneModels("image") 作为 imageV1。Windows 上请求共享模型需桌面在线并逐次批准。本应用也可以选兼容 OpenAI 的独立服务，地址限 HTTPS 或本机回环。仅保存别名、地址和模型 ID，密钥只留在本次服务进程或窗口内，重启或重存需要重新输入。请勿在地址里填密钥。每种用途保存一项选择，切换到共享会替换原独立配置。目录选择不自动开通调用能力，具体功能仍由应用及宿主适配。

## 独立调试

准备 Node.js 22、Bun 1.4.3 和 Git。首次安装需要访问依赖仓库。

```sh
git clone https://github.com/ax2/zicode-studio-sdk.git
cd zicode-studio-sdk
bun install --frozen-lockfile
bun run dev
```

访问 [127.0.0.1:5190](http://127.0.0.1:5190/)。输入草稿，选中文字加粗，在左右容器间移动，再刷新和销毁。移动与刷新保留同一个 React 根，销毁后重新挂载创建新视图。可在 `core/index.ts` 和 `dev/main.tsx` 设置断点。页面只使用内存资料，不打开个人项目，不需要其他仓库、Tauri 或登录凭据。

运行 `bun run verify` 完成类型检查、恢复与升级规则、实际调试服务、React 组件、示例构建与打包。测试使用临时目录和临时本机端口。只验证源码包可执行 `bun run pack`。

## 可选的共享模型

桌面给博客、浏览器、邮件、备忘、视觉中心和工具中心的入口注入可选的 `models?: StudioModels`。旧宿主和独立调试页可以省略此能力。未提供时应保留输入并提示当前环境不可用，独立示例可以显式注入内存样例。应用不需要创建对话，也不接触凭据或模型渠道文件。

- `load()` 只读取当前场景的公开模型目录、本应用选择和生效模型。目录为空时通过 `openSettings()` 进入本应用的模型设置。
- `select(choice, revision)` 只修改当前应用。传入 `null` 恢复跟随默认模型。切换工作区、场景或收到配置变更错误时重新加载，不能静默改用其他模型。
- 仅在用户核对内容、模型和发送范围并明确选择发送后调用 `request`。传入所审核的 `revision`、生效模型的 `fingerprint`、`prompt`、`confirmed: true` 及 `AbortSignal`。退出页面时中止请求，丢弃过期结果，不自动重试。模型文本按非可信内容展示。

接口只增加导出类型，已有的 `createStudioApp`、`Invoke` 以及版本锁继续可用。预览和集成版共用业务界面与同一组样例。

## 谁负责哪些代码

| 路径 | 职责 |
| --- | --- |
| [core](core/) | `createStudioApp` 与 `Invoke<Request>`，挂载、刷新、移动和释放 React 视图 |
| [shared/frontend/src](shared/frontend/src/) | 共享编辑和界面组件、工具入口、结果展示、类型声明 |
| [shared/public](shared/public/) | 公共翻译、跨应用导航、界面工具及与宿主通信的前端模块 |
| [dev](dev/) | 调试页面与仅供类型检查的应用接口，不进发行包 |
| [scripts/studio-sdk.mjs](scripts/studio-sdk.mjs) | 使用方的恢复程序。只按使用方批准的文件清单恢复文本 |
| [scripts/upgrade.mjs](scripts/upgrade.mjs) | 七个使用方复用的升级操作。只修改版本锁，控制合并条件 |

初始源码来自[桌面 f116fa9d](https://github.com/ax2/zicode-studio-desktop/tree/f116fa9d9454d37c26b9a0433788e49a68a8404b)，保留上游许可。应用特有的调试适配器、测试插件、第三方分发文件和具体业务留在使用方。原生窗口、文件与插件授权、账号凭据、进程执行由桌面提供。构建时只允许明确的外部入口，详见[打包脚本](scripts/pack.mjs)。工具预设的类型由工具应用提供，独立检查只接受透传。实际接口还要经过工具仓库和桌面仓库的类型与集成检查。

## 版本和交付

`package.json` 的 `version` 标识 SDK 发行版本，`studioContract` 表示应用与宿主使用的接口版本。兼容升级保留 `1.0.0` 合同。新增使用方必需的接口、改变已有含义或切换大版本需要显式协调适配器和应用版本。只有正式 GitHub Release 可供自动升级。

1. 在独立分支完成变更、测试与版本号更新，合并通过检查的 PR。
2. 等待主线验证成功。对已审核的主线提交创建与版本一致的新轻量标签 `vX.Y.Z` 并推送。正式 SDK 标签可用 `git tag --no-sign vX.Y.Z <commit>` 创建。发布前校验 Git 对象必须为 commit。保留已有标签和附件。用于桌面 Dev 冻结的附注标签仍按原约定单独创建。
3. Windows 工作流核对来源、版本和工作区，发布 `studio-sdk.json` 与 `studio-sdk.lock.json`。源码包只包含核心和共享文本模块，不包含依赖、开发脚本、测试数据或可执行程序。
4. [桌面](https://github.com/ax2/zicode-studio-desktop)、[博客](https://github.com/ax2/zicode-studio-blog)、[浏览器](https://github.com/ax2/zicode-studio-browser)、[邮件](https://github.com/ax2/zicode-studio-mail)、[备忘](https://github.com/ax2/zicode-studio-notes)、[视觉中心](https://github.com/ax2/zicode-studio-visual-assets)、[工具](https://github.com/ax2/zicode-tools)各自运行 `studio-sdk.yml`，每六小时轮询，也可以从 main 手动触发。接收新版 SDK 不会给应用打标签或发布桌面安装包。

## 使用方如何恢复

`studio-sdk.lock.json` 固定版本、接口合同、提交和源码包 SHA-256。`studio-sdk.files.json` 记录本仓库路径和上游模块的映射。安装和构建按锁恢复。`bun run sdk:restore` 可以单独执行，`bun run sdk:verify` 只读检查已有内容。缓存位于 `.cache/studio-sdk`，相同摘要无需重复下载。离线首次恢复可以通过环境变量 `STUDIO_SDK_ARCHIVE` 指定已下载的同版 JSON 文件，摘要和身份检查仍会执行。

使用方必须忽略映射中的目标路径。新增、删除或改名需在相应仓库审核映射、忽略规则和适配器。恢复前会检查所有文件，发现本地编辑时停止。先把改动保存在 SDK 分支。要回到旧版，在使用方还原升级 PR 并重新按锁恢复。需要暂停自动升级时先暂停该仓库的升级工作流。

## 自动合并边界

使用方将复用的 [GitHub Action](action.yml) 固定在已审查的提交。写入任务只访问公开发布信息和仓库元数据，不检出应用分支、不安装依赖、不运行候选代码。验证任务使用只读令牌。工作流根据主线和目标锁生成分支，仅对原始机器人 PR 的指定检查放行。提交、父提交、变更路径、内容、检查清单和审核均需匹配。只有应用仓库中专用于标签的 `publish` 可以跳过。其他检查失败或主线推进时保留原版本。已人工关闭的同一提案不会被强行重开。

`scripts/studio-sdk.mjs` 是安装协议的唯一维护源。使用方保存协议的固定副本，保证首次安装和离线校验不执行远程脚本。修改安装协议或有写权限的 Action 必须单独审核并显式更新使用方，普通版本升级不会替换这些程序。
