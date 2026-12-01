// Secret detection over every file git tracks (and any staged file). It looks for provider keys, private keys and
// committed environment files, and fails with the file and line of each hit; the matched value is never printed.
// Run: node scripts/check-secrets.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const RULES = [
  ['AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['OpenAI / Anthropic style API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['Stripe live key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/],
  ['Resend API key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['connection string with a password', /\b(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?|redis):\/\/[^:/\s'"`]+:(?!ci@|\$\{|<|\*)[^@\s'"`]{3,}@(?!127\.0\.0\.1|localhost)/],
];

// Committed environment files are refused outright; templates are allowed.
const ENV_FILE = /(^|\/)\.env(\.[A-Za-z0-9_-]+)?$/;
const ENV_TEMPLATE = /\.(example|sample|template)$/;
const BINARY = /\.(png|jpe?g|gif|ico|webp|pdf|xlsx?|docx?|pptx?|zip|gz|woff2?|ttf|eot|mp4|lock)$/i;

const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\0').filter(Boolean);

const findings = [];
for (const file of tracked) {
  if (ENV_FILE.test(file) && !ENV_TEMPLATE.test(file)) {
    findings.push({ file, line: 0, rule: 'environment file must not be committed' });
    continue;
  }
  if (BINARY.test(file) || !fs.existsSync(file)) continue;
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 2_000_000) continue;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((text, i) => {
    if (/secret-scan:\s*allow/.test(text)) return;
    for (const [rule, re] of RULES) if (re.test(text)) findings.push({ file, line: i + 1, rule });
  });
}

if (findings.length) {
  for (const f of findings) console.error(`${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}`);
  console.error(`\n${findings.length} possible secret(s) found. Move the value to the environment or the sealed provider settings.`);
  process.exit(1);
}
console.log(`No secrets found in ${tracked.length} files.`);
