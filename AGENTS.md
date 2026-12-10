# Repository Guidelines

## Project Structure

- `index.html` is the generated, self-contained portfolio and mind map.
- `src/template.html`, `src/styles.css`, and `src/app.js` are the modular UI sources compiled into `index.html`.
- `scripts/analyzer.js` holds pure parsing, stack-detection, and categorization logic.
- `scripts/html_utils.js` provides HTML escaping, `<script>`-safe JSON serialization, and client payload sanitization.
- `scripts/update_incremental.js` discovers GitHub repositories, analyzes changed or new repositories, and updates the local dataset.
- `scripts/generate_html.js` builds `index.html` (and `dist/index.html` with `--dist`) from `data/repos_analyzed.json` and `src/`.
- `tests/` contains Node native unit tests (`node --test`).
- `data/repos_analyzed.json` is the analyzed repository catalog.
- `.github/workflows/update-map.yml` schedules and runs tests, synchronization, and Pages deployment.

Keep the dataset and generated page in sync. Prefer changing `src/`, the scripts, or source data and regenerating the page over editing generated HTML by hand.

## Development Commands

- `npm run serve` (or `npx serve . -p 3333`) serves the site locally at `http://localhost:3333`.
- `npm test` runs the native Node unit test suite (`node --test tests/*.test.js`).
- `npm run build` (or `node scripts/generate_html.js`) regenerates `index.html` from `src/` and the current dataset (`--dist` also writes `dist/index.html`).
- `npm run reclassify` normalizes the local dataset taxonomy/categories and regenerates `index.html` without calling GitHub.
- `npm run sync` (or `node scripts/update_incremental.js`) fetches repository metadata through the GitHub CLI, analyzes changes, saves the dataset, and regenerates the page. Authenticate `gh` first and set `GH_TOKEN` to a PAT with access to the repositories being analyzed. Set `TARGET_REPO` to limit a run to one repository, or `FORCE_REFRESH=1` / `--force` to reanalyze all repositories.

There is no separate external package install or bundler required.

## Style and Naming

Use two spaces for JavaScript indentation, semicolons, single-quoted strings, and `camelCase` for variables and functions. Keep repository data fields consistent with the objects produced by `update_incremental.js`. No formatter or linter is configured; follow the surrounding code style.

## Validation

Run `npm test` to execute the unit tests. For UI or generator changes, regenerate the page (`npm run build`) and inspect it locally with `npm run serve`. For synchronization changes, confirm the GitHub CLI is authenticated and review changes to both `data/repos_analyzed.json` and `index.html` before committing.

## Commits and Pull Requests

Recent history is mostly generated commits named `chore(auto): atualização incremental do portfólio [skip ci]`. For contributor changes, use a concise conventional prefix such as `feat:`, `fix:`, or `docs:`. Pull requests should explain the behavior changed, identify generated files affected, and include screenshots for visible UI changes.

## Secrets

Store `PAT_UPDATE_PORTFOLIO` in GitHub Actions secrets. Never commit PATs, credentials, or local `.env` files.
