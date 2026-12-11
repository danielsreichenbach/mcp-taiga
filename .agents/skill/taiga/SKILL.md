---
name: taiga
description: Rules for Taiga work: project selection, tags, writing style, and evidence. Use only when the user explicitly mentions Taiga. Then apply these rules for any taiga MCP tool call, reading or writing — issues, user stories, tasks, sprints, comments, wiki pages, or project lookups.
---

# Writing for Taiga

## When to use

Use Taiga tools only when the user explicitly mentions Taiga.
Do not search or update Taiga on your own initiative.
If the user does not mention Taiga, use another tool instead.

Apply these rules to all Taiga content: issue subjects, descriptions,
comments, user stories, tasks, and wiki pages.

## Project

Work in the project the user names. If the user names none, list the
projects and ask which one to use. Do not guess a project.

## Item types

Taiga has three work item types. Each has its own per-project reference
number space and its own global ID space. The same number can exist in all
three spaces and mean different items.

- **Issues** — bug reports and operational items. Tools: `listIssues`,
  `getIssue`, `createIssue`, `editIssue`, `updateIssueStatus`,
  `assignIssue`, `deleteIssue`, `addIssueToSprint`.
- **User Stories** — feature requests; the parent of tasks. Tools:
  `listUserStories`, `getUserStory`, `createUserStory`, `updateUserStory`,
  `updateUserStoryStatus`, `assignUserStoryToSprint`, `deleteUserStory`.
- **Tasks** — sub-items under one user story. Tools: `listTasks`,
  `getTask`, `createTask`, `editTask`, `deleteTask`, `listTaskStatuses`.

A number the user gives you (for example "task 1548" or a Taiga URL like
`.../task/1548`) is a per-project reference number, not a global ID. All
item tools accept refs by default with `projectIdentifier`; pass
`idType: "id"` only when the user explicitly means a global ID.

Do not guess the item type. If the user says "task", use the task tools.
If the type is unclear, check with `listTasks`, `listIssues`, or
`listUserStories` before resolving.

## Tags

Use only the tags the user defines for the Taiga instance.
One tag per item. Do not create or apply any other tag.
If you need more classification, put it in the subject or description
instead.

## Hosts

Always write a host with its FQDN and wrap it in code formatting.

- Correct: `web-01.example.com`
- Wrong: web-01, `web-01`

## Issue lifecycle

Create a basic issue first. Put the initial problem in the description.
Enrich the issue later with comments. Add each new finding as one atomic
comment. Do not rewrite the description when new information arrives.

Write README and documentation prose in Simplified Technical English
(ASD-STE100) style. Do not mix the two styles.

## Comments

- One comment, one atomic topic. Combine two topics only when you have a
  verified reason they must be handled together.
- Do not use headers unless a comment must cover multiple topics.
- Do not put dates in headers.
- Do not mention commit states, branches, or pull requests unless the user
  explicitly asks for it.
- Single-line commands and bare command names must always use code
  formatting.

## Tone

- Write in simple, non-verbose language.
- Use technical terms only when you cannot avoid them. When you must use
  one, explain it in one short sentence.
- Be warm and friendly. Address the reader directly ("you", "we").
- Cut filler words. Avoid "just", "simply", "basically", "actually",
  "in order to", "at this point in time".

## Evidence

Back every claim with evidence. Include at least one of these in the item
body:

- Log excerpts that show the problem or the fix.
- Patterns from config files: the exact lines, with the file path.
- Command output: versions, statuses, counts.

Never state a cause without evidence. If you have no evidence, say so
explicitly instead of guessing.

## Terminal commands

When you update an issue, include a working terminal command that the reader
can run to verify or apply the change. Command rules:

- Test the command before you include it. If you cannot test it, say so.
- Write the full command with realistic arguments. Use placeholders only
  when the value truly depends on the environment.
- Show the expected output under the command when it helps the reader.

## Structure

Keep items short and scannable:

1. One-sentence summary: what and why.
2. Evidence block.
3. Command block, when applicable.
4. Next steps or open questions, if any.