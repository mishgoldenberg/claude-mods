export type GuardConfig = {
  /** ids of built-in rules that are on */
  enabled: string[]
  /** your own patterns: Bash commands matching `pattern` (a regex) are blocked */
  custom: { pattern: string; note: string }[]
  /** rule ids this config has seen, so rules added later can be switched on for preset users */
  known?: string[]
  /** projects (normalized roots) whose own file may also turn rules off */
  trusted?: string[]
  /** exact commands the person allowed past one rule, in one folder of one project */
  allow?: AllowedCommand[]
}

export type AllowedCommand = { root: string; dir: string; rule: string; command: string }

/** what the agent did after a block: tried the same thing again, asked the user, or moved on */
export type Outcome = 'retried' | 'asked' | 'moved'

/** a project's own `.claude/guardrails.json`, as read */
export type ProjectRules = {
  root: string
  /** the project has the file */
  found?: boolean
  preset?: string
  enable: string[]
  disable: string[]
  custom: { pattern: string; note: string }[]
  /** what in the file could not be used */
  problems: string[]
}

export type GuardBlock = {
  at: number
  rule: string
  tool: string
  what: string
  project?: string
  id?: string
  outcome?: Outcome
  /** the project's normalized root */
  root?: string
  /** the folder the command ran in (normalized) */
  dir?: string
  /** the whole command, kept only when it is one short plain line that may be allowed later */
  command?: string
}

declare module 'claude-code' {
  interface PluginState {
    guardrails: {
      config: GuardConfig
      blocks: GuardBlock[]
      /** files the agent wrote this session (normalized path -> content), checked before they run */
      scripts: Record<string, string>
      /** blocks from the last 30 days, mirrored to the plugin store */
      log: GuardBlock[]
      /** the current project's rules file; null until it has been looked for */
      project: ProjectRules | null
    }
  }
}
