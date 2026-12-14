(function () {
  'use strict';

  const Data = window.PricePulseData;
  const Engine = window.PricePulseEngine;
  const Validator = window.PricePulseImport;
  const Dictionary = window.PricePulseDictionary;
  const U = Engine.utils;
  const CONDITIONS = Engine.CONDITIONS;
  const QUALITY_META = Engine.QUALITY_META;

  const ROUTES = {
    overview: { label: '行情总览', group: '工作台', icon: 'overview' },
    brands: { label: '品牌监控', group: '工作台', icon: 'brands' },
    models: { label: '机型榜', group: '工作台', icon: 'models' },
    quotes: { label: '当日报价单', group: '工作台', icon: 'quotes' },
    ingest: { label: '数据接入', group: '配置', icon: 'ingest' },
    metrics: { label: '指标口径', group: '配置', icon: 'metrics' },
    tasks: { label: '运营待办', group: '规则与事件', icon: 'tasks' },
    quality: { label: '数据体检', group: '规则与事件', icon: 'quality' },
    lineage: { label: '数据血缘', group: '验证与追溯', icon: 'lineage' },
    pilot: { label: '试点验收', group: '验证与追溯', icon: 'pilot' }
  };

  const TASK_STORAGE_KEY = 'price-pulse-task-state-v1';
  const DRAWER_WIDTH_KEY = 'price-pulse-drawer-width';
  const FOLLOW_STORAGE_KEY = 'price-pulse-followed-skus-v1';

  const state = {
    route: 'overview',
    rows: Data.rows.map((row) => ({ ...row })),
    index: null,
    date: Data.meta.latestDate,
    windowDays: 15,
    condition: 'all',
    scope: 'all',
    brand: 'all',
    modelSearch: '',
    modelSort: 'volatility',
    modelStatus: 'all',
    modelPage: 1,
    quoteSearch: '',
    quoteBrand: 'all',
    quotePage: 1,
    taskFilter: 'all',
    taskStatusFilter: 'all',
    metricSearch: '',
    metricCategory: 'all',
    qualityDate: Data.meta.latestDate,
    importRaw: '',
    importFileName: '',
    importValidation: null,
    importMessage: '',
    drawerOpen: false,
    drawerModelId: null,
    drawerMemoryId: null,
    drawerCondition: null,
    drawerReturnFocus: null,
    drawerWidth: 960,
    modalOpen: false,
    modalData: null,
    modalReturnFocus: null,
    taskStates: loadTaskStates(),
    followedSkus: loadFollowedSkus(),
    toastTimer: null,
    lastDataVersion: Data.meta.version
  };

  const elements = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function loadTaskStates() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(TASK_STORAGE_KEY) || '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch (error) {
      return {};
    }
  }

  function persistTaskStates() {
    try {
      window.localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(state.taskStates));
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadFollowedSkus() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(FOLLOW_STORAGE_KEY) || '[]');
      return new Set(Array.isArray(saved) ? saved : []);
    } catch (error) {
      return new Set();
    }
  }

  function persistFollowedSkus() {
    try {
      window.localStorage.setItem(FOLLOW_STORAGE_KEY, JSON.stringify(Array.from(state.followedSkus)));
    } catch (error) {
      return;
    }
  }

  function escapeHTML(value) {
    return U.escapeHtml(value);
  }

  function numberText(value, digits = 2) {
    return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : '—';
  }

  function signedNumber(value, digits = 2) {
    if (!Number.isFinite(Number(value))) return '—';
    const numeric = Number(value);
    return `${numeric > 0 ? '+' : ''}${numeric.toFixed(digits)}`;
  }

  function changeClass(value) {
    if (!Number.isFinite(Number(value))) return 'flat';
    if (Number(value) > 0) return 'up';
    if (Number(value) < 0) return 'down';
    return 'flat';
  }

  function changeHTML(value, fallback = '—') {
    if (!Number.isFinite(Number(value))) return `<span class="pp-change flat">${fallback}</span>`;
    const numeric = Number(value);
    const arrow = numeric > 0 ? '↑' : numeric < 0 ? '↓' : '→';
    return `<span class="pp-change ${changeClass(numeric)}">${arrow} ${U.signedPct(numeric)}</span>`;
  }

  function statusBadge(status, extra = '') {
    const meta = QUALITY_META[status] || { label: status || '待发布', tone: 'neutral' };
    return `<span class="pp-badge ${meta.tone}">${escapeHTML(meta.label)}${extra ? ` · ${escapeHTML(extra)}` : ''}</span>`;
  }

  function modelStatusBadge(status) {
    const toneMap = {
      '单日大幅变价': 'warn',
      '区间大幅变价': 'warn',
      '重点异动': 'info',
      '持续观察': 'neutral',
      '价格平稳': 'good',
      '当日无报价': 'danger'
    };
    return `<span class="pp-badge ${toneMap[status] || 'neutral'}">${escapeHTML(status)}</span>`;
  }

  function priorityBadge(priority) {
    const tone = priority === 'P0' ? 'danger' : priority === 'P1' ? 'warn' : 'neutral';
    return `<span class="pp-badge ${tone}">${escapeHTML(priority)}</span>`;
  }

  function parseDate(dateString) {
    const parts = String(dateString).split('-').map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  }

  function formatDateShort(dateString) {
    if (!dateString) return '—';
    const [, month, day] = dateString.split('-');
    return `${Number(month)}.${Number(day)}`;
  }

  function formatDateCN(dateString) {
    if (!dateString) return '—';
    const [year, month, day] = dateString.split('-').map(Number);
    return `${year}年${month}月${day}日`;
  }

  function noDataRow(colspan, text) {
    return `<tr><td colspan="${colspan}"><div class="pp-empty">${escapeHTML(text)}</div></td></tr>`;
  }

  function showToast(message) {
    const node = elements.toast;
    if (!node) return;
    window.clearTimeout(state.toastTimer);
    node.textContent = message;
    node.classList.add('is-visible');
    state.toastTimer = window.setTimeout(() => node.classList.remove('is-visible'), 2400);
  }

  function rebuildIndex() {
    state.index = Engine.createIndex(state.rows);
    const latest = state.index.dates[state.index.dates.length - 1] || Data.meta.latestDate;
    if (!state.index.dates.includes(state.date)) state.date = latest;
    if (!state.index.dates.includes(state.qualityDate)) state.qualityDate = latest;
    state.lastDataVersion = state.rows[state.rows.length - 1]?.data_version || Data.meta.version;
    elements.dataVersion.textContent = state.lastDataVersion.length > 14
      ? state.lastDataVersion.slice(0, 14)
      : state.lastDataVersion;
    elements.dataVersion.title = state.lastDataVersion;
  }

  function currentView() {
    return Engine.buildMarketView(state.index, {
      date: state.date,
      windowDays: state.windowDays,
      condition: state.condition,
      scope: state.scope
    });
  }

  function getHashRoute() {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const [route, query = ''] = raw.split('?');
    return { route: ROUTES[route] ? route : 'overview', params: new URLSearchParams(query) };
  }

  function navigate(route, params = {}) {
    if (!ROUTES[route]) route = 'overview';
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== null && value !== undefined && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const nextHash = `#/${route}${suffix}`;
    if (window.location.hash === nextHash) {
      handleRouteChange();
    } else {
      window.location.hash = nextHash;
    }
  }

  function syncNavigation() {
    const routeMeta = ROUTES[state.route] || ROUTES.overview;
    elements.headerTitle.textContent = routeMeta.label;
    elements.breadcrumb.innerHTML = `<span>价脉</span><b>${escapeHTML(routeMeta.group)}</b><span>${escapeHTML(routeMeta.label)}</span>`;
    document.querySelectorAll('.admin-menu-item[data-nav]').forEach((item) => {
      const active = item.dataset.nav === state.route;
      item.classList.toggle('is-active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.title = `${routeMeta.label} · 价脉 Price Pulse`;
  }

  function refreshRouteMetaCounts() {
    const view = currentView();
    const tasks = Engine.generateTasks(state.index, view);
    const openTasks = tasks.filter((task) => {
      const saved = state.taskStates[task.key];
      return !saved || saved.status === task.default_status;
    });
    elements.menuTaskCount.textContent = String(openTasks.length);
    elements.menuQualityCount.textContent = String(
      state.index.dates.filter((date) => state.index.qualityByDate.get(date)?.quality_status !== 'complete').length
    );
    elements.menuModelCount.textContent = String(state.index.models.size);
  }

  function handleRouteChange() {
    const { route, params } = getHashRoute();
    state.route = route;
    if (route === 'brands' && params.get('brand')) state.brand = params.get('brand');
    if (route === 'models' && params.get('model')) {
      state.modelSearch = params.get('model') || '';
      state.modelPage = 1;
    }
    if (route === 'quality' && params.get('date')) state.qualityDate = params.get('date');
    closeDrawer(false);
    closeModal(false);
    syncNavigation();
    refreshRouteMetaCounts();
    renderRoute();
    elements.mainContent.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function renderRoute() {
    const view = currentView();
    let html = '';
    switch (state.route) {
      case 'overview':
        html = renderOverview(view);
        break;
      case 'brands':
        html = renderBrands(view);
        break;
      case 'models':
        html = renderModels(view);
        break;
      case 'quotes':
        html = renderQuotes();
        break;
      case 'ingest':
        html = renderIngest();
        break;
      case 'metrics':
        html = renderMetrics();
        break;
      case 'tasks':
        html = renderTasks(view);
        break;
      case 'quality':
        html = renderQuality(view);
        break;
      case 'lineage':
        html = renderLineage();
        break;
      case 'pilot':
        html = renderPilot();
        break;
      default:
        html = renderOverview(view);
    }
    elements.appView.innerHTML = html;
    bindDynamicEvents();
  }

  function renderPageHead({ eyebrow, title, description, actions = '' }) {
    return `
      <div class="pp-page-head">
        <div>
          <div class="pp-eyebrow">${escapeHTML(eyebrow)}</div>
          <h1>${escapeHTML(title)}</h1>
          <p>${description}</p>
        </div>
        ${actions ? `<div class="pp-actions">${actions}</div>` : ''}
      </div>
    `;
  }

  function dateOptions(selected = state.date) {
    return state.index.dates.slice().reverse().map((date) => `
      <option value="${escapeHTML(date)}" ${date === selected ? 'selected' : ''}>
        ${escapeHTML(date)}${date === state.index.dates[state.index.dates.length - 1] ? ' · 最新' : ''}
      </option>
    `).join('');
  }

  function windowOptions(selected = state.windowDays) {
    const available = state.index.dates.length;
    return [7, 15, 30, 90].map((days) => {
      const disabled = days > available;
      return `<option value="${days}" ${Number(selected) === days ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${days}D${disabled ? '（累计不足）' : ''}</option>`;
    }).join('');
  }

  function conditionOptions(selected = state.condition) {
    return [
      `<option value="all" ${selected === 'all' ? 'selected' : ''}>全部成色</option>`,
      ...CONDITIONS.map((item) => `<option value="${item}" ${selected === item ? 'selected' : ''}>${item}</option>`)
    ].join('');
  }

  function scopeOptions(selected = state.scope) {
    return `
      <option value="all" ${selected === 'all' ? 'selected' : ''}>全量机型</option>
      <option value="focus" ${selected === 'focus' ? 'selected' : ''}>重点观察池</option>
    `;
  }

  function brandOptions(selected = state.brand, includeAll = true) {
    const brands = Array.from(new Set(state.index.rows.map((row) => row.brand))).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    return `${includeAll ? `<option value="all" ${selected === 'all' ? 'selected' : ''}>全部品牌</option>` : ''}${brands.map((brand) => `<option value="${escapeHTML(brand)}" ${selected === brand ? 'selected' : ''}>${escapeHTML(brand)}</option>`).join('')}`;
  }

  function globalFilterBar({ showBrand = false, compact = false } = {}) {
    return `
      <div class="pp-filter-card ${compact ? 'pp-filter-compact' : ''}" role="search" aria-label="全局筛选">
        <div class="pp-field">
          <label for="global-date">业务日期</label>
          <select class="pp-select" id="global-date">${dateOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="global-window">分析窗口</label>
          <select class="pp-select" id="global-window">${windowOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="global-scope">统计范围</label>
          <select class="pp-select" id="global-scope">${scopeOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="global-condition">成色</label>
          <select class="pp-select" id="global-condition">${conditionOptions()}</select>
        </div>
        ${showBrand ? `
          <div class="pp-field">
            <label for="global-brand">品牌</label>
            <select class="pp-select" id="global-brand">${brandOptions()}</select>
          </div>
        ` : ''}
        <div class="pp-filter-note">切换筛选后所有指标与导出同步重算</div>
      </div>
    `;
  }

  function renderFreshness(view) {
    const quality = view.quality || {};
    const status = view.current.quality_status;
    return `
      <div class="pp-freshness" role="status" aria-label="数据新鲜度">
        <span class="pp-kv">业务日期 <strong>${escapeHTML(view.date)}</strong></span>
        <span class="pp-kv">分析窗口 <strong>${view.startIndex + 1}–${view.endIndex + 1} / ${state.index.dates.length} 天</strong></span>
        <span class="pp-kv">批次 <strong>${escapeHTML(view.current.batch_id)}</strong></span>
        <span class="pp-kv">版本 <strong>${escapeHTML(state.lastDataVersion)}</strong></span>
        <span class="pp-kv">更新时间 <strong>${escapeHTML(U.formatDateTime(quality.updated_at))}</strong></span>
        <span class="pp-kv">数据状态 ${statusBadge(status)}</span>
        <span class="pp-kv">口径 <strong>参考价 · 非成交价</strong></span>
      </div>
    `;
  }

  function renderOverview(view) {
    const dateSelectOptions = dateOptions();
    const head = renderPageHead({
      eyebrow: 'MARKET PULSE / 每日行情',
      title: '平台竞拍参考价监控',
      description: `先确认数据是否新鲜，再看市场方向、重点异动与风险样本。当前为 <strong>${view.windowDays}D</strong> 窗口、${view.scope === 'focus' ? '重点观察池' : '全量机型'}、${view.condition === 'all' ? '全成色' : escapeHTML(view.condition)}。`,
      actions: `
        <button class="pp-btn" type="button" data-action="copy-brief">复制行情简报</button>
        <button class="pp-btn pp-btn-primary" type="button" data-action="open-ingest">导入基础数据</button>
      `
    });

    const filterBar = globalFilterBar();
    const freshness = renderFreshness(view);
    const indexChart = renderIndexChart(view.series, view);
    const topCard = `
      <div class="pp-snapshot">
        <section class="pp-index-card" aria-label="市场指数">
          <div class="pp-index-top">
            <div>
              <div class="pp-index-label">稳健指数 · ${view.windowDays}D</div>
              <div class="pp-index-value">${numberText(view.current.robust_index)}<small>${view.windowDays}D</small></div>
              <div class="pp-index-chips">
                <span class="pp-chip">日变化 <strong>${U.signedPct(view.current.robust_day_change)}</strong></span>
                <span class="pp-chip">${view.windowDays}日累计 <strong>${U.signedPct(view.current.robust_cumulative)}</strong></span>
                <span class="pp-chip">窗口起点 <strong>100.00</strong></span>
              </div>
            </div>
            <div class="pp-index-side">
              <div class="pp-eyebrow">RAW MOMENTUM · 保留大幅变价影响</div>
              <div class="pp-index-side-value">${numberText(view.current.raw_index)}</div>
              <div class="pp-index-chips" style="justify-content:flex-end">
                <span class="pp-chip">日变化 <strong>${U.signedPct(view.current.raw_day_change)}</strong></span>
                <span class="pp-chip">${view.windowDays}日累计 <strong>${U.signedPct(view.current.raw_cumulative)}</strong></span>
              </div>
            </div>
          </div>
          <div class="pp-index-chart">${indexChart}</div>
          <div class="pp-inline-details">
            <details>
              <summary>查看指数说明与逐日计算</summary>
              <div style="margin-top:7px;line-height:1.65">
                稳健指数剔除同一 SKU 单日变化超过 ±30% 的样本；原始动能指数保留全部非零变化。两者均为相邻日同 SKU 涨跌中位数复利，窗口首日归一为 100。窗口起点：${escapeHTML(view.startDate)}。
              </div>
            </details>
          </div>
        </section>

        <div class="pp-kpi-grid" aria-label="核心指标">
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">涨跌结构 · SKU</div>
            <div class="pp-breadth">
              <span class="pp-change up">↑ ${view.current.up}</span>
              <span class="pp-change down">↓ ${view.current.down}</span>
              <span class="pp-change flat">→ ${view.current.flat}</span>
            </div>
            <div class="pp-kpi-meta">可比 ${view.current.comparable}；上涨和下跌均含大幅变价样本</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">单日大幅变价 · 统计隔离</div>
            <div class="pp-kpi-value">${view.current.large_count}<span class="pp-small pp-muted"> 个</span></div>
            <div class="pp-kpi-meta">占可比 ${U.pct(view.current.large_rate)}；原始报价保留</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">当日报价覆盖</div>
            <div class="pp-kpi-value">${U.pct(view.current.valid_rate, 1)}</div>
            <div class="pp-kpi-meta">${view.current.valid_count} / ${view.current.total_keys} 唯一键；零价或缺失 ${view.current.zero_or_missing}</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">最新两日匹配率</div>
            <div class="pp-kpi-value">${U.pct(view.current.latest_two_day_match, 1)}</div>
            <div class="pp-kpi-meta">只比较相邻两日均正价的同 SKU</div>
          </div>
        </div>
      </div>
    `;

    const brief = buildBriefData(view);
    const briefCard = `
      <section class="pp-card pp-section" aria-labelledby="brief-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="brief-title">行情简报</h2>
            <p class="pp-card-sub">由当前筛选、数据版本和样本门槛动态生成，可直接复制。</p>
          </div>
          <button class="pp-btn pp-btn-sm" type="button" data-action="copy-brief">复制简报</button>
        </div>
        <div class="pp-callout" style="margin-bottom:10px">
          <div>
            <strong>结论摘要：</strong>${escapeHTML(brief.summary)}
          </div>
        </div>
        <div class="pp-signal-grid">
          <div class="pp-signal">
            <span>最强品牌 · 样本 ${brief.strongest?.day_comparable ?? 0}</span>
            <strong>${brief.strongest ? `${escapeHTML(brief.strongest.brand)} ${U.signedPct(brief.strongest.day_median_change)}` : '无可比样本'}</strong>
          </div>
          <div class="pp-signal">
            <span>最弱品牌 · 样本 ${brief.weakest?.day_comparable ?? 0}</span>
            <strong>${brief.weakest ? `${escapeHTML(brief.weakest.brand)} ${U.signedPct(brief.weakest.day_median_change)}` : '无可比样本'}</strong>
          </div>
          <div class="pp-signal">
            <span>最大常规异动</span>
            <strong>${brief.mover ? `${escapeHTML(brief.mover.model_name)} ${U.signedPct(brief.mover.day_change)}` : '暂无可比机型'}</strong>
          </div>
        </div>
      </section>
    `;

    const modelRows = view.models.slice().sort((a, b) => b.effective_volatility - a.effective_volatility).slice(0, 6);
    const modelCard = `
      <section class="pp-card pp-section" aria-labelledby="overview-model-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="overview-model-title">重点异动机型</h2>
            <p class="pp-card-sub">按有效波动排序分排列；单日大幅变价单列在运营待办。</p>
          </div>
          <button class="pp-btn pp-btn-sm" type="button" data-nav-button="models">查看全部机型</button>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>机型</th>
                <th>品牌</th>
                <th class="pp-right">当前价</th>
                <th class="pp-right">日涨跌</th>
                <th class="pp-right">${view.windowDays}日累计</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              ${modelRows.length ? modelRows.map((item) => `
                <tr>
                  <td>
                    <button class="pp-link-btn" type="button" data-open-model="${escapeHTML(item.model_id)}" data-memory="${escapeHTML(item.memory_id)}" data-condition="${escapeHTML(item.condition)}">${escapeHTML(item.model_name)}</button>
                    <div class="pp-cell-sub">${escapeHTML(item.memory)} · ${escapeHTML(item.condition)}</div>
                  </td>
                  <td>${escapeHTML(item.brand)}</td>
                  <td class="pp-num pp-right">${U.currency(item.current_price)}</td>
                  <td class="pp-num pp-right">${changeHTML(item.day_change)}</td>
                  <td class="pp-num pp-right">${changeHTML(item.window_change)}</td>
                  <td>${modelStatusBadge(item.status)}</td>
                </tr>
              `).join('') : noDataRow(6, '当前筛选下暂无可展示机型')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    const spreadRows = view.conditionSpread.rows.map((row) => `
      <tr>
        <td><span class="pp-cell-title">${escapeHTML(row.condition)}</span></td>
        <td class="pp-num pp-right">${row.comparable}</td>
        <td class="pp-num pp-right">${U.currency(row.median_spread)}</td>
        <td class="pp-num pp-right">${row.median_discount === null ? '—' : U.signedPct(row.median_discount)}</td>
        <td class="pp-num pp-right">${row.same}</td>
        <td class="pp-num pp-right">${row.inversion}</td>
      </tr>
    `).join('');

    const spreadCard = `
      <section class="pp-card pp-section" aria-labelledby="spread-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="spread-title">成色价差</h2>
            <p class="pp-card-sub">同日、同机型、同主内存相对靓机；同价样本单列，不进入中位价差。</p>
          </div>
          <span class="pp-badge ${view.conditionSpread.same_price_models.length ? 'warn' : 'good'}">窗口三档同价 ${view.conditionSpread.same_price_models.length} 款</span>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>目标成色</th>
                <th class="pp-right">有效样本</th>
                <th class="pp-right">中位价差</th>
                <th class="pp-right">中位折扣</th>
                <th class="pp-right">同价</th>
                <th class="pp-right">倒挂</th>
              </tr>
            </thead>
            <tbody>${spreadRows}</tbody>
          </table>
        </div>
        ${view.conditionSpread.same_price_models.length ? `
          <div class="pp-callout warn" style="margin-top:12px">
            <div>
              <strong>成色映射复核：</strong>
              ${view.conditionSpread.same_price_models.slice(0, 3).map((item) => escapeHTML(`${item.model_name} ${item.memory}`)).join('、')}
              ${view.conditionSpread.same_price_models.length > 3 ? ` 等 ${view.conditionSpread.same_price_models.length} 款` : ''}
              在窗口内靓机 / 小花 / 大花逐日同价，不直接解释为真实无折价。
            </div>
          </div>
        ` : ''}
      </section>
    `;

    const structureCard = renderStructureCard(view);
    const tasksCard = renderTaskPreview(view);
    const brandPreview = renderBrandPreview(view);

    return `
      ${head}
      ${filterBar}
      ${freshness}
      ${topCard}
      <div class="pp-grid-2-1 pp-section">
        ${briefCard}
        ${brandPreview}
      </div>
      ${modelCard}
      <div class="pp-grid-2 pp-section">
        ${spreadCard}
        ${structureCard}
      </div>
      ${tasksCard}
      <div class="pp-callout">
        <div>
          <strong>口径边界：</strong>“市场价”是平台竞拍参考价，由平台内回收商报价与平台自身销售价综合计算，不引入外部三方价格；不是成交价、结算价或利润价，也不代表全行业成交价。大幅变价只做统计隔离，不修改原始报价。
        </div>
      </div>
    `;
  }

  function buildBriefData(view) {
    const strongest = view.briefContext.strongestBrand;
    const weakest = view.briefContext.weakestBrand;
    const mover = view.briefContext.maxMover;
    const qualityLabel = QUALITY_META[view.current.quality_status]?.label || view.current.quality_status;
    const direction = view.current.robust_day_change > 0
      ? '整体偏强'
      : view.current.robust_day_change < 0
        ? '整体偏弱'
        : '整体平稳';
    const summary = `${view.date} ${view.scope === 'focus' ? '重点观察池' : '全量'}市场${direction}，稳健指数 ${numberText(view.current.robust_index)}，日变化 ${U.signedPct(view.current.robust_day_change)}；数据状态为“${qualityLabel}”，有价率 ${U.pct(view.current.valid_rate, 1)}。`;
    return { strongest, weakest, mover, summary };
  }

  function renderIndexChart(series, view) {
    if (!series.length) {
      return `<div class="pp-empty">暂无可绘制数据</div>`;
    }
    const width = 720;
    const height = 168;
    const padding = { top: 14, right: 16, bottom: 24, left: 34 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const allValues = series.flatMap((item) => [item.robust_window_index, item.raw_window_index]);
    const minValue = Math.min(...allValues);
    const maxValue = Math.max(...allValues);
    const span = Math.max(0.8, maxValue - minValue);
    const yMin = minValue - span * 0.18;
    const yMax = maxValue + span * 0.18;
    const xAt = (index) => series.length === 1
      ? padding.left + plotWidth / 2
      : padding.left + (plotWidth * index) / (series.length - 1);
    const yAt = (value) => padding.top + plotHeight * (1 - (value - yMin) / (yMax - yMin || 1));
    const robustPoints = series.map((item, index) => `${xAt(index).toFixed(2)},${yAt(item.robust_window_index).toFixed(2)}`);
    const rawPoints = series.map((item, index) => `${xAt(index).toFixed(2)},${yAt(item.raw_window_index).toFixed(2)}`);
    const robustPath = `M ${robustPoints.join(' L ')}`;
    const rawPath = `M ${rawPoints.join(' L ')}`;
    const areaPath = `${robustPath} L ${xAt(series.length - 1).toFixed(2)},${(padding.top + plotHeight).toFixed(2)} L ${xAt(0).toFixed(2)},${(padding.top + plotHeight).toFixed(2)} Z`;
    const ticks = [yMin, (yMin + yMax) / 2, yMax];
    const tickLines = ticks.map((value) => {
      const y = yAt(value);
      return `
        <line class="pp-chart-grid" x1="${padding.left}" y1="${y.toFixed(2)}" x2="${width - padding.right}" y2="${y.toFixed(2)}"></line>
        <text class="pp-chart-axis" x="${padding.left - 6}" y="${(y + 3).toFixed(2)}" text-anchor="end">${value.toFixed(1)}</text>
      `;
    }).join('');
    const xLabels = [];
    const labelCount = Math.min(5, series.length);
    for (let i = 0; i < labelCount; i += 1) {
      const idx = Math.round((series.length - 1) * (i / Math.max(1, labelCount - 1)));
      xLabels.push(indexLabel(series[idx], idx));
    }
    function indexLabel(item, index) {
      const x = xAt(index);
      return `<text class="pp-chart-axis" x="${x.toFixed(2)}" y="${height - 5}" text-anchor="middle">${formatDateShort(item.date)}</text>`;
    }
    const points = series.map((item, index) => {
      const x = xAt(index);
      const y = yAt(item.robust_window_index);
      const rawY = yAt(item.raw_window_index);
      const isLarge = item.large_count > 0;
      return `
        ${isLarge ? `<circle class="pp-chart-point-ring" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="6.5"></circle>` : ''}
        <circle class="pp-chart-point" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3.5"
          data-chart-point="${escapeHTML(item.date)}"
          data-chart-type="robust"
          data-chart-index="${escapeHTML(numberText(item.robust_window_index))}"
          data-chart-raw="${escapeHTML(numberText(item.raw_window_index))}"
          data-chart-day="${escapeHTML(U.signedPct(item.daily_robust_change))}"
          data-chart-up="${item.up}"
          data-chart-down="${item.down}"
          data-chart-large="${item.large_count}"
          aria-label="${escapeHTML(item.date)} 稳健指数 ${numberText(item.robust_window_index)}"></circle>
        <circle class="pp-chart-point raw" cx="${x.toFixed(2)}" cy="${rawY.toFixed(2)}" r="2.6"
          data-chart-point="${escapeHTML(item.date)}"
          data-chart-type="raw"
          data-chart-index="${escapeHTML(numberText(item.raw_window_index))}"
          data-chart-raw="${escapeHTML(numberText(item.raw_window_index))}"
          data-chart-day="${escapeHTML(U.signedPct(item.daily_raw_change))}"
          data-chart-up="${item.up}"
          data-chart-down="${item.down}"
          data-chart-large="${item.large_count}"
          aria-label="${escapeHTML(item.date)} 原始动能指数 ${numberText(item.raw_window_index)}"></circle>
      `;
    }).join('');
    return `
      <div class="pp-chart-wrap" data-chart-wrap>
        <svg class="pp-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHTML(view.windowDays)}日市场指数趋势，稳健指数与原始动能指数">
          ${tickLines}
          <path class="pp-area-robust" d="${areaPath}"></path>
          <path class="pp-line-raw" d="${rawPath}"></path>
          <path class="pp-line-robust" d="${robustPath}"></path>
          ${points}
          ${xLabels.join('')}
        </svg>
        <div class="pp-chart-tip" data-chart-tip hidden></div>
        <div class="pp-chart-legend">
          <span><i class="pp-legend-line"></i>稳健指数（剔除 ±30% 以上）</span>
          <span><i class="pp-legend-line raw"></i>原始动能指数（保留大幅变价）</span>
          <span><i class="pp-legend-dot"></i>存在大幅变价的日期以虚线环标记</span>
        </div>
      </div>
    `;
  }

  function renderStructureCard(view) {
    const maxBucket = Math.max(1, ...view.structure.distribution.map((item) => item.count));
    const bucketRows = view.structure.distribution.map((item) => {
      const negative = item.label.includes('-') || item.label.startsWith('≤');
      const positive = item.label.includes('+') || item.label.startsWith('>');
      const rowClass = negative ? 'negative' : positive ? 'positive' : 'flat';
      return `
        <div class="pp-structure-row ${rowClass}">
          <span class="pp-structure-label">${escapeHTML(item.label)}</span>
          <div class="pp-structure-bar" aria-label="${escapeHTML(item.label)}：${item.count} 个">
            <div class="pp-structure-fill" style="width:${(item.count / maxBucket * 100).toFixed(1)}%"></div>
          </div>
          <span class="pp-structure-count">${item.count}</span>
        </div>
      `;
    }).join('');
    const bandRows = view.structure.bands.map((band) => `
      <div class="pp-band-row">
        <span class="pp-band-label">${escapeHTML(band.label)}</span>
        <span class="pp-band-mid">${band.count} 个样本</span>
        <span class="pp-band-right">
          ${changeHTML(band.median_change)}
          ${band.status ? `<span class="pp-badge ${band.status === '承压' ? 'danger' : band.status === '走强' ? 'good' : 'neutral'}">${escapeHTML(band.status)}</span>` : ''}
        </span>
      </div>
    `).join('');
    return `
      <section class="pp-card" aria-labelledby="structure-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="structure-title">价格结构</h2>
            <p class="pp-card-sub">稳健涨跌九档与六段价格带；单日大幅变价单列，不混入分布。</p>
          </div>
          <span class="pp-badge neutral">可比 ${view.structure.comparable} · 隔离 ${view.structure.large_count}</span>
        </div>
        <div class="pp-structure-bars" aria-label="日涨跌九档分布">${bucketRows}</div>
        <div class="pp-divider"></div>
        <div class="pp-price-bands" aria-label="价格带压力">${bandRows}</div>
      </section>
    `;
  }

  function renderTaskPreview(view) {
    const tasks = Engine.generateTasks(state.index, view);
    const openCount = tasks.filter((task) => {
      const saved = state.taskStates[task.key];
      return !saved || saved.status === task.default_status;
    }).length;
    const preview = tasks.slice(0, 4);
    return `
      <section class="pp-card pp-section" aria-labelledby="task-preview-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="task-preview-title">今日待办</h2>
            <p class="pp-card-sub">当前筛选状态下共 ${tasks.length} 项，待处理 ${openCount} 项；观察与核验状态保存在本浏览器。</p>
          </div>
          <button class="pp-btn pp-btn-sm" type="button" data-nav-button="tasks">查看全部待办</button>
        </div>
        <div>
          ${preview.length ? preview.map((task) => {
            const saved = state.taskStates[task.key];
            const status = saved?.status || task.default_status;
            return `
              <div class="pp-task-card">
                <div>${priorityBadge(task.priority)}</div>
                <div>
                  <p class="pp-task-object">${escapeHTML(task.object)}</p>
                  <p class="pp-task-evidence">${escapeHTML(task.evidence)}</p>
                  <div class="pp-task-meta">
                    <span>${escapeHTML(task.type)}</span>
                    <span class="pp-pill-divider">|</span>
                    <span>${escapeHTML(status)}</span>
                  </div>
                </div>
                <div class="pp-task-actions">
                  <button class="pp-btn pp-btn-sm" type="button" data-task-action="${escapeHTML(task.key)}" data-next-status="${task.default_status === '待观察' ? '已观察' : '已核验'}">
                    ${task.default_status === '待观察' ? '标记已观察' : '标记已核验'}
                  </button>
                </div>
              </div>
            `;
          }).join('') : `<div class="pp-empty">当前筛选下没有待办</div>`}
        </div>
      </section>
    `;
  }

  function renderBrandPreview(view) {
    const items = view.brands.slice(0, 6);
    return `
      <section class="pp-card" aria-labelledby="brand-preview-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="brand-preview-title">品牌强弱</h2>
            <p class="pp-card-sub">同 SKU 非零且未隔离的日变动中位数；样本至少 5 条才输出强弱。</p>
          </div>
          <button class="pp-btn pp-btn-sm" type="button" data-nav-button="brands">品牌监控</button>
        </div>
        <div class="pp-list">
          ${items.length ? items.map((item, index) => {
            const change = item.day_median_change;
            const width = Math.min(100, Math.max(6, Math.abs(change || 0) * 1300));
            return `
              <div class="pp-list-row">
                <div class="pp-list-main">
                  <div class="pp-list-title">
                    <span class="pp-muted pp-mono">${String(index + 1).padStart(2, '0')}</span>
                    <span>${escapeHTML(item.brand)}</span>
                    ${item.day_status !== '有效' ? `<span class="pp-badge neutral">${escapeHTML(item.day_status)}</span>` : ''}
                  </div>
                  <div class="pp-list-sub">可比 ${item.day_comparable} · 上涨 ${item.day_up} / 下跌 ${item.day_down} / 大幅变价 ${item.day_large}</div>
                  <div class="pp-bar-track"><div class="pp-bar-fill ${changeClass(change)}" style="width:${width.toFixed(1)}%"></div></div>
                </div>
                <div>${changeHTML(change)}</div>
              </div>
            `;
          }).join('') : `<div class="pp-empty">当前无可比品牌</div>`}
        </div>
      </section>
    `;
  }

  function renderBrands(view) {
    const head = renderPageHead({
      eyebrow: 'BRAND RADAR / 品牌监控',
      title: '品牌周期与成色结构',
      description: '在同一业务日终点下，同时看 7D / 15D / 30D / 90D 方向、品牌 × 成色热力与品牌日变动，避免只看单一窗口得出矛盾结论。',
      actions: `<button class="pp-btn" type="button" data-action="export-brand-csv">导出品牌明细</button>`
    });
    const filterBar = globalFilterBar();
    const freshness = renderFreshness(view);

    const periodRows = view.periodMatrix.rows.map((row) => `
      <tr>
        <td>
          <button class="pp-link-btn" type="button" data-filter-brand="${escapeHTML(row.brand)}">${escapeHTML(row.brand)}</button>
        </td>
        ${row.cells.map((cell) => `
          <td>
            <button class="pp-heat-cell ${cell.sample_status === '有效' ? (cell.median_change > 0 ? 'positive' : cell.median_change < 0 ? 'negative' : 'neutral') : 'neutral'}" type="button" data-brand-period="${escapeHTML(row.brand)}" data-period="${cell.days}">
              <span class="pp-heat-value">${cell.sample_status === '有效' ? U.signedPct(cell.median_change) : escapeHTML(cell.sample_status)}</span>
              <span class="pp-heat-sub">${cell.comparable} 可比 / ${cell.changed} 变动</span>
            </button>
          </td>
        `).join('')}
        <td><span class="pp-badge ${row.signal === '一致上涨' ? 'good' : row.signal === '一致下跌' ? 'danger' : 'neutral'}">${escapeHTML(row.signal)}</span></td>
      </tr>
    `).join('');

    const heatmap = view.heatmap.map((row) => `
      <tr>
        <td><span class="pp-cell-title">${escapeHTML(row.brand)}</span></td>
        ${row.cells.map((cell) => `
          <td>
            <button class="pp-heat-cell ${cell.sample_status === '有效' ? (cell.median_change > 0 ? 'positive' : cell.median_change < 0 ? 'negative' : 'neutral') : 'neutral'}" type="button" data-brand-brand="${escapeHTML(row.brand)}" data-brand-condition="${escapeHTML(cell.condition)}">
              <span class="pp-heat-value">${cell.sample_status === '有效' ? U.signedPct(cell.median_change) : escapeHTML(cell.sample_status)}</span>
              <span class="pp-heat-sub">${cell.comparable} 样本 · 变 ${row.brand ? cell.changed : 0}</span>
            </button>
          </td>
        `).join('')}
      </tr>
    `).join('');

    const brandRows = view.brands.map((item) => `
      <tr>
        <td>
          <button class="pp-link-btn" type="button" data-filter-brand="${escapeHTML(item.brand)}">${escapeHTML(item.brand)}</button>
        </td>
        <td class="pp-num pp-right">${changeHTML(item.day_median_change)}</td>
        <td class="pp-num pp-right">${item.day_up} / ${item.day_down} / ${item.day_flat}</td>
        <td class="pp-num pp-right">${item.day_comparable}</td>
        <td class="pp-num pp-right">${item.day_large}</td>
        <td class="pp-num pp-right">${changeHTML(item.median_change)}</td>
        <td class="pp-num pp-right">${item.comparable}</td>
        <td><span class="pp-badge ${item.day_status === '有效' ? 'good' : 'neutral'}">${escapeHTML(item.day_status)}</span></td>
      </tr>
    `).join('');

    return `
      ${head}
      ${filterBar}
      ${freshness}
      <section class="pp-card pp-section" aria-labelledby="period-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="period-title">品牌 × 周期矩阵</h2>
            <p class="pp-card-sub">统一以 ${escapeHTML(view.date)} 为终点；每格单元格可点击查看对应品牌 / 周期样本。</p>
          </div>
          <span class="pp-badge neutral">至少 3 个窗口有效才输出周期结论</span>
        </div>
        <div class="pp-matrix-wrap">
          <table class="pp-matrix">
            <thead>
              <tr>
                <th>品牌</th>
                ${view.periodMatrix.periods.map((period) => `<th>${period}D 区间</th>`).join('')}
                <th>跨周期判断</th>
              </tr>
            </thead>
            <tbody>${periodRows}</tbody>
          </table>
        </div>
      </section>

      <section class="pp-card pp-section" aria-labelledby="heatmap-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="heatmap-title">品牌 × 成色区间热力</h2>
            <p class="pp-card-sub">${escapeHTML(view.startDate)} 至 ${escapeHTML(view.date)}；同 SKU 首末正价变化，剔除持平后取中位，|r| > 30% 隔离。</p>
          </div>
          <span class="pp-badge neutral">${view.windowDays}D 窗口</span>
        </div>
        <div class="pp-matrix-wrap">
          <table class="pp-matrix">
            <thead>
              <tr>
                <th>品牌</th>
                ${CONDITIONS.map((condition) => `<th>${condition}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${heatmap}</tbody>
          </table>
        </div>
      </section>

      <section class="pp-card pp-section" aria-labelledby="brand-table-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="brand-table-title">品牌日变动明细</h2>
            <p class="pp-card-sub">日信号与区间热力分开表达，避免单日噪声覆盖周期方向。</p>
          </div>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>品牌</th>
                <th class="pp-right">日变动中位</th>
                <th class="pp-right">涨 / 跌 / 平</th>
                <th class="pp-right">可比样本</th>
                <th class="pp-right">大幅变价</th>
                <th class="pp-right">${view.windowDays}D 区间中位</th>
                <th class="pp-right">区间可比</th>
                <th>证据状态</th>
              </tr>
            </thead>
            <tbody>${brandRows || noDataRow(8, '当前筛选下暂无品牌数据')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  function filteredModels(view) {
    let list = view.models.slice();
    if (state.brand !== 'all') list = list.filter((item) => item.brand === state.brand);
    if (state.modelStatus !== 'all') list = list.filter((item) => item.status === state.modelStatus);
    if (state.modelSearch.trim()) {
      const query = state.modelSearch.trim().toLowerCase();
      list = list.filter((item) =>
        `${item.model_name} ${item.model_id} ${item.brand} ${item.memory} ${item.condition}`
          .toLowerCase()
          .includes(query)
      );
    }
    const sorters = {
      volatility: (a, b) => b.effective_volatility - a.effective_volatility,
      gain: (a, b) => (b.window_change ?? -999) - (a.window_change ?? -999),
      loss: (a, b) => (a.window_change ?? 999) - (b.window_change ?? 999),
      price: (a, b) => (b.current_price ?? -1) - (a.current_price ?? -1),
      large: (a, b) => Number(b.status === '单日大幅变价') - Number(a.status === '单日大幅变价'),
      name: (a, b) => a.model_name.localeCompare(b.model_name, 'zh-CN')
    };
    list.sort(sorters[state.modelSort] || sorters.volatility);
    return list;
  }

  function renderModels(view) {
    const head = renderPageHead({
      eyebrow: 'MODEL WATCH / 机型监控',
      title: '机型榜',
      description: `当前代表内存按“最新有效成色数 → 窗口覆盖 → 最新价 → ID”选择；单日大幅变价不进入默认有效波动排序，可在状态下单独筛选。`,
      actions: `<button class="pp-btn" type="button" data-action="export-model-csv">导出机型榜 CSV</button>`
    });
    const filtered = filteredModels(view);
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (state.modelPage > totalPages) state.modelPage = totalPages;
    const page = filtered.slice((state.modelPage - 1) * pageSize, state.modelPage * pageSize);
    const startNumber = (state.modelPage - 1) * pageSize + 1;
    const rows = page.map((item, index) => `
      <tr>
        <td class="pp-num">${startNumber + index}</td>
        <td>
          <button class="pp-link-btn" type="button" data-open-model="${escapeHTML(item.model_id)}" data-memory="${escapeHTML(item.memory_id)}" data-condition="${escapeHTML(item.condition)}">${escapeHTML(item.model_name)}</button>
          <div class="pp-cell-sub">${escapeHTML(item.model_id)} · ${escapeHTML(item.memory)} · ${escapeHTML(item.condition)}</div>
        </td>
        <td>${escapeHTML(item.brand)}</td>
        <td class="pp-num pp-right">${U.currency(item.current_price)}</td>
        <td class="pp-num pp-right">${changeHTML(item.day_change)}</td>
        <td class="pp-num pp-right">${changeHTML(item.window_change, '单点')}</td>
        <td class="pp-num pp-right">${item.valid_days} / ${item.window_days}<div class="pp-cell-sub">${U.pct(item.coverage, 0)}</div></td>
        <td class="pp-num pp-right">#${item.price_rank}</td>
        <td>${modelStatusBadge(item.status)}${item.same_price_warning ? ' <span class="pp-badge warn">同价待核</span>' : ''}</td>
      </tr>
    `).join('');

    const pageButtons = buildPaginationButtons(state.modelPage, totalPages, 'model-page');
    return `
      ${head}
      <div class="pp-filter-card">
        <div class="pp-field">
          <label for="model-date">业务日期</label>
          <select class="pp-select" id="model-date">${dateOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="model-window">分析窗口</label>
          <select class="pp-select" id="model-window">${windowOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="model-scope">统计范围</label>
          <select class="pp-select" id="model-scope">${scopeOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="model-condition">成色</label>
          <select class="pp-select" id="model-condition">${conditionOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="model-brand">品牌</label>
          <select class="pp-select" id="model-brand">${brandOptions()}</select>
        </div>
        <div class="pp-field pp-field-grow">
          <label for="model-search">搜索机型 / 配置</label>
          <input class="pp-input" id="model-search" type="search" value="${escapeHTML(state.modelSearch)}" placeholder="例如：Mate 60 Pro、256G" />
        </div>
        <div class="pp-field">
          <label for="model-sort">排序</label>
          <select class="pp-select" id="model-sort">
            <option value="volatility" ${state.modelSort === 'volatility' ? 'selected' : ''}>按有效波动</option>
            <option value="gain" ${state.modelSort === 'gain' ? 'selected' : ''}>按期内涨幅</option>
            <option value="loss" ${state.modelSort === 'loss' ? 'selected' : ''}>按期内跌幅</option>
            <option value="large" ${state.modelSort === 'large' ? 'selected' : ''}>大幅变价优先</option>
            <option value="price" ${state.modelSort === 'price' ? 'selected' : ''}>按当前价</option>
            <option value="name" ${state.modelSort === 'name' ? 'selected' : ''}>按机型名称</option>
          </select>
        </div>
        <div class="pp-field">
          <label for="model-status">状态</label>
          <select class="pp-select" id="model-status">
            ${['all', '单日大幅变价', '区间大幅变价', '重点异动', '持续观察', '价格平稳', '当日无报价'].map((option) => `<option value="${escapeHTML(option)}" ${state.modelStatus === option ? 'selected' : ''}>${option === 'all' ? '全部状态' : escapeHTML(option)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="pp-freshness" role="status">
        <span class="pp-kv">当前日期 <strong>${escapeHTML(view.date)}</strong></span>
        <span class="pp-kv">筛选结果 <strong>${filtered.length} 款</strong></span>
        <span class="pp-kv">页面 <strong>${state.modelPage} / ${totalPages}</strong></span>
        <span class="pp-kv">参考价口径 <strong>非成交价</strong></span>
      </div>

      <section class="pp-card pp-section">
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>#</th>
                <th>机型 / 代表配置</th>
                <th>品牌</th>
                <th class="pp-right">当前价</th>
                <th class="pp-right">日涨跌</th>
                <th class="pp-right">${view.windowDays}日累计</th>
                <th class="pp-right">覆盖天数</th>
                <th class="pp-right">价格名次</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>${rows || noDataRow(9, '没有符合条件的机型，请调整搜索或筛选条件')}</tbody>
          </table>
        </div>
        <div class="pp-pagination">
          <span>共 ${filtered.length} 条 · 每页 20 条 · 行号跨页连续</span>
          <div class="pp-page-buttons">
            <button class="pp-page-btn" type="button" data-page-action="prev" data-page-target="model" ${state.modelPage <= 1 ? 'disabled' : ''}>上一页</button>
            ${pageButtons}
            <button class="pp-page-btn" type="button" data-page-action="next" data-page-target="model" ${state.modelPage >= totalPages ? 'disabled' : ''}>下一页</button>
          </div>
        </div>
      </section>
    `;
  }

  function buildPaginationButtons(current, total, target) {
    const pages = [];
    const start = Math.max(1, Math.min(current - 2, total - 4));
    const end = Math.min(total, start + 4);
    for (let page = start; page <= end; page += 1) {
      pages.push(`<button class="pp-page-btn ${page === current ? 'is-active' : ''}" type="button" data-page-action="go" data-page-target="${target}" data-page-number="${page}">${page}</button>`);
    }
    return pages.join('');
  }

  function quoteGroupsForDate(date) {
    const map = state.index.byDate.get(date) || new Map();
    const groups = new Map();
    map.forEach((row) => {
      const key = `${row.brand}|${row.model_id}|${row.memory_id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          brand: row.brand,
          model_id: row.model_id,
          model_name: row.model_name,
          memory_id: row.memory_id,
          memory: row.memory || `内存 ${row.memory_id}`,
          prices: {}
        });
      }
      const group = groups.get(key);
      group.memory = row.memory || group.memory;
      group.prices[row.condition] = row.market_price;
    });
    return Array.from(groups.values());
  }

  function renderQuotes() {
    const date = state.date;
    let groups = quoteGroupsForDate(date);
    if (state.quoteBrand !== 'all') groups = groups.filter((item) => item.brand === state.quoteBrand);
    if (state.quoteSearch.trim()) {
      const query = state.quoteSearch.trim().toLowerCase();
      groups = groups.filter((item) =>
        `${item.brand} ${item.model_name} ${item.model_id} ${item.memory}`.toLowerCase().includes(query)
      );
    }
    groups.sort((a, b) => {
      const brandOrder = a.brand.localeCompare(b.brand, 'zh-CN');
      if (brandOrder !== 0) return brandOrder;
      const modelOrder = a.model_name.localeCompare(b.model_name, 'zh-CN');
      if (modelOrder !== 0) return modelOrder;
      return a.memory_id.localeCompare(b.memory_id);
    });
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
    if (state.quotePage > totalPages) state.quotePage = totalPages;
    const pageGroups = groups.slice((state.quotePage - 1) * pageSize, state.quotePage * pageSize);
    const quality = state.index.qualityByDate.get(date);

    const priceCell = (value) => {
      if (value === null || value === undefined) return `<span class="pp-quote-price is-missing">—</span>`;
      if (Number(value) === 0) return `<span class="pp-quote-price is-zero">零价/未报</span>`;
      return `<span class="pp-quote-price">${U.currency(value)}</span>`;
    };

    const desktopRows = pageGroups.map((group) => `
      <tr>
        <td>${escapeHTML(group.brand)}</td>
        <td>
          <span class="pp-cell-title">${escapeHTML(group.model_name)}</span>
          <div class="pp-cell-sub">${escapeHTML(group.model_id)}</div>
        </td>
        <td>${escapeHTML(group.memory)}</td>
        ${CONDITIONS.map((condition) => `<td class="pp-right">${priceCell(group.prices[condition])}</td>`).join('')}
      </tr>
    `).join('');

    const mobileCards = pageGroups.map((group) => `
      <article class="pp-quote-card">
        <div class="pp-quote-card-head">
          <div>
            <h3 class="pp-quote-card-title">${escapeHTML(U.fullModelName(group.brand, group.model_name))}</h3>
            <div class="pp-cell-sub">${escapeHTML(group.memory)}</div>
          </div>
          <span class="pp-badge neutral">参考价</span>
        </div>
        <div class="pp-quote-condition-grid">
          ${CONDITIONS.map((condition) => {
            const value = group.prices[condition];
            if (value === null || value === undefined) {
              return `<div class="pp-quote-condition"><span>${condition}</span><strong>—</strong></div>`;
            }
            if (Number(value) === 0) {
              return `<div class="pp-quote-condition"><span>${condition}</span><strong class="is-zero">零价/未报</strong></div>`;
            }
            return `<div class="pp-quote-condition"><span>${condition}</span><strong>${U.currency(value)}</strong></div>`;
          }).join('')}
        </div>
      </article>
    `).join('');

    const pageButtons = buildPaginationButtons(state.quotePage, totalPages, 'quote');
    return `
      ${renderPageHead({
        eyebrow: 'DAILY QUOTE SHEET / 当日报价单',
        title: '当日报价单',
        description: '按品牌、机型、内存逐行展开五类成色平台竞拍参考价。零价显示“零价/未报”，缺价显示“—”；导出保留机型 ID 便于追溯。',
        actions: `<button class="pp-btn pp-btn-primary" type="button" data-action="export-quote-csv">导出报价单 CSV</button>`
      })}
      <div class="pp-filter-card">
        <div class="pp-field">
          <label for="quote-date">业务日期</label>
          <select class="pp-select" id="quote-date">${dateOptions()}</select>
        </div>
        <div class="pp-field">
          <label for="quote-brand">品牌</label>
          <select class="pp-select" id="quote-brand">${brandOptions(state.quoteBrand)}</select>
        </div>
        <div class="pp-field pp-field-grow">
          <label for="quote-search">搜索机型 / 内存</label>
          <input class="pp-input" id="quote-search" type="search" value="${escapeHTML(state.quoteSearch)}" placeholder="例如：iPhone 15 Pro、256G" />
        </div>
        <div class="pp-filter-note">每页 20 款机型 · 导出不受分页限制</div>
      </div>
      <div class="pp-freshness" role="status">
        <span class="pp-kv">业务日期 <strong>${escapeHTML(date)}</strong></span>
        <span class="pp-kv">批次 <strong>${escapeHTML(quality?.batch_id || '—')}</strong></span>
        <span class="pp-kv">当前筛选 <strong>${groups.length} 个机型内存组合</strong></span>
        <span class="pp-kv">数据状态 ${statusBadge(quality?.quality_status || 'pending')}</span>
      </div>
      <div class="pp-callout" style="margin-bottom:14px">
        <div><strong>价格口径：</strong>所有价格均为“平台竞拍参考价 · 非成交价”。0 表示零价/未报，不是 0 元成交；缺失价不会补 0 或补昨日价。</div>
      </div>
      <section class="pp-card pp-section">
        <div class="pp-quotes-desktop pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>品牌</th>
                <th>机型</th>
                <th>内存</th>
                ${CONDITIONS.map((condition) => `<th class="pp-right">${condition}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${desktopRows || noDataRow(8, '当前筛选下没有报价数据')}</tbody>
          </table>
        </div>
        <div class="pp-quotes-mobile">${mobileCards || `<div class="pp-empty">当前筛选下没有报价数据</div>`}</div>
        <div class="pp-pagination">
          <span>共 ${groups.length} 条 · 每页 20 条</span>
          <div class="pp-page-buttons">
            <button class="pp-page-btn" type="button" data-page-action="prev" data-page-target="quote" ${state.quotePage <= 1 ? 'disabled' : ''}>上一页</button>
            ${pageButtons}
            <button class="pp-page-btn" type="button" data-page-action="next" data-page-target="quote" ${state.quotePage >= totalPages ? 'disabled' : ''}>下一页</button>
          </div>
        </div>
      </section>
    `;
  }

  function renderIngest() {
    const validation = state.importValidation;
    const validationSummary = validation ? `
      <div class="pp-callout ${validation.can_publish ? 'good' : 'danger'}" style="margin-bottom:10px">
        <div>
          <strong>${validation.can_publish ? '校验通过，可发布日快照' : '阻断：当前批次不可发布'}</strong><br />
          批次 ${escapeHTML(validation.batch_id)} · 数据版本 ${escapeHTML(validation.data_version)}<br />
          输入 ${validation.total_input_rows} 行 · 去重后 ${validation.unique_keys} 个唯一键 · 正价 ${validation.valid_count} · 零价 ${validation.zero_count} · 缺价 ${validation.missing_price_count}<br />
          覆盖比 ${U.pct(validation.coverage, 1)} · 状态 ${statusBadge(validation.quality_status)}${validation.replaces_existing ? ' · 将生成新批次覆盖同日快照并留痕' : ''}
        </div>
      </div>
    ` : '';

    const blockingList = validation?.blocking_errors?.length ? `
      <div>
        <div class="pp-eyebrow" style="color:#a53232">BLOCKING ERRORS / 阻断项 ${validation.blocking_errors.length}</div>
        <ul class="pp-validation-list">
          ${validation.blocking_errors.slice(0, 60).map((item) => `<li>${item.row ? `第 ${item.row} 行：` : ''}${escapeHTML(item.message)}</li>`).join('')}
        </ul>
      </div>
    ` : '';

    const warningList = validation?.warnings?.length ? `
      <div>
        <div class="pp-eyebrow" style="color:#875607">WARNINGS / 提醒 ${validation.warnings.length}</div>
        <ul class="pp-validation-list">
          ${validation.warnings.slice(0, 40).map((item) => `<li>${escapeHTML(item.message)}</li>`).join('')}
        </ul>
      </div>
    ` : '';

    const previewRows = validation?.preview_rows?.length ? `
      <div class="pp-table-wrap" style="margin-top:10px;max-height:300px;overflow:auto">
        <table class="pp-table">
          <thead>
            <tr>
              <th>业务日期</th>
              <th>品牌</th>
              <th>机型</th>
              <th>内存</th>
              <th>成色</th>
              <th class="pp-right">市场价</th>
            </tr>
          </thead>
          <tbody>
            ${validation.preview_rows.slice(0, 30).map((row) => `
              <tr>
                <td class="pp-num">${escapeHTML(row.business_date)}</td>
                <td>${escapeHTML(row.brand)}</td>
                <td>${escapeHTML(row.model_name)}</td>
                <td>${escapeHTML(row.memory)}</td>
                <td>${escapeHTML(row.condition)}</td>
                <td class="pp-num pp-right">${row.market_price === null ? '<span class="pp-muted">缺价</span>' : row.market_price === 0 ? '<span class="pp-change flat">零价/未报</span>' : U.currency(row.market_price)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    const qualityRows = state.index.dates.slice(-12).reverse().map((date) => {
      const quality = state.index.qualityByDate.get(date);
      return `
        <tr>
          <td class="pp-num">${escapeHTML(date)}</td>
          <td>${statusBadge(quality.quality_status)}</td>
          <td class="pp-num pp-right">${quality.total_keys}</td>
          <td class="pp-num pp-right">${quality.valid_count}</td>
          <td class="pp-num pp-right">${U.pct(quality.valid_rate, 1)}</td>
          <td class="pp-num pp-right">${quality.zero_count + quality.missing_price_count}</td>
          <td class="pp-num">${escapeHTML(quality.batch_id)}</td>
        </tr>
      `;
    }).join('');

    return `
      ${renderPageHead({
        eyebrow: 'DATA INTAKE / 数据接入',
        title: '从基础数据到日快照',
        description: '客户只需提供“机型、内存、成色、市场价”基础报价。这里完成字段映射、唯一键校验、质量门禁和日快照发布，随后所有看板指标自动重算。',
        actions: `
          <button class="pp-btn" type="button" data-action="load-sample-import">载入样例 CSV</button>
          <button class="pp-btn" type="button" data-action="download-template">下载模板</button>
        `
      })}

      <div class="pp-step-grid" aria-label="数据接入步骤">
        <div class="pp-step is-active"><span class="pp-step-index">01</span><strong>提供基础数据</strong><span>CSV 或粘贴标准字段；一次一个业务日期。</span></div>
        <div class="pp-step"><span class="pp-step-index">02</span><strong>校验与阻断</strong><span>缺字段、冲突价、负价与混批整批阻断。</span></div>
        <div class="pp-step"><span class="pp-step-index">03</span><strong>发布日快照</strong><span>通过后生成批次号与 data_version。</span></div>
        <div class="pp-step"><span class="pp-step-index">04</span><strong>指标自动重算</strong><span>总览、品牌、机型、待办与质量同步更新。</span></div>
      </div>

      <div class="pp-grid-2-1 pp-section">
        <section class="pp-card">
          <div class="pp-card-head">
            <div>
              <h2 class="pp-card-title">导入基础报价数据</h2>
              <p class="pp-card-sub">表头支持英文标准字段或中文别名。唯一键：business_date + model_id + memory_id + condition。</p>
            </div>
            <span class="pp-badge ${state.index.dates.length ? 'good' : 'neutral'}">当前入库 ${state.index.dates.length} 天</span>
          </div>
          <div class="pp-upload-zone">
            <div class="pp-upload-actions">
              <label class="pp-btn pp-btn-sm" for="import-file" style="cursor:pointer">选择 CSV 文件</label>
              <input class="pp-sr-only" id="import-file" type="file" accept=".csv,text/csv" />
              <span class="pp-file-name">${state.importFileName ? `已选择：${escapeHTML(state.importFileName)}` : '或直接在下方粘贴 CSV 内容'}</span>
            </div>
            <textarea class="pp-textarea" id="import-text" spellcheck="false" placeholder="business_date,model_id,model_name,brand,memory_id,memory,condition,market_price&#10;2026-12-14,APL-15P,iPhone 15 Pro,苹果,M256,256G,靓机,6010">${escapeHTML(state.importRaw)}</textarea>
            <div class="pp-upload-actions">
              <button class="pp-btn" type="button" data-action="validate-import">校验数据</button>
              <button class="pp-btn pp-btn-primary" type="button" data-action="publish-import" ${validation?.can_publish ? '' : 'disabled'}>确认发布日快照</button>
              <button class="pp-btn pp-btn-ghost" type="button" data-action="clear-import">清空</button>
            </div>
            ${state.importMessage ? `<div class="pp-callout ${validation?.can_publish ? 'good' : 'warn'}"><div>${escapeHTML(state.importMessage)}</div></div>` : ''}
          </div>
          ${validationSummary ? `<div style="margin-top:12px">${validationSummary}</div>` : ''}
          ${blockingList}
          ${warningList}
          ${previewRows}
        </section>

        <section class="pp-card">
          <div class="pp-card-head">
            <div>
              <h2 class="pp-card-title">质量门禁摘要</h2>
              <p class="pp-card-sub">阻断项不会进入指标；“大幅变价”是统计隔离，不是报价错误。</p>
            </div>
          </div>
          <ul class="pp-rule-list">
            <li>同一天、同一机型、同一内存、同一成色只允许一个确认价。</li>
            <li>同键冲突价整批 invalid，不取平均、首条或末条。</li>
            <li>价格为空保留缺价；0 标记零价/未报；负数和非有限数值阻断。</li>
            <li>成色仅接受靓机、小花、大花、外爆、内爆五类。</li>
            <li>单日变化超过 ±30%：保留原始价，从稳健指数与稳健趋势隔离。</li>
            <li>覆盖比：≥90% complete，75%–90% warning，&lt;75% partial。</li>
          </ul>
          <div class="pp-divider"></div>
          <div class="pp-meta-grid">
            <div class="pp-meta-item"><span>当前机型</span><strong>${state.index.models.size} 款</strong></div>
            <div class="pp-meta-item"><span>入库天数</span><strong>${state.index.dates.length} 天</strong></div>
            <div class="pp-meta-item"><span>当前基线</span><strong>${state.index.baseline} 唯一键</strong></div>
            <div class="pp-meta-item"><span>运行模式</span><strong>浏览器内存演示</strong></div>
          </div>
        </section>
      </div>

      <section class="pp-card pp-section">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title">最近批次与质量状态</h2>
            <p class="pp-card-sub">展示最近 12 个业务日；完整记录见数据体检。</p>
          </div>
          <button class="pp-btn pp-btn-sm" type="button" data-nav-button="quality">打开数据体检</button>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>业务日期</th>
                <th>状态</th>
                <th class="pp-right">唯一键</th>
                <th class="pp-right">正价</th>
                <th class="pp-right">有价率</th>
                <th class="pp-right">零价 / 缺价</th>
                <th>批次号</th>
              </tr>
            </thead>
            <tbody>${qualityRows}</tbody>
          </table>
        </div>
      </section>

      <div class="pp-callout">
        <div><strong>试点边界：</strong>当前导入与发布只在浏览器内存中生效，未接入数据库、服务端鉴权或生产接口；刷新页面会恢复脱敏演示数据。正式接入时需补齐幂等、原子写入、审计、回滚和权限控制。</div>
      </div>
    `;
  }

  function renderMetrics() {
    const query = state.metricSearch.trim().toLowerCase();
    const categories = Dictionary.categories;
    const metrics = Dictionary.metrics.filter((metric) => {
      if (state.metricCategory !== 'all' && metric.category !== state.metricCategory) return false;
      if (!query) return true;
      return `${metric.name} ${metric.region} ${metric.page} ${metric.source} ${metric.formula} ${metric.nullHandling}`
        .toLowerCase()
        .includes(query);
    });
    const cards = metrics.map((metric) => `
      <article class="pp-metric-card" data-metric-id="${escapeHTML(metric.id)}">
        <div class="pp-tag-row" style="margin-bottom:7px">
          <span class="pp-badge neutral">${escapeHTML(metric.region)}</span>
          <span class="pp-badge info">${escapeHTML(metric.page)}</span>
        </div>
        <h3>${escapeHTML(metric.name)}</h3>
        <div class="pp-metric-formula">${escapeHTML(metric.formula)}</div>
        <div class="pp-metric-meta">
          <div><b>来源：</b>${escapeHTML(metric.source)}</div>
          <div><b>空值 / 异常：</b>${escapeHTML(metric.nullHandling)}</div>
          <div><b>责任角色：</b>${escapeHTML(metric.owner)} · <b>门槛：</b>${escapeHTML(metric.threshold)}</div>
        </div>
      </article>
    `).join('');

    return `
      ${renderPageHead({
        eyebrow: 'METRIC DICTIONARY / 指标口径',
        title: '指标口径与边界',
        description: `共 ${Dictionary.metrics.length} 项口径，分为数据接入、公共计算、区域指标与状态规则四层。页面、导出和简报使用同一套定义。`,
        actions: `<button class="pp-btn" type="button" data-nav-button="lineage">查看数据血缘</button>`
      })}
      <div class="pp-filter-card">
        <div class="pp-field pp-field-grow">
          <label for="metric-search">搜索口径名称、公式、页面位置或异常处理</label>
          <input class="pp-input" id="metric-search" type="search" value="${escapeHTML(state.metricSearch)}" placeholder="例如：唯一键、大幅变价、三档同价" />
        </div>
        <div class="pp-field">
          <label for="metric-category">口径分类</label>
          <select class="pp-select" id="metric-category">
            <option value="all" ${state.metricCategory === 'all' ? 'selected' : ''}>全部分类</option>
            ${categories.map((item) => `<option value="${item.id}" ${state.metricCategory === item.id ? 'selected' : ''}>${escapeHTML(item.label)}</option>`).join('')}
          </select>
        </div>
        <div class="pp-filter-note">当前显示 ${metrics.length} / ${Dictionary.metrics.length} 项</div>
      </div>
      <div class="pp-callout" style="margin-bottom:14px">
        <div><strong>使用边界：</strong>“市场价”是平台竞拍参考价，由平台内回收商报价与平台自身销售价综合计算，不引入外部三方价格；不是成交价、结算价或利润价，也不代表全行业成交价。</div>
      </div>
      <div class="pp-grid-3 pp-section">${cards || `<div class="pp-card pp-empty">没有匹配的口径</div>`}</div>
      <section class="pp-card pp-section">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title">数据域边界</h2>
            <p class="pp-card-sub">明确哪些数据已接入、哪些不进入本看板口径。</p>
          </div>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr><th>数据域</th><th>是否接入</th><th>用途</th><th>边界</th></tr>
            </thead>
            <tbody>
              ${Dictionary.domains.map((item) => `
                <tr>
                  <td><span class="pp-cell-title">${escapeHTML(item.domain)}</span></td>
                  <td><span class="pp-badge ${item.included ? 'good' : 'neutral'}">${item.included ? '已接入' : '未接入'}</span></td>
                  <td>${escapeHTML(item.usage)}</td>
                  <td>${escapeHTML(item.boundary)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function taskStatusLabel(status) {
    return status || '待处理';
  }

  function renderTasks(view) {
    const tasks = Engine.generateTasks(state.index, view).map((task) => {
      const saved = state.taskStates[task.key];
      return {
        ...task,
        status: saved?.status || task.default_status,
        note: saved?.note || '',
        updatedAt: saved?.updatedAt || ''
      };
    });
    const statuses = Array.from(new Set(tasks.map((task) => task.default_status)));
    const openCount = tasks.filter((task) => task.status === task.default_status).length;
    const filtered = tasks.filter((task) => {
      if (state.taskFilter !== 'all' && task.type !== state.taskFilter) return false;
      if (state.taskStatusFilter === 'open' && task.status !== task.default_status) return false;
      if (state.taskStatusFilter === 'closed' && task.status === task.default_status) return false;
      return true;
    });
    const types = ['all', ...Array.from(new Set(tasks.map((task) => task.type)))];
    const cards = filtered.map((task) => `
      <div class="pp-task-card" data-task-key="${escapeHTML(task.key)}">
        <div>${priorityBadge(task.priority)}</div>
        <div>
          <p class="pp-task-object">${escapeHTML(task.object)}</p>
          <p class="pp-task-evidence">${escapeHTML(task.evidence)}</p>
          <div class="pp-task-meta">
            <span>${escapeHTML(task.type)}</span>
            <span class="pp-pill-divider">|</span>
            <span class="pp-badge ${task.status.includes('已') ? 'good' : task.default_status === '待核验' ? 'warn' : 'neutral'}">${escapeHTML(taskStatusLabel(task.status))}</span>
            ${task.updatedAt ? `<span>更新于 ${escapeHTML(U.formatDateTime(task.updatedAt))}</span>` : ''}
          </div>
          ${task.note ? `<div class="pp-task-evidence"><strong>备注：</strong>${escapeHTML(task.note)}</div>` : ''}
        </div>
        <div class="pp-task-actions">
          <button class="pp-btn pp-btn-sm" type="button" data-task-open="${escapeHTML(task.key)}">查看对象</button>
          ${task.status === task.default_status
            ? `<button class="pp-btn pp-btn-sm pp-btn-primary" type="button" data-task-action="${escapeHTML(task.key)}" data-next-status="${task.default_status === '待观察' ? '已观察' : '已核验'}">${task.default_status === '待观察' ? '标记已观察' : '标记已核验'}</button>`
            : `<button class="pp-btn pp-btn-sm" type="button" data-task-action="${escapeHTML(task.key)}" data-next-status="${task.default_status}">重置</button>`}
          <button class="pp-btn pp-btn-sm" type="button" data-task-ignore="${escapeHTML(task.key)}">忽略</button>
        </div>
      </div>
    `).join('');

    return `
      ${renderPageHead({
        eyebrow: 'OPERATIONS QUEUE / 运营待办',
        title: '运营待办',
        description: '将大幅变价、普通异动、覆盖缺口、字段缺口与成色同价收敛成可跟进的观察或核验队列。大幅变价只记录是否查看，不要求修改市场报价。',
        actions: `<button class="pp-btn" type="button" data-action="reset-task-states">重置跟进记录</button>`
      })}
      ${globalFilterBar({ compact: true })}
      <div class="pp-metric-grid">
        <div class="pp-stat-card"><div class="pp-stat-label">当前待办总数</div><div class="pp-stat-value">${tasks.length}</div><div class="pp-stat-meta">同对象同日同类型只保留一条</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">待处理</div><div class="pp-stat-value">${openCount}</div><div class="pp-stat-meta">待观察 + 待核验</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">已处理</div><div class="pp-stat-value">${tasks.length - openCount}</div><div class="pp-stat-meta">本浏览器本地记录</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">P0 优先</div><div class="pp-stat-value">${tasks.filter((task) => task.priority === 'P0').length}</div><div class="pp-stat-meta">大幅变价与数据可信度优先</div></div>
      </div>
      <div class="pp-filter-card pp-filter-compact">
        <div class="pp-field">
          <label for="task-type">待办类型</label>
          <select class="pp-select" id="task-type">
            ${types.map((type) => `<option value="${escapeHTML(type)}" ${state.taskFilter === type ? 'selected' : ''}>${type === 'all' ? '全部类型' : escapeHTML(type)}</option>`).join('')}
          </select>
        </div>
        <div class="pp-field">
          <label for="task-status">处理状态</label>
          <select class="pp-select" id="task-status">
            <option value="all" ${state.taskStatusFilter === 'all' ? 'selected' : ''}>全部状态</option>
            <option value="open" ${state.taskStatusFilter === 'open' ? 'selected' : ''}>仅待处理</option>
            <option value="closed" ${state.taskStatusFilter === 'closed' ? 'selected' : ''}>仅已处理</option>
          </select>
        </div>
        <div class="pp-filter-note">状态保存在当前浏览器；清除站点数据后会重置</div>
      </div>
      <section class="pp-card pp-section">
        <div>${cards || `<div class="pp-empty">当前筛选下没有待办</div>`}</div>
      </section>
      <div class="pp-callout">
        <div><strong>行动边界：</strong>大幅变价是极端市场波动观察项，不是报价异常判定；缺失与零价是数据缺口核验项；三档同价是成色映射复核项，不直接改写台账。</div>
      </div>
    `;
  }

  function renderQuality(view) {
    const selectedDate = state.qualityDate && state.index.dates.includes(state.qualityDate)
      ? state.qualityDate
      : state.date;
    const quality = state.index.qualityByDate.get(selectedDate);
    const windowDates = state.index.dates.slice(view.startIndex, view.endIndex + 1);
    const windowQuality = windowDates.map((date) => state.index.qualityByDate.get(date));
    const incompleteDays = windowQuality.filter((item) => item.quality_status !== 'complete');
    const windowLarge = windowQuality.reduce((total, item) => total + (item ? (state.index.byDate.get(item.business_date)?.size ? 0 : 0) : 0), 0);
    const validWindowCount = windowQuality.reduce((total, item) => total + (item?.valid_count || 0), 0);
    const latestTwoMatch = view.current.latest_two_day_match;
    const zeroInWindow = windowQuality.reduce((total, item) => total + (item?.zero_count || 0) + (item?.missing_price_count || 0), 0);
    const maxCoverage = Math.max(...windowQuality.map((item) => item?.coverage || 0), 0.01);

    const timelineBars = windowDates.map((date) => {
      const item = state.index.qualityByDate.get(date);
      const status = item?.quality_status || 'pending';
      const height = Math.max(10, ((item?.coverage || 0) / maxCoverage) * 100);
      return `
        <button class="pp-timeline-bar ${status === 'complete' ? '' : `is-${status}`} ${date === selectedDate ? 'is-active' : ''}" type="button" data-quality-date="${escapeHTML(date)}" title="${escapeHTML(date)} · ${escapeHTML(QUALITY_META[status]?.label || status)} · 覆盖 ${U.pct(item?.coverage, 1)}" aria-label="${escapeHTML(date)} 质量状态 ${escapeHTML(QUALITY_META[status]?.label || status)}">
          <span class="pp-timeline-fill" style="height:${height.toFixed(1)}%"></span>
        </button>
      `;
    }).join('');

    const qualityRows = state.index.dates.slice().reverse().map((date) => {
      const item = state.index.qualityByDate.get(date);
      return `
        <tr style="${date === selectedDate ? 'background:#f3faf8' : ''}">
          <td>
            <button class="pp-link-btn pp-mono" type="button" data-quality-date="${escapeHTML(date)}">${escapeHTML(date)}</button>
          </td>
          <td>${statusBadge(item.quality_status)}</td>
          <td class="pp-num pp-right">${item.total_keys}</td>
          <td class="pp-num pp-right">${item.valid_count}</td>
          <td class="pp-num pp-right">${U.pct(item.coverage, 1)}</td>
          <td class="pp-num pp-right">${U.pct(item.valid_rate, 1)}</td>
          <td class="pp-num pp-right">${item.zero_count}</td>
          <td class="pp-num pp-right">${item.missing_price_count}</td>
          <td class="pp-num pp-right">${item.missing_memory_count}</td>
          <td class="pp-mono">${escapeHTML(item.batch_id)}</td>
        </tr>
      `;
    }).join('');

    const anomalies = [];
    windowDates.forEach((date) => {
      const map = state.index.byDate.get(date) || new Map();
      const previousDate = state.index.dates[state.index.dates.indexOf(date) - 1];
      const previousMap = previousDate ? state.index.byDate.get(previousDate) || new Map() : new Map();
      map.forEach((row, key) => {
        const prev = previousMap.get(key);
        if (!prev || !U.isPositive(row.market_price) || !U.isPositive(prev.market_price)) return;
        const change = row.market_price / prev.market_price - 1;
        if (Math.abs(change) > 0.3) {
          anomalies.push({ date, row, prev, change });
        }
      });
    });

    const anomalyRows = anomalies.slice().sort((a, b) => b.date.localeCompare(a.date) || Math.abs(b.change) - Math.abs(a.change)).slice(0, 30).map((item) => `
      <tr>
        <td class="pp-num">${escapeHTML(item.date)}</td>
        <td>
          <button class="pp-link-btn" type="button" data-open-model="${escapeHTML(item.row.model_id)}" data-memory="${escapeHTML(item.row.memory_id)}" data-condition="${escapeHTML(item.row.condition)}">${escapeHTML(item.row.model_name)}</button>
          <div class="pp-cell-sub">${escapeHTML(item.row.brand)} · ${escapeHTML(item.row.memory)} · ${escapeHTML(item.row.condition)}</div>
        </td>
        <td class="pp-num pp-right">${U.currency(item.prev.market_price)}</td>
        <td class="pp-num pp-right">${U.currency(item.row.market_price)}</td>
        <td class="pp-num pp-right">${changeHTML(item.change)}</td>
        <td><span class="pp-badge warn">单日大幅变价 · 统计隔离</span></td>
      </tr>
    `).join('');

    return `
      ${renderPageHead({
        eyebrow: 'DATA QUALITY / 数据体检',
        title: '数据体检',
        description: '验证数据是否可信：有效记录、两日匹配、覆盖不足日、零价/缺价、大幅变价和批次状态。缺失不补 0，也不解释为降价。',
        actions: `<button class="pp-btn" type="button" data-action="export-quality-csv">导出质量明细</button>`
      })}
      ${globalFilterBar({ compact: true })}
      <div class="pp-metric-grid pp-metric-grid-6">
        <div class="pp-stat-card"><div class="pp-stat-label">窗口有效记录</div><div class="pp-stat-value">${validWindowCount.toLocaleString('zh-CN')}</div><div class="pp-stat-meta">${windowDates.length} 天逐日累计</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">最新两日匹配率</div><div class="pp-stat-value">${U.pct(latestTwoMatch, 1)}</div><div class="pp-stat-meta">首日无前一日按基准</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">覆盖不足日</div><div class="pp-stat-value">${incompleteDays.length}</div><div class="pp-stat-meta">warning / partial / invalid / failed</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">窗口大幅变价</div><div class="pp-stat-value">${anomalies.length}</div><div class="pp-stat-meta">原始报价保留，统计隔离</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">零价 / 缺价</div><div class="pp-stat-value">${zeroInWindow}</div><div class="pp-stat-meta">不补 0，不补昨日价</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">当前批次状态</div><div class="pp-stat-value" style="font-size:16px;font-family:inherit">${statusBadge(quality?.quality_status || 'pending')}</div><div class="pp-stat-meta">${escapeHTML(selectedDate)}</div></div>
      </div>

      <section class="pp-card pp-section" aria-labelledby="timeline-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="timeline-title">覆盖时间线</h2>
            <p class="pp-card-sub">点击任一日期切换全局业务日；柱高表示相对近期最高覆盖的比例。</p>
          </div>
          <span class="pp-badge neutral">${escapeHTML(view.startDate)} 至 ${escapeHTML(view.date)}</span>
        </div>
        <div class="pp-timeline" aria-label="窗口覆盖时间线">${timelineBars}</div>
        <div class="pp-timeline-axis">
          <span>${escapeHTML(view.startDate)}</span>
          <span>绿色完整 · 黄色偏低 · 红色部分覆盖</span>
          <span>${escapeHTML(view.date)}</span>
        </div>
        <div class="pp-inline-details">
          <details>
            <summary>查看覆盖时间线数据表</summary>
            <div class="pp-table-wrap">
              <table class="pp-table">
                <thead><tr><th>日期</th><th>状态</th><th class="pp-right">覆盖</th><th class="pp-right">有价率</th></tr></thead>
                <tbody>
                  ${windowQuality.map((item) => `
                    <tr>
                      <td class="pp-mono">${escapeHTML(item.business_date)}</td>
                      <td>${statusBadge(item.quality_status)}</td>
                      <td class="pp-num pp-right">${U.pct(item.coverage, 1)}</td>
                      <td class="pp-num pp-right">${U.pct(item.valid_rate, 1)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      <section class="pp-card pp-section" aria-labelledby="large-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="large-title">单日大幅变价明细</h2>
            <p class="pp-card-sub">同一 SKU 当日相对前一日超过 ±30%。原始报价保留；稳健指数和稳健趋势排除这些样本，原始动能指数保留。</p>
          </div>
          <span class="pp-badge warn">窗口 ${anomalies.length} 条</span>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr><th>日期</th><th>SKU</th><th class="pp-right">前一日</th><th class="pp-right">当前价</th><th class="pp-right">变化</th><th>处理</th></tr>
            </thead>
            <tbody>${anomalyRows || noDataRow(6, '当前窗口没有单日大幅变价')}</tbody>
          </table>
        </div>
      </section>

      <section class="pp-card pp-section" aria-labelledby="batch-title">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title" id="batch-title">批次明细</h2>
            <p class="pp-card-sub">点击日期切换全局业务日；“部分覆盖日”保留追溯展示但会强披露。</p>
          </div>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead>
              <tr>
                <th>业务日期</th>
                <th>状态</th>
                <th class="pp-right">唯一键</th>
                <th class="pp-right">正价</th>
                <th class="pp-right">覆盖比</th>
                <th class="pp-right">有价率</th>
                <th class="pp-right">零价</th>
                <th class="pp-right">缺价</th>
                <th class="pp-right">缺内存名</th>
                <th>批次号</th>
              </tr>
            </thead>
            <tbody>${qualityRows}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderLineage() {
    return `
      ${renderPageHead({
        eyebrow: 'DATA LINEAGE / 验证与追溯',
        title: '数据血缘与质量门禁',
        description: '从客户提供的基础报价数据到日快照、统一指标、页面与导出，共 6 步可追溯链路。每一步都明确输入、处理、输出和失败门禁。',
        actions: `<button class="pp-btn" type="button" data-nav-button="ingest">导入测试基础数据</button>`
      })}
      <div class="pp-callout" style="margin-bottom:14px">
        <div><strong>当前试点证据：</strong>已实现浏览器端唯一键去重、冲突阻断、覆盖率判定、大幅变价统计隔离、三档同价复核与同源导出；未接入服务端数据库、鉴权、调度、监控和审计。</div>
      </div>
      <div class="pp-ledger-grid pp-section">
        ${Dictionary.lineage.map((item) => `
          <article class="pp-ledger-card">
            <div class="pp-ledger-step">${escapeHTML(item.step)}</div>
            <h3>${escapeHTML(item.title)}</h3>
            <div class="pp-ledger-row"><span>输入</span><strong>${escapeHTML(item.input)}</strong></div>
            <div class="pp-ledger-row"><span>处理</span><strong>${escapeHTML(item.process)}</strong></div>
            <div class="pp-ledger-row"><span>输出</span><strong>${escapeHTML(item.output)}</strong></div>
            <div class="pp-ledger-row"><span>门禁</span><strong>${escapeHTML(item.gate)}</strong></div>
          </article>
        `).join('')}
      </div>
      <section class="pp-card">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title">G2 验证切片结论</h2>
            <p class="pp-card-sub">FDE 试点只证明最小业务闭环成立，不等同于生产就绪。</p>
          </div>
          <span class="pp-badge good">G2 验证切片</span>
        </div>
        <ul class="pp-rule-list">
          <li><strong>输入闭环：</strong>客户只提供基础报价数据即可通过 CSV 粘贴或文件导入，系统完成字段映射和唯一键校验。</li>
          <li><strong>质量闭环：</strong>冲突价格整批阻断，缺失价与零价分开展示，覆盖率不足日强披露。</li>
          <li><strong>指标闭环：</strong>稳健指数、原始动能、涨跌广度、品牌强弱、成色价差、机型榜和详情均由同一数据版本重算。</li>
          <li><strong>运营闭环：</strong>大幅变价、覆盖不足、三档同价和零价缺口自动生成待办，可标记观察/核验/忽略。</li>
          <li><strong>待进入 G3：</strong>服务端接口、幂等写入、数据库与审计、账号权限、定时任务、告警、回滚、UAT 与运行手册。</li>
        </ul>
      </section>
    `;
  }

  function renderPilot() {
    const view = currentView();
    const qualityRows = state.index.dates.map((date) => state.index.qualityByDate.get(date));
    const partialDays = qualityRows.filter((item) => item.quality_status !== 'complete').length;
    const largeCount = view.current.large_count;
    const tasks = Engine.generateTasks(state.index, view);
    const metricsCount = Dictionary.metrics.length;
    return `
      ${renderPageHead({
        eyebrow: 'FDE PILOT / 试点验收',
        title: '价脉 FDE 试点验收',
        description: '把文档中的产品要求转化为可运行验证切片。本次只宣称 G2 验证切片完成：从基础数据到价格监控最小闭环可演示、可校验、可复核。',
        actions: `<button class="pp-btn" type="button" data-action="copy-brief">复制当前简报</button>`
      })}
      <div class="pp-callout good" style="margin-bottom:14px">
        <div>
          <strong>当前门禁：G2 验证切片 · 通过（演示范围）</strong><br />
          G0 入场、G1 范围已在试点章程中冻结；G3 生产就绪未开始。当前未接入真实后端、数据库、SSO、生产数据、调度、告警和审计。
        </div>
      </div>
      <div class="pp-metric-grid pp-metric-grid-6">
        <div class="pp-stat-card"><div class="pp-stat-label">演示数据天数</div><div class="pp-stat-value">${state.index.dates.length}</div><div class="pp-stat-meta">确定性脱敏合成</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">机型 / 品牌</div><div class="pp-stat-value">${state.index.models.size}<span class="pp-small pp-muted"> / ${new Set(state.index.rows.map((row) => row.brand)).size}</span></div><div class="pp-stat-meta">覆盖多内存与五类成色</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">覆盖不足日</div><div class="pp-stat-value">${partialDays}</div><div class="pp-stat-meta">warning / partial 强披露</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">单日大幅变价</div><div class="pp-stat-value">${largeCount}</div><div class="pp-stat-meta">当前日统计隔离</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">当前待办</div><div class="pp-stat-value">${tasks.length}</div><div class="pp-stat-meta">可标记观察 / 核验</div></div>
        <div class="pp-stat-card"><div class="pp-stat-label">口径项</div><div class="pp-stat-value">${metricsCount}</div><div class="pp-stat-meta">四层指标字典</div></div>
      </div>

      <div class="pp-grid-2 pp-section">
        <section class="pp-card">
          <div class="pp-card-head">
            <div>
              <h2 class="pp-card-title">本轮最小路径证据</h2>
              <p class="pp-card-sub">真实功能与限制分列，不把演示能力包装成生产上线。</p>
            </div>
          </div>
          <div class="pp-table-wrap">
            <table class="pp-table">
              <thead><tr><th>验收项</th><th>结果</th><th>说明</th></tr></thead>
              <tbody>
                <tr><td>基础数据导入</td><td><span class="pp-badge good">通过</span></td><td>CSV 文件/粘贴导入；必须单日批次</td></tr>
                <tr><td>唯一键与冲突阻断</td><td><span class="pp-badge good">通过</span></td><td>同日同 SKU 冲突价整批 invalid</td></tr>
                <tr><td>缺失、零价、负价处理</td><td><span class="pp-badge good">通过</span></td><td>缺价“—”；0 为零价/未报；负价阻断</td></tr>
                <tr><td>大幅变价统计隔离</td><td><span class="pp-badge good">通过</span></td><td>稳健/原始双指数；原始报价保留</td></tr>
                <tr><td>三档成色同价复核</td><td><span class="pp-badge good">通过</span></td><td>进入运营待办，不当作真实折价</td></tr>
                <tr><td>行情总览与简报</td><td><span class="pp-badge good">通过</span></td><td>全筛选联动、可复制非成交价口径</td></tr>
                <tr><td>品牌、机型、报价单</td><td><span class="pp-badge good">通过</span></td><td>筛选、排序、分页、CSV 导出</td></tr>
                <tr><td>机型详情与矩阵</td><td><span class="pp-badge good">通过</span></td><td>近 30 日统计、趋势、五类成色矩阵</td></tr>
                <tr><td>运营待办状态</td><td><span class="pp-badge good">通过</span></td><td>浏览器本地记录观察/核验/忽略</td></tr>
                <tr><td>生产接入 / SSO / 调度</td><td><span class="pp-badge neutral">未接入</span></td><td>G3 范围，须服务端实现与安全审核</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="pp-card">
          <div class="pp-card-head">
            <div>
              <h2 class="pp-card-title">FDE 交付门禁</h2>
              <p class="pp-card-sub">项目阶段与个人能力等级分开评估。</p>
            </div>
          </div>
          <div class="pp-list">
            ${[
              ['G0 入场', '已确认', '客户背景、目标用户、数据输入与成功标准来自文档', 'good'],
              ['G1 范围与方案', '已冻结', '本轮只做最小纵向切片与可验证原型', 'good'],
              ['G2 验证切片', '已完成', '基础数据 → 校验 → 快照 → 指标 → 看板/待办', 'good'],
              ['G3 生产就绪', '未开始', '接口、权限、数据库、调度、告警、回滚', 'neutral'],
              ['G4 上线采用', '未开始', '需真实用户 UAT 与采用证据', 'neutral'],
              ['G5 移交复盘', '未开始', '需运行责任人与交接确认', 'neutral']
            ].map(([gate, status, detail, tone]) => `
              <div class="pp-list-row">
                <div class="pp-list-main">
                  <div class="pp-list-title">${escapeHTML(gate)} <span class="pp-badge ${tone}">${escapeHTML(status)}</span></div>
                  <div class="pp-list-sub">${escapeHTML(detail)}</div>
                </div>
              </div>
            `).join('')}
          </div>
          <div class="pp-callout warn" style="margin-top:12px">
            <div><strong>能力等级声明：</strong>本轮可作为 L1 数据校验/集成支持证据和 L2 标准场景交付的候选材料；真实晋级仍需独立复核、真实客户验收和采用证据，不能仅凭本原型自动晋级。</div>
          </div>
        </section>
      </div>

      <section class="pp-card">
        <div class="pp-card-head">
          <div>
            <h2 class="pp-card-title">下一步补齐路径（最小路径）</h2>
            <p class="pp-card-sub">从 G2 进入 G3 前，按优先级补齐以下缺口。</p>
          </div>
        </div>
        <div class="pp-table-wrap">
          <table class="pp-table">
            <thead><tr><th>优先级</th><th>补齐项</th><th>验收证据</th><th>当前状态</th></tr></thead>
            <tbody>
              <tr><td><span class="pp-badge danger">P0</span></td><td>服务端数据模型与唯一键幂等</td><td>同日同 SKU 冲突整批失败；重跑新批次并留痕</td><td>待实现</td></tr>
              <tr><td><span class="pp-badge danger">P0</span></td><td>账号权限与导出审计</td><td>角色权限矩阵、导出记录、操作人/时间</td><td>待实现</td></tr>
              <tr><td><span class="pp-badge warn">P1</span></td><td>每日调度与失败保留上一快照</td><td>连续 14 日无人工干预；失败自动告警与补跑</td><td>待实现</td></tr>
              <tr><td><span class="pp-badge warn">P1</span></td><td>真实数据接入与字段映射</td><td>固定来源、字段契约、脱敏与授权确认</td><td>待客户确认</td></tr>
              <tr><td><span class="pp-badge neutral">P2</span></td><td>UAT、运行手册与回滚演练</td><td>关键角色签字、可回滚验证、交接清单</td><td>待启动</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function bindDynamicEvents() {
    const app = elements.appView;
    if (!app) return;

    app.querySelectorAll('#global-date, #model-date, #quote-date').forEach((select) => {
      select.addEventListener('change', (event) => {
        state.date = event.target.value;
        state.modelPage = 1;
        state.quotePage = 1;
        if (state.route === 'quality') state.qualityDate = state.date;
        refreshRouteMetaCounts();
        renderRoute();
      });
    });

    app.querySelectorAll('#global-window, #model-window').forEach((select) => {
      select.addEventListener('change', (event) => {
        state.windowDays = Number(event.target.value);
        state.modelPage = 1;
        state.quotePage = 1;
        refreshRouteMetaCounts();
        renderRoute();
      });
    });

    app.querySelectorAll('#global-scope, #model-scope').forEach((select) => {
      select.addEventListener('change', (event) => {
        state.scope = event.target.value;
        state.modelPage = 1;
        refreshRouteMetaCounts();
        renderRoute();
      });
    });

    app.querySelectorAll('#global-condition, #model-condition').forEach((select) => {
      select.addEventListener('change', (event) => {
        state.condition = event.target.value;
        state.modelPage = 1;
        refreshRouteMetaCounts();
        renderRoute();
      });
    });

    app.querySelectorAll('#global-brand, #model-brand').forEach((select) => {
      select.addEventListener('change', (event) => {
        state.brand = event.target.value;
        state.modelPage = 1;
        renderRoute();
      });
    });

    const quoteBrand = app.querySelector('#quote-brand');
    if (quoteBrand) {
      quoteBrand.addEventListener('change', (event) => {
        state.quoteBrand = event.target.value;
        state.quotePage = 1;
        renderRoute();
      });
    }

    const modelSearch = app.querySelector('#model-search');
    if (modelSearch) {
      modelSearch.addEventListener('input', (event) => {
        state.modelSearch = event.target.value;
        state.modelPage = 1;
        renderRoute();
        const input = byId('model-search');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      });
    }

    const modelSort = app.querySelector('#model-sort');
    if (modelSort) {
      modelSort.addEventListener('change', (event) => {
        state.modelSort = event.target.value;
        state.modelPage = 1;
        renderRoute();
      });
    }

    const modelStatus = app.querySelector('#model-status');
    if (modelStatus) {
      modelStatus.addEventListener('change', (event) => {
        state.modelStatus = event.target.value;
        state.modelPage = 1;
        renderRoute();
      });
    }

    const quoteSearch = app.querySelector('#quote-search');
    if (quoteSearch) {
      quoteSearch.addEventListener('input', (event) => {
        state.quoteSearch = event.target.value;
        state.quotePage = 1;
        renderRoute();
        const input = byId('quote-search');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      });
    }

    const metricSearch = app.querySelector('#metric-search');
    if (metricSearch) {
      metricSearch.addEventListener('input', (event) => {
        state.metricSearch = event.target.value;
        renderRoute();
        const input = byId('metric-search');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      });
    }

    const metricCategory = app.querySelector('#metric-category');
    if (metricCategory) {
      metricCategory.addEventListener('change', (event) => {
        state.metricCategory = event.target.value;
        renderRoute();
      });
    }

    const taskType = app.querySelector('#task-type');
    if (taskType) {
      taskType.addEventListener('change', (event) => {
        state.taskFilter = event.target.value;
        renderRoute();
      });
    }

    const taskStatus = app.querySelector('#task-status');
    if (taskStatus) {
      taskStatus.addEventListener('change', (event) => {
        state.taskStatusFilter = event.target.value;
        renderRoute();
      });
    }

    const importFile = app.querySelector('#import-file');
    if (importFile) {
      importFile.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        state.importFileName = file.name;
        const reader = new FileReader();
        reader.onload = () => {
          state.importRaw = String(reader.result || '');
          state.importValidation = null;
          state.importMessage = `已读取文件：${file.name}`;
          renderRoute();
        };
        reader.onerror = () => showToast('读取文件失败，请重试');
        reader.readAsText(file, 'UTF-8');
      });
    }

    const importText = app.querySelector('#import-text');
    if (importText) {
      importText.addEventListener('input', (event) => {
        state.importRaw = event.target.value;
        if (state.importValidation) {
          state.importValidation = null;
        }
      });
    }

    app.querySelectorAll('[data-chart-point]').forEach((point) => {
      const showTip = () => {
        const wrap = point.closest('[data-chart-wrap]');
        const tip = wrap?.querySelector('[data-chart-tip]');
        if (!tip) return;
        const svg = point.ownerSVGElement;
        const rect = point.getBoundingClientRect();
        const wrapRect = wrap.getBoundingClientRect();
        tip.innerHTML = `<strong>${escapeHTML(point.dataset.chartPoint)}</strong>稳健 ${escapeHTML(point.dataset.chartIndex)} · 原始 ${escapeHTML(point.dataset.chartRaw)}<br>日变化 ${escapeHTML(point.dataset.chartDay)} · 涨 ${point.dataset.chartUp} / 跌 ${point.dataset.chartDown}<br>大幅变价 ${point.dataset.chartLarge} 个${point.dataset.chartType === 'raw' ? ' · 原始动能' : ' · 稳健指数'}`;
        tip.hidden = false;
        tip.style.left = `${rect.left - wrapRect.left + rect.width / 2}px`;
        tip.style.top = `${rect.top - wrapRect.top}px`;
        if (!svg) return;
      };
      point.addEventListener('mouseenter', showTip);
      point.addEventListener('focus', showTip);
      point.addEventListener('mouseleave', () => {
        const tip = point.closest('[data-chart-wrap]')?.querySelector('[data-chart-tip]');
        if (tip) tip.hidden = true;
      });
      point.addEventListener('blur', () => {
        const tip = point.closest('[data-chart-wrap]')?.querySelector('[data-chart-tip]');
        if (tip) tip.hidden = true;
      });
    });
  }

  function handleAppClick(event) {
    const navButton = event.target.closest('[data-nav-button]');
    if (navButton) {
      navigate(navButton.dataset.navButton);
      return;
    }
    const filterBrand = event.target.closest('[data-filter-brand]');
    if (filterBrand) {
      state.brand = filterBrand.dataset.filterBrand;
      state.scope = 'all';
      state.modelPage = 1;
      navigate('models');
      return;
    }
    const openModel = event.target.closest('[data-open-model]');
    if (openModel) {
      openModelDrawer(openModel.dataset.openModel, openModel.dataset.memory, openModel.dataset.condition, openModel);
      return;
    }
    const pageButton = event.target.closest('[data-page-action]');
    if (pageButton && !pageButton.disabled) {
      const target = pageButton.dataset.pageTarget;
      const total = target === 'model'
        ? Math.max(1, Math.ceil(filteredModels(currentView()).length / 20))
        : Math.max(1, Math.ceil(quoteGroupsForDate(state.date).filter((item) => state.quoteBrand === 'all' || item.brand === state.quoteBrand).filter((item) => !state.quoteSearch.trim() || `${item.brand} ${item.model_name} ${item.model_id} ${item.memory}`.toLowerCase().includes(state.quoteSearch.trim().toLowerCase())).length / 20));
      const stateKey = target === 'model' ? 'modelPage' : 'quotePage';
      if (pageButton.dataset.pageAction === 'prev') state[stateKey] = Math.max(1, state[stateKey] - 1);
      else if (pageButton.dataset.pageAction === 'next') state[stateKey] = Math.min(total, state[stateKey] + 1);
      else state[stateKey] = Math.max(1, Math.min(total, Number(pageButton.dataset.pageNumber)));
      renderRoute();
      return;
    }
    const brandPeriod = event.target.closest('[data-brand-period]');
    if (brandPeriod) {
      const brand = brandPeriod.dataset.brandPeriod;
      const period = Number(brandPeriod.dataset.period);
      const view = currentView();
      const row = view.periodMatrix.rows.find((item) => item.brand === brand);
      const cell = row?.cells.find((item) => item.days === period);
      openSampleModal(brand, period, cell);
      return;
    }
    const brandHeat = event.target.closest('[data-brand-brand]');
    if (brandHeat) {
      state.brand = brandHeat.dataset.brandBrand;
      state.condition = brandHeat.dataset.brandCondition;
      navigate('models');
      return;
    }
    const qualityDate = event.target.closest('[data-quality-date]');
    if (qualityDate) {
      state.date = qualityDate.dataset.qualityDate;
      state.qualityDate = state.date;
      renderRoute();
      return;
    }
    const taskAction = event.target.closest('[data-task-action]');
    if (taskAction) {
      const key = taskAction.dataset.taskAction;
      const nextStatus = taskAction.dataset.nextStatus;
      const view = currentView();
      const task = Engine.generateTasks(state.index, view).find((item) => item.key === key);
      if (!task) return;
      if (nextStatus === task.default_status) {
        delete state.taskStates[key];
      } else {
        state.taskStates[key] = {
          status: nextStatus,
          updatedAt: new Date().toISOString(),
          object: task.object
        };
      }
      persistTaskStates();
      showToast(nextStatus === task.default_status ? '已重置跟进状态' : `已标记为${nextStatus}`);
      refreshRouteMetaCounts();
      renderRoute();
      return;
    }
    const taskIgnore = event.target.closest('[data-task-ignore]');
    if (taskIgnore) {
      openTaskIgnoreModal(taskIgnore.dataset.taskIgnore);
      return;
    }
    const taskOpen = event.target.closest('[data-task-open]');
    if (taskOpen) {
      const view = currentView();
      const task = Engine.generateTasks(state.index, view).find((item) => item.key === taskOpen.dataset.taskOpen);
      if (!task) return;
      if (task.target?.type === 'model') {
        openModelDrawer(task.target.modelId, task.target.memoryId, task.target.condition, taskOpen);
      } else if (task.target?.type === 'quality') {
        state.date = task.target.date || state.date;
        state.qualityDate = state.date;
        navigate('quality');
      } else if (task.target?.type === 'quotes') {
        state.date = task.target.date || state.date;
        navigate('quotes');
      } else if (task.target?.type === 'brand') {
        state.brand = task.target.brand;
        state.modelPage = 1;
        navigate('models');
      }
      return;
    }
    const action = event.target.closest('[data-action]');
    if (action) {
      handleAction(action.dataset.action);
    }
  }

  function handleAction(action) {
    switch (action) {
      case 'open-ingest':
        navigate('ingest');
        break;
      case 'copy-brief':
        copyBrief();
        break;
      case 'validate-import':
        validateImportFromState();
        break;
      case 'publish-import':
        publishImport();
        break;
      case 'clear-import':
        state.importRaw = '';
        state.importFileName = '';
        state.importValidation = null;
        state.importMessage = '';
        renderRoute();
        break;
      case 'load-sample-import':
        loadSampleImport();
        break;
      case 'download-template':
        downloadCsv('价脉基础数据导入模板.csv', [
          ['business_date', 'model_id', 'model_name', 'brand', 'memory_id', 'memory', 'condition', 'market_price', 'quote_source'],
          ['2026-12-14', 'APL-15P', 'iPhone 15 Pro', '苹果', 'M256', '256G', '靓机', '6010', '客户基础数据'],
          ['2026-12-14', 'APL-15P', 'iPhone 15 Pro', '苹果', 'M256', '256G', '小花', '5790', '客户基础数据']
        ]);
        break;
      case 'reset-task-states':
        state.taskStates = {};
        persistTaskStates();
        showToast('已重置当前浏览器的跟进记录');
        refreshRouteMetaCounts();
        renderRoute();
        break;
      case 'export-model-csv':
        exportModelCsv();
        break;
      case 'export-quote-csv':
        exportQuoteCsv();
        break;
      case 'export-brand-csv':
        exportBrandCsv();
        break;
      case 'export-quality-csv':
        exportQualityCsv();
        break;
      default:
        break;
    }
  }

  function copyBrief() {
    const view = currentView();
    const text = Engine.generateBrief(view);
    const fallback = () => {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        showToast('行情简报已复制，含“参考价 · 非成交价”口径');
      } catch (error) {
        showToast('复制失败，请检查浏览器剪贴板权限');
      }
      area.remove();
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => showToast('行情简报已复制，含“参考价 · 非成交价”口径'))
        .catch(fallback);
    } else {
      fallback();
    }
  }

  function validateImportFromState() {
    const input = byId('import-text');
    if (input) state.importRaw = input.value;
    if (!state.importRaw.trim()) {
      state.importValidation = null;
      state.importMessage = '请先选择 CSV 文件或粘贴基础报价数据。';
      renderRoute();
      return;
    }
    const parsed = Validator.parseCSV(state.importRaw);
    const validation = Validator.validateImport(parsed, state.index);
    state.importValidation = validation;
    state.importMessage = validation.can_publish
      ? `校验通过：${validation.unique_keys} 个唯一键，覆盖率 ${U.pct(validation.coverage, 1)}，可以发布日快照。`
      : `校验未通过：发现 ${validation.blocking_errors.length} 个阻断项，整批不会进入看板。`;
    renderRoute();
  }

  function publishImport() {
    const validation = state.importValidation;
    if (!validation || !validation.can_publish) {
      showToast('当前批次未通过校验，不能发布');
      return;
    }
    const date = validation.business_date;
    const rowsWithoutDate = state.rows.filter((row) => row.business_date !== date);
    state.rows = rowsWithoutDate.concat(validation.publish_rows);
    rebuildIndex();
    state.date = date;
    state.qualityDate = date;
    state.importRaw = '';
    state.importFileName = '';
    state.importValidation = null;
    state.importMessage = `已发布 ${date} 日快照（${validation.batch_id}），所有页面已按新版本重算。`;
    showToast(`已发布 ${date}，共 ${validation.unique_keys} 个唯一键`);
    refreshRouteMetaCounts();
    renderRoute();
  }

  function loadSampleImport() {
    const latest = state.index.dates[state.index.dates.length - 1];
    const nextDate = addDays(latest, 1);
    const latestMap = state.index.byDate.get(latest) || new Map();
    const lines = ['business_date,model_id,model_name,brand,memory_id,memory,condition,market_price,quote_source'];
    latestMap.forEach((row) => {
      if (!U.isPositive(row.market_price)) return;
      const change = row.condition === '靓机' ? 0.008 : row.condition === '小花' ? 0.004 : -0.002;
      const price = Math.max(100, Math.round(row.market_price * (1 + change) / 10) * 10);
      const cells = [nextDate, row.model_id, row.model_name, row.brand, row.memory_id, row.memory, row.condition, price, '客户基础数据样例'];
      lines.push(cells.map(csvCell).join(','));
    });
    state.importRaw = lines.join('\n');
    state.importFileName = '样例_次日基础报价.csv';
    state.importValidation = null;
    state.importMessage = `已载入 ${Math.max(0, lines.length - 1)} 条次日样例；仅用于演示导入链路，不代表真实报价。`;
    renderRoute();
  }

  function addDays(dateString, days) {
    const date = parseDate(dateString);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`已导出 ${filename}`);
  }

  function exportModelCsv() {
    const view = currentView();
    const models = filteredModels(view);
    const header = [
      '业务日期', '统计范围', '分析窗口', '成色', '机型ID', '机型', '品牌', '主内存',
      '观察成色', '当前价', '前一日价', '日涨跌', `窗口${view.windowDays}日变化`, '覆盖天数',
      '状态', '口径声明', '数据版本'
    ];
    const rows = [header];
    models.forEach((item) => {
      rows.push([
        view.date,
        view.scope === 'focus' ? '重点观察池' : '全量',
        `${view.windowDays}D`,
        view.condition === 'all' ? '全成色' : view.condition,
        item.model_id,
        item.model_name,
        item.brand,
        item.memory,
        item.condition,
        item.current_price ?? '',
        item.previous_price ?? '',
        item.day_change ?? '',
        item.window_change ?? '',
        item.valid_days,
        item.status,
        '参考价 · 非成交价',
        state.lastDataVersion
      ]);
    });
    downloadCsv(`价脉机型榜_${view.date}_${view.windowDays}D.csv`, rows);
  }

  function exportQuoteCsv() {
    const date = state.date;
    let groups = quoteGroupsForDate(date);
    if (state.quoteBrand !== 'all') groups = groups.filter((item) => item.brand === state.quoteBrand);
    if (state.quoteSearch.trim()) {
      const query = state.quoteSearch.trim().toLowerCase();
      groups = groups.filter((item) =>
        `${item.brand} ${item.model_name} ${item.model_id} ${item.memory}`.toLowerCase().includes(query)
      );
    }
    groups.sort((a, b) => a.brand.localeCompare(b.brand, 'zh-CN') || a.model_name.localeCompare(b.model_name, 'zh-CN') || a.memory_id.localeCompare(b.memory_id));
    const rows = [[
      '业务日期', '品牌', '机型ID', '型号', '内存', '靓机', '小花', '大花', '外爆', '内爆', '参考价声明', '数据版本'
    ]];
    groups.forEach((group) => {
      rows.push([
        date,
        group.brand,
        group.model_id,
        group.model_name,
        group.memory,
        ...CONDITIONS.map((condition) => group.prices[condition] ?? ''),
        '平台竞拍参考价 · 非成交价；0 表示零价/未报',
        state.lastDataVersion
      ]);
    });
    const suffix = `${state.quoteBrand === 'all' ? '全部品牌' : state.quoteBrand}${state.quoteSearch.trim() ? `_${state.quoteSearch.trim()}` : ''}`;
    downloadCsv(`价脉当日报价单_${date}_${suffix}.csv`, rows);
  }

  function exportBrandCsv() {
    const view = currentView();
    const rows = [[
      '业务日期', '品牌', '日变动中位', '日可比样本', '上涨', '下跌', '持平', '大幅变价',
      `${view.windowDays}D区间中位`, '区间可比', '区间变动', '区间向下占比', '证据状态', '数据版本'
    ]];
    view.brands.forEach((item) => {
      rows.push([
        view.date,
        item.brand,
        item.day_median_change ?? '',
        item.day_comparable,
        item.day_up,
        item.day_down,
        item.day_flat,
        item.day_large,
        item.median_change ?? '',
        item.comparable,
        item.changed,
        item.down_ratio ?? '',
        item.day_status,
        state.lastDataVersion
      ]);
    });
    downloadCsv(`价脉品牌监控_${view.date}_${view.windowDays}D.csv`, rows);
  }

  function exportQualityCsv() {
    const rows = [[
      '业务日期', '批次号', '状态', '唯一键', '正价', '有价率', '覆盖比', '零价', '缺价', '缺内存名', '冲突数', '更新时间'
    ]];
    state.index.dates.forEach((date) => {
      const item = state.index.qualityByDate.get(date);
      if (!item) return;
      rows.push([
        item.business_date,
        item.batch_id,
        item.quality_status,
        item.total_keys,
        item.valid_count,
        item.valid_rate ?? '',
        item.coverage,
        item.zero_count,
        item.missing_price_count,
        item.missing_memory_count,
        item.conflict_count,
        item.updated_at
      ]);
    });
    downloadCsv(`价脉数据体检_${state.index.dates[0]}_${state.index.dates[state.index.dates.length - 1]}.csv`, rows);
  }

  function openModelDrawer(modelId, memoryId, condition, trigger) {
    state.drawerModelId = modelId;
    state.drawerMemoryId = memoryId || null;
    state.drawerCondition = condition || null;
    state.drawerReturnFocus = trigger || document.activeElement;
    const detail = Engine.buildModelDetail(state.index, {
      modelId,
      memoryId: state.drawerMemoryId,
      condition: state.drawerCondition,
      date: state.date,
      windowDays: state.windowDays
    });
    if (!detail) {
      showToast('未找到该机型');
      return;
    }
    state.drawerMemoryId = detail.memoryId;
    state.drawerCondition = detail.condition;
    state.drawerOpen = true;
    elements.modelDrawerLayer.hidden = false;
    elements.modelDrawer.dataset.modelId = detail.model.model_id;
    document.body.classList.add('pp-overlay-open');
    renderDrawerContent(detail);
    window.requestAnimationFrame(() => {
      elements.modelDrawer.focus({ preventScroll: true });
    });
  }

  function renderDrawerContent(detail) {
    const view = currentView();
    const displayKey = `${detail.model.id}|${detail.memoryId}|${detail.condition}`;
    const followed = state.followedSkus.has(displayKey);
    const memoryOptions = detail.memories.map((item) => `<option value="${escapeHTML(item.id)}" ${item.id === detail.memoryId ? 'selected' : ''}>${escapeHTML(item.memory)}</option>`).join('');
    const conditionOptionsHtml = CONDITIONS.map((item) => `<option value="${item}" ${item === detail.condition ? 'selected' : ''}>${item}</option>`).join('');
    const trend = renderSkuTrendSvg(detail.history, detail);
    const matrixRows = detail.matrix.map((memory) => `
      <tr>
        <td><span class="pp-cell-title">${escapeHTML(memory.memory)}</span><div class="pp-cell-sub">${escapeHTML(memory.memory_id)}</div></td>
        ${memory.cells.map((cell) => {
          const priceText = cell.price === null
            ? '—'
            : Number(cell.price) === 0
              ? '零价/未报'
              : U.currency(cell.price);
          return `
            <td>
              <button class="pp-matrix-cell-btn ${cell.active ? 'is-active' : ''} ${cell.large ? 'is-large' : ''}" type="button" data-matrix-memory="${escapeHTML(memory.memory_id)}" data-matrix-condition="${escapeHTML(cell.condition)}">
                <span class="pp-matrix-price">${priceText}</span>
                <span class="pp-matrix-sub">${cell.change === null ? '无可比' : U.signedPct(cell.change)}${cell.large ? ' · 隔离' : ''}</span>
              </button>
            </td>
          `;
        }).join('')}
      </tr>
    `).join('');
    const positionPct = detail.stats30.current_position_pct === null
      ? 50
      : Math.max(0, Math.min(100, detail.stats30.current_position_pct * 100));
    const detailHtml = `
      <header class="pp-drawer-header">
        <div>
          <div class="pp-eyebrow">MODEL DETAIL / 买家与运营参考</div>
          <h2 id="drawer-title">${escapeHTML(U.fullModelName(detail.model.brand, detail.model.name))}</h2>
          <div class="pp-tag-row" style="margin-top:5px">
            <span class="pp-badge neutral">${escapeHTML(detail.model.id)}</span>
            <span class="pp-badge info">${escapeHTML(detail.memory)}</span>
            <span class="pp-badge ${detail.condition === '靓机' ? 'good' : 'neutral'}">${escapeHTML(detail.condition)}</span>
            <span class="pp-badge neutral">参考价 · 非成交价</span>
          </div>
        </div>
        <button class="pp-icon-close" type="button" data-close-drawer aria-label="关闭详情">×</button>
      </header>
      <div class="pp-drawer-body">
        <div class="pp-drawer-selects">
          <div class="pp-field">
            <label for="drawer-date">业务日期</label>
            <select class="pp-select" id="drawer-date">${dateOptions(detail.date)}</select>
          </div>
          <div class="pp-field">
            <label for="drawer-memory">内存</label>
            <select class="pp-select" id="drawer-memory">${memoryOptions}</select>
          </div>
          <div class="pp-field">
            <label for="drawer-condition">成色</label>
            <select class="pp-select" id="drawer-condition">${conditionOptionsHtml}</select>
          </div>
          <div class="pp-drawer-actions">
            <button class="pp-btn pp-btn-primary" type="button" data-action="copy-sku-summary">复制摘要</button>
            <button class="pp-btn" type="button" data-action="toggle-follow">${followed ? '已关注 SKU' : '关注 SKU'}</button>
            <button class="pp-btn" type="button" data-action="export-sku-csv">导出此 SKU</button>
          </div>
        </div>

        <div class="pp-detail-kpi-grid">
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">当前平台竞拍参考价</div>
            <div class="pp-kpi-value">${U.currency(detail.currentPrice)}</div>
            <div class="pp-kpi-meta">${changeHTML(detail.dayChange)} · 日金额差 ${detail.currentPrice !== null && detail.previousPrice !== null ? U.signedCurrency(detail.currentPrice - detail.previousPrice) : '—'}</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">近 30 日中位价</div>
            <div class="pp-kpi-value">${U.currency(detail.stats30.median)}</div>
            <div class="pp-kpi-meta">有效样本 ${detail.stats30.sample_count} / 30（剔除大幅变价）</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">P25–P75 区间</div>
            <div class="pp-kpi-value" style="font-size:16px">${U.currency(detail.stats30.p25)} – ${U.currency(detail.stats30.p75)}</div>
            <div class="pp-kpi-meta">价格位置：${escapeHTML(detail.stats30.position)} · 振幅 ${U.pct(detail.stats30.amplitude, 1)}</div>
          </div>
          <div class="pp-kpi-card">
            <div class="pp-kpi-label">${detail.windowDays}D 期内变化</div>
            <div class="pp-kpi-value">${changeHTML(detail.windowChange, '单点')}</div>
            <div class="pp-kpi-meta">有价 ${detail.windowValidDays}/${detail.windowDays} 天 · 隔离 ${detail.windowLargeCount}</div>
          </div>
        </div>

        ${detail.samePriceWarning ? `
          <div class="pp-callout warn" style="margin-bottom:12px">
            <div><strong>同价质量提醒：</strong>${escapeHTML(detail.memory)} 的靓机 / 小花 / 大花当前三价相同。请先复核成色映射与源报价，不直接解释为真实无折价。</div>
          </div>
        ` : ''}

        <div class="pp-grid-2 pp-section">
          <section class="pp-card">
            <div class="pp-card-head">
              <div>
                <h2 class="pp-card-title">SKU 价格趋势</h2>
                <p class="pp-card-sub">仅连接相邻有价日，缺价断开；橙色虚线环标记单日大幅变价。</p>
              </div>
              <span class="pp-badge neutral">${escapeHTML(detail.windowStart)} 至 ${escapeHTML(detail.date)}</span>
            </div>
            ${trend}
          </section>
          <section class="pp-card">
            <div class="pp-card-head">
              <div>
                <h2 class="pp-card-title">近 30 日价格位置</h2>
                <p class="pp-card-sub">以剔除大幅变价后的 P25 / P75 作为观察区间。</p>
              </div>
            </div>
            <div class="pp-meta-grid">
              <div class="pp-meta-item"><span>当前价</span><strong>${U.currency(detail.currentPrice)}</strong></div>
              <div class="pp-meta-item"><span>历史中位</span><strong>${U.currency(detail.stats30.median)}</strong></div>
              <div class="pp-meta-item"><span>最低 / 最高</span><strong>${U.currency(Math.min(...detail.history.filter((item) => item.price !== null && !item.large).map((item) => item.price)))} / ${U.currency(Math.max(...detail.history.filter((item) => item.price !== null && !item.large).map((item) => item.price)))}</strong></div>
              <div class="pp-meta-item"><span>原始有价天数</span><strong>${detail.stats30.raw_sample_count} / 30</strong></div>
            </div>
            <div class="pp-progress" aria-label="当前价在 P25–P75 区间的位置">
              <div class="pp-progress-marker" style="left:${positionPct}%"></div>
            </div>
            <div class="pp-progress-labels"><span>P25</span><span>P50</span><span>P75</span></div>
            <div class="pp-callout" style="margin-top:14px">
              <div><strong>参考边界：</strong>近 30 日中位与区间只描述平台竞拍参考价分布，不是成交价预测；当前价位于${escapeHTML(detail.stats30.position)}。</div>
            </div>
          </section>
        </div>

        <section class="pp-card pp-section">
          <div class="pp-card-head">
            <div>
              <h2 class="pp-card-title">内存 × 成色矩阵</h2>
              <p class="pp-card-sub">点击任意单元格切换当前 SKU；缺价显示“—”，零价显示“零价/未报”。</p>
            </div>
            <span class="pp-badge neutral">${detail.matrix.length} 个实际内存配置</span>
          </div>
          <div class="pp-table-wrap">
            <table class="pp-table">
              <thead>
                <tr>
                  <th>内存</th>
                  ${CONDITIONS.map((condition) => `<th class="pp-center">${condition}</th>`).join('')}
                </tr>
              </thead>
              <tbody>${matrixRows}</tbody>
            </table>
          </div>
        </section>

        <div class="pp-callout">
          <div><strong>数据版本：</strong>${escapeHTML(state.lastDataVersion)} · <strong>口径：</strong>平台竞拍参考价，由平台内回收商报价与平台销售价综合计算，不引入外部三方价格；非成交价、非结算价，不代表全行业成交价。</div>
        </div>
      </div>
    `;
    elements.drawerContent.innerHTML = detailHtml;
    bindDrawerEvents();
  }

  function renderSkuTrendSvg(history, detail) {
    const width = 520;
    const height = 200;
    const padding = { top: 18, right: 18, bottom: 26, left: 42 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const withPrice = history.filter((item) => item.price !== null);
    if (!withPrice.length) {
      return `<div class="pp-empty">当前窗口内无有效价格</div>`;
    }
    const minValue = Math.min(...withPrice.map((item) => item.price));
    const maxValue = Math.max(...withPrice.map((item) => item.price));
    const span = Math.max(1, maxValue - minValue);
    const yMin = minValue - span * 0.16;
    const yMax = maxValue + span * 0.16;
    const xAt = (index) => history.length === 1
      ? padding.left + plotWidth / 2
      : padding.left + (plotWidth * index) / (history.length - 1);
    const yAt = (value) => padding.top + plotHeight * (1 - (value - yMin) / (yMax - yMin || 1));
    const segments = [];
    let activeSegment = [];
    history.forEach((item, index) => {
      if (item.price === null) {
        if (activeSegment.length) segments.push(activeSegment);
        activeSegment = [];
        return;
      }
      activeSegment.push({ x: xAt(index), y: yAt(item.price), item });
    });
    if (activeSegment.length) segments.push(activeSegment);
    const paths = segments.map((segment) =>
      `M ${segment.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' L ')}`
    );
    const nodes = history.map((item, index) => {
      if (item.price === null) return '';
      const x = xAt(index);
      const y = yAt(item.price);
      return `
        ${item.large ? `<circle class="pp-chart-point-ring" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="7"></circle>` : ''}
        <circle class="pp-chart-point" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="4" data-sku-point="${escapeHTML(item.date)}" data-sku-price="${item.price}" data-sku-change="${item.change === null ? '' : U.signedPct(item.change)}" data-sku-large="${item.large ? '1' : '0'}" aria-label="${escapeHTML(item.date)} ${U.currency(item.price)}"></circle>
      `;
    }).join('');
    const ticks = [yMin, (yMin + yMax) / 2, yMax];
    const grid = ticks.map((value) => {
      const y = yAt(value);
      return `<line class="pp-chart-grid" x1="${padding.left}" y1="${y.toFixed(2)}" x2="${width - padding.right}" y2="${y.toFixed(2)}"></line><text class="pp-chart-axis" x="${padding.left - 6}" y="${(y + 3).toFixed(2)}" text-anchor="end">${U.currency(value)}</text>`;
    }).join('');
    const labelIndexes = Array.from(new Set([0, Math.floor((history.length - 1) / 2), history.length - 1]));
    const labels = labelIndexes.map((idx) => `<text class="pp-chart-axis" x="${xAt(idx).toFixed(2)}" y="${height - 6}" text-anchor="middle">${formatDateShort(history[idx].date)}</text>`).join('');
    return `
      <div class="pp-chart-wrap" data-sku-chart-wrap>
        <svg class="pp-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHTML(detail.model.name)} ${escapeHTML(detail.condition)} 价格趋势">
          ${grid}
          ${paths.map((path) => `<path class="pp-line-robust" d="${path}"></path>`).join('')}
          ${nodes}
          ${labels}
        </svg>
        <div class="pp-chart-tip" data-sku-chart-tip hidden></div>
        <div class="pp-chart-legend">
          <span><i class="pp-legend-line"></i>相邻有价日连接；缺价处断开</span>
          <span><i class="pp-legend-dot"></i>橙色虚线环为单日大幅变价</span>
        </div>
      </div>
    `;
  }

  function bindDrawerEvents() {
    const content = elements.drawerContent;
    const dateSelect = content.querySelector('#drawer-date');
    const memorySelect = content.querySelector('#drawer-memory');
    const conditionSelect = content.querySelector('#drawer-condition');
    if (dateSelect) {
      dateSelect.addEventListener('change', (event) => {
        state.date = event.target.value;
        openModelDrawer(state.drawerModelId, state.drawerMemoryId, state.drawerCondition, state.drawerReturnFocus);
      });
    }
    if (memorySelect) {
      memorySelect.addEventListener('change', (event) => {
        state.drawerMemoryId = event.target.value;
        openModelDrawer(state.drawerModelId, state.drawerMemoryId, state.drawerCondition, state.drawerReturnFocus);
      });
    }
    if (conditionSelect) {
      conditionSelect.addEventListener('change', (event) => {
        state.drawerCondition = event.target.value;
        openModelDrawer(state.drawerModelId, state.drawerMemoryId, state.drawerCondition, state.drawerReturnFocus);
      });
    }
    content.querySelectorAll('[data-matrix-memory]').forEach((button) => {
      button.addEventListener('click', () => {
        openModelDrawer(state.drawerModelId, button.dataset.matrixMemory, button.dataset.matrixCondition, state.drawerReturnFocus);
      });
    });
    content.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => handleDrawerAction(button.dataset.action));
    });
    content.querySelectorAll('[data-sku-point]').forEach((point) => {
      const show = () => {
        const wrap = point.closest('[data-sku-chart-wrap]');
        const tip = wrap?.querySelector('[data-sku-chart-tip]');
        if (!tip) return;
        const rect = point.getBoundingClientRect();
        const wrapRect = wrap.getBoundingClientRect();
        tip.innerHTML = `<strong>${escapeHTML(point.dataset.skuPoint)}</strong>${U.currency(Number(point.dataset.skuPrice))} · ${escapeHTML(point.dataset.skuChange || '无可比')}<br>${point.dataset.skuLarge === '1' ? '单日大幅变价 · 原始报价保留并统计隔离' : '常规有价节点'}`;
        tip.hidden = false;
        tip.style.left = `${rect.left - wrapRect.left + rect.width / 2}px`;
        tip.style.top = `${rect.top - wrapRect.top}px`;
      };
      point.addEventListener('mouseenter', show);
      point.addEventListener('focus', show);
      point.addEventListener('mouseleave', () => {
        const tip = point.closest('[data-sku-chart-wrap]')?.querySelector('[data-sku-chart-tip]');
        if (tip) tip.hidden = true;
      });
    });
  }

  function handleDrawerAction(action) {
    const detail = Engine.buildModelDetail(state.index, {
      modelId: state.drawerModelId,
      memoryId: state.drawerMemoryId,
      condition: state.drawerCondition,
      date: state.date,
      windowDays: state.windowDays
    });
    if (!detail) return;
    if (action === 'copy-sku-summary') {
      const text = [
        `${U.fullModelName(detail.model.brand, detail.model.name)} · ${detail.memory} · ${detail.condition}`,
        `业务日期：${detail.date}（${state.lastDataVersion}）`,
        `当前平台竞拍参考价：${U.currency(detail.currentPrice)}（日变化 ${U.signedPct(detail.dayChange)}）`,
        `近 30 日中位：${U.currency(detail.stats30.median)}；P25–P75：${U.currency(detail.stats30.p25)}–${U.currency(detail.stats30.p75)}；有效样本 ${detail.stats30.sample_count}/30`,
        `价格位置：${detail.stats30.position}；近 30 日振幅：${U.pct(detail.stats30.amplitude, 1)}`,
        `参考价 · 非成交价；平台竞拍参考价，不代表全行业成交价。`
      ].join('\n');
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text)
          .then(() => showToast('SKU 摘要已复制，含非成交价声明'))
          .catch(() => showToast('复制失败，请检查浏览器剪贴板权限'));
      } else {
        showToast('当前浏览器不支持自动复制，请手动复制详情');
      }
    } else if (action === 'toggle-follow') {
      if (state.followedSkus.has(detail.followKey)) {
        state.followedSkus.delete(detail.followKey);
        showToast('已取消关注该 SKU');
      } else {
        state.followedSkus.add(detail.followKey);
        showToast('已关注该 SKU（仅保存在当前浏览器）');
      }
      persistFollowedSkus();
      renderDrawerContent(detail);
    } else if (action === 'export-sku-csv') {
      const rows = [[
        '业务日期', '机型ID', '机型', '品牌', '内存ID', '内存', '成色', '当前价', '近30日中位', 'P25', 'P75', '有效样本', '价格位置', '口径声明', '数据版本'
      ]];
      rows.push([
        detail.date,
        detail.model.id,
        detail.model.name,
        detail.model.brand,
        detail.memoryId,
        detail.memory,
        detail.condition,
        detail.currentPrice ?? '',
        detail.stats30.median ?? '',
        detail.stats30.p25 ?? '',
        detail.stats30.p75 ?? '',
        detail.stats30.sample_count,
        detail.stats30.position,
        '平台竞拍参考价 · 非成交价',
        state.lastDataVersion
      ]);
      downloadCsv(`价脉SKU_${detail.model.id}_${detail.memoryId}_${detail.condition}_${detail.date}.csv`, rows);
    }
  }

  function closeDrawer(restoreFocus = true) {
    if (!state.drawerOpen && elements.modelDrawerLayer.hidden) return;
    state.drawerOpen = false;
    elements.modelDrawerLayer.hidden = true;
    document.body.classList.remove('pp-overlay-open');
    if (restoreFocus && state.drawerReturnFocus && state.drawerReturnFocus.isConnected) {
      state.drawerReturnFocus.focus({ preventScroll: true });
    }
    state.drawerReturnFocus = null;
  }

  function openTaskIgnoreModal(taskKey) {
    const view = currentView();
    const task = Engine.generateTasks(state.index, view).find((item) => item.key === taskKey);
    if (!task) return;
    state.modalReturnFocus = document.activeElement;
    state.modalData = { type: 'task-ignore', taskKey, task };
    state.modalOpen = true;
    elements.taskModalLayer.hidden = false;
    document.body.classList.add('pp-overlay-open');
    elements.taskModalContent.innerHTML = `
      <header class="pp-modal-header">
        <div>
          <div class="pp-eyebrow">IGNORE WITH REASON</div>
          <h2 id="task-modal-title">忽略待办需要填写原因</h2>
        </div>
        <button class="pp-icon-close" type="button" data-close-modal aria-label="关闭弹窗">×</button>
      </header>
      <div class="pp-modal-body">
        <div class="pp-callout" style="margin-bottom:12px">
          <div><strong>${escapeHTML(task.object)}</strong><br />${escapeHTML(task.evidence)}</div>
        </div>
        <div class="pp-field">
          <label for="ignore-reason">忽略原因（必填）</label>
          <textarea class="pp-textarea" id="ignore-reason" style="min-height:96px" placeholder="例如：已与源数据确认，属短期促销导致，不修改原始报价"></textarea>
        </div>
        <div class="pp-modal-footer">
          <button class="pp-btn" type="button" data-close-modal>取消</button>
          <button class="pp-btn pp-btn-primary" type="button" data-confirm-ignore>确认忽略</button>
        </div>
      </div>
    `;
    elements.taskModalContent.querySelectorAll('[data-close-modal]').forEach((button) => {
      button.addEventListener('click', () => closeModal());
    });
    elements.taskModalContent.querySelector('[data-confirm-ignore]')?.addEventListener('click', () => {
      const reason = elements.taskModalContent.querySelector('#ignore-reason')?.value.trim() || '';
      if (!reason) {
        showToast('请填写忽略原因');
        elements.taskModalContent.querySelector('#ignore-reason')?.focus();
        return;
      }
      state.taskStates[taskKey] = {
        status: '已忽略',
        note: reason,
        updatedAt: new Date().toISOString(),
        object: task.object
      };
      persistTaskStates();
      closeModal();
      showToast('已忽略并记录原因');
      refreshRouteMetaCounts();
      renderRoute();
    });
    window.requestAnimationFrame(() => elements.taskModalContent.querySelector('#ignore-reason')?.focus());
  }

  function openSampleModal(brand, period, cell) {
    if (!cell) return;
    state.modalReturnFocus = document.activeElement;
    state.modalData = { type: 'brand-sample' };
    state.modalOpen = true;
    elements.taskModalLayer.hidden = false;
    document.body.classList.add('pp-overlay-open');
    elements.taskModalContent.innerHTML = `
      <header class="pp-modal-header">
        <div>
          <div class="pp-eyebrow">BRAND PERIOD SAMPLE</div>
          <h2 id="task-modal-title">${escapeHTML(brand)} · ${period}D 周期样本</h2>
        </div>
        <button class="pp-icon-close" type="button" data-close-modal aria-label="关闭弹窗">×</button>
      </header>
      <div class="pp-modal-body">
        <div class="pp-metric-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="pp-stat-card"><div class="pp-stat-label">可比 SKU</div><div class="pp-stat-value">${cell.comparable}</div></div>
          <div class="pp-stat-card"><div class="pp-stat-label">变动 SKU</div><div class="pp-stat-value">${cell.changed}</div></div>
          <div class="pp-stat-card"><div class="pp-stat-label">区间中位</div><div class="pp-stat-value">${cell.sample_status === '有效' ? U.signedPct(cell.median_change) : escapeHTML(cell.sample_status)}</div></div>
        </div>
        <div class="pp-meta-grid" style="margin-top:12px">
          <div class="pp-meta-item"><span>上涨 / 下跌 / 持平</span><strong>${cell.up} / ${cell.down} / ${cell.flat}</strong></div>
          <div class="pp-meta-item"><span>区间大幅变价</span><strong>${cell.large_interval} 个 · 已统计隔离</strong></div>
          <div class="pp-meta-item"><span>SKU 有价覆盖中位</span><strong>${U.pct(cell.coverage_rate, 1)}</strong></div>
          <div class="pp-meta-item"><span>下跌占比</span><strong>${U.pct(cell.down_ratio, 1)}</strong></div>
        </div>
        <div class="pp-callout" style="margin-top:12px">
          <div><strong>解释边界：</strong>跨周期判断要求至少 3 个窗口有可比结果；当前窗口可比样本 ${cell.comparable} 条，变动样本 ${cell.changed} 条，证据状态为“${escapeHTML(cell.sample_status)}”。</div>
        </div>
        <div class="pp-modal-footer">
          <button class="pp-btn" type="button" data-filter-brand="${escapeHTML(brand)}">查看该品牌机型榜</button>
          <button class="pp-btn pp-btn-primary" type="button" data-close-modal>关闭</button>
        </div>
      </div>
    `;
    elements.taskModalContent.querySelectorAll('[data-close-modal]').forEach((button) => {
      button.addEventListener('click', () => closeModal());
    });
    elements.taskModalContent.querySelector('[data-filter-brand]')?.addEventListener('click', (event) => {
      const brandValue = event.currentTarget.dataset.filterBrand;
      closeModal();
      state.brand = brandValue;
      state.scope = 'all';
      state.modelPage = 1;
      navigate('models');
    });
    window.requestAnimationFrame(() => elements.taskModal.focus({ preventScroll: true }));
  }

  function closeModal(restoreFocus = true) {
    if (!state.modalOpen && elements.taskModalLayer.hidden) return;
    state.modalOpen = false;
    elements.taskModalLayer.hidden = true;
    if (!state.drawerOpen) document.body.classList.remove('pp-overlay-open');
    state.modalData = null;
    if (restoreFocus && state.modalReturnFocus && state.modalReturnFocus.isConnected) {
      state.modalReturnFocus.focus({ preventScroll: true });
    }
    state.modalReturnFocus = null;
  }

  function bindDrawerResize() {
    const handle = elements.drawerResizeHandle;
    const drawer = elements.modelDrawer;
    if (!handle || !drawer) return;
    let saved = 960;
    try {
      const stored = Number(window.localStorage.getItem(DRAWER_WIDTH_KEY));
      if (Number.isFinite(stored) && stored >= 460 && stored <= 960) saved = stored;
    } catch (error) {
      saved = 960;
    }
    function applyWidth(width, persist = true) {
      const bounded = Math.max(460, Math.min(960, width));
      drawer.style.setProperty('--pp-drawer-width', `${bounded}px`);
      state.drawerWidth = bounded;
      if (persist) {
        try {
          window.localStorage.setItem(DRAWER_WIDTH_KEY, String(bounded));
        } catch (error) {
          // 忽略本地存储限制
        }
      }
    }
    applyWidth(saved, false);
    handle.addEventListener('pointerdown', (event) => {
      if (window.matchMedia('(max-width: 760px)').matches) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      drawer.classList.add('is-resizing');
      const startX = event.clientX;
      const startWidth = drawer.getBoundingClientRect().width;
      function move(moveEvent) {
        applyWidth(startWidth + (startX - moveEvent.clientX), false);
      }
      function up() {
        drawer.classList.remove('is-resizing');
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        applyWidth(state.drawerWidth, true);
      }
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('dblclick', () => applyWidth(960, true));
    handle.addEventListener('keydown', (event) => {
      let next = state.drawerWidth;
      if (event.key === 'ArrowLeft') next += 20;
      else if (event.key === 'ArrowRight') next -= 20;
      else if (event.key === 'Home') next = 960;
      else if (event.key === 'End') next = 460;
      else return;
      event.preventDefault();
      applyWidth(next, true);
    });
  }

  function bindGlobalEvents() {
    elements.appView.addEventListener('click', handleAppClick);
    elements.topCopyBrief.addEventListener('click', copyBrief);
    elements.topOpenIngest.addEventListener('click', () => navigate('ingest'));

    elements.modelDrawerLayer.addEventListener('click', (event) => {
      if (event.target.closest('[data-close-drawer]')) closeDrawer();
    });
    elements.taskModalLayer.addEventListener('click', (event) => {
      if (event.target.closest('[data-close-modal]') && !event.target.closest('.pp-modal-body')) {
        closeModal();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.modalOpen) {
        event.preventDefault();
        closeModal();
      } else if (state.drawerOpen || !elements.modelDrawerLayer.hidden) {
        event.preventDefault();
        closeDrawer();
      }
    });

    window.addEventListener('hashchange', handleRouteChange);
  }

  function init() {
    elements.appView = byId('app-view');
    elements.headerTitle = byId('admin-header-title');
    elements.breadcrumb = byId('pp-breadcrumb');
    elements.dataVersion = byId('sider-data-version');
    elements.menuModelCount = byId('menu-model-count');
    elements.menuTaskCount = byId('menu-task-count');
    elements.menuQualityCount = byId('menu-quality-count');
    elements.modelDrawerLayer = byId('model-drawer-layer');
    elements.modelDrawer = byId('model-drawer');
    elements.drawerContent = byId('drawer-content');
    elements.drawerResizeHandle = byId('drawer-resize-handle');
    elements.topCopyBrief = byId('top-copy-brief');
    elements.topOpenIngest = byId('top-open-ingest');
    elements.taskModalLayer = byId('task-modal-layer');
    elements.taskModal = byId('task-modal');
    elements.taskModalContent = byId('task-modal-content');
    elements.mainContent = byId('main-content');
    elements.toast = byId('pp-toast');

    rebuildIndex();
    bindGlobalEvents();
    bindDrawerResize();
    handleRouteChange();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
