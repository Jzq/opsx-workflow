# opsx-workflow

[中文文档](README-zh.md)

OpsX 3.0 runs in Claude Code and Codex as the dev-flow plugin or a project skill. Answer simple questions directly, plan and test routine changes, and use the full five phases for high-risk work. External skill packs are optional.

Preview a 2.x migration with `node bin/opsx-workflow upgrade --project /path/to/project --dry-run`. Run without `--dry-run` to migrate. Use `upgrade --rollback` on the same project to remove unchanged migration files. See the [CLI and migration guide in Chinese](docs/opsx-3.md).

## Install the skill and initialize a project

From the cloned repository, choose your platform and run one command. Without a path it uses the current directory.

```bash
node bin/opsx-workflow install codex /path/to/project
node bin/opsx-workflow install claude /path/to/project
```

Both install the project skill `opsx-workflow`. Invoke `$opsx-workflow` in Codex or `/opsx-workflow` in Claude Code. After installing, invoke the skill and say "initialize the project": a new project first confirms the tech stack and then writes the tech-stack spec and project handbook; an existing project is read from its code. For a Claude Code project that does not use OpenSpec, append `--preset minimal`.

- Codex: the skill is copied to `.agents/skills/opsx-workflow/`, `AGENTS.md`, `.codex/standards/`, and `.codex/phase-config.json` are created or completed, and the phase guards are registered in `.codex/hooks.json`. Hooks run once the project is trusted in Codex; review them in `/hooks`. Each host reads its own phase configuration when both are present.
- Claude Code: config, standards, and the project skill are written under `.claude/`. Automatic hooks come from the plugin below.

Running it again fills missing files and refreshes unmodified bundled skill files from known earlier releases. The generated handbook includes the project overview, coding principles, standards index, output requirements, task sizing, five phases, architecture, project information, and verification commands.

For a new project the skill takes the selected stack; for an existing project it inspects code, tests and team documents. Use the renderer with `--plan` to list applicable topics. Supply complete team documents verbatim and preserve binding excerpts. The AI writes missing guidance from project evidence, framework practices and official documentation where needed. Technical standards describe how to write code and configuration in their scope. The root handbook holds the five phases, verification commands, and project acceptance steps.

The first renderer saves the agreed stack, applicable rules, and open decisions in `.opsx/project-agreement.json`. Other entry points in the same project use `--reuse`. Independent empty projects with the same technology facts get the same document split and built-in rules. Use `--agreement <file>` to share the project description and explicit team decisions as well. When a project decision changes, update the agreement and render each host again.

## Plugin installation

Claude Code:

```bash
# Add marketplace
/plugin marketplace add Jzq/jzq-marketplace

# Install plugin
/plugin install dev-flow@jzq-marketplace
```

Codex:

```bash
codex plugin marketplace add Jzq/jzq-marketplace
codex plugin add dev-flow@jzq-marketplace
```

Claude loads `hooks/hooks.json`; Codex loads `hooks/codex.json`. Codex loads the Codex skill through `.codex-plugin/plugin.json`; plugin hooks run after they are trusted.

## What It Does

Once installed, the plugin automatically:

- **Guards tool usage** by development phase (blocks source editing in planning, blocks commits when QA fails, etc.). Codex edits go through `apply_patch`, judged by the file paths in the patch
- **Injects phase context** on every prompt so the agent knows what's allowed
- **Injects legibility reminders** with each phase (controlled language, confidence labels, a "what I did / what I'm least sure of" self-report before DONE)
- **Validates environment** on session start (checks for required tools)
- **Intercepts dangerous commands** (rm -rf /, force push to main, DROP TABLE, etc.)

## Usage

In a session with the plugin loaded:

```
/dev-flow:opsx-workflow      # Claude Code
$dev-flow:opsx-workflow      # Codex
```

Then tell it what to do:

```
给 /path/to/my-project 搭建五阶段开发流程
```

Or with options:

```
给 /path/to/my-project 搭建五阶段开发流程，技术栈是 React+Express，不用 OpenSpec
```

The plugin will generate `phase-config.json` and project-specific files. Hooks activate automatically.

## Codex

Pick one of two installations:

- **Plugin** (commands above): invoke `$dev-flow:opsx-workflow`. The skill writes `AGENTS.md`, `.codex/standards/`, and `.codex/phase-config.json` for the project; the guards come from the plugin hooks and are trusted once in `/hooks`.
- **Standalone skill**: run `node bin/opsx-workflow install codex <project>`, or copy the [Codex skill folder](.agents/skills/opsx-workflow/SKILL.md) into the target repository's `.agents/skills/` and invoke `$opsx-workflow`. The guards are registered in the project's `.codex/hooks.json`, travel with the repository, and run once the project is trusted.

Both work for instruction-driven projects. The Codex sandbox keeps `.agents/` and `.codex/` read-only: the CLI install runs from a terminal, and when Codex runs the skill initialization itself you approve its writes to these two directories. Codex hook commands use a Unix shell and switch to the git root before running; Windows and operations started from a subdirectory of a non-git project are not covered.

For existing Claude projects, invoke the Claude skill to merge workflow updates. After installing the base files, generate the handbook using the project facts. When sharing a worktree across OpenSpec changes, set `OPSX_CHANGE` to the active change name.

## Five Phases

| Phase | Name | Description |
|-------|------|-------------|
| 1 | Requirements Clarification | Gather and clarify requirements, no coding |
| 2 | Task Planning | Break down into tasks, define acceptance criteria |
| 3 | Coding Execution | Implement with TDD discipline |
| 4 | Quality Gate | Run tests, lint, review - no shortcuts |
| 5 | Retrospective & delivery | Verify regression coverage, rerun QA after changes, and deliver within authorization |

## Detection Strategies

- **filesystem**: Infers phase from file system state (for OpenSpec projects)
- **state-file**: Reads/writes JSON state file (zero dependencies, any project)
- **custom**: Calls your own detection script

## Plugin Structure

```
opsx-workflow/
├── .claude-plugin/plugin.json    # Claude Code plugin manifest
├── .codex-plugin/plugin.json     # Codex plugin manifest
├── hooks/hooks.json              # Claude hook registration
├── skills/opsx-workflow/SKILL.md # Claude Code skill
├── .agents/skills/opsx-workflow/ # Codex skill (scripts, references, codex-hooks.json)
├── scripts/                      # Hook scripts + utilities
├── templates/                    # Config templates + presets
│   ├── presets/full.json         # Full preset (OpenSpec, optional skill packs)
│   └── presets/minimal.json      # Minimal preset (state-file, zero dependencies)
└── bin/opsx-workflow             # CLI (optional)
```

## Development

```bash
npm test    # Run all tests
```

## License

MIT
