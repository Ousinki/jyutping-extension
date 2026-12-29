# 🤖 Agent Workflow & SOP (Standard Operating Procedure)

## ✅ 发版前必检清单 (Pre-Release Audit)

每次发布 **功能版本（Major / Minor）** 或 **补丁版本（Patch）** 前，必须先对照工作区根目录的 `../RELEASE_CHECKLIST.md`（或触发 `release-check` 技能）完成发版前体检，重点核查：

- **GA4 埋点与自定义维度**：新增功能/页面/非敏感设置项是否接入统计，新增参数是否需在 GA4 后台补建 `Custom definitions`（悬停查词保持 100% 零网络请求）。
- **6 语完整性与隐私授权**：`_locales/{zh_TW,zh_CN,en,ja,ko}` 与 `locales/yue` 无漏 key；`privacy-policy.html`、`DATA_LICENSE.md` 与 `manifest.json` 一致。
- **Mac + Windows 双平台与多浏览器上架**：在 macOS 与 Windows 的 Chrome / Edge 上完成真机冒烟测试后，同步提交 Chrome Web Store、Microsoft Edge Add-ons 及其他目标商店。

---

## 📦 打包与测试部署流程 (Packaging & Desktop Deployment)

**目标**：确保在每次构建扩展的新版本 ZIP 后，不仅生成了生产包，还能立即在宿主机的桌面上提供一个解压好的文件夹，以便用户在其他浏览器（如 Edge、Chrome Beta 等）中直接「加载已解压的扩展程序」进行多环境对比测试。

**触发条件**：
当用户要求「打包」、「生成 zip」、「更新版本并打包」时，必须执行本工作流。

**具体步骤**：
1. **更新版本号**：如果用户要求升级版本，首先修改 `manifest.json` 中的 `version` 字段。
2. **执行打包脚本**：在终端中运行项目根目录下的官方打包脚本，而不是手动执行 `zip` 命令：
   ```bash
   sh scripts/package.sh <版本号>
   # 例如：sh scripts/package.sh 1.6.0
   ```
3. **桌面端环境清理与部署**：
   * `scripts/package.sh` 脚本内部**已经集成**了自动清理旧版桌面测试文件夹（`~/Desktop/jyutping-extension-v*`）和解压最新 ZIP 到桌面（`~/Desktop/jyutping-extension-v<版本号>`）的逻辑。
   * **Agent 职责**：等待脚本执行完成。如果因任何原因脚本没有执行桌面清理与解压，AI (Agent) 必须**主动**在终端中运行以下命令作为兜底保障：
   ```bash
   rm -rf ~/Desktop/jyutping-extension-v*
   rm -rf ~/Desktop/jyutping-extension
   mkdir -p ~/Desktop/jyutping-extension-v<版本号>
   unzip -o jyutping-extension-v<版本号>.zip -d ~/Desktop/jyutping-extension-v<版本号>
   ```
4. **汇报结果**：明确告知用户 ZIP 已经生成，且**桌面上的测试文件夹已更新至最新版本**，旧版本已清理。

---

## 🧠 分词、多音字消歧与弹窗定位技术架构

当需要维护或迭代全网悬停划词、全文注音（Full-Page Ruby）、翡翠歌词网分词消歧、词库异体字/普粤桥接词同步或悬浮窗定位逻辑时，请先阅读详细技术文档：

- `docs/SEGMENTATION_AND_DISAMBIGUATION.md`

---
> **Agent 内部备忘录**：
> "这样你也不会忘记" —— 这份 SOP 文件旨在强化 AI 的长程记忆。在处理与发布、打包相关的请求时，请始终检查此工作流，确保在生成 ZIP 后，桌面测试环境得到了同步更新，避免开发环境与商店发布版本的行为不一致。
