const ANALYZER_VERSION = 2;

const TOOL_NAME_MAP = {
  'Google Gemini SDK': 'Google Gemini AI',
  'Stripe API': 'Stripe'
};

/**
 * Normalizes legacy tool names to a consistent canonical taxonomy.
 * @param {string} name
 * @returns {string}
 */
function normalizeToolName(name) {
  return TOOL_NAME_MAP[name] || name;
}

/**
 * Parses a package.json payload into normalized metadata and dependency names.
 * @param {string|null|undefined} text
 * @returns {object|null}
 */
function parsePackageJson(text) {
  if (!text) return null;
  try {
    const pkg = JSON.parse(text);
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    return {
      name: pkg.name,
      version: pkg.version,
      type: pkg.type,
      scripts: Object.keys(pkg.scripts || {}),
      deps: Object.keys(deps),
      allDeps: deps
    };
  } catch (e) {
    return null;
  }
}

/**
 * Parses a composer.json payload into normalized metadata and dependency names.
 * @param {string|null|undefined} text
 * @returns {object|null}
 */
function parseComposerJson(text) {
  if (!text) return null;
  try {
    const comp = JSON.parse(text);
    const deps = { ...(comp.require || {}), ...(comp['require-dev'] || {}) };
    return {
      name: comp.name,
      description: comp.description,
      deps: Object.keys(deps)
    };
  } catch (e) {
    return null;
  }
}

/**
 * Parses Python requirements.txt lines, stripping comments, markers, extras, and version specifiers.
 * @param {string|null|undefined} text
 * @returns {string[]}
 */
function parseRequirements(text) {
  if (!text) return [];
  const results = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('-')) continue;
    // Strip environment markers (; python_version < ...)
    line = line.split(';')[0].trim();
    // Handle PEP 508 URL dependencies (pkg @ https://...)
    line = line.split(/\s+@\s+/)[0].trim();
    // Strip version specifiers
    line = line.split(/===|==|>=|<=|~=|!=|>|<|=/)[0].trim();
    // Strip extras (uvicorn[standard] -> uvicorn)
    line = line.replace(/\[[^\]]*\]$/, '').trim();
    if (line) results.push(line.toLowerCase());
  }
  return Array.from(new Set(results));
}

/**
 * Extracts dependency package names from [project].dependencies or [tool.poetry.dependencies] in pyproject.toml.
 * @param {string|null|undefined} text
 * @returns {string[]}
 */
function parsePyprojectToml(text) {
  if (!text) return [];
  const deps = new Set();

  // PEP 621: dependencies = [ "fastapi>=0.110", ... ]
  const pep621Match = text.match(/\[project\][\s\S]*?\bdependencies\s*=\s*\[([\s\S]*?)\]/);
  if (pep621Match) {
    const itemRegex = /["']([^"']+)["']/g;
    let match;
    while ((match = itemRegex.exec(pep621Match[1])) !== null) {
      const parsed = parseRequirements(match[1]);
      parsed.forEach(d => deps.add(d));
    }
  }

  // Poetry: [tool.poetry.dependencies]
  const poetryMatch = text.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(?:\n\[|$)/);
  if (poetryMatch) {
    for (const rawLine of poetryMatch[1].split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) continue;
      const kv = line.match(/^([A-Za-z0-9._-]+)\s*=/);
      if (kv && kv[1].toLowerCase() !== 'python') {
        deps.add(kv[1].toLowerCase());
      }
    }
  }

  return Array.from(deps);
}

/**
 * Extracts a clean prose summary from README markdown, skipping fenced code blocks and formatting noise.
 * @param {string|null|undefined} text
 * @returns {string}
 */
function extractReadmeSummary(text) {
  if (!text) return '';
  const contentLines = [];
  let inCodeBlock = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;
    if (
      !trimmed ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('![') ||
      trimmed.startsWith('[!') ||
      trimmed.startsWith('<') ||
      trimmed.startsWith('---') ||
      trimmed.startsWith('***') ||
      trimmed.startsWith('===') ||
      trimmed.startsWith('|')
    ) {
      continue;
    }

    const cleaned = trimmed
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .trim();

    if (cleaned) contentLines.push(cleaned);
    if (contentLines.length >= 3) break;
  }

  if (contentLines.length === 0) return '';
  let summary = contentLines.join(' ');
  if (summary.length > 220) summary = summary.substring(0, 217) + '...';
  return summary;
}

/**
 * Detects frameworks, libraries, databases, cloud providers, and tools from manifests and file structure.
 * Never persists sensitive rootFiles or legacy devAssistance fields.
 */
function detectTechStack(repo, pkgs, composers, reqsLists, pubspecData, files, languagesData, extraManifests = {}) {
  const frameworks = new Set();
  const libraries = new Set();
  const tools = new Set();
  const databases = new Set();
  const cloud = new Set();

  const fileNames = (files?.entries || []).map(e => e.name);
  const fileNamesLower = fileNames.map(f => f.toLowerCase());

  const allPkgDeps = [];
  pkgs.forEach(p => { if (p && p.deps) allPkgDeps.push(...p.deps); });
  const allCompDeps = [];
  composers.forEach(c => { if (c && c.deps) allCompDeps.push(...c.deps); });
  const allReqs = [];
  reqsLists.forEach(r => { if (Array.isArray(r)) allReqs.push(...r.map(x => String(x).toLowerCase())); });

  const pyprojectDeps = parsePyprojectToml(extraManifests.pyproject);
  pyprojectDeps.forEach(d => {
    if (!allReqs.includes(d)) allReqs.push(d);
  });

  // Frontend Frameworks
  if (allPkgDeps.includes('next') || fileNamesLower.some(f => f.startsWith('next.config'))) frameworks.add('Next.js');
  if (allPkgDeps.includes('react')) frameworks.add('React');
  if (allPkgDeps.includes('vue') || fileNamesLower.some(f => f.startsWith('nuxt.config'))) frameworks.add('Vue.js');
  if (allPkgDeps.includes('nuxt')) frameworks.add('Nuxt.js');
  if (allPkgDeps.includes('astro') || fileNamesLower.some(f => f.startsWith('astro.config'))) frameworks.add('Astro');
  if (allPkgDeps.includes('svelte')) frameworks.add('Svelte');
  if (allPkgDeps.includes('vite') || fileNamesLower.some(f => f.startsWith('vite.config'))) frameworks.add('Vite');
  if (allPkgDeps.includes('@remix-run/react')) frameworks.add('Remix');

  // Styling & UI
  if (allPkgDeps.includes('tailwindcss') || allPkgDeps.includes('@tailwindcss/vite') || fileNamesLower.some(f => f.startsWith('tailwind.config'))) libraries.add('Tailwind CSS');
  if (allPkgDeps.includes('bootstrap')) libraries.add('Bootstrap');
  if (allPkgDeps.includes('lucide-react')) libraries.add('Lucide Icons');
  if (allPkgDeps.includes('motion') || allPkgDeps.includes('framer-motion')) libraries.add('Framer Motion');
  if (allPkgDeps.some(d => d.startsWith('@radix-ui'))) libraries.add('Radix UI');
  if (allPkgDeps.includes('@mui/material')) libraries.add('Material UI');

  // Backend / Server JS/TS
  if (allPkgDeps.includes('express')) frameworks.add('Express');
  if (allPkgDeps.includes('fastify')) frameworks.add('Fastify');
  if (allPkgDeps.includes('@nestjs/core')) frameworks.add('NestJS');
  if (allPkgDeps.includes('hono')) frameworks.add('Hono');

  // PHP
  if (allCompDeps.includes('laravel/framework') || fileNamesLower.includes('artisan')) frameworks.add('Laravel');
  if (allCompDeps.includes('slim/slim')) frameworks.add('Slim');
  if (allCompDeps.some(d => d.startsWith('symfony/'))) frameworks.add('Symfony');

  // Python
  if (allReqs.some(r => r.includes('fastapi'))) frameworks.add('FastAPI');
  if (allReqs.some(r => r.includes('flask'))) frameworks.add('Flask');
  if (allReqs.some(r => r.includes('django')) || fileNamesLower.includes('manage.py')) frameworks.add('Django');
  if (allReqs.some(r => r.includes('mediapipe') || r.includes('opencv'))) tools.add('Computer Vision');

  // Go & Rust
  const goModText = extraManifests.goMod || '';
  if (goModText || fileNamesLower.includes('go.mod')) {
    if (goModText.includes('github.com/gin-gonic/gin')) frameworks.add('Gin');
    if (goModText.includes('github.com/gofiber/fiber')) frameworks.add('Fiber');
    if (goModText.includes('github.com/labstack/echo')) frameworks.add('Echo');
    if (goModText.includes('github.com/go-chi/chi')) frameworks.add('Chi');
  }
  const cargoText = extraManifests.cargoToml || '';
  if (cargoText || fileNamesLower.includes('cargo.toml')) {
    if (/\btokio\b/.test(cargoText)) libraries.add('Tokio');
    if (/\baxum\b/.test(cargoText)) frameworks.add('Axum');
    if (/\bactix-web\b/.test(cargoText)) frameworks.add('Actix Web');
    if (/\btauri\b/.test(cargoText)) frameworks.add('Tauri');
  }

  // Mobile / Desktop
  if (pubspecData || fileNamesLower.includes('pubspec.yaml')) frameworks.add('Flutter');
  if (allPkgDeps.includes('react-native')) frameworks.add('React Native');
  if (allPkgDeps.includes('expo')) frameworks.add('Expo');
  if (allPkgDeps.includes('electron')) frameworks.add('Electron');

  // Databases & ORMs
  if (allPkgDeps.includes('@prisma/client') || allPkgDeps.includes('prisma')) databases.add('Prisma ORM');
  if (allPkgDeps.includes('drizzle-orm')) databases.add('Drizzle ORM');
  if (allPkgDeps.includes('mongoose') || allPkgDeps.includes('mongodb')) databases.add('MongoDB');
  if (allPkgDeps.includes('pg') || allReqs.some(r => r.includes('psycopg'))) databases.add('PostgreSQL');
  if (allPkgDeps.includes('mysql2') || allCompDeps.includes('doctrine/dbal') || fileNamesLower.some(f => f.includes('mysql'))) databases.add('MySQL');
  if (allPkgDeps.includes('better-sqlite3') || allPkgDeps.includes('sqlite3') || fileNamesLower.some(f => f.includes('.sqlite'))) databases.add('SQLite');
  if (allPkgDeps.includes('@supabase/supabase-js') || allReqs.some(r => r === 'supabase') || fileNamesLower.includes('supabase')) databases.add('Supabase');

  // Cloud & BaaS
  if (fileNamesLower.includes('firebase.json') || fileNamesLower.includes('.firebaserc') || allPkgDeps.includes('firebase') || allPkgDeps.includes('firebase-admin')) {
    cloud.add('Firebase');
  }
  if (fileNamesLower.some(f => f.startsWith('wrangler')) || allPkgDeps.includes('wrangler') || allPkgDeps.includes('@cloudflare/workers-types')) {
    cloud.add('Cloudflare Workers');
  }
  if (fileNamesLower.includes('dockerfile') || fileNamesLower.includes('docker-compose.yml') || fileNamesLower.includes('docker-compose.yaml') || fileNamesLower.some(f => f.startsWith('dockerfile.'))) {
    tools.add('Docker');
  }
  if (fileNamesLower.includes('vercel.json')) cloud.add('Vercel');
  if (fileNamesLower.includes('netlify.toml')) cloud.add('Netlify');

  // AI & Services
  if (allPkgDeps.includes('openai') || allReqs.some(r => r.includes('openai'))) tools.add('OpenAI API');
  if (allPkgDeps.some(d => d.includes('genai') || d.includes('generative-ai')) || allReqs.some(r => r === 'google-genai' || r.includes('google-generativeai'))) {
    tools.add('Google Gemini AI');
  }
  if (allPkgDeps.includes('@anthropic-ai/sdk') || allReqs.some(r => r === 'anthropic')) tools.add('Claude AI');
  if (allPkgDeps.includes('resend') || allReqs.some(r => r.includes('resend'))) tools.add('Resend Email');
  if (allPkgDeps.includes('stripe') || allReqs.some(r => r === 'stripe')) tools.add('Stripe');
  if (allPkgDeps.includes('whatsapp-web.js') || allPkgDeps.includes('@whiskeysockets/baileys') || (repo.description && repo.description.toLowerCase().includes('w-api')) || fileNamesLower.some(f => f.includes('uazapi'))) {
    tools.add('WhatsApp API');
  }

  const languages = (languagesData?.edges || []).map(edge => ({
    name: edge.node.name,
    size: edge.size
  }));
  const totalBytes = languages.reduce((acc, l) => acc + l.size, 0);
  const languagesWithPercent = languages.map(l => ({
    ...l,
    percentage: totalBytes > 0 ? Number(((l.size / totalBytes) * 100).toFixed(1)) : 0
  }));

  const meaningfulPkg = allPkgDeps.filter(d => !d.startsWith('@types/') && !['typescript', 'prettier', 'eslint', 'autoprefixer', 'postcss'].includes(d));
  const topDeps = Array.from(new Set([...meaningfulPkg, ...allReqs, ...allCompDeps])).slice(0, 12);

  return {
    primaryLanguage: repo.primaryLanguage?.name || (languages[0]?.name) || 'N/A',
    languages: languagesWithPercent,
    frameworks: Array.from(frameworks),
    libraries: Array.from(libraries),
    databases: Array.from(databases),
    cloud: Array.from(cloud),
    tools: Array.from(new Set(Array.from(tools).map(normalizeToolName))),
    keyDependencies: topDeps
  };
}

/**
 * Assigns a repository to one of the portfolio categories using explicit rules and safe boundaries.
 */
function categorizeRepo(repo, techStack, effectiveDescription) {
  const name = repo.name.toLowerCase();
  const desc = (effectiveDescription || '').toLowerCase();
  const tools = (techStack.tools || []).map(normalizeToolName);
  const fws = techStack.frameworks || [];
  const lang = techStack.primaryLanguage;

  // 1. Mobile
  if (fws.includes('Flutter') || fws.includes('React Native') || lang === 'Dart') {
    return 'Mobile & Multiplataforma';
  }

  // 2a. Explicit institutional sites / link portals take precedence over domain keywords like "pestalozzi" or "voto"
  if (name.startsWith('site-') || name.includes('linktree') || name.includes('links')) {
    return 'Sites Institucionais & Portais';
  }

  // 2b. Gestão Pública & Corporativa (runs before generic "institucional" description match so GestorGov fits here)
  if (
    name.includes('sepam') ||
    name.includes('saude') ||
    name.includes('gestao') ||
    name.includes('contratacoes') ||
    name.includes('contrato') ||
    name.includes('pestalozzi') ||
    name.includes('auragov') ||
    name.includes('gestorgov') ||
    name.includes('clubsync') ||
    name.includes('associa') ||
    name.includes('voto') ||
    name.includes('axis') ||
    desc.includes('gestão') ||
    desc.includes('processos administrativos')
  ) {
    return 'Sistemas de Gestão & Governança';
  }

  // 3. Remaining Institutional Sites & Landing Pages by description
  if (desc.includes('landing page') || desc.includes('institucional')) {
    return 'Sites Institucionais & Portais';
  }

  // 4. Comunicação, WhatsApp & Mensageria
  if (
    name.includes('whatsapp') ||
    name.includes('zap') ||
    name.includes('resend') ||
    name.includes('telegram') ||
    desc.includes('whatsapp') ||
    desc.includes('telegram') ||
    desc.includes('w-api') ||
    desc.includes('uazapi')
  ) {
    return 'Comunicação, Automação & Bots';
  }

  // 5. Inteligência Artificial (uses word boundaries to avoid false positives like Websidian / GuiaPA / Affiliate)
  const hasAiTokenInName = /(?:^|[-_\s])(ia|ai)(?:$|[-_\s])/i.test(name);
  const hasAiTokenInDesc = /\b(ia|inteligência artificial|agente[s]?|llm)\b/i.test(desc);
  if (
    name.includes('cabine-de-fotos') ||
    name.includes('agent') ||
    name.includes('nanovoice') ||
    name.includes('ideia2media') ||
    name.includes('thinking-to-youtube') ||
    hasAiTokenInName ||
    desc.includes('inteligência artificial generativa') ||
    desc.includes('ia generativa') ||
    tools.includes('OpenAI API') ||
    tools.includes('Computer Vision') ||
    (tools.includes('Google Gemini AI') && hasAiTokenInDesc)
  ) {
    return 'Inteligência Artificial & Agentes';
  }

  // 6. Ferramentas, Utilitários & Desktop
  if (
    name.includes('cli') ||
    name.includes('tool') ||
    name.includes('cofre') ||
    name.includes('btcview') ||
    name.includes('monitor') ||
    name.includes('converter') ||
    name.includes('enhancer') ||
    fws.includes('Electron')
  ) {
    return 'Ferramentas, CLIs & Utilitários';
  }

  // 7. Backends & APIs
  if (
    lang === 'PHP' ||
    (lang === 'Python' && !fws.includes('React') && !fws.includes('Next.js')) ||
    fws.includes('FastAPI') ||
    fws.includes('Flask') ||
    (fws.includes('Express') && !fws.includes('React') && !fws.includes('Vite'))
  ) {
    return 'Backends, APIs & Serviços';
  }

  // 8. Aplicações Web & SaaS
  if (fws.includes('React') || fws.includes('Next.js') || fws.includes('Vite') || lang === 'TypeScript' || lang === 'JavaScript') {
    return 'Aplicações Web & SaaS';
  }

  return 'Outros Projetos';
}

/**
 * Normalizes an already-analyzed repository record in place without contacting GitHub.
 * Strips rootFiles and devAssistance, normalizes tool names, and recomputes category.
 */
function normalizeStoredRepo(repo) {
  const techStack = repo.techStack || {};
  const normalizedTools = Array.from(new Set((techStack.tools || []).map(normalizeToolName)));
  const cleanTechStack = {
    primaryLanguage: techStack.primaryLanguage || 'N/A',
    languages: techStack.languages || [],
    frameworks: techStack.frameworks || [],
    libraries: techStack.libraries || [],
    databases: techStack.databases || [],
    cloud: techStack.cloud || [],
    tools: normalizedTools,
    keyDependencies: techStack.keyDependencies || []
  };

  const effectiveDescription = repo.effectiveDescription || repo.description || repo.readmeSummary || '';
  const category = categorizeRepo(repo, cleanTechStack, effectiveDescription);

  return {
    name: repo.name,
    url: repo.url,
    isPrivate: Boolean(repo.isPrivate),
    isFork: Boolean(repo.isFork),
    description: repo.description || '',
    readmeSummary: repo.readmeSummary || '',
    effectiveDescription,
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
    pushedAt: repo.pushedAt,
    category,
    analyzerVersion: ANALYZER_VERSION,
    techStack: cleanTechStack
  };
}

module.exports = {
  ANALYZER_VERSION,
  normalizeToolName,
  parsePackageJson,
  parseComposerJson,
  parseRequirements,
  parsePyprojectToml,
  extractReadmeSummary,
  detectTechStack,
  categorizeRepo,
  normalizeStoredRepo
};
