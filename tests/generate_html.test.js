const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { escapeHtml, serializeJsonForScript, sanitizeRepoForClient } = require('../scripts/html_utils');
const { buildHtml } = require('../scripts/generate_html');

const baseDir = path.resolve(__dirname, '..');

test('serializeJsonForScript escapes script breakout sequences', () => {
  const payload = [{ name: 'test', desc: '</script><script>alert(1)</script> & $&' }];
  const serialized = serializeJsonForScript(payload);
  assert.ok(!serialized.includes('</script>'));
  assert.ok(serialized.includes('\\u003c/script\\u003e'));
});

test('escapeHtml escapes special HTML characters', () => {
  assert.equal(escapeHtml('<img src="x" onerror=\'alert(1)\'> &'), '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp;');
});

test('sanitizeRepoForClient strips rootFiles and devAssistance and normalizes tools', () => {
  const sanitized = sanitizeRepoForClient({
    name: 'demo',
    url: 'https://github.com/sandropeixoto/demo',
    isPrivate: true,
    isFork: false,
    category: 'Aplicações Web & SaaS',
    techStack: {
      primaryLanguage: 'TypeScript',
      languages: [],
      frameworks: ['React'],
      libraries: [],
      databases: [],
      cloud: [],
      tools: ['Google Gemini SDK', 'Google Gemini AI', 'Stripe API'],
      keyDependencies: [],
      rootFiles: ['.env', 'secrets.json'],
      devAssistance: ['Gemini Docs']
    }
  });

  assert.equal('rootFiles' in sanitized.techStack, false);
  assert.equal('devAssistance' in sanitized.techStack, false);
  assert.deepEqual(sanitized.techStack.tools, ['Google Gemini AI', 'Stripe']);
});

test('buildHtml safely embeds dataset without $ corruption or rootFiles leaks', () => {
  const template = fs.readFileSync(path.join(baseDir, 'src', 'template.html'), 'utf8');
  const styles = fs.readFileSync(path.join(baseDir, 'src', 'styles.css'), 'utf8');
  const appScript = fs.readFileSync(path.join(baseDir, 'src', 'app.js'), 'utf8');

  const html = buildHtml({
    repos: [
      {
        name: 'demo-repo',
        url: 'https://github.com/sandropeixoto/demo-repo',
        isPrivate: true,
        isFork: false,
        effectiveDescription: 'Teste </script> com $& e <tag>',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
        category: 'Aplicações Web & SaaS',
        techStack: {
          primaryLanguage: 'TypeScript',
          languages: [],
          frameworks: ['React'],
          libraries: [],
          databases: [],
          cloud: ['Firebase'],
          tools: ['Docker'],
          keyDependencies: [],
          rootFiles: ['.env', 'credentials_old.json']
        }
      }
    ],
    template,
    styles,
    appScript
  });

  assert.ok(!html.includes('__STYLES__'));
  assert.ok(!html.includes('__SCRIPT__'));
  assert.ok(!html.includes('__REPOS_JSON__'));
  assert.ok(!html.includes('__TOTAL_COUNT__'));
  assert.ok(!html.includes('credentials_old.json'));
  assert.ok(!html.includes('rootFiles'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('Teste \\u003c/script\\u003e com $\\u0026 e \\u003ctag\\u003e'));
  assert.ok(!html.includes('Teste </script>'));
});

test('generated index.html matches current dataset and contains no SVG className bug', () => {
  const indexHtml = fs.readFileSync(path.join(baseDir, 'index.html'), 'utf8');
  const repos = JSON.parse(fs.readFileSync(path.join(baseDir, 'data', 'repos_analyzed.json'), 'utf8'));

  assert.ok(!indexHtml.includes('"rootFiles"'));
  assert.ok(!indexHtml.includes('"devAssistance"'));
  assert.ok(!/\.className\s*=\s*['"](?:node-group|branch-link)/.test(indexHtml));
  assert.ok(indexHtml.includes(`${repos.length} repositórios`));
  assert.ok(indexHtml.includes('max-width: 1240px'));
  assert.ok(indexHtml.includes("tabindex: '0'"));
  assert.ok(indexHtml.includes("'aria-expanded':"));
});
