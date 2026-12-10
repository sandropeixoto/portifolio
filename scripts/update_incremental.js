const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const {
  ANALYZER_VERSION,
  parsePackageJson,
  parseComposerJson,
  parseRequirements,
  extractReadmeSummary,
  detectTechStack,
  categorizeRepo,
  normalizeStoredRepo
} = require('./analyzer');

const baseDir = path.resolve(__dirname, '..');
const dataFile = path.join(baseDir, 'data', 'repos_analyzed.json');
const githubOwner = (process.env.GITHUB_OWNER || 'sandropeixoto').trim();
const targetRepoFromEnv = (process.env.TARGET_REPO || '').trim();
const forceRefresh = process.argv.includes('--force') || /^(1|true|yes)$/i.test(process.env.FORCE_REFRESH || '');
const reclassifyLocal = process.argv.includes('--reclassify-local');
const allowBulkDelete = /^(1|true|yes)$/i.test(process.env.ALLOW_BULK_DELETE || '');

if (!fs.existsSync(dataFile)) {
  console.error(`Erro: Arquivo base não encontrado em ${dataFile}`);
  process.exit(1);
}

const localRepos = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const localMap = new Map(localRepos.map(r => [r.name, r]));

// Modo local: normaliza taxonomia, remove campos sensíveis/legados e recalcula categorias sem chamar a API do GitHub
if (reclassifyLocal) {
  console.log('🔄 Executando reclassificação e normalização local do dataset...');
  let changedCategories = 0;
  const normalizedData = localRepos.map(repo => {
    const updated = normalizeStoredRepo(repo);
    if (updated.category !== repo.category) {
      changedCategories += 1;
      console.log(`  • ${repo.name}: ${repo.category} -> ${updated.category}`);
    }
    return updated;
  });

  fs.writeFileSync(dataFile, JSON.stringify(normalizedData, null, 2), 'utf8');
  console.log(`💾 Dataset normalizado (${normalizedData.length} repositórios, ${changedCategories} recategorizados).`);

  try {
    execSync(`node "${path.join(__dirname, 'generate_html.js')}"`, { stdio: 'inherit' });
  } catch (err) {
    console.error('Erro ao regerar index.html:', err.message);
    process.exit(1);
  }
  process.exit(0);
}

console.log(`📡 Verificando repositórios remotos para a conta ${githubOwner}...`);

// 1. Obter lista remota leve (apenas 1 chamada da API)
let remoteRepos = [];
try {
  const cmd = `gh repo list ${githubOwner} --limit 1000 --json name,pushedAt,description,url,isPrivate,isFork,primaryLanguage,createdAt,updatedAt`;
  remoteRepos = JSON.parse(execSync(cmd, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }));
} catch (err) {
  console.error('Falha ao listar repositórios via gh CLI:', err.message);
  process.exit(1);
}

// 2. Identificar repositórios removidos/renomeados com trava contra exclusão em massa
const remoteNames = new Set(remoteRepos.map(r => r.name));
const removedRepos = [];

if (!targetRepoFromEnv && remoteRepos.length > 0) {
  for (const localName of localMap.keys()) {
    if (!remoteNames.has(localName)) {
      removedRepos.push(localName);
    }
  }
}

if (removedRepos.length > 0) {
  const localPrivateCount = localRepos.filter(r => r.isPrivate).length;
  const removedPrivateCount = removedRepos.filter(name => localMap.get(name)?.isPrivate).length;
  const removalRatio = localMap.size > 0 ? removedRepos.length / localMap.size : 0;
  const isSuspiciousBulkDeletion =
    localMap.size >= 20 &&
    (removalRatio > 0.2 ||
      removedRepos.length > 15 ||
      (localPrivateCount >= 5 && removedPrivateCount === localPrivateCount));

  if (isSuspiciousBulkDeletion && !allowBulkDelete) {
    console.error(
      `🛑 Trava de segurança acionada: ${removedRepos.length} de ${localMap.size} repositórios desapareceram ` +
      `(${removedPrivateCount}/${localPrivateCount} privados). Verifique as permissões do PAT_UPDATE_PORTFOLIO ` +
      `ou defina ALLOW_BULK_DELETE=1 para confirmar a remoção.`
    );
    process.exit(1);
  }

  for (const name of removedRepos) {
    localMap.delete(name);
  }
  console.log(`🗑️ Repositórios removidos ou renomeados (${removedRepos.length}):`, removedRepos);
}

let reposToUpdate = [];

if (targetRepoFromEnv) {
  console.log(`🎯 Alvo específico definido: ${targetRepoFromEnv}`);
  reposToUpdate = remoteRepos.filter(r => r.name.toLowerCase() === targetRepoFromEnv.toLowerCase());
  if (reposToUpdate.length === 0) {
    console.log(`Aviso: Repositório ${targetRepoFromEnv} não foi encontrado na listagem remota.`);
  }
} else if (forceRefresh) {
  console.log(`🔁 Modo FORCE_REFRESH ativado: reanalisando todos os ${remoteRepos.length} repositórios.`);
  reposToUpdate = remoteRepos;
} else {
  reposToUpdate = remoteRepos.filter(remote => {
    const local = localMap.get(remote.name);
    if (!local) return true; // Repositório novo no GitHub
    if ((local.analyzerVersion || 0) < ANALYZER_VERSION) return true;
    const remotePush = new Date(remote.pushedAt || 0).getTime();
    const localPush = new Date(local.pushedAt || 0).getTime();
    if (remotePush > localPush) return true;
    if ((remote.description || '') !== (local.description || '')) return true;
    if ((remote.url || '') !== (local.url || '')) return true;
    if (Boolean(remote.isPrivate) !== Boolean(local.isPrivate)) return true;
    if (Boolean(remote.isFork) !== Boolean(local.isFork)) return true;
    const remoteLang = remote.primaryLanguage?.name || 'N/A';
    const localLang = local.techStack?.primaryLanguage || 'N/A';
    if (remoteLang !== 'N/A' && remoteLang !== localLang) return true;
    return false;
  });
}

if (reposToUpdate.length === 0 && removedRepos.length === 0) {
  console.log('✅ Nenhum repositório foi alterado desde a última sincronização. Nada a fazer.');
  process.exit(0);
}

if (reposToUpdate.length > 0) {
  console.log(`⚡ Repositórios que precisam de atualização (${reposToUpdate.length}):`, reposToUpdate.map(r => r.name));
}

// 3. Processar apenas os repositórios alterados usando variáveis GraphQL seguras
function buildRepoQueryAndVariables(chunk) {
  const varDefs = ['$owner: String!'];
  const variables = { owner: githubOwner };

  const queryParts = chunk.map((repo, idx) => {
    const varName = `repo${idx}`;
    varDefs.push(`$${varName}: String!`);
    variables[varName] = repo.name;

    return `
    r${idx}: repository(owner: $owner, name: $${varName}) {
      pkg: object(expression: "HEAD:package.json") { ... on Blob { text } }
      pkgFront: object(expression: "HEAD:frontend/package.json") { ... on Blob { text } }
      pkgBack: object(expression: "HEAD:backend/package.json") { ... on Blob { text } }
      pkgFunc: object(expression: "HEAD:functions/package.json") { ... on Blob { text } }
      composer: object(expression: "HEAD:composer.json") { ... on Blob { text } }
      composerBack: object(expression: "HEAD:backend/composer.json") { ... on Blob { text } }
      reqs: object(expression: "HEAD:requirements.txt") { ... on Blob { text } }
      reqsBack: object(expression: "HEAD:backend/requirements.txt") { ... on Blob { text } }
      pyproject: object(expression: "HEAD:pyproject.toml") { ... on Blob { text } }
      goMod: object(expression: "HEAD:go.mod") { ... on Blob { text } }
      cargoToml: object(expression: "HEAD:Cargo.toml") { ... on Blob { text } }
      pubspec: object(expression: "HEAD:pubspec.yaml") { ... on Blob { text } }
      readmeUpper: object(expression: "HEAD:README.md") { ... on Blob { text } }
      readmeLower: object(expression: "HEAD:readme.md") { ... on Blob { text } }
      readmeTitle: object(expression: "HEAD:Readme.md") { ... on Blob { text } }
      files: object(expression: "HEAD:") { ... on Tree { entries { name } } }
      languages(first: 6, orderBy: {field: SIZE, direction: DESC}) {
        edges { size node { name } }
      }
    }
  `;
  }).join('\n');

  return {
    query: `query(${varDefs.join(', ')}) { ${queryParts} }`,
    variables
  };
}

function applyRepoData(repo, repoData) {
  if (!repoData) {
    throw new Error(`O GitHub não retornou dados para ${repo.name}.`);
  }

  const pkgs = [
    parsePackageJson(repoData.pkg?.text),
    parsePackageJson(repoData.pkgFront?.text),
    parsePackageJson(repoData.pkgBack?.text),
    parsePackageJson(repoData.pkgFunc?.text)
  ].filter(Boolean);

  const composers = [
    parseComposerJson(repoData.composer?.text),
    parseComposerJson(repoData.composerBack?.text)
  ].filter(Boolean);

  const reqsLists = [
    parseRequirements(repoData.reqs?.text),
    parseRequirements(repoData.reqsBack?.text)
  ].filter(r => r.length > 0);

  const extraManifests = {
    pyproject: repoData.pyproject?.text || null,
    goMod: repoData.goMod?.text || null,
    cargoToml: repoData.cargoToml?.text || null
  };

  const pubspecText = repoData.pubspec?.text || null;
  const files = repoData.files;
  const languagesData = repoData.languages;
  const readmeText = repoData.readmeUpper?.text || repoData.readmeLower?.text || repoData.readmeTitle?.text || '';
  const readmeSummary = extractReadmeSummary(readmeText);
  const effectiveDescription = repo.description || readmeSummary;

  const techStack = detectTechStack(repo, pkgs, composers, reqsLists, pubspecText, files, languagesData, extraManifests);
  const category = categorizeRepo(repo, techStack, effectiveDescription);

  const updatedObj = {
    name: repo.name,
    url: repo.url,
    isPrivate: repo.isPrivate,
    isFork: repo.isFork,
    description: repo.description || '',
    readmeSummary,
    effectiveDescription,
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
    pushedAt: repo.pushedAt,
    category,
    analyzerVersion: ANALYZER_VERSION,
    techStack
  };

  localMap.set(repo.name, updatedObj);
  console.log(`  ✓ Atualizado: ${repo.name} [${category}]`);
}

function executeChunkQuery(chunk) {
  const payload = buildRepoQueryAndVariables(chunk);
  const output = execSync('gh api graphql --input -', {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 20 * 1024 * 1024
  });
  const parsed = JSON.parse(output);
  if (parsed.errors?.length) {
    throw new Error(parsed.errors.map(error => error.message).join('; '));
  }
  const data = parsed.data || {};
  chunk.forEach((repo, idx) => {
    applyRepoData(repo, data[`r${idx}`]);
  });
}

let updatedCount = 0;
const failedRepos = [];
const BATCH_SIZE = 6;

for (let i = 0; i < reposToUpdate.length; i += BATCH_SIZE) {
  const chunk = reposToUpdate.slice(i, i + BATCH_SIZE);
  console.log(`Processando lote ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(reposToUpdate.length / BATCH_SIZE)}...`);

  try {
    executeChunkQuery(chunk);
    updatedCount += chunk.length;
  } catch (err) {
    if (chunk.length === 1) {
      console.error(`Erro ao processar ${chunk[0].name}:`, err.message);
      failedRepos.push(chunk[0].name);
    } else {
      console.warn(`Aviso: falha no lote (${err.message}). Reprocessando repositórios individualmente...`);
      for (const singleRepo of chunk) {
        try {
          executeChunkQuery([singleRepo]);
          updatedCount += 1;
        } catch (singleErr) {
          console.error(`  ✗ Falha ao processar ${singleRepo.name}:`, singleErr.message);
          failedRepos.push(singleRepo.name);
        }
      }
    }
  }
}

if (reposToUpdate.length > 0 && updatedCount === 0 && removedRepos.length === 0) {
  console.error('Nenhum repositório pôde ser atualizado.');
  process.exit(1);
}

// 4. Salvar base atualizada
const finalData = Array.from(localMap.values());
fs.writeFileSync(dataFile, JSON.stringify(finalData, null, 2), 'utf8');
console.log(`💾 Base atualizada com sucesso (${finalData.length} repositórios).`);

// 5. Regerar HTML
try {
  execSync(`node "${path.join(__dirname, 'generate_html.js')}"`, { stdio: 'inherit' });
} catch (err) {
  console.error('Erro ao regerar index.html:', err.message);
  process.exit(1);
}

if (failedRepos.length > 0) {
  console.error(`⚠️ Alguns repositórios falharam na atualização (${failedRepos.length}):`, failedRepos);
  process.exit(1);
}
