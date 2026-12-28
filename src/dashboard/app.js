// src/dashboard/app.js
'use strict';

const API = '';        // mesma origem
let chartInstance = null;
let currentHours = 1;
let quoteInterval = 300; // segundos, atualizado via /api/config
let countdownTimer = null;
let secondsLeft = 300;
let comparisonData = null;
let targetCurrency = 'USDG';
let sourceCurrency = 'DEPIX';

// ── Formatação ────────────────────────────────────────────

function fmt(n, decimals = 2) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtRate(n) {
  if (n == null) return '—';
  return Number(n).toFixed(6);
}

function fmtPct(n) {
  if (n == null) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${Number(n).toFixed(2)}%`;
}

function fmtTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function providerLabel(name) {
  const labels = { sideshift: 'SideShift', deflow: 'DeFlow' };
  return labels[name] ?? name;
}

// ── Toast ─────────────────────────────────────────────────

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.borderLeftColor = type === 'error' ? 'var(--red)' : 'var(--accent)';
  el.style.borderLeftWidth = '3px';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// ── Score ─────────────────────────────────────────────────

function scoreEmoji(score) {
  if (score == null) return '—';
  if (score <= 30) return '🔴';
  if (score <= 45) return '🟠';
  if (score <= 60) return '🟡';
  if (score <= 80) return '🟢';
  return '🟢🟢';
}

function scoreColor(score) {
  if (score == null) return 'var(--text-muted)';
  if (score <= 30) return 'var(--red)';
  if (score <= 45) return 'var(--orange)';
  if (score <= 60) return 'var(--yellow)';
  return 'var(--green)';
}

// ── Renderização de cards ──────────────────────────────────

// ── Renderização de cards ──────────────────────────────────

function renderCard(data, isBest) {
  const { provider, destination_network, destination_asset,
          latest_quoted_amount, effective_rate,
          minimum_amount, maximum_amount,
          average_1h, average_6h, average_24h,
          best_24h, worst_24h,
          difference_vs_average_24h, difference_vs_best_24h,
          score, count } = data;

  const netName = destination_network
    ? destination_network.charAt(0).toUpperCase() + destination_network.slice(1)
    : '';
  const cardTitle = netName ? `USDG / ${netName}` : providerLabel(provider);
  const cardSubtitle = provider === 'sideshift' ? 'SideShift' : providerLabel(provider);

  // Status
  let statusClass = 'badge-unknown';
  let statusLabel = 'Desconhecido';

  if (isBest && latest_quoted_amount != null) {
    statusClass = 'badge-online';
    statusLabel = 'Melhor Cotação';
  } else if (score && latest_quoted_amount != null) {
    statusClass = 'badge-online';
    statusLabel = 'Online';
  } else if (score === null && count === 0) {
    statusClass = 'badge-pending';
    statusLabel = 'Pendente';
  } else {
    statusClass = 'badge-error';
    statusLabel = 'Indisponível';
  }

  const isSuspended = provider === 'deflow' && (count === 0 || latest_quoted_amount == null);
  if (isSuspended) {
    statusClass = 'badge-suspended';
    statusLabel = 'Suspenso';
  }

  const cardClass = [
    'provider-card',
    isBest && latest_quoted_amount != null ? 'best' : '',
    statusLabel === 'Indisponível' ? 'error-state' : '',
    isSuspended ? 'suspended-state' : '',
  ].filter(Boolean).join(' ');

  const scoreObj = score || {};
  const scoreVal = scoreObj.score;
  const scoreLabel = scoreObj.label || '—';

  const pctVsAvg = difference_vs_average_24h;
  const pctClass = pctVsAvg == null ? 'muted' : pctVsAvg >= 0 ? 'positive' : 'negative';

  const minMaxLine = minimum_amount != null || maximum_amount != null
    ? `<div class="amount-limits" style="font-size:11px;color:var(--text-muted);margin-top:4px">
        ${minimum_amount != null ? `Mín: ${fmt(minimum_amount, 2)}` : ''}
        ${maximum_amount != null ? ` · Máx: ${fmt(maximum_amount, 2)}` : ''} DEPIX
       </div>`
    : '';

  const netQuoted = item.net_quoted_amount;
  const hasExtraFees = netQuoted != null && latest_quoted_amount != null && netQuoted !== latest_quoted_amount;
  const netLine = hasExtraFees
    ? `<div class="amount-rate monospace" style="color:var(--green);margin-top:2px">Líquido até OKX: ${fmt(netQuoted, 4)} ${destination_asset || targetCurrency}</div>`
    : '';
  const netFeeLine = item.network_fee != null
    ? `<div class="amount-rate monospace" style="color:var(--text-muted)">Taxa rede SideShift: ~$${fmt(item.network_fee, 4)}</div>`
    : '';
  const brlLine = item.effective_brl_per_usdg != null
    ? `<div class="amount-rate monospace" style="color:var(--text-primary);margin-top:2px">R$ ${fmt(item.effective_brl_per_usdg, 4)} / ${destination_asset || targetCurrency}${item.spread_vs_usd_pct != null ? ` (Spread ${item.spread_vs_usd_pct >= 0 ? '+' : ''}${Number(item.spread_vs_usd_pct).toFixed(2)}%)` : ''}</div>`
    : '';

  const mainContent = isSuspended
    ? `<div class="suspended-message">
        ⏸️ <strong>Swap suspensa temporariamente</strong><br>
        A DeFlow suspendeu a funcionalidade de swap.<br>
        O monitor aguardará a reativação automaticamente.
       </div>`
    : latest_quoted_amount == null
    ? `<div class="error-message">❌ Sem cotação disponível</div>`
    : `
      <div class="card-main-amount">
        <div class="amount-label">1.000 ${sourceCurrency} →</div>
        <div class="amount-value">
          ${fmt(latest_quoted_amount, 4)}<span class="amount-currency">${destination_asset || targetCurrency}</span>
        </div>
        <div class="amount-rate monospace">Rate: ${fmtRate(effective_rate || (latest_quoted_amount / 1000))}</div>
        ${netLine}
        ${brlLine}
        ${netFeeLine}
        ${minMaxLine}
      </div>
      <div class="card-divider"></div>
      <div class="card-stats">
        <div class="stat-item">
          <span class="stat-label">Média 1h</span>
          <span class="stat-value">${fmt(average_1h, 4)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Média 6h</span>
          <span class="stat-value">${fmt(average_6h, 4)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Média 24h</span>
          <span class="stat-value">${fmt(average_24h, 4)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Melhor 24h</span>
          <span class="stat-value">${fmt(best_24h, 4)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">vs Média 24h</span>
          <span class="stat-value ${pctClass}">${fmtPct(pctVsAvg)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">vs Melhor 24h</span>
          <span class="stat-value ${difference_vs_best_24h >= 0 ? 'positive' : 'negative'}">${fmtPct(difference_vs_best_24h)}</span>
        </div>
      </div>
      <div class="score-row">
        <div>
          <div class="score-label">Score de oportunidade</div>
          <div class="score-tag">${scoreLabel}</div>
        </div>
        <div style="text-align:right">
          <div class="score-value" style="color:${scoreColor(scoreVal)}">${scoreEmoji(scoreVal)} ${scoreVal ?? '—'}</div>
        </div>
      </div>
    `;

  return `
    <div class="${cardClass}">
      <div class="card-header">
        <div>
          <div class="provider-name">${cardTitle}</div>
          <div style="font-size:11px;color:var(--text-muted)">${cardSubtitle}</div>
        </div>
        <span class="provider-badge ${statusClass}">${statusLabel}</span>
      </div>
      ${mainContent}
    </div>
  `;
}

// ── Renderização do banner ──────────────────────────────────

function renderBestBanner(comparison) {
  const banner = document.getElementById('best-banner');
  if (!comparison || (!comparison.best_route && !comparison.best_quoted_amount)) {
    banner.style.display = 'none';
    return;
  }

  banner.style.display = 'flex';

  const bestName = comparison.best_label ||
    (comparison.best_network ? `SideShift — ${comparison.best_network.charAt(0).toUpperCase() + comparison.best_network.slice(1)}` : providerLabel(comparison.best_provider));

  document.getElementById('best-provider-name').textContent = bestName;
  document.getElementById('best-provider-amount').textContent =
    `1.000 ${sourceCurrency} → ${fmt(comparison.best_quoted_amount, 6)} ${targetCurrency}`;

  const diffSection = document.getElementById('best-diff-section');
  if (comparison.provider_difference_pct != null && (comparison.second_route || comparison.second_provider)) {
    diffSection.style.display = 'block';
    document.getElementById('best-diff-value').textContent =
      `+${Number(comparison.provider_difference_pct).toFixed(2)}%`;
    const vsLabel = comparison.second_route?.destination_network
      ? `vs ${comparison.second_route.destination_network.charAt(0).toUpperCase() + comparison.second_route.destination_network.slice(1)}`
      : `vs ${providerLabel(comparison.second_provider)}`;
    document.getElementById('best-diff-label').textContent = vsLabel;
  } else {
    diffSection.style.display = 'none';
  }
}

// ── Fetch comparação ────────────────────────────────────────

async function fetchComparison() {
  try {
    const res = await fetch(`${API}/api/comparison`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    comparisonData = data;

    const comp = data.routeComparison || data.comparison;
    renderBestBanner(comp);

    const rawItems = (data.routes && data.routes.length > 0) ? data.routes : (data.providers || []);
    const PREFERRED_ORDER = ['solana', 'ethereum', 'robinhood'];
    const items = [...rawItems].sort((a, b) => {
      const netA = (a.destination_network || '').toLowerCase();
      const netB = (b.destination_network || '').toLowerCase();
      const idxA = PREFERRED_ORDER.indexOf(netA);
      const idxB = PREFERRED_ORDER.indexOf(netB);
      return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
    });
    const bestKey = comp?.best_route?.route_key || comp?.best_network;

    // Renderizar cards
    const grid = document.getElementById('cards-grid');
    grid.innerHTML = items
      .map((item) => {
        const isBest = item.route_key ? (item.route_key === bestKey) : (item.provider === comp?.best_provider);
        return renderCard(item, isBest);
      })
      .join('');

    // Header status
    document.getElementById('status-dot').style.background = 'var(--green)';
    document.getElementById('status-text').textContent = 'online';
    document.getElementById('last-updated').textContent = fmtTime(data.timestamp);

  } catch (err) {
    console.error('Erro ao buscar comparação:', err);
    document.getElementById('status-dot').style.background = 'var(--red)';
    document.getElementById('status-text').textContent = 'erro de conexão';
    showToast('Erro ao buscar cotações: ' + err.message, 'error');
  }
}

// ── Fetch histórico (tabela) ────────────────────────────────

// ── Fetch histórico (tabela) ────────────────────────────────

async function fetchHistoryTable() {
  try {
    const res = await fetch(`${API}/api/quotes/history?hours=24&limit=60`);
    const data = await res.json();
    const rows = data.history || [];

    // Agrupa por timestamp (arredondado para minuto)
    const byMinute = {};
    for (const r of rows) {
      const key = r.observed_at ? r.observed_at.substring(0, 16) : 'unknown';
      if (!byMinute[key]) byMinute[key] = {};
      const routeKey = r.destination_network ? r.destination_network.toLowerCase() : r.provider;
      byMinute[key][routeKey] = r;
    }

    const sorted = Object.entries(byMinute).sort(([a], [b]) => b.localeCompare(a)).slice(0, 20);

    const tbody = document.getElementById('history-tbody');
    if (sorted.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted-cell" style="text-align:center;padding:24px">Aguardando dados...</td></tr>`;
      return;
    }

    tbody.innerHTML = sorted.map(([ts, routes]) => {
      const eth = routes['ethereum']?.quoted_amount;
      const sol = routes['solana']?.quoted_amount;
      const rob = routes['robinhood']?.quoted_amount;

      // Determina a melhor rota
      const amounts = [
        { name: 'Ethereum', val: eth },
        { name: 'Solana', val: sol },
        { name: 'Robinhood', val: rob },
      ].filter(a => a.val != null);

      let bestName = '—';
      let maxVal = -1;
      if (amounts.length > 0) {
        amounts.sort((a, b) => b.val - a.val);
        bestName = amounts[0].name;
        maxVal = amounts[0].val;
      }

      const ethCls = (eth != null && eth === maxVal) ? 'best-cell' : '';
      const solCls = (sol != null && sol === maxVal) ? 'best-cell' : '';
      const robCls = (rob != null && rob === maxVal) ? 'best-cell' : '';

      return `<tr>
        <td>${fmtTime(ts + ':00Z')}</td>
        <td class="${solCls}">${sol != null ? fmt(sol, 4) : '<span class="muted-cell">—</span>'}</td>
        <td class="${ethCls}">${eth != null ? fmt(eth, 4) : '<span class="muted-cell">—</span>'}</td>
        <td class="${robCls}">${rob != null ? fmt(rob, 4) : '<span class="muted-cell">—</span>'}</td>
        <td class="best-cell">${bestName}</td>
      </tr>`;
    }).join('');

  } catch (err) {
    console.error('Erro ao buscar histórico:', err);
  }
}

// ── Gráfico Chart.js ────────────────────────────────────────

async function fetchAndRenderChart(hours) {
  try {
    const res = await fetch(`${API}/api/quotes/history?hours=${hours}`);
    const data = await res.json();
    const rows = data.history || [];

    const ethPoints = rows.filter(r => (r.destination_network === 'ethereum' || (!r.destination_network && r.provider === 'sideshift')) && r.quoted_amount != null)
      .map(r => ({ x: new Date(r.observed_at), y: r.quoted_amount })).reverse();
    const solPoints = rows.filter(r => r.destination_network === 'solana' && r.quoted_amount != null)
      .map(r => ({ x: new Date(r.observed_at), y: r.quoted_amount })).reverse();
    const robPoints = rows.filter(r => r.destination_network === 'robinhood' && r.quoted_amount != null)
      .map(r => ({ x: new Date(r.observed_at), y: r.quoted_amount })).reverse();

    const chartEmpty = document.getElementById('chart-empty');
    const canvas = document.getElementById('quoteChart');

    if (ethPoints.length === 0 && solPoints.length === 0 && robPoints.length === 0) {
      canvas.style.display = 'none';
      chartEmpty.style.display = 'flex';
      return;
    }

    canvas.style.display = 'block';
    chartEmpty.style.display = 'none';

    const datasets = [];

    if (robPoints.length > 0 || (ethPoints.length > 0 && solPoints.length > 0)) {
      datasets.push({
        label: 'Robinhood',
        data: robPoints,
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245,158,11,0.08)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.3,
      });
    }

    if (solPoints.length > 0 || (ethPoints.length > 0 && robPoints.length > 0)) {
      datasets.push({
        label: 'Solana',
        data: solPoints,
        borderColor: '#10b981',
        backgroundColor: 'rgba(16,185,129,0.08)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.3,
      });
    }

    if (ethPoints.length > 0) {
      datasets.push({
        label: 'Ethereum',
        data: ethPoints,
        borderColor: '#6366f1',
        backgroundColor: 'rgba(99,102,241,0.08)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.3,
      });
    }

    const chartData = { datasets };

    if (chartInstance) {
      chartInstance.data = chartData;
      chartInstance.update();
    } else {
      chartInstance = new Chart(document.getElementById('quoteChart'), {
        type: 'line',
        data: chartData,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              labels: {
                color: '#94a3b8',
                usePointStyle: true,
                font: { family: 'Inter', size: 12 },
              },
            },
            tooltip: {
              backgroundColor: '#111827',
              borderColor: 'rgba(255,255,255,0.07)',
              borderWidth: 1,
              titleColor: '#f1f5f9',
              bodyColor: '#94a3b8',
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y, 4)} ${targetCurrency}`,
              },
            },
          },
          scales: {
            x: {
              type: 'time',
              time: { tooltipFormat: 'HH:mm' },
              grid: { color: 'rgba(255,255,255,0.04)' },
              ticks: { color: '#475569', font: { size: 11 } },
            },
            y: {
              grid: { color: 'rgba(255,255,255,0.04)' },
              ticks: {
                color: '#475569',
                font: { size: 11, family: 'JetBrains Mono' },
                callback: (v) => fmt(v, 2),
              },
            },
          },
        },
      });
    }
  } catch (err) {
    console.error('Erro no gráfico:', err);
  }
}

// ── Countdown ───────────────────────────────────────────────

function startCountdown() {
  secondsLeft = quoteInterval;
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    secondsLeft--;
    const el = document.getElementById('countdown');
    if (el) {
      const m = Math.floor(secondsLeft / 60);
      const s = secondsLeft % 60;
      el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    }
    if (secondsLeft <= 0) {
      clearInterval(countdownTimer);
      refreshAll();
    }
  }, 1000);
}

// ── Refresh ──────────────────────────────────────────────────

async function refreshAll() {
  await Promise.all([
    fetchComparison(),
    fetchHistoryTable(),
    fetchAndRenderChart(currentHours),
    fetchBtcFlow(),
  ]);
  startCountdown();
}

// ── Tema claro/escuro ─────────────────────────────────────

const THEME_KEY = 'swap-monitor-theme';

function applyTheme(theme) {
  const html = document.documentElement;
  html.setAttribute('data-theme', theme);
  const icon = document.querySelector('.theme-icon');
  if (icon) icon.textContent = theme === 'dark' ? '🌙' : '☀️';
  localStorage.setItem(THEME_KEY, theme);

  // Atualiza cores do gráfico Chart.js ao trocar tema
  if (chartInstance) {
    const textColor = theme === 'dark' ? '#475569' : '#94a3b8';
    const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    chartInstance.options.scales.x.ticks.color = textColor;
    chartInstance.options.scales.y.ticks.color = textColor;
    chartInstance.options.scales.x.grid.color = gridColor;
    chartInstance.options.scales.y.grid.color = gridColor;
    chartInstance.options.plugins.legend.labels.color = theme === 'dark' ? '#94a3b8' : '#475569';
    chartInstance.options.plugins.tooltip.backgroundColor = theme === 'dark' ? '#111827' : '#ffffff';
    chartInstance.options.plugins.tooltip.titleColor = theme === 'dark' ? '#f1f5f9' : '#0f172a';
    chartInstance.options.plugins.tooltip.bodyColor = theme === 'dark' ? '#94a3b8' : '#475569';
    chartInstance.options.plugins.tooltip.borderColor = theme === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
    chartInstance.update('none');
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  // Respeita preferência do sistema se não houver salvo
  const preferred = saved ?? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  applyTheme(preferred);
}



async function loadConfig() {
  try {
    const res = await fetch(`${API}/api/config`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.quoteIntervalSeconds) {
      quoteInterval = data.quoteIntervalSeconds;
      secondsLeft = quoteInterval;
    }
    if (data.swap?.destination?.asset) {
      targetCurrency = data.swap.destination.asset;
      sourceCurrency = data.swap.source?.asset || 'DEPIX';
      const sub = document.querySelector('.logo-sub');
      if (sub) {
        sub.textContent = `${sourceCurrency} (Liquid) → ${targetCurrency} (Solana / Ethereum / Robinhood)`;
      }
      const th1 = document.querySelector('thead tr th:nth-child(2)');
      if (th1) th1.textContent = `Solana (${targetCurrency})`;
      const th2 = document.querySelector('thead tr th:nth-child(3)');
      if (th2) th2.textContent = `Ethereum (${targetCurrency})`;
      const th3 = document.querySelector('thead tr th:nth-child(4)');
      if (th3) th3.textContent = `Robinhood (${targetCurrency})`;
    }
    const mockBadge = document.getElementById('mock-badge');
    if (mockBadge) {
      mockBadge.style.display = data.mockMode ? 'inline-block' : 'none';
    }
  } catch (err) {
    console.error('Erro ao carregar config:', err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Tema: inicializa e conecta botão
  initTheme();
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);

  // Botões de tempo do gráfico
  document.querySelectorAll('.time-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentHours = parseInt(btn.dataset.hours);
      fetchAndRenderChart(currentHours);
    });
  });

  await loadConfig();
  initBtcFlowEvaluator();
  await refreshAll();
});

// ── Fluxo SideSwap -> Peg-Out BTC -> OKX ───────────────────

let btcFlowSnapshot = null;

function parsePtNumber(raw) {
  if (!raw || typeof raw !== 'string') return NaN;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return NaN;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
  }
  return parseFloat(cleaned.replace(',', '.'));
}

async function fetchBtcFlow() {
  const refreshBtn = document.getElementById('btc-flow-refresh');
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.classList.add('is-loading');
  }
  try {
    const res = await fetch(`${API}/api/btc-flow`);
    if (!res.ok) return;
    const data = await res.json();
    btcFlowSnapshot = data;

    const mempoolEl = document.getElementById('btc-mempool-fee');
    const mempoolStatusEl = document.getElementById('btc-mempool-status');
    const okxUsdtEl = document.getElementById('btc-okx-usdt');
    const okxBrlEl = document.getElementById('btc-okx-brl');
    const fxEl = document.getElementById('btc-fx-brl');
    const fxSourceEl = document.getElementById('btc-fx-source');
    const hintEl = document.getElementById('btc-flow-hint');

    if (mempoolEl) {
      mempoolEl.textContent = data.mempool ? `${data.mempool.fastestFee} sat/vB` : '—';
    }
    if (mempoolStatusEl) {
      mempoolStatusEl.textContent = data.mempoolStatus
        ? `${data.mempoolStatus.emoji} ${data.mempoolStatus.label}`
        : 'Indisponível';
    }
    if (okxUsdtEl) {
      okxUsdtEl.textContent = data.okx?.btcUsdt ? `US$ ${fmt(data.okx.btcUsdt, 2)}` : '—';
    }
    if (okxBrlEl) {
      okxBrlEl.textContent = data.okx?.btcBrl ? `R$ ${fmt(data.okx.btcBrl, 0)}` : '—';
    }
    if (fxEl) {
      fxEl.textContent = data.usdBrl ? `R$ ${fmt(data.usdBrl, 4)}` : '—';
    }
    if (fxSourceEl) {
      fxSourceEl.textContent = data.fxSource || 'Mercado';
    }
    if (hintEl && data.bestWindowHint) {
      hintEl.textContent = data.bestWindowHint;
    }

    evaluateBtcFlowInputs();
  } catch (err) {
    console.error('Erro ao carregar /api/btc-flow:', err);
  } finally {
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.classList.remove('is-loading');
    }
  }
}

async function evaluateBtcFlowInputs() {
  const depixInput = document.getElementById('btc-flow-depix');
  const btcInput = document.getElementById('btc-flow-btc');
  const resultEl = document.getElementById('btc-flow-result');
  const verdictEl = document.getElementById('btc-flow-verdict');
  const detailEl = document.getElementById('btc-flow-detail');

  if (!depixInput || !btcInput || !resultEl) return;

  const sentDepix = parsePtNumber(depixInput.value);
  const netBtc = parsePtNumber(btcInput.value);
  if (!isFinite(sentDepix) || sentDepix <= 0 || !isFinite(netBtc) || netBtc <= 0) {
    resultEl.hidden = true;
    return;
  }

  try {
    const res = await fetch(`${API}/api/btc-flow?sentDepix=${encodeURIComponent(sentDepix)}&netBtc=${encodeURIComponent(netBtc)}`);
    if (!res.ok) return;
    const data = await res.json();
    const ev = data.evaluation;
    if (!ev) {
      resultEl.hidden = true;
      return;
    }
    resultEl.hidden = false;
    verdictEl.textContent = `${ev.verdictEmoji} ${ev.verdictLabel}`;
    verdictEl.className = `btc-flow-verdict verdict-${ev.verdict}`;
    detailEl.textContent =
      `Equivalente: US$ ${fmt(ev.usdReceived, 2)} · Dólar efetivo: R$ ${fmt(ev.effectiveBrlPerUsd, 4)} · Spread: ${fmtPct(ev.spreadVsMarketPct)} vs. mercado`;
  } catch (err) {
    console.error('Erro ao avaliar fluxo SideSwap:', err);
  }
}

function initBtcFlowEvaluator() {
  const form = document.getElementById('btc-flow-form');
  const refreshBtn = document.getElementById('btc-flow-refresh');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      evaluateBtcFlowInputs();
    });
  }
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      fetchBtcFlow();
    });
  }
}

