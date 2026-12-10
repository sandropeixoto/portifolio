const fs = require('fs');
const path = require('path');
const { serializeJsonForScript, sanitizeRepoForClient } = require('./html_utils');

const baseDir = path.resolve(__dirname, '..');
const reposFile = path.join(baseDir, 'data', 'repos_analyzed.json');
const templateFile = path.join(baseDir, 'src', 'template.html');
const stylesFile = path.join(baseDir, 'src', 'styles.css');
const appScriptFile = path.join(baseDir, 'src', 'app.js');
const outputFile = path.join(baseDir, 'index.html');
const writeDist = process.argv.includes('--dist');

function buildHtml({
  repos,
  template,
  styles,
  appScript
}) {
  const sortedRepos = [...repos].sort((a, b) => a.name.localeCompare(b.name));
  const sanitizedRepos = sortedRepos.map(sanitizeRepoForClient);

  const totalCount = sanitizedRepos.length;
  const privateCount = sanitizedRepos.filter(r => r.isPrivate).length;
  const publicCount = sanitizedRepos.filter(r => !r.isPrivate).length;
  const reactCount = sanitizedRepos.filter(r => r.techStack.frameworks.includes('React')).length;
  const firebaseCount = sanitizedRepos.filter(r => r.techStack.cloud.includes('Firebase')).length;

  const serializedRepos = serializeJsonForScript(sanitizedRepos);

  // Use callback replacers so $ patterns inside CSS, JS, or repo text are never interpreted specially
  return template
    .replace('__STYLES__', () => styles)
    .replace('__REPOS_JSON__', () => serializedRepos)
    .replace('__SCRIPT__', () => appScript)
    .replace(/__TOTAL_COUNT__/g, () => String(totalCount))
    .replace(/__PRIVATE_COUNT__/g, () => String(privateCount))
    .replace(/__PUBLIC_COUNT__/g, () => String(publicCount))
    .replace(/__REACT_COUNT__/g, () => String(reactCount))
    .replace(/__FIREBASE_COUNT__/g, () => String(firebaseCount));
}

function generate() {
  const repos = JSON.parse(fs.readFileSync(reposFile, 'utf8'));
  const template = fs.readFileSync(templateFile, 'utf8');
  const styles = fs.readFileSync(stylesFile, 'utf8');
  const appScript = fs.readFileSync(appScriptFile, 'utf8');

  const htmlContent = buildHtml({ repos, template, styles, appScript });

  fs.writeFileSync(outputFile, htmlContent, 'utf8');
  console.log('HTML Mindmap successfully generated at: ' + outputFile);

  if (writeDist) {
    const distDir = path.join(baseDir, 'dist');
    const distOutput = path.join(distDir, 'index.html');
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(distOutput, htmlContent, 'utf8');
    console.log('Clean Pages artifact generated at: ' + distOutput);
  }

  return htmlContent;
}

if (require.main === module) {
  generate();
}

module.exports = { buildHtml, generate };
