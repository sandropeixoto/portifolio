const { normalizeToolName } = require('./analyzer');

/**
 * Escapes HTML special characters for safe interpolation.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serializes JSON safely for embedding inside an HTML <script> tag.
 * Escapes <, >, &, U+2028, and U+2029 to prevent </script> breakout or parser errors.
 * @param {unknown} data
 * @returns {string}
 */
function serializeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Returns a sanitized copy of a repository record safe for embedding in the client bundle.
 * Strips rootFiles and devAssistance so sensitive filenames are never published.
 * @param {object} repo
 * @returns {object}
 */
function sanitizeRepoForClient(repo) {
  const techStack = repo.techStack || {};
  return {
    name: repo.name,
    url: repo.url,
    isPrivate: Boolean(repo.isPrivate),
    isFork: Boolean(repo.isFork),
    description: repo.description || '',
    readmeSummary: repo.readmeSummary || '',
    effectiveDescription: repo.effectiveDescription || '',
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
    pushedAt: repo.pushedAt,
    category: repo.category,
    techStack: {
      primaryLanguage: techStack.primaryLanguage || 'N/A',
      languages: Array.isArray(techStack.languages) ? techStack.languages : [],
      frameworks: Array.isArray(techStack.frameworks) ? techStack.frameworks : [],
      libraries: Array.isArray(techStack.libraries) ? techStack.libraries : [],
      databases: Array.isArray(techStack.databases) ? techStack.databases : [],
      cloud: Array.isArray(techStack.cloud) ? techStack.cloud : [],
      tools: Array.from(new Set((Array.isArray(techStack.tools) ? techStack.tools : []).map(normalizeToolName))),
      keyDependencies: Array.isArray(techStack.keyDependencies) ? techStack.keyDependencies : []
    }
  };
}

module.exports = {
  escapeHtml,
  serializeJsonForScript,
  sanitizeRepoForClient
};
