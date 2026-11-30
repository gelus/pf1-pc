// runs only the specs named, by path or glob, and prints the failures alone:
//   npm run test:quick -- src/app/rules/feature-choices.spec.ts 'src/app/ai/**/*.spec.ts'
// the full suite (the whole library checked) is npm test
import {spawn} from 'node:child_process';

const specs = process.argv.slice(2).filter(Boolean);
if (!specs.length) { console.error('name the specs: npm run test:quick -- src/app/rules/feature-choices.spec.ts'); process.exit(2); }
const child = spawn('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadlessNoSandbox', ...specs.map(s => `--include=${s}`)],
  {stdio: ['ignore', 'pipe', 'pipe']});
let out = '';
child.stdout.on('data', d => { out += d; });
child.stderr.on('data', d => { out += d; });
child.on('close', code => {
  const lines = out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split('\n');
  // each failure with the lines that say why
  lines.forEach((line, i) => {
    if (/FAILED$/.test(line) && !/Executed/.test(line)) console.log([line.replace(/^.*?\) /, ''), ...lines.slice(i + 1, i + 5)].join('\n'));
    if (/ERROR|error TS/.test(line)) console.log(line);
  });
  console.log(lines.filter(l => /TOTAL:/.test(l)).pop() || 'no total: the build failed (above)');
  process.exit(code ?? 1);
});
