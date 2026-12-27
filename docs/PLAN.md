# Studio SDK 开发计划

[实时 Issue](https://github.com/ax2/zicode-studio-sdk/issues) · [开放 PR](https://github.com/ax2/zicode-studio-sdk/pulls) · [仓库里程碑](https://github.com/ax2/zicode-studio-sdk/milestones) · [Project #4](https://github.com/users/ax2/projects/4) · [跨机交接](HANDOFF.md)

SDK 由桌面主会话维护，使用这个独立仓库开发、调试和发布。公共生命周期、适配器接口、输入、编辑、搜索及可复用的界面组件放在 SDK。系统权限、设置持久化和原生执行留给桌面。

## 开发顺序

1. **保持公共接口稳定**　用独立示例验证挂载、移动、刷新、销毁，区分实例状态和共享资源。应用特有逻辑保留在各自仓库。
2. **升级与兼容**　复核版本锁、源包摘要、路径映射和安装器。改变约定前先验证当前消费端的兼容性并记录迁移步骤。日常开发保持版本号。
3. **发行与接入**　正式发布 SDK 源包和锁文件。桌面及各应用分别验证锁升级。桌面在发版时核对最新稳定 SDK 与六份正式应用包，保持同一接口约定。

## 工作清单

以下为 2026-12-27 的交接快照。接手时先查看[按最近更新排序的开放事项](https://github.com/ax2/zicode-studio-sdk/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc)。保留每项的验收要求、原始评论和 GitHub 依赖。

当次核对时没有开放的本仓 Issue。上面的维护方向是后续选题依据，开展具体改动前在本仓登记。

## 与桌面的边界

按本仓的编号里程碑和实际验收排期。旧里程碑即使与桌面同名也仅用于追溯本仓计划。独立应用和 SDK 自行发布，桌面只集成 GitHub 最新稳定源包。草稿、工作分支和未发布的主线提交留在各自仓库。

- [桌面 #1725 · SDK 独立发布和消费方接入记录](https://github.com/ax2/zicode-studio-desktop/issues/1725)
