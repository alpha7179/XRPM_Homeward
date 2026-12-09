import fs from 'node:fs';
const [mode, rawProject, base, tip, ...paths] = process.argv.slice(2);
const project = decodeURIComponent(rawProject);
const api = `https://gitlab.verse8.io/api/v4/projects/${encodeURIComponent(project)}/repository`;
async function get(url) {
  const res = await fetch(url);
  if (res.ok) return res;
  throw new Error(`GitLab HTTP ${res.status}: ${await res.text()}`);
}
const isProtected = (p) => p.split('/').some((s) => s.startsWith('.env') || s.startsWith('.verse8')) || ['.agent8.lock', 'committedAt'].includes(p.split('/').pop());
const notCopied = /^PROJECT\/|(^|\/)(AGENTS\.md|CLAUDE\.md|\.mcp\.json|opencode\.jsonc?)$|(^|\/)(\.claude|\.agents|\.opencode)\//;
const flagged = /(^|\/)(package\.json|package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|\.npmrc|bunfig\.toml|\.gitlab-ci\.yml|[^/]*\.config\.[cm]?[jt]s|server\.[cm]?[jt]s)$|^(server|scripts|\.husky|\.githooks|\.github)\//;
const compare = await (await get(`${api}/compare?from=${encodeURIComponent(base)}&to=${encodeURIComponent(tip)}&straight=true`)).json();
if (compare.compare_timeout || compare.diffs.length >= 1000) throw new Error('GitLab compare incomplete; narrow the range.');
const files = compare.diffs.filter((d) => !isProtected(d.old_path) && !isProtected(d.new_path));
if (mode === 'list') {
  for (const c of compare.commits) console.log(`commit ${c.short_id} ${c.title.trim()}`);
  for (const d of files) {
    const kind = d.new_file ? 'added' : d.deleted_file ? 'deleted' : d.renamed_file ? 'renamed' : 'changed';
    const tag = notCopied.test(d.new_path) || notCopied.test(d.old_path) ? ' [not copied]' : flagged.test(d.new_path) || flagged.test(d.old_path) ? ' [FLAG]' : '';
    console.log(`${kind} ${d.renamed_file ? `${d.old_path} -> ` : ''}${d.new_path}${tag}${d.diff ? '' : ' (no diff text)'}`);
  }
  console.log(`left out (protected): ${compare.diffs.length - files.length} file(s)`);
  process.exit(0);
}
if (mode === 'diff') {
  for (const p of paths) {
    const d = files.find((x) => x.new_path === p || x.old_path === p);
    console.log(d ? `--- ${d.new_path}\n${d.diff || '(no diff text — binary or too large)'}` : `--- ${p}: not in range or protected`);
  }
  process.exit(0);
}
const raw = async (p, ref) => Buffer.from(await (await get(`${api}/files/${encodeURIComponent(p)}/raw?ref=${encodeURIComponent(ref)}`)).arrayBuffer());
const local = (p) => fs.existsSync(p) ? fs.readFileSync(p) : null;
const same = (a, b) => a !== null && b !== null && a.equals(b);
const steps = [];
for (const d of files) {
  if (notCopied.test(d.new_path) || notCopied.test(d.old_path)) continue;
  const before = d.new_file ? null : await raw(d.old_path, base);
  const after = d.deleted_file ? null : await raw(d.new_path, tip);
  const hereOld = local(d.old_path);
  const hereNew = d.renamed_file ? local(d.new_path) : hereOld;
  let action;
  if (d.deleted_file) action = hereOld === null ? 'same' : same(hereOld, before) ? 'delete' : 'merge';
  else if (same(hereNew, after) && (!d.renamed_file || hereOld === null)) action = 'same';
  else if (d.new_file) action = hereNew === null ? 'take' : 'merge';
  else if (d.renamed_file) action = same(hereOld, before) && hereNew === null ? 'take' : 'merge';
  else action = same(hereOld, before) ? 'take' : 'merge';
  steps.push({ d, action, after });
}
if (mode === 'plan') {
  for (const { d, action } of steps) console.log(`${action.padEnd(6)} ${d.renamed_file ? `${d.old_path} -> ` : ''}${d.new_path}${action === 'merge' ? ' (changed here too — merge by hand)' : ''}`);
  process.exit(0);
}
if (mode === 'apply') {
  const done = [];
  for (const { d, action, after } of steps) {
    if (action === 'delete') fs.rmSync(d.old_path);
    else if (action === 'take') {
      fs.mkdirSync(d.new_path.split('/').slice(0, -1).join('/') || '.', { recursive: true });
      fs.writeFileSync(d.new_path, after);
      if (d.renamed_file) fs.rmSync(d.old_path);
    } else continue;
    done.push(`${action} ${d.new_path}`);
  }
  console.log(`applied ${done.length} file(s):\n${done.join('\n')}`);
}
