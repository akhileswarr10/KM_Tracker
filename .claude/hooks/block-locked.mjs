#!/usr/bin/env node
// PreToolUse hook for Claude Code. Exit code 2 blocks the tool call and shows stderr to the agent.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}

const toolInput = input.tool_input || {};
const target = toolInput.file_path || toolInput.notebook_path;
if (!target) process.exit(0);

const rel = path.relative(root, path.resolve(root, target)).split(path.sep).join('/');

const rules = readFileSync(path.join(root, 'locks/LOCKED_FILES.txt'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => line.split(/\s+/));

for (const [mode, p] of rules) {
  const hit = p.endsWith('/') ? rel.startsWith(p) : rel === p;
  if (!hit) continue;
  // freeze: creating new files is fine, changing existing ones is not
  if (mode === 'freeze' && !existsSync(path.join(root, rel))) continue;
  console.error(
    `BLOCKED: ${rel} is protected (${mode}). Do not edit it. ` +
      `Read AGENTS.md section 1. If the spec seems wrong, stop and ask the human.`
  );
  process.exit(2);
}
process.exit(0);
