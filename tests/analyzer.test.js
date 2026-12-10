const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ANALYZER_VERSION,
  normalizeToolName,
  parseRequirements,
  parsePyprojectToml,
  extractReadmeSummary,
  detectTechStack,
  categorizeRepo,
  normalizeStoredRepo
} = require('../scripts/analyzer');

test('normalizeToolName unifies legacy names', () => {
  assert.equal(normalizeToolName('Google Gemini SDK'), 'Google Gemini AI');
  assert.equal(normalizeToolName('Stripe API'), 'Stripe');
  assert.equal(normalizeToolName('Docker'), 'Docker');
});

test('parseRequirements strips comments, extras, markers, flags, and versions', () => {
  const input = [
    '# comment',
    '-r base.txt',
    '-e git+https://example.com/repo.git',
    'fastapi>=0.110.0 # web framework',
    'uvicorn[standard]==0.29.0; python_version >= "3.10"',
    'google-genai @ https://example.com/pkg.whl',
    'anthropic!=0.1.0'
  ].join('\n');

  assert.deepEqual(parseRequirements(input), [
    'fastapi',
    'uvicorn',
    'google-genai',
    'anthropic'
  ]);
});

test('parsePyprojectToml extracts PEP 621 and Poetry dependencies', () => {
  const toml = `
[project]
name = "demo"
dependencies = [
  "fastapi>=0.110",
  "google-genai>=1.0",
]

[tool.poetry.dependencies]
python = "^3.12"
anthropic = "^0.40"
`;
  const deps = parsePyprojectToml(toml);
  assert.ok(deps.includes('fastapi'));
  assert.ok(deps.includes('google-genai'));
  assert.ok(deps.includes('anthropic'));
  assert.ok(!deps.includes('python'));
});

test('extractReadmeSummary skips fenced code blocks and strips markdown formatting', () => {
  const readme = `
# Projeto Exemplo
![badge](https://img.shields.io/badge/test-ok)

\`\`\`bash
npm install foo
const hiddenCodeLine = true;
\`\`\`

- Plataforma **moderna** para [automação](https://example.com) com \`Node.js\`.
Segunda linha útil do resumo.
`;
  const summary = extractReadmeSummary(readme);
  assert.equal(
    summary,
    'Plataforma moderna para automação com Node.js. Segunda linha útil do resumo.'
  );
  assert.ok(!summary.includes('npm install'));
  assert.ok(!summary.includes('hiddenCodeLine'));
});

test('detectTechStack detects modern Python/Go/Rust stacks without leaking rootFiles', () => {
  const stack = detectTechStack(
    { name: 'ai-service', primaryLanguage: { name: 'Python' } },
    [],
    [],
    [['google-genai', 'anthropic', 'supabase']],
    null,
    { entries: [{ name: '.env' }, { name: 'credentials_old.json' }, { name: 'Dockerfile' }] },
    { edges: [{ size: 1000, node: { name: 'Python' } }] },
    { pyproject: '[project]\ndependencies = ["fastapi>=0.111"]' }
  );

  assert.ok(stack.frameworks.includes('FastAPI'));
  assert.ok(stack.databases.includes('Supabase'));
  assert.ok(stack.tools.includes('Google Gemini AI'));
  assert.ok(stack.tools.includes('Claude AI'));
  assert.ok(stack.tools.includes('Docker'));
  assert.equal('rootFiles' in stack, false);
  assert.equal('devAssistance' in stack, false);
});

test('categorizeRepo prevents "ia" substring false positives and preserves GestorGov & sites', () => {
  const reactStack = { primaryLanguage: 'TypeScript', frameworks: ['React', 'Vite'], tools: [] };
  assert.equal(
    categorizeRepo({ name: 'Websidian' }, reactStack, 'Clone web do Obsidian construído com React'),
    'Aplicações Web & SaaS'
  );
  assert.equal(
    categorizeRepo(
      { name: 'GuiaPA' },
      { primaryLanguage: 'TypeScript', frameworks: ['React', 'Express'], tools: ['Google Gemini AI'] },
      'Guia Turistico do Pará'
    ),
    'Aplicações Web & SaaS'
  );
  assert.equal(
    categorizeRepo(
      { name: 'PDV-MEI' },
      { primaryLanguage: 'TypeScript', frameworks: ['React', 'Express'], tools: ['Google Gemini AI'] },
      'PDV e Estoque Comercial'
    ),
    'Aplicações Web & SaaS'
  );
  assert.equal(
    categorizeRepo(
      { name: 'GestorGov' },
      { primaryLanguage: 'JavaScript', frameworks: [], tools: [] },
      'Portal institucional de autenticação unificada'
    ),
    'Sistemas de Gestão & Governança'
  );
  assert.equal(
    categorizeRepo(
      { name: 'Site-Fundacao-Pestalozzi-do-Para' },
      reactStack,
      'Site institucional da Fundação Pestalozzi'
    ),
    'Sites Institucionais & Portais'
  );
  assert.equal(
    categorizeRepo(
      { name: 'Voto-Links' },
      reactStack,
      'LinkTree do Voto Solutions'
    ),
    'Sites Institucionais & Portais'
  );
  assert.equal(
    categorizeRepo(
      { name: 'Gestor-IA' },
      { primaryLanguage: 'TypeScript', frameworks: ['React'], tools: [] },
      'Assistente de gestão'
    ),
    'Sistemas de Gestão & Governança'
  );
  assert.equal(
    categorizeRepo(
      { name: 'AgentDev' },
      { primaryLanguage: 'Python', frameworks: ['Flask'], tools: ['OpenAI API'] },
      'Ecossistema para agentes autônomos'
    ),
    'Inteligência Artificial & Agentes'
  );
});

test('normalizeStoredRepo strips sensitive fields and upgrades analyzerVersion', () => {
  const normalized = normalizeStoredRepo({
    name: 'GuiaPA',
    url: 'https://github.com/sandropeixoto/GuiaPA',
    isPrivate: true,
    isFork: false,
    description: 'Guia Turistico do Pará',
    readmeSummary: '',
    effectiveDescription: 'Guia Turistico do Pará',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    pushedAt: '2026-01-02T00:00:00Z',
    category: 'Inteligência Artificial & Agentes',
    techStack: {
      primaryLanguage: 'TypeScript',
      languages: [],
      frameworks: ['React'],
      libraries: [],
      databases: [],
      cloud: [],
      tools: ['Google Gemini SDK', 'Stripe API'],
      keyDependencies: [],
      rootFiles: ['.env', 'api_keys.php'],
      devAssistance: ['Gemini Docs']
    }
  });

  assert.equal(normalized.analyzerVersion, ANALYZER_VERSION);
  assert.equal(normalized.category, 'Aplicações Web & SaaS');
  assert.deepEqual(normalized.techStack.tools, ['Google Gemini AI', 'Stripe']);
  assert.equal('rootFiles' in normalized.techStack, false);
  assert.equal('devAssistance' in normalized.techStack, false);
});
