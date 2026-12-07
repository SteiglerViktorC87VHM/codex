const fs = require('node:fs');
const path = require('node:path');

const limits = {
  'no-unsafe-member-access': 84,
  'no-unsafe-assignment': 44,
  'no-unsafe-argument': 8,
  'no-unsafe-call': 3,
  'no-unsafe-return': 1,
  'no-unsafe-enum-comparison': 1,
  'no-floating-promises': 0,
  'no-misused-promises': 0,
};
const counts = Object.fromEntries(Object.keys(limits).map(rule => [rule, 0]));
const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const source = path.resolve('src') + path.sep;
let applicationFiles = 0;
for (const file of report) {
  if (!file.filePath.startsWith(source) || file.filePath.endsWith('.spec.ts')) continue;
  applicationFiles++;
  for (const message of file.messages) {
    if (message.fatal) throw new Error(`ESLint parser failure in ${file.filePath}: ${message.message}`);
    const rule = message.ruleId?.replace(/^@typescript-eslint\//, '');
    if (Object.hasOwn(counts, rule)) counts[rule]++;
  }
}
if (!applicationFiles) throw new Error('The lint report contains no backend application files.');
for (const [rule, limit] of Object.entries(limits)) {
  console.log(`${rule}: ${counts[rule]} / ${limit}`);
  if (counts[rule] > limit) process.exitCode = 1;
}
