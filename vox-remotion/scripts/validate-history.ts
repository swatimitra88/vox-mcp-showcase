// Validates History props against the real composition schema, outside Remotion, so callers
// (vox-mcp render_history) can reject a project before spending TTS credits.
// Usage: esbuild-bundle this file, then `node validate-history.mjs props.json` → {"ok": bool, "issues": [...]}
import {readFileSync} from 'node:fs';
import {historyPropsSchema} from '../src/history/schema';

const parsed = historyPropsSchema.safeParse(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const issues = parsed.success
  ? []
  : parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
process.stdout.write(JSON.stringify({ok: parsed.success, issues}));
