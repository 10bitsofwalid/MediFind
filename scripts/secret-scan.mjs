// scripts/secret-scan.mjs
// Automated secret scanner for tracked and staged files (never prints secret values).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const stagedOnly = args.includes('--staged');

const BLOCKLIST_ALLOW_FILES = new Set([
  'backend/src/config/env.ts',
  'backend/src/utils/accountSecurity.ts',
  'backend/tests/stagingIsolation.test.ts',
  'backend/tests/seedResetSafety.test.mjs',
  'scripts/secret-scan.mjs',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.json', '.md', '.yaml', '.yml', '.txt', '.html', '.sh',
]);

const RULES = [
  {
    id: 'FORBIDDEN_ENV_FILE',
    message: 'Unignored .env file must never be staged or committed.',
    testFilePath: (filePath) => {
      const base = path.basename(filePath);
      return (base === '.env' || base.startsWith('.env.')) && base !== '.env.example';
    },
  },
  {
    id: 'CREDENTIALED_MONGO_URI',
    message: 'MongoDB URI with embedded credentials detected.',
    regex: /mongodb(?:\+srv)?:\/\/[^/\s'"<>]+:[^@\s'"<>]+@[^\s'"<>]+/i,
    allowInTestsAndExamples: true,
  },
  {
    id: 'MONGODB_ATLAS_CREDENTIALED_URI',
    message: 'Credentialed *.mongodb.net Atlas URI detected (use *.example.net in tests or <placeholders> in examples).',
    regex: /mongodb(?:\+srv)?:\/\/[^/\s'"<>]+:[^@\s'"<>]+@[^\s'"<>]*\.mongodb\.net\b/i,
  },
  {
    id: 'PRIVATE_KEY_MATERIAL',
    message: 'Private key header detected.',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    id: 'CLOUD_OR_SCM_TOKEN',
    message: 'Cloud or source-control access token pattern detected.',
    regex: /\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk_live_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/,
  },
  {
    id: 'HARDCODED_JWT_TOKEN',
    message: 'Signed JWT token literal detected.',
    regex: /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/,
    allowInTestsAndExamples: true,
  },
  {
    id: 'LEGACY_EXPOSED_DEMO_OR_JWT_SECRET',
    message: 'Exposed legacy demo password or default JWT secret detected.',
    regex: /MediFind2026!Demo|SafeDemoPassword2026!|SafeDemoAdminPassword2026!|medifind_jwt_secret_dev_key_2026|fallback_development_secret_medifind_2026|your_development_jwt_secret_change_in_production/,
    allowInBlocklistFiles: true,
  },
];

function getFilesToScan() {
  const gitArgs = stagedOnly
    ? ['diff', '--cached', '--name-only', '--diff-filter=ACM']
    : ['ls-files'];
  const out = execFileSync('git', gitArgs, { encoding: 'utf8' });
  return out
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\\/g, '/'))
    .filter(Boolean);
}

function readFileContent(filePath) {
  if (stagedOnly) {
    return execFileSync('git', ['show', `:${filePath}`], { encoding: 'utf8' });
  }
  return fs.readFileSync(filePath, 'utf8');
}

function isTestOrExampleLine(filePath, line) {
  if (filePath.includes('/tests/') || filePath.startsWith('backend/tests/') || filePath.startsWith('frontend/tests/')) {
    return true;
  }
  if (/example\.net|example\.com|medifind\.example|<[a-z0-9_]+>/i.test(line)) {
    return true;
  }
  return false;
}

const files = getFilesToScan();
const findings = [];

for (const filePath of files) {
  for (const rule of RULES) {
    if (rule.testFilePath && rule.testFilePath(filePath)) {
      findings.push({ filePath, line: 0, ruleId: rule.id, message: rule.message });
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath);
  if (!TEXT_EXTENSIONS.has(ext) && !base.startsWith('.env')) {
    continue;
  }

  let content = '';
  try {
    content = readFileContent(filePath);
  } catch {
    continue;
  }

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of RULES) {
      if (!rule.regex) continue;
      if (rule.allowInBlocklistFiles && BLOCKLIST_ALLOW_FILES.has(filePath)) continue;
      if (rule.regex.test(line)) {
        if (rule.allowInTestsAndExamples && isTestOrExampleLine(filePath, line)) {
          continue;
        }
        findings.push({
          filePath,
          line: i + 1,
          ruleId: rule.id,
          message: rule.message,
        });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`[SecretScan] FAILED: ${findings.length} potential secret/credential issue(s) found:`);
  for (const f of findings) {
    const loc = f.line > 0 ? `${f.filePath}:${f.line}` : f.filePath;
    console.error(`  - [${f.ruleId}] ${loc}: ${f.message}`);
  }
  process.exit(1);
}

console.log(
  `[SecretScan] PASSED: scanned ${files.length} ${stagedOnly ? 'staged' : 'tracked'} file(s) with 0 secret exposures.`
);
