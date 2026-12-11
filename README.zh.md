# Plexar Harness

[English](README.md) | 中文

Plexar Harness 是一个面向你自己的模型的编码 agent。它可以在终端中运行、在桌面窗口中运行，或通过 ACP 嵌入编辑器，并能与任何兼容 OpenAI 接口的端点对话：既可以是托管的 Plexar 模型，也可以是你自己运行的服务器（vLLM、llama.cpp、Ollama、LM Studio）。

官网：[harness.plexar.tech](https://harness.plexar.tech)

## 下载（Windows）

**[PlexarHarness_0.4.6_x64-setup.exe](https://downloads.plexar.tech/harness/windows/PlexarHarness_0.4.6_x64-setup.exe)** —— 一个安装包，无需任何前置依赖。它内置 Node、安装桌面应用、把 `plexar-harness` 命令加入你的 `PATH`，并在有新版本发布时自我更新。

该安装包尚未进行 Authenticode 签名，因此首次运行时 Windows SmartScreen 会显示「Windows 已保护你的电脑」。请选择**更多信息**，然后选择**仍要运行**。

在 macOS 与 Linux 上，请从源码运行（见下文）。

## 使用

```sh
plexar-harness                # interactive session in the current folder
plexar-harness "fix the failing test"
plexar-harness -p "task"      # one turn, print the answer, exit
plexar-harness -c             # resume the newest session here
plexar-harness web            # browser UI
plexar-harness eval           # score the model on the built-in task suite
```

用 `plexar-harness login` 登录即可使用托管的 Plexar 模型；也可以跳过登录，直接指向你自己的服务器：

```sh
export PLEXAR_BYO_BASE_URL=http://localhost:8000/v1
export PLEXAR_BYO_MODEL=Qwen/Qwen3-32B
export PLEXAR_BYO_API_KEY=...   # only if your server needs one
plexar-harness
```

完整命令参考（仅有英文）：[docs/plexar/08-cli.md](docs/plexar/08-cli.md)。

## 它能做什么

- **对小模型友好。** 默认工具集精简，并且无效的工具调用会把该工具的 schema 返回给模型，让它自行纠正。`PLEXAR_TOOL_PROFILE=full` 可恢复全部工具。
- **先问再执行。** 除非你选择完全访问权限，shell 命令都需要审批；在所有模式下，文件工具在触及工作区之外的任何内容前都会询问。
- **可度量。** `plexar-harness eval` 在一次性文件夹中运行真实任务并记录分数，让你可以长期比较模型与设置。
- **可观察。** `--timings` 显示启动时间花在哪里；每一轮都会报告首 token 时间与每秒 token 数。
- **会话持久。** 每个会话都是磁盘上的一份日志；可以从终端、桌面应用、浏览器界面或 Plexar Studio 恢复它。
- **Browser Bridge。** 一个 Chrome 扩展，让 agent 读取并操作你指定的浏览器标签页。

<a id="run-from-source"></a>

## 从源码运行

需要 Node `^22.19 || >=24` 与 pnpm。

```sh
git clone https://github.com/NovemberFalls/plexar-harness-oss.git
cd plexar-harness-oss
pnpm install
pnpm run build
powershell -File packages/bundle/plexar/profiles/install.ps1   # Windows: profiles + PATH
plexar-harness
```

在 macOS 与 Linux 上，请直接运行启动器：`packages/bundle/plexar/cli/plexar-harness`。

## 文档

- [docs/plexar/](docs/plexar/00-README.md)（仅有英文）：Plexar Harness 的组成方式、它的配置与插件，以及 Studio API。
- [packages/bundle/plexar/README.md](packages/bundle/plexar/README.md)（仅有英文）：Plexar bundle 及其插件与设置。

## 基于 DeepSeek Harness

Plexar Harness 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的一个 fork —— 那是 [DeepSeek AI](https://deepseek.com) 开发、构建于 [Cordis](https://github.com/cordiverse/cordis) 之上的开源「一切皆插件」agent harness。agent 循环、插件架构以及本仓库中的大部分代码都是他们的工作成果，以 MIT 许可发布。感谢 DeepSeek 团队。

Plexar 自己的新增内容位于 `packages/bundle/plexar/`（一个组合在上游 profile 之上的插件 bundle）、`apps/plexar-desktop/`、`apps/plexar-browser-extension/` 与 `docs/plexar/`。其余部分沿用上游；关于 harness 本身，请参见[上游 README](https://github.com/deepseek-ai/deepseek-harness#readme)及其[文档](https://deepseek-harness.github.io/deepseek-harness/)。运行前请阅读[安全说明](SAFETY.zh.md)。

## 许可

MIT。DeepSeek 与 Plexar 各自的版权声明见 [LICENSE](LICENSE)。
