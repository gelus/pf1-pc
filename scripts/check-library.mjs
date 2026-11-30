// checks some of the library's entries, by id prefix, and prints each problem on its own line:
//   npm run check:library -- feat/ class/druid archetype/ranger/
// only the library spec runs, with LIBRARY_ONLY set (karma.conf.js), and the index is not written again, so several can
// run at once. the full check is npm test
import {spawn} from 'node:child_process';

const prefixes = process.argv.slice(2).filter(Boolean);
if (!prefixes.length) { console.error('name the entries to check, by id prefix: npm run check:library -- feat/ class/druid'); process.exit(2); }
const child = spawn('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadlessNoSandbox', '--include=src/app/library/library.spec.ts'],
  {env: {...process.env, LIBRARY_ONLY: prefixes.join(',')}, stdio: ['ignore', 'pipe', 'pipe']});
let out = '';
child.stdout.on('data', d => { out += d; });
child.stderr.on('data', d => { out += d; });
child.on('close', code => {
  const plain = out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const problems = [...new Set([...plain.matchAll(/LIBPROBLEM (.*)/g)].map(m => m[1].replace(/['\s]+$/, '')))];
  const checked = plain.match(/LIBCHECKED (\d+)/)?.[1];
  problems.forEach(p => console.log(p));
  const total = plain.match(/TOTAL: .*/g)?.pop();
  if (!checked) console.log(plain.split('\n').filter(l => /ERROR|Error|FAILED/.test(l)).slice(0, 30).join('\n'));
  console.log(`${checked ?? 0} entries checked, ${problems.length} problems${total ? ` (${total})` : ''}`);
  process.exit(problems.length || !checked ? 1 : code);
});
