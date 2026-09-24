/**
 * Locale bundles for the Plexar Features and Credits settings sections. Every
 * user-visible string in this package resolves through these dictionaries.
 */

/** Locale keys the Features section renders. */
export type FeaturesLocaleKey =
  | 'nav' | 'title' | 'intro' | 'empty' | 'loading' | 'unavailable'
  | 'settingUp' | 'needsDownload'
  | 'feature.voiceInput.name' | 'feature.voiceInput.description'
  | 'feature.browserUse.name' | 'feature.browserUse.description'
  | 'feature.agentTeams.name' | 'feature.agentTeams.description'
  | 'showDetails' | 'hideDetails'

/** Locale keys the Credits section renders. */
export type CreditsLocaleKey =
  | 'nav' | 'title' | 'thanksIntro' | 'thanksLink' | 'partsHeading'
  | 'part.cordis' | 'part.sensevoice' | 'part.playwright' | 'part.tauri'

/**
 * The features users may switch, keyed by exact package name. Only these
 * bundles get a toggle: profile layers (base, web-app, headless, the SDK and
 * ACP apps) and Plexar's own bundle are foundations, never features.
 */
export const KNOWN_FEATURE_BUNDLES: Record<string, { nameKey: FeaturesLocaleKey; descriptionKey: FeaturesLocaleKey }> = {
  '@deepseek-ai/dsh-experimental-voice-input-bundle': {
    nameKey: 'feature.voiceInput.name',
    descriptionKey: 'feature.voiceInput.description',
  },
  '@deepseek-ai/dsh-browser-use': {
    nameKey: 'feature.browserUse.name',
    descriptionKey: 'feature.browserUse.description',
  },
  '@deepseek-ai/dsh-experimental-agent-team-profile': {
    nameKey: 'feature.agentTeams.name',
    descriptionKey: 'feature.agentTeams.description',
  },
}

/** The package name of the bundle carrying voice input, used for the setup-flow fallback. */
export const VOICE_INPUT_BUNDLE_NAME = '@deepseek-ai/dsh-experimental-voice-input-bundle'

/** English Features copy. */
export const featuresEn: Record<FeaturesLocaleKey, string> = {
  nav: 'Features',
  title: 'Features',
  intro: 'Turn optional Plexar features on or off. Hover a feature for details.',
  empty: 'No optional features are available in this deployment.',
  loading: 'Loading features…',
  unavailable: 'Features are unavailable without a managed profile.',
  settingUp: 'Setting up…',
  needsDownload: 'Needs a one-time download',
  'feature.voiceInput.name': 'Voice input',
  'feature.voiceInput.description': 'Adds a microphone beside Send. Speak, press Stop, and your words appear in the message box to edit before sending. Speech is transcribed on this computer by a small local model (about 240 MB, downloaded once); audio never leaves the machine.',
  'feature.browserUse.name': 'Browser',
  'feature.browserUse.description': 'Lets the agent open a real Chromium browser: visit pages, click, fill forms, take screenshots and read console output. Useful for testing web apps and checking what a page actually shows.',
  'feature.agentTeams.name': 'Agent Teams',
  'feature.agentTeams.description': 'Experimental. Lets the agent start a small team of helper agents that share a task board and work on parts of a job in parallel. Uses more of the model and takes longer; best for large, splittable tasks.',
  showDetails: 'Show details',
  hideDetails: 'Hide details',
}

/** Simplified Chinese Features copy. */
export const featuresZh: Record<FeaturesLocaleKey, string> = {
  nav: '功能',
  title: '功能',
  intro: '打开或关闭可选的 Plexar 功能。将鼠标悬停在功能上可查看详情。',
  empty: '此部署没有可用的可选功能。',
  loading: '正在加载功能…',
  unavailable: '没有受管配置文件时无法使用功能。',
  settingUp: '正在设置…',
  needsDownload: '需要一次性下载',
  'feature.voiceInput.name': '语音输入',
  'feature.voiceInput.description': '在发送按钮旁添加麦克风。说话后点击停止，文字会出现在输入框中供编辑后发送。语音由本机上的小型本地模型转写（约 240 MB，只下载一次），音频不会离开本机。',
  'feature.browserUse.name': '浏览器',
  'feature.browserUse.description': '允许代理打开真实的 Chromium 浏览器：访问页面、点击、填写表单、截图并读取控制台输出。适合测试网页应用，查看页面实际显示的内容。',
  'feature.agentTeams.name': '代理团队',
  'feature.agentTeams.description': '实验功能。允许代理启动一个小型助手团队，共享任务看板，并行处理任务的不同部分。会消耗更多模型用量、耗时更长，适合大型、可拆分的任务。',
  showDetails: '显示详情',
  hideDetails: '隐藏详情',
}

/** English Credits copy. */
export const creditsEn: Record<CreditsLocaleKey, string> = {
  nav: 'Credits',
  title: 'Credits',
  thanksIntro: 'Plexar Harness is built on DeepSeek Harness, open source and MIT licensed. Thank you to DeepSeek for open-sourcing it:',
  thanksLink: 'github.com/deepseek-ai',
  partsHeading: 'Plexar also ships these open-source parts:',
  'part.cordis': 'Cordis — the plugin framework the harness composes on',
  'part.sensevoice': 'SenseVoice — on-device speech recognition',
  'part.playwright': 'Playwright — browser automation',
  'part.tauri': 'Tauri — the desktop app shell',
}

/** Simplified Chinese Credits copy. */
export const creditsZh: Record<CreditsLocaleKey, string> = {
  nav: '鸣谢',
  title: '鸣谢',
  thanksIntro: 'Plexar Harness 构建于开源且 MIT 许可的 DeepSeek Harness 之上。感谢 DeepSeek 将其开源：',
  thanksLink: 'github.com/deepseek-ai',
  partsHeading: 'Plexar 还集成了以下开源组件：',
  'part.cordis': 'Cordis — harness 所构建的插件框架',
  'part.sensevoice': 'SenseVoice — 本地语音识别',
  'part.playwright': 'Playwright — 浏览器自动化',
  'part.tauri': 'Tauri — 桌面应用外壳',
}
