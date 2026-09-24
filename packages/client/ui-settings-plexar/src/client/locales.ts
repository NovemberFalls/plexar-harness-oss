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

/** Locale keys the Credits section renders. */
export type CreditsLocaleKey =
  | 'nav' | 'title' | 'thanksIntro' | 'thanksLink' | 'partsHeading'
  | 'part.cordis' | 'part.sensevoice' | 'part.playwright' | 'part.tauri'

/**
 * Friendly copy for a known optional bundle, keyed by its exact package name.
 * A bundle absent from this map still renders with a name derived from its
 * package id (never the raw id itself); see {@link FeaturesSection}.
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
  'feature.voiceInput.description': 'Speak instead of typing, using an on-device speech model.',
  'feature.browserUse.name': 'Browser use',
  'feature.browserUse.description': 'Let the agent drive a real browser to complete tasks.',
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
  'feature.voiceInput.description': '使用本地语音模型说话代替打字。',
  'feature.browserUse.name': '浏览器操作',
  'feature.browserUse.description': '让代理驱动真实浏览器完成任务。',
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
