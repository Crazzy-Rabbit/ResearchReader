window.renderStats = (container, records, today, openRecord) => {
  const esc = window.esc;
  const read = records.filter(r => r.read_date);
  const dates = new Map();
  for (const r of read) {
    if (!dates.has(r.read_date)) dates.set(r.read_date, []);
    dates.get(r.read_date).push(r);

  }

  // Calendar arithmetic uses only the date supplied by the local application.
  const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
  const weekday = day => (new Date(day).getUTCDay() + 6) % 7;
  const count = day => dates.get(day)?.length || 0;
  const monday = shift(today, -weekday(today));
  const month = today.slice(0, 7);
  const totals = [
    ['今日阅读', count(today)],
    ['本周阅读', read.filter(r => r.read_date >= monday && r.read_date <= today).length],
    ['本月阅读', read.filter(r => r.read_date.startsWith(month) && r.read_date <= today).length],
    ['累计阅读', read.length],
    ['组会推荐', read.filter(r => r.meeting === '推荐').length],
  ];

  const last30 = Array.from({length: 30}, (_, i) => shift(today, i - 29));
  const peak = Math.max(1, ...last30.map(count));
  const ticks = peak > 1 ? [0, Math.floor(peak / 2), peak] : [0, 1];
  const y = n => 146 - 126 * n / peak;
  const chart = `<svg class="rs-chart" role="img" viewBox="0 0 590 180"
      aria-label="${last30.map(day => day.slice(5) + ' 阅读 ' + count(day) + ' 篇').join('，')}">
    ${ticks.map(n => `<line x1="32" y1="${y(n)}" x2="572" y2="${y(n)}" />
      <text x="24" y="${y(n) + 5}" text-anchor="end">${n}</text>`).join('')}
    ${last30.map((day, i) => `<g transform="translate(${32 + i*18},0)">
      <title>${day} 阅读 ${count(day)} 篇</title>
      <rect width="18" height="147" fill="transparent"/>
      <rect x="3" y="${y(count(day))}" height="${146-y(count(day))}" width="12" rx="3" fill="currentColor"/>
      ${[0,6,12,18,24,29].includes(i) ? `<text x="9" y="171" text-anchor="middle">${day.slice(5).replace('-', '/')}</text>` : ''}
    </g>`).join('')}
  </svg>`;
  function distribution(items) {
    const categories = new Map();
    for(const r of items){
      const name = r.section || '未分类';
      categories.set(name, (categories.get(name) || 0) + 1);
    }
    return [...categories].sort((a,b) => b[1] - a[1]).map(([name,n]) =>
    `<div class="rs-category"><span>${esc(name)}</span><b>${n} 篇</b>
       <progress max="${items.length}" value="${n}" aria-label="占比 ${Math.round(n*100/items.length)}%"></progress></div>`
    ).join('') || '<p>暂无文献</p>';
  }
  const arrow = d => `<button type="button" data-step="${d}" aria-label="${d < 0 ? '上个月' : '下个月'}">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M${8-3*d} 3 l${5*d} 5 l${-5*d} 5"
      fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;

  container.innerHTML = `<div class="rs-stats">
    <div class="rs-box rs-totals">${totals.map(([label,n]) =>
      `<div><span>${label}</span><strong>${n}</strong></div>`).join('')}</div>
    <section class="rs-box"><h3>每日阅读趋势 <small>近 30 天 · ${last30.reduce((sum, day) => sum + count(day), 0)} 篇</small></h3>
      ${chart}</section>
    <section class="rs-box"><h3>文献分类分布 <select class="rs-scope" aria-label="分类统计范围"><option value="all">全部文献</option><option value="read">仅已读</option></select></h3>
      <div class="rs-distribution">${distribution(records)}</div></section>
    <section class="rs-box"><div class="rs-head"><h3>阅读日历</h3>
      <div class="rs-picker">${arrow(-1)}<input type="month" aria-label="选择月份" min="1000-01" max="9999-12" />
        ${arrow(1)}<button type="button" data-step="0">今天</button></div></div>
      <div class="rs-month"></div></section>
    <section class="rs-box rs-selected" aria-live="polite"></section>
  </div>`;

  container.querySelector('.rs-scope').onchange = e => {
    container.querySelector('.rs-distribution').innerHTML = distribution(e.target.value==='read' ? read : records);
  };
  let currentMonth = month;
  const picker = container.querySelector('.rs-picker input');
  const grid = container.querySelector('.rs-month');
  const panel = container.querySelector('.rs-selected');
  function select(day) {
    const ym = day.slice(0, 7);
    if (ym < '1000-01' || ym > '9999-12') return;
    currentMonth = picker.value = ym;
    const first = ym + '-01';
    const days = Array.from({length: 31}, (_, i) => shift(first, i)).filter(d => d.startsWith(ym));
    grid.innerHTML = [...'一二三四五六日'].map(d => `<span>${d}</span>`).join('') +
      '<i></i>'.repeat(weekday(first)) + days.map(d =>
        `<button type="button" data-date="${d}" aria-label="${d} 阅读 ${count(d)} 篇"
          aria-pressed="${day === d}" class="${d === today ? 'rs-today' : ''}">
          ${Number(d.slice(8))}${count(d) ? `<b>${count(d)}</b>` : ''}</button>`).join('');
    panel.innerHTML = `<h3>${day.replace('-', ' 年 ').replace('-', ' 月 ')} 日 <small>${count(day)} 篇</small></h3>
      <div class="rs-list">${(dates.get(day) || []).map(r => `<button type="button" data-record="${Number(r.id)}">
      <span>L${String(r.id).padStart(3, '0')} ${esc(r.alias || r.journal || '')}</span>${esc(r.title)}</button>`).join('') ||
      '<p>这一天没有阅读记录</p>'}</div>`;
  }
  function goToMonth(ym) {
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    const latest = [...dates.keys()].filter(d => d.startsWith(ym)).sort().pop();
    select(ym === month ? today : latest || ym + '-01');
  }
  picker.onchange = () => {
    if (picker.value && picker.validity.valid) goToMonth(picker.value);
    else picker.value = currentMonth;
  };
  container.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
    const step = Number(b.dataset.step);
    if (!step) return select(today);
    goToMonth(shift(currentMonth + '-01', step < 0 ? -1 : 31).slice(0, 7));
  });
  grid.onclick = event => {
    const day = event.target.closest('[data-date]')?.dataset.date;
    if (day) {
      select(day);
      grid.querySelector('[aria-pressed="true"]').focus({preventScroll: true});
    }
  };
  panel.onclick = event => {
    const id = event.target.closest('[data-record]')?.dataset.record;
    if (id) openRecord(Number(id));
  };
  select(today);
};
