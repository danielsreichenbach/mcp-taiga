---
name: taiga
description: Writing style and evidence rules for Taiga content. Use only when the user explicitly mentions Taiga. Then apply these rules when creating or updating Taiga issues, user stories, tasks, comments, or wiki pages through the taiga MCP tools.
---

# Writing for Taiga

## When to use

Use Taiga tools only when the user explicitly mentions Taiga.
Do not search or update Taiga on your own initiative.
If the user does not mention Taiga, use another tool instead.

Apply these rules to all Taiga content: issue subjects, descriptions,
comments, user stories, tasks, and wiki pages.

## Issue lifecycle

Create a basic issue first. Put the initial problem in the description.
Enrich the issue later with comments. Add each new finding as one atomic
comment. Do not rewrite the description when new information arrives.

Write README and documentation prose in Simplified Technical English
(ASD-STE100) style. Do not mix the two styles.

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