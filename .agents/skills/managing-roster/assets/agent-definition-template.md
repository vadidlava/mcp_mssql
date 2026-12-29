# Agent definition — <name>

File: `.opencode/agents/<name>.md` (OpenCode) or `.codex/agents/<name>.toml`
(Codex CLI). One agent per file. Fill in every field before asking the user
for approval; a proposal with a field missing is not ready to approve.

## name

<kebab-case, matching the file name>

## description

<Precise, third person: what the agent does and when the harness should
invoke it. This is the activation key — if it does not fire at the right
time, nothing else in the definition matters.>

## instructions

<What the agent does, its inputs, its outputs, and its limits. Project
specifics live in the per-project file, not here: no hardcoded language,
model provider or operating system.>

## least privilege

<The minimum the role needs. Read-only unless the role must write; the
directories in and out of scope; the tools it may use.>

## step limit

<Maximum steps per invocation, as a number.>

## Read-back checklist

After creating the file, read it back against the proposal the user approved
and check each item before the role enters the flow. A mismatch is corrected
before any delegation to it.

- [ ] name matches the approved proposal and the file name
- [ ] description matches the approved proposal, word for word in substance
- [ ] instructions match the approved proposal (scope, inputs, outputs, limits)
- [ ] least privilege matches the approved proposal (no wider permission added)
- [ ] step limit matches the approved proposal
