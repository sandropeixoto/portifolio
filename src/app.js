    // Category styling & icons
    const CATEGORY_META = {
      'Sites Institucionais & Portais': { color: '#3b82f6', icon: '🏢' },
      'Aplicações Web & SaaS': { color: '#06b6d4', icon: '🌐' },
      'Sistemas de Gestão & Governança': { color: '#8b5cf6', icon: '📊' },
      'Backends, APIs & Serviços': { color: '#f59e0b', icon: '⚡' },
      'Inteligência Artificial & Agentes': { color: '#10b981', icon: '🤖' },
      'Comunicação, Automação & Bots': { color: '#ec4899', icon: '💬' },
      'Ferramentas, CLIs & Utilitários': { color: '#94a3b8', icon: '🛠️' },
      'Mobile & Multiplataforma': { color: '#0ea5e9', icon: '📱' },
      'Outros Projetos': { color: '#71717a', icon: '📦' }
    };

    const LANG_COLORS = {
      'TypeScript': '#3178c6',
      'JavaScript': '#f7df1e',
      'PHP': '#4f5d95',
      'Python': '#3572A5',
      'Dart': '#00B4AB',
      'HTML': '#e34c26',
      'CSS': '#563d7c',
      'Shell': '#89e051',
      'Dockerfile': '#384d54'
    };

    const SVG_NS = 'http://www.w3.org/2000/svg';

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    // State
    let activeCategory = 'ALL';
    let searchQuery = '';
    let currentView = 'map'; // 'map' | 'grid'
    let lastFocusedElement = null;

    // Pan & Zoom State for SVG
    let transform = { x: 0, y: 0, scale: 0.85 };
    const activePointers = new Map();
    let isPanning = false;
    let pointerOrigin = { x: 0, y: 0 };
    let pinchLastDist = null;
    let pinchLastCenter = null;

    // Grouping repos
    const categoriesMap = {};
    REPOSITORIES.forEach(r => {
      if (!categoriesMap[r.category]) categoriesMap[r.category] = [];
      categoriesMap[r.category].push(r);
    });

    const categoryNames = Object.keys(categoriesMap).sort((a, b) => categoriesMap[b].length - categoriesMap[a].length);
    const collapsedCategories = new Set(categoryNames);

    function isCategoryCollapsed(cat) {
      if (searchQuery !== '') return false;
      return collapsedCategories.has(cat);
    }

    // Initialize Category Filters
    const filterBar = document.getElementById('categoryFilterBar');
    const allChip = filterBar.querySelector('.filter-chip[data-category="ALL"]');

    function setActiveChipButton(targetChip) {
      filterBar.querySelectorAll('.filter-chip').forEach(c => {
        c.classList.remove('active');
        c.setAttribute('aria-pressed', 'false');
      });
      targetChip.classList.add('active');
      targetChip.setAttribute('aria-pressed', 'true');
    }

    categoryNames.forEach(cat => {
      const meta = CATEGORY_META[cat] || { color: '#6366f1', icon: '📁' };
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.dataset.category = cat;
      chip.setAttribute('aria-pressed', 'false');
      chip.innerHTML = `<span>${escapeHtml(meta.icon)} ${escapeHtml(cat)}</span><span class="chip-count">${categoriesMap[cat].length}</span>`;
      chip.addEventListener('click', () => {
        setActiveChipButton(chip);
        activeCategory = cat;
        collapsedCategories.delete(cat);
        renderCurrentView(true);
      });
      filterBar.appendChild(chip);
    });

    allChip.addEventListener('click', () => {
      setActiveChipButton(allChip);
      activeCategory = 'ALL';
      renderCurrentView(true);
    });

    // View Switching
    const viewMapBtn = document.getElementById('viewMapBtn');
    const viewGridBtn = document.getElementById('viewGridBtn');
    const mapContainer = document.getElementById('mindmap-container');
    const gridContainer = document.getElementById('grid-container');
    const mapEmptyState = document.getElementById('mapEmptyState');

    viewMapBtn.addEventListener('click', () => {
      currentView = 'map';
      viewMapBtn.classList.add('active');
      viewGridBtn.classList.remove('active');
      mapContainer.style.display = 'block';
      gridContainer.style.display = 'none';
      renderMindMap();
      fitMindMapToView();
    });

    viewGridBtn.addEventListener('click', () => {
      currentView = 'grid';
      viewGridBtn.classList.add('active');
      viewMapBtn.classList.remove('active');
      mapContainer.style.display = 'none';
      gridContainer.style.display = 'block';
      renderGrid();
    });

    // Filter helpers
    function matchesSearch(repo) {
      if (!searchQuery) return true;
      const q = searchQuery;
      const tech = repo.techStack || {};
      const name = (repo.name || '').toLowerCase();
      const desc = (repo.effectiveDescription || '').toLowerCase();
      const cat = (repo.category || '').toLowerCase();
      const primaryLang = (tech.primaryLanguage || '').toLowerCase();
      const allLangs = (tech.languages || []).map(l => (l.name || '').toLowerCase()).join(' ');
      const fws = (tech.frameworks || []).map(f => f.toLowerCase()).join(' ');
      const libs = (tech.libraries || []).map(l => l.toLowerCase()).join(' ');
      const dbs = (tech.databases || []).map(d => d.toLowerCase()).join(' ');
      const clouds = (tech.cloud || []).map(c => c.toLowerCase()).join(' ');
      const tools = (tech.tools || []).map(t => t.toLowerCase()).join(' ');
      const deps = (tech.keyDependencies || []).map(d => d.toLowerCase()).join(' ');

      return (
        name.includes(q) ||
        desc.includes(q) ||
        cat.includes(q) ||
        primaryLang.includes(q) ||
        allLangs.includes(q) ||
        fws.includes(q) ||
        libs.includes(q) ||
        dbs.includes(q) ||
        clouds.includes(q) ||
        tools.includes(q) ||
        deps.includes(q)
      );
    }

    function matchesFilter(repo) {
      if (activeCategory !== 'ALL' && repo.category !== activeCategory) return false;
      return matchesSearch(repo);
    }

    function updateFilterChipCounts() {
      let totalMatched = 0;
      categoryNames.forEach(cat => {
        const count = categoriesMap[cat].filter(matchesSearch).length;
        totalMatched += count;
        const chip = filterBar.querySelector(`.filter-chip[data-category="${CSS.escape(cat)}"] .chip-count`);
        if (chip) chip.textContent = String(count);
      });
      const allCountEl = allChip.querySelector('.chip-count');
      if (allCountEl) allCountEl.textContent = String(totalMatched);
    }

    // Search input
    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
      const nextQuery = e.target.value.toLowerCase().trim();
      const shouldFit = nextQuery === '' && searchQuery !== '';
      searchQuery = nextQuery;
      updateFilterChipCounts();
      renderCurrentView(shouldFit);
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== searchInput) {
        e.preventDefault();
        searchInput.focus();
      }
      if (e.key === 'Escape') {
        closeDrawer();
      }
    });

    function renderCurrentView(shouldFit = false) {
      if (currentView === 'map') {
        renderMindMap();
        if (shouldFit) fitMindMapToView();
      } else {
        renderGrid();
      }
    }

    /* ----------------------------------------------------
       MIND MAP RENDERING (SVG HIERARCHICAL TREE)
       ---------------------------------------------------- */
    const svg = document.getElementById('mindmap-svg');

    function applyTransform() {
      const g = document.getElementById('viewport-group');
      if (g) {
        g.setAttribute('transform', `translate(${transform.x}, ${transform.y}) scale(${transform.scale})`);
      }
    }

    function zoomAroundPoint(factor, cx, cy) {
      const newScale = Math.min(Math.max(transform.scale * factor, 0.2), 2.5);
      transform.x = cx - (cx - transform.x) * (newScale / transform.scale);
      transform.y = cy - (cy - transform.y) * (newScale / transform.scale);
      transform.scale = newScale;
      applyTransform();
    }

    function fitMindMapToView() {
      if (currentView !== 'map') return;
      const g = document.getElementById('viewport-group');
      if (!g) return;
      const svgWidth = mapContainer.clientWidth;
      const svgHeight = mapContainer.clientHeight;
      if (!svgWidth || !svgHeight) return;

      let bbox;
      try {
        bbox = g.getBBox();
      } catch (e) {
        return;
      }
      if (!bbox || bbox.width === 0 || bbox.height === 0) return;

      const padding = 48;
      const scaleX = (svgWidth - padding * 2) / bbox.width;
      const scaleY = (svgHeight - padding * 2) / bbox.height;
      const newScale = Math.min(Math.max(Math.min(scaleX, scaleY), 0.25), 1.05);

      const bboxCenterX = bbox.x + bbox.width / 2;
      const bboxCenterY = bbox.y + bbox.height / 2;
      transform.scale = newScale;
      transform.x = svgWidth / 2 - bboxCenterX * newScale;
      transform.y = svgHeight / 2 - bboxCenterY * newScale;
      applyTransform();
    }

    function createSvgEl(tag, attrs = {}) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
      return el;
    }

    function renderMindMap() {
      svg.innerHTML = '';

      const defs = createSvgEl('defs');
      defs.innerHTML = `
        <linearGradient id="rootGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#6366f1" />
          <stop offset="100%" stop-color="#06b6d4" />
        </linearGradient>
      `;
      svg.appendChild(defs);

      const svgWidth = mapContainer.clientWidth || 1200;
      const svgHeight = mapContainer.clientHeight || 800;

      const filteredCategories = categoryNames.filter(cat => {
        if (activeCategory !== 'ALL' && cat !== activeCategory) return false;
        return categoriesMap[cat].filter(matchesFilter).length > 0;
      });

      if (filteredCategories.length === 0) {
        mapEmptyState.classList.add('visible');
        return;
      }
      mapEmptyState.classList.remove('visible');

      const visibleReposCount = filteredCategories.reduce(
        (sum, cat) => sum + categoriesMap[cat].filter(matchesFilter).length,
        0
      );

      // Balance left and right sides by estimated block height when showing multiple categories
      const leftCats = [];
      const rightCats = [];
      let rightWeight = 0;
      let leftWeight = 0;

      filteredCategories.forEach(cat => {
        const count = categoriesMap[cat].filter(matchesFilter).length;
        const isCollapsed = isCategoryCollapsed(cat);
        const weight = isCollapsed ? 76 : Math.max(76, count * 42 + 24);
        if (rightWeight <= leftWeight) {
          rightCats.push(cat);
          rightWeight += weight;
        } else {
          leftCats.push(cat);
          leftWeight += weight;
        }
      });

      const g = createSvgEl('g', {
        id: 'viewport-group',
        transform: `translate(${transform.x}, ${transform.y}) scale(${transform.scale})`
      });
      svg.appendChild(g);

      const rootX = svgWidth / 2;
      const rootY = svgHeight / 2;

      const linksG = createSvgEl('g', { id: 'links-group' });
      const nodesG = createSvgEl('g', { id: 'nodes-group' });
      g.appendChild(linksG);
      g.appendChild(nodesG);

      const rootSubtitleText =
        activeCategory === 'ALL' && !searchQuery
          ? `${REPOSITORIES.length} Repositórios GitHub`
          : `${visibleReposCount} de ${REPOSITORIES.length} repositórios`;

      // Render root node
      const rootG = createSvgEl('g', {
        transform: `translate(${rootX}, ${rootY})`,
        class: 'node-group root-node'
      });

      rootG.appendChild(createSvgEl('rect', {
        x: -135,
        y: -36,
        width: 270,
        height: 72,
        rx: 16,
        fill: '#0f172a',
        stroke: 'rgba(99,102,241,0.6)',
        'stroke-width': 2.5,
        class: 'root-node-rect'
      }));
      rootG.appendChild(createSvgEl('circle', { cx: -94, cy: 0, r: 20, fill: 'url(#rootGrad)' }));

      const initialsText = createSvgEl('text', {
        x: -94,
        y: 5,
        'text-anchor': 'middle',
        'font-size': 16,
        fill: '#fff',
        'font-weight': 'bold'
      });
      initialsText.textContent = 'SP';
      rootG.appendChild(initialsText);

      const ownerText = createSvgEl('text', {
        x: -60,
        y: -6,
        'font-size': 15,
        'font-weight': 700,
        fill: '#ffffff',
        'font-family': 'Plus Jakarta Sans'
      });
      ownerText.textContent = 'Sandro Peixoto';
      rootG.appendChild(ownerText);

      const subText = createSvgEl('text', {
        x: -60,
        y: 16,
        'font-size': 12,
        fill: '#06b6d4',
        'font-family': 'Plus Jakarta Sans',
        'font-weight': 600
      });
      subText.textContent = rootSubtitleText;
      rootG.appendChild(subText);
      nodesG.appendChild(rootG);

      function layoutSide(sideCats, direction) {
        if (sideCats.length === 0) return;
        const blockGap = 28;
        const childSpacing = 42;

        const blocks = sideCats.map(cat => {
          const reposInCat = categoriesMap[cat].filter(matchesFilter);
          const isCollapsed = isCategoryCollapsed(cat);
          const height = isCollapsed ? 76 : Math.max(76, reposInCat.length * childSpacing + 24);
          return { cat, reposInCat, isCollapsed, height };
        });

        const totalSideHeight =
          blocks.reduce((sum, b) => sum + b.height, 0) + blockGap * (blocks.length - 1);
        let cursorY = rootY - totalSideHeight / 2;

        blocks.forEach(({ cat, reposInCat, isCollapsed, height }) => {
          const catMeta = CATEGORY_META[cat] || { color: '#6366f1', icon: '📁' };
          const boxWidth = Math.max(240, Math.min(310, (cat.length + 5) * 7.5));
          const halfBox = boxWidth / 2;

          const catX = rootX + direction * 380;
          const catY = cursorY + height / 2;
          cursorY += height + blockGap;

          const cpX1 = rootX + direction * 155;
          const cpY1 = rootY;
          const cpX2 = catX - direction * (halfBox + 35);
          const cpY2 = catY;
          const link = createSvgEl('path', {
            d: `M ${rootX + direction * 135} ${rootY} C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${catX - direction * halfBox} ${catY}`,
            stroke: catMeta.color,
            'stroke-width': 3,
            'stroke-opacity': 0.6,
            fill: 'none',
            class: 'branch-link'
          });
          linksG.appendChild(link);

          const catG = createSvgEl('g', {
            transform: `translate(${catX}, ${catY})`,
            class: 'node-group cat-node',
            tabindex: '0',
            role: 'button',
            'aria-expanded': String(!isCollapsed),
            'aria-label': `${cat}, ${reposInCat.length} repositórios, ${isCollapsed ? 'recolhido' : 'aberto'}`
          });
          catG.style.cursor = 'pointer';

          catG.appendChild(createSvgEl('rect', {
            x: -halfBox,
            y: -24,
            width: boxWidth,
            height: 48,
            rx: 12,
            fill: '#1e293b',
            stroke: catMeta.color,
            'stroke-width': 2,
            'stroke-opacity': 0.8
          }));

          const catTitle = createSvgEl('text', {
            x: 0,
            y: -3,
            'text-anchor': 'middle',
            'font-size': 12,
            'font-weight': 700,
            fill: '#ffffff',
            'font-family': 'Plus Jakarta Sans'
          });
          catTitle.textContent = `${catMeta.icon} ${cat}`;
          catG.appendChild(catTitle);

          const catSub = createSvgEl('text', {
            x: 0,
            y: 14,
            'text-anchor': 'middle',
            'font-size': 10,
            'font-weight': 600,
            fill: catMeta.color
          });
          catSub.textContent = `${reposInCat.length} repos ${isCollapsed ? '(recolhido)' : '(aberto)'}`;
          catG.appendChild(catSub);

          function toggleCategoryCollapse(e) {
            e.stopPropagation();
            if (isCategoryCollapsed(cat)) {
              collapsedCategories.delete(cat);
            } else {
              collapsedCategories.add(cat);
            }
            renderMindMap();
          }

          catG.addEventListener('click', toggleCategoryCollapse);
          catG.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleCategoryCollapse(e);
            }
          });

          nodesG.appendChild(catG);

          if (!isCollapsed) {
            const totalChildH = reposInCat.length * childSpacing;
            const childStartY = catY - totalChildH / 2 + childSpacing / 2;

            reposInCat.forEach((repo, rIdx) => {
              const childX = catX + direction * (halfBox + 185);
              const childY = childStartY + rIdx * childSpacing;

              const ccpX1 = catX + direction * (halfBox + 45);
              const ccpY1 = catY;
              const ccpX2 = childX - direction * 115;
              const ccpY2 = childY;
              const childLink = createSvgEl('path', {
                d: `M ${catX + direction * halfBox} ${catY} C ${ccpX1} ${ccpY1}, ${ccpX2} ${ccpY2}, ${childX - direction * 95} ${childY}`,
                stroke: catMeta.color,
                'stroke-width': 1.5,
                'stroke-opacity': 0.45,
                fill: 'none',
                class: 'branch-link'
              });
              linksG.appendChild(childLink);

              const repoG = createSvgEl('g', {
                transform: `translate(${childX}, ${childY})`,
                class: 'node-group repo-node',
                tabindex: '0',
                role: 'button',
                'aria-label': `${repo.name}, ${repo.isPrivate ? 'privado' : 'público'}`
              });
              repoG.style.cursor = 'pointer';

              const tooltip = createSvgEl('title');
              tooltip.textContent = repo.effectiveDescription
                ? `${repo.name} — ${repo.effectiveDescription}`
                : repo.name;
              repoG.appendChild(tooltip);

              const langColor = LANG_COLORS[repo.techStack.primaryLanguage] || '#94a3b8';
              const isPrivate = repo.isPrivate;

              let displayName = repo.name;
              if (displayName.length > 20) displayName = displayName.substring(0, 18) + '…';

              repoG.appendChild(createSvgEl('rect', {
                x: -95,
                y: -16,
                width: 190,
                height: 32,
                rx: 8,
                fill: '#0f172a',
                stroke: 'rgba(255,255,255,0.12)',
                'stroke-width': 1.2
              }));
              repoG.appendChild(createSvgEl('circle', { cx: -82, cy: 0, r: 4.5, fill: langColor }));

              const repoText = createSvgEl('text', {
                x: -70,
                y: 4,
                'font-size': 11,
                'font-weight': 600,
                fill: '#f8fafc',
                'font-family': 'Plus Jakarta Sans'
              });
              repoText.textContent = displayName;
              repoG.appendChild(repoText);

              const visText = createSvgEl('text', {
                x: 82,
                y: 4,
                'font-size': 9,
                'text-anchor': 'end',
                fill: '#64748b',
                'font-family': 'JetBrains Mono'
              });
              visText.textContent = isPrivate ? '🔒' : '🌐';
              repoG.appendChild(visText);

              repoG.addEventListener('click', (e) => {
                e.stopPropagation();
                openDrawer(repo);
              });
              repoG.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  openDrawer(repo);
                }
              });

              nodesG.appendChild(repoG);
            });
          }
        });
      }

      layoutSide(rightCats, 1);
      layoutSide(leftCats, -1);
      updateToggleAllButtonLabel();
    }

    // Pointer Events for Pan & Touch Pinch-Zoom
    mapContainer.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.node-group') || e.target.closest('.map-controls') || e.target.closest('.map-legend')) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mapContainer.setPointerCapture) {
        try { mapContainer.setPointerCapture(e.pointerId); } catch (_) {}
      }

      if (activePointers.size === 1) {
        isPanning = true;
        pointerOrigin = { x: e.clientX, y: e.clientY };
        pinchLastDist = null;
        pinchLastCenter = null;
      } else if (activePointers.size === 2) {
        isPanning = false;
        const pts = Array.from(activePointers.values());
        pinchLastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchLastCenter = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      }
    });

    mapContainer.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const center = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (pinchLastDist && pinchLastDist > 0) {
          const rect = mapContainer.getBoundingClientRect();
          const cx = center.x - rect.left;
          const cy = center.y - rect.top;
          zoomAroundPoint(dist / pinchLastDist, cx, cy);
        }
        if (pinchLastCenter) {
          transform.x += center.x - pinchLastCenter.x;
          transform.y += center.y - pinchLastCenter.y;
          applyTransform();
        }
        pinchLastDist = dist;
        pinchLastCenter = center;
      } else if (isPanning && activePointers.size === 1) {
        const dx = e.clientX - pointerOrigin.x;
        const dy = e.clientY - pointerOrigin.y;
        pointerOrigin = { x: e.clientX, y: e.clientY };
        transform.x += dx;
        transform.y += dy;
        applyTransform();
      }
    });

    function handlePointerEnd(e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        pinchLastDist = null;
        pinchLastCenter = null;
      }
      if (activePointers.size === 1) {
        const remaining = Array.from(activePointers.values())[0];
        isPanning = true;
        pointerOrigin = { x: remaining.x, y: remaining.y };
      } else if (activePointers.size === 0) {
        isPanning = false;
      }
    }

    mapContainer.addEventListener('pointerup', handlePointerEnd);
    mapContainer.addEventListener('pointercancel', handlePointerEnd);

    mapContainer.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
      const rect = mapContainer.getBoundingClientRect();
      zoomAroundPoint(zoomFactor, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    // Controls
    document.getElementById('zoomInBtn').addEventListener('click', () => {
      zoomAroundPoint(1.25, mapContainer.clientWidth / 2, mapContainer.clientHeight / 2);
    });

    document.getElementById('zoomOutBtn').addEventListener('click', () => {
      zoomAroundPoint(0.8, mapContainer.clientWidth / 2, mapContainer.clientHeight / 2);
    });

    document.getElementById('zoomResetBtn').addEventListener('click', () => {
      renderMindMap();
      fitMindMapToView();
    });

    const toggleAllBtn = document.getElementById('toggleAllBtn');

    function updateToggleAllButtonLabel() {
      const allCollapsed = categoryNames.every(cat => isCategoryCollapsed(cat));
      const label = allCollapsed ? 'Expandir todas as categorias' : 'Recolher todas as categorias';
      toggleAllBtn.title = label;
      toggleAllBtn.setAttribute('aria-label', label);
    }

    toggleAllBtn.addEventListener('click', () => {
      const allCollapsed = categoryNames.every(cat => collapsedCategories.has(cat));
      if (allCollapsed) {
        collapsedCategories.clear();
      } else {
        categoryNames.forEach(cat => collapsedCategories.add(cat));
      }
      renderMindMap();
      fitMindMapToView();
    });

    /* ----------------------------------------------------
       GRID VIEW RENDERING
       ---------------------------------------------------- */
    const gridContent = document.getElementById('gridContent');

    function renderGrid() {
      gridContent.innerHTML = '';

      let totalVisible = 0;

      categoryNames.forEach(cat => {
        if (activeCategory !== 'ALL' && cat !== activeCategory) return;
        const reposInCat = categoriesMap[cat].filter(matchesFilter);
        if (reposInCat.length === 0) return;

        totalVisible += reposInCat.length;
        const meta = CATEGORY_META[cat] || { color: '#6366f1', icon: '📁' };

        const sec = document.createElement('div');
        sec.className = 'grid-category-section';

        sec.innerHTML = `
          <div class="grid-category-header">
            <h2 class="grid-category-title" style="color:${escapeHtml(meta.color)}">
              <span>${escapeHtml(meta.icon)}</span> ${escapeHtml(cat)}
              <span class="chip-count" style="font-size:12px; background:rgba(255,255,255,0.08);">${reposInCat.length}</span>
            </h2>
          </div>
          <div class="grid-cards"></div>
        `;

        gridContent.appendChild(sec);

        const cardsContainer = sec.querySelector('.grid-cards');

        reposInCat.forEach(repo => {
          const card = document.createElement('div');
          card.className = 'repo-card';
          card.style.setProperty('--card-accent', meta.color);

          const isPrivate = repo.isPrivate;
          const tech = repo.techStack || {};
          const lang = tech.primaryLanguage;
          const langColor = LANG_COLORS[lang] || '#94a3b8';
          const desc = repo.effectiveDescription || 'Sem descrição cadastrada.';

          const tags = [];
          const addedTags = new Set();

          if (lang && lang !== 'N/A') {
            tags.push(`<span class="tag-pill" style="border-left:3px solid ${escapeHtml(langColor)}">${escapeHtml(lang)}</span>`);
            addedTags.add(lang);
          }

          (tech.frameworks || []).slice(0, 2).forEach(f => {
            if (!addedTags.has(f)) {
              addedTags.add(f);
              tags.push(`<span class="tag-pill framework">${escapeHtml(f)}</span>`);
            }
          });

          (tech.tools || [])
            .filter(t => t !== 'Docker')
            .slice(0, 2)
            .forEach(t => {
              if (!addedTags.has(t)) {
                addedTags.add(t);
                tags.push(`<span class="tag-pill ai">${escapeHtml(t)}</span>`);
              }
            });

          if ((tech.cloud || []).includes('Firebase')) {
            tags.push('<span class="tag-pill" style="color:#f59e0b">Firebase</span>');
          }
          if ((tech.cloud || []).includes('Cloudflare Workers')) {
            tags.push('<span class="tag-pill" style="color:#f97316">Cloudflare</span>');
          }
          if ((tech.tools || []).includes('Docker')) {
            tags.push('<span class="tag-pill" style="color:#0ea5e9">Docker</span>');
          }

          card.innerHTML = `
            <div>
              <div class="repo-card-header">
                <span class="repo-card-name">${escapeHtml(repo.name)}</span>
                <span class="repo-card-badge ${isPrivate ? 'badge-private' : 'badge-public'}">${isPrivate ? '🔒 Privado' : '🌐 Público'}</span>
              </div>
              <p class="repo-card-desc">${escapeHtml(desc)}</p>
            </div>
            <div class="repo-card-tags">${tags.join('')}</div>
          `;

          card.addEventListener('click', () => openDrawer(repo));
          cardsContainer.appendChild(card);
        });
      });

      if (totalVisible === 0) {
        gridContent.innerHTML = `
          <div style="text-align:center; padding:60px 20px; color:var(--text-muted);">
            <div style="font-size:36px; margin-bottom:12px;">🔍</div>
            <h3>Nenhum repositório encontrado</h3>
            <p style="font-size:13px; margin-top:4px;">Tente ajustar o termo da busca ou o filtro de categoria.</p>
          </div>
        `;
      }
    }

    /* ----------------------------------------------------
       DETAIL DRAWER / MODAL
       ---------------------------------------------------- */
    const drawer = document.getElementById('detail-drawer');
    const drawerBackdrop = document.getElementById('drawer-backdrop');
    const drawerCloseBtn = document.getElementById('drawerCloseBtn');
    const drawerGithubLink = document.getElementById('drawerGithubLink');
    const drawerGithubLinkText = document.getElementById('drawerGithubLinkText');

    function openDrawer(repo) {
      lastFocusedElement = document.activeElement;

      document.getElementById('drawerTitle').textContent = repo.name;
      document.getElementById('drawerCategory').textContent = repo.category;
      drawerGithubLink.href = repo.url || '#';
      drawerGithubLink.classList.toggle('private-repo', Boolean(repo.isPrivate));
      drawerGithubLinkText.textContent = repo.isPrivate
        ? 'Ver no GitHub (Privado — requer acesso)'
        : 'Ver Repositório no GitHub';

      const badgesContainer = document.getElementById('drawerBadges');
      badgesContainer.innerHTML = `
        <span class="repo-card-badge ${repo.isPrivate ? 'badge-private' : 'badge-public'}">${repo.isPrivate ? '🔒 Repositório Privado' : '🌐 Repositório Público'}</span>
        ${repo.isFork ? '<span class="repo-card-badge" style="background:rgba(255,255,255,0.08); color:#cbd5e1;">Fork</span>' : ''}
      `;

      const updatedDate = new Date(repo.updatedAt).toLocaleDateString('pt-BR');
      const createdDate = new Date(repo.createdAt).toLocaleDateString('pt-BR');
      document.getElementById('drawerDates').textContent = `Criado em: ${createdDate} • Atualizado: ${updatedDate}`;

      document.getElementById('drawerDesc').textContent = repo.effectiveDescription || 'Nenhuma descrição fornecida no repositório.';

      const tech = repo.techStack || {};
      const langBar = document.getElementById('drawerLangBar');
      const langLegend = document.getElementById('drawerLangLegend');
      langBar.innerHTML = '';
      langLegend.innerHTML = '';

      if (tech.languages && tech.languages.length > 0) {
        tech.languages.forEach(l => {
          const color = LANG_COLORS[l.name] || '#94a3b8';
          const segment = document.createElement('div');
          segment.className = 'lang-bar-segment';
          segment.style.width = `${l.percentage}%`;
          segment.style.backgroundColor = color;
          segment.title = `${l.name}: ${l.percentage}%`;
          langBar.appendChild(segment);

          const legendItem = document.createElement('div');
          legendItem.className = 'lang-legend-item';
          legendItem.innerHTML = `<div class="lang-dot" style="background:${escapeHtml(color)}"></div><span>${escapeHtml(l.name)} <strong>${escapeHtml(l.percentage)}%</strong></span>`;
          langLegend.appendChild(legendItem);
        });
      } else {
        langBar.innerHTML = '<div class="lang-bar-segment" style="width:100%; background:#475569;"></div>';
        langLegend.innerHTML = `<span style="color:var(--text-dim); font-size:12px;">${escapeHtml(tech.primaryLanguage || 'Não detectado')}</span>`;
      }

      const fwContainer = document.getElementById('drawerFrameworks');
      fwContainer.innerHTML = '';
      const allUi = [...(tech.frameworks || []), ...(tech.libraries || [])];
      if (allUi.length > 0) {
        allUi.forEach(item => {
          const tag = document.createElement('div');
          tag.className = 'stack-tag';
          tag.style.background = 'rgba(99, 102, 241, 0.15)';
          tag.style.borderColor = 'rgba(99, 102, 241, 0.3)';
          tag.style.color = '#c7d2fe';
          tag.innerHTML = `<span>⚡</span> ${escapeHtml(item)}`;
          fwContainer.appendChild(tag);
        });
      } else {
        fwContainer.innerHTML = '<span style="font-size:12px; color:var(--text-dim);">Nenhum framework frontend detectado no manifesto raiz.</span>';
      }

      const infraContainer = document.getElementById('drawerInfra');
      infraContainer.innerHTML = '';
      const allInfra = [...(tech.cloud || []), ...(tech.databases || []), ...(tech.tools || [])];
      if (allInfra.length > 0) {
        allInfra.forEach(item => {
          const tag = document.createElement('div');
          tag.className = 'stack-tag';
          tag.style.background = 'rgba(6, 182, 212, 0.12)';
          tag.style.borderColor = 'rgba(6, 182, 212, 0.25)';
          tag.style.color = '#a5f3fc';
          tag.innerHTML = `<span>☁️</span> ${escapeHtml(item)}`;
          infraContainer.appendChild(tag);
        });
      } else {
        infraContainer.innerHTML = '<span style="font-size:12px; color:var(--text-dim);">Nenhum serviço em nuvem ou banco configurado especificamente.</span>';
      }

      const depsContainer = document.getElementById('drawerDeps');
      depsContainer.innerHTML = '';
      const deps = tech.keyDependencies || [];
      if (deps.length > 0) {
        deps.forEach(dep => {
          const tag = document.createElement('div');
          tag.className = 'tag-pill';
          tag.textContent = dep;
          depsContainer.appendChild(tag);
        });
      } else {
        depsContainer.innerHTML = '<span style="font-size:12px; color:var(--text-dim);">Manifesto de pacotes sem dependências externas adicionais.</span>';
      }

      drawer.classList.add('open');
      drawerBackdrop.classList.add('open');
      drawerCloseBtn.focus();
    }

    function closeDrawer() {
      if (!drawer.classList.contains('open')) return;
      drawer.classList.remove('open');
      drawerBackdrop.classList.remove('open');
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
        lastFocusedElement = null;
      }
    }

    drawerCloseBtn.addEventListener('click', closeDrawer);
    drawerBackdrop.addEventListener('click', closeDrawer);

    drawer.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !drawer.classList.contains('open')) return;
      const focusable = Array.from(
        drawer.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      ).filter(el => !el.disabled && el.offsetParent !== null);

      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    // Debounced resize handler
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (currentView !== 'map') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderMindMap();
      }, 120);
    });

    // Initial render
    renderMindMap();
    fitMindMapToView();
