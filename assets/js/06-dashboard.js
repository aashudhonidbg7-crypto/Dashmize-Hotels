/* ================= DASHBOARD MODULE =================
 * Read-only analytics. All calculations use existing ERP records.
 * No ledger balances or accounting profit are inferred from invoices.
 */
let dashboardView = 'overview';
let dashboardChart = null;
let dashboardSourceChart = null;

function selectDashboardView(view) {
    dashboardView = view;
    renderDashboard();
    document.getElementById("page-dashboard").scrollTop=0;
    document.getElementById("dmDashboardContent").scrollTop=0;
}

function dashboardDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

function dashboardPeriod() {
    const now = new Date();
    const year = now.getFullYear(), month = now.getMonth();
    const mode = document.getElementById('dmPeriod').value;
    let start = new Date(year, month, 1), end = now;
    if (mode === 'previous') { start = new Date(year, month-1, 1); end = new Date(year, month, 0); }
    if (mode === 'year') start = new Date(month < 3 ? year-1 : year, 3, 1);
    return { from: mode === 'all' ? '0000-01-01' : dashboardDate(start), to: dashboardDate(end) };
}

function dashboardSum(rows, field) {
    return rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
}

function dashboardMetrics(period = dashboardPeriod()) {
    const within = date => date && date >= period.from && date <= period.to;
    const invoices = DB.invoices.filter(i => within(i.date));
    const approved = getOrg().expenses.filter(e => ['Approved','Paid'].includes(e.status));
    const expenses = approved.filter(e => within(e.date));
    const bookings = DB.bookings.filter(b => within(b.checkIn) && b.status !== 'cancelled');
    const payments = (DB.payments || []).filter(p => within(p.date));
    const paid = approved.filter(e => e.status === 'Paid' && within(e.paymentDate));
    const revenue = dashboardSum(invoices, 'taxable');
    const cost = dashboardSum(expenses, 'amount');
    return { invoices, expenses, bookings, payments, paid, revenue, cost, receipts: dashboardSum(payments,'amount'), disbursements: dashboardSum(paid,'paidAmount'), receivables: dashboardSum(DB.invoices,'outstanding'), payables: approved.reduce((n,e)=>n+Math.max(0,Number(e.total||0)-Number(e.paidAmount||0)),0), occupied: DB.rooms.filter(r=>dmIsHotelRoom(r)&&r.status==='occupied').length, rooms: DB.rooms.filter(dmIsHotelRoom).length };
}

function dashboardLine(label, value) {
    return `<div class="dm-line"><span>${label}</span><strong>${value}</strong></div>`;
}

function dashboardBreakdown(rows, key, valueField) {
    const groups = new Map();
    rows.forEach(row => { const name = row[key] || 'Unspecified'; groups.set(name,(groups.get(name)||0)+(valueField ? Number(row[valueField]||0) : 1)); });
    return [...groups].sort((a,b)=>b[1]-a[1]).map(([name,value])=>dashboardLine(safeText(name),valueField?inr(value):value)).join('') || '<p class="dm-empty">No records for this period.</p>';
}

function renderDashboard() {
    if (!can('dashboard','view')) return;
    if (dashboardChart) { dashboardChart.destroy(); dashboardChart = null; }
    if (dashboardSourceChart) { dashboardSourceChart.destroy(); dashboardSourceChart = null; }
    const m = dashboardMetrics();
    const root = document.getElementById('dmDashboardContent');
    for (const [view,id] of [['overview','dmOverviewTab'],['insights','dmInsightsTab']]) {
        const tab = document.getElementById(id); tab.classList.toggle('selected',dashboardView===view); tab.setAttribute('aria-selected',String(dashboardView===view));
    }
    if (dashboardView === 'insights') {
        const period=dashboardPeriod(),span=Math.round((Date.parse(period.to)-Date.parse(period.from))/86400000)+1,comparable=span>0&&span<=366;
        const priorEnd=new Date(Date.parse(period.from)-86400000),priorStart=new Date(priorEnd.getTime()-(span-1)*86400000);
        const prior=comparable?dashboardMetrics({from:priorStart.toISOString().slice(0,10),to:priorEnd.toISOString().slice(0,10)}):null;
        const compare=(n,p)=>p>0?((n-p)/p*100).toFixed(1)+'%':p===0&&n>0?'New activity':'No comparison';
        const groups=(rows,key,value)=>{const out=new Map();for(const r of rows){const k=r[key]||'Unspecified';out.set(k,(out.get(k)||0)+(value?Number(r[value])||0:1));}return out;};
        const source=groups(m.bookings,'source'),lastSource=groups(prior?.bookings||[],'source'),declines=[...lastSource].map(([k,n])=>[k,(source.get(k)||0)-n]).sort((a,b)=>a[1]-b[1]);
        const costs=[...groups(m.expenses,'category','amount')].sort((a,b)=>b[1]-a[1]);
        const rev=prior?compare(m.revenue,prior.revenue):'No comparison',cost=prior?compare(m.cost,prior.cost):'No comparison';
        const noData=!m.invoices.length&&!m.bookings.length&&!m.expenses.length;
        root.innerHTML='<article class="dm-card"><h6>Business insights</h6><p class="text-muted small">Based on recorded invoices, bookings and approved expenses. Observed changes are not proof of causation.</p>'+(noData?'<p>No activity is recorded in this period yet.</p>':'<div class="dm-insight-grid"><article><h6>Revenue</h6><strong>'+inr(m.revenue)+'</strong><p>Change versus preceding equal-length period: '+safeText(rev)+'</p><p>'+ (prior&&m.revenue<prior.revenue?'Invoiced revenue is lower. Check booking volume, room rates and unbilled stays.':'Review invoice volume and collections to sustain performance.')+'</p></article><article><h6>Booking demand</h6><strong>'+m.bookings.length+' bookings</strong><p>'+(declines[0]?.[1]<0?safeText(declines[0][0])+' has '+Math.abs(declines[0][1])+' fewer arrivals than the prior period. Review availability, channel conversion and pricing.':'No declining booking source identified from the comparison.')+'</p></article><article><h6>Expense control</h6><strong>'+inr(m.cost)+'</strong><p>Change: '+safeText(cost)+'</p><p>'+(costs.length?'Largest approved expense category: '+safeText(costs[0][0])+' ('+inr(costs[0][1])+'). Compare vendor prices and recurring purchases before reordering.':'No approved expense categories available.')+'</p></article><article><h6>Collections</h6><strong>'+inr(m.receivables)+'</strong><p>Outstanding invoice balances across recorded stays. Follow up on overdue invoices and review settlement records.</p></article></div>')+'</article>';

        return;
    }
    renderDashboardOverview(root, m);
}

// Overview: operational snapshot, financial summary and period charts.
function dashboardKpi(label, value, icon, color) {
    return `<article class="dm-kpi dm-kpi-soft" style="--accent:${color}"><span class="dm-kpi-icon"><i class="bi bi-${icon}"></i></span><div><span class="dm-kpi-label">${label}</span><strong>${value}</strong></div></article>`;
}

function renderDashboardOverview(root, m) {
    const today = new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
    const todayInvoices = DB.invoices.filter(i => i.date === today);
    const gst = ['cgst','sgst','igst'].reduce((n,k)=>n+dashboardSum(todayInvoices,k),0);
    const cards = [
        ["Today's Revenue",dmCompactMoney(dashboardSum(todayInvoices,'taxable')),'cash-coin','#0d9488'],
        ['Occupancy',m.rooms?Math.round(m.occupied/m.rooms*100)+'%':'—','door-closed','#2563eb'],
        ['Vacant Rooms',DB.rooms.filter(r=>dmIsHotelRoom(r)&&r.status==='vacant').length,'door-open','#16a34a'],
        ['Pending Payments',dmCompactMoney(m.receivables),'hourglass-split','#ea580c'],
        ['GST Invoiced Today',dmCompactMoney(gst),'receipt','#7c3aed'],
        ['Total Bookings',DB.bookings.filter(b=>b.status!=='cancelled').length,'calendar-check','#b7791f'],
        ['Checked-in',DB.bookings.filter(b=>b.status==='checked_in').length,'person-check','#db2777'],
        ['Total Guests',DB.guests.length,'people','#475569']
    ];
    root.innerHTML = `
      <div class="dm-section-title">Hotel overview <small>Today / current snapshot · totals all time</small></div>
      <div class="dm-kpis">${cards.map(c=>dashboardKpi(...c)).join('')}</div>
      <div class="dm-section-title">Financial performance <small>Selected reporting period</small></div>
      <div class="dm-grid">
        <article class="dm-card"><h6>Operating surplus ${dmMetricInfo("Invoiced taxable revenue less approved expense base; not accounting profit.")}</h6><h2>${dmCompactMoney(m.revenue-m.cost)}</h2>${dmPeriodComparison(m,"surplus")}${dashboardLine('Revenue (excl. GST)',dmCompactMoney(m.revenue))}${dashboardLine('Approved expenses (excl. GST)',dmCompactMoney(m.cost))}<p>Provisional · not accounting profit</p></article>
        <article class="dm-card"><h6>Cash movement ${dmMetricInfo("Recorded receipts less expense payments; not bank balance.")}</h6><h2>${dmCompactMoney(m.receipts-m.disbursements)}</h2>${dmPeriodComparison(m,"cash")}${dashboardLine('Recorded receipts',dmCompactMoney(m.receipts))}${dashboardLine('Expense payments',dmCompactMoney(m.disbursements))}<p>Not a reconciled bank balance</p></article>
        <article class="dm-card"><h6>Payables &amp; Receivables ${dmMetricInfo("Current outstanding amounts across all records.")}</h6>${dashboardLine('Receivables',dmCompactMoney(m.receivables))}${dashboardLine('Payables',dmCompactMoney(m.payables))}${dashboardLine('Net outstanding',dmCompactMoney(m.receivables-m.payables))}<p>Current recorded balances · all time</p></article>
      </div>
      <div class="dm-grid dm-two">
        <article class="dm-card"><h6>Revenue trend</h6><div class="dm-chart"><canvas id="dmRevenueChart"></canvas></div></article>
        <article class="dm-card"><h6>Booking source</h6><div class="dm-chart" id="dmSourceWrap"><canvas id="dmSourceChart"></canvas></div></article>
      </div>
      `;
    if (typeof Chart === 'undefined') return;
    const dates = [...new Set(m.invoices.map(i=>i.date))].filter(Boolean).sort();
    const displayDate=d=>String(d).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
    const trend = document.getElementById('dmRevenueChart');
    if (!dates.length) trend.parentElement.innerHTML='<div class="dm-empty">No invoiced revenue in this period.</div>';
    else dashboardChart = new Chart(trend,{type:'line',data:{labels:dates.map(displayDate),datasets:[{label:'Revenue',data:dates.map(d=>dashboardSum(m.invoices.filter(i=>i.date===d),'taxable')),borderColor:'#2563eb',backgroundColor:'#2563eb12',fill:true,tension:.3,pointRadius:4,pointHoverRadius:6}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},onClick:(ev,els,chart)=>{const points=chart.getElementsAtEventForMode(ev,'nearest',{intersect:false},true);if(points.length){chart.setActiveElements(points.map(({datasetIndex,index})=>({datasetIndex,index})));chart.tooltip.setActiveElements(points.map(({datasetIndex,index})=>({datasetIndex,index})),{x:ev.x,y:ev.y});chart.update('none');}},scales:{y:{beginAtZero:true,ticks:{callback:v=>'₹'+Number(v).toLocaleString('en-IN',{maximumFractionDigits:2}),maxTicksLimit:5}},x:{ticks:{maxTicksLimit:7}}},plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>'Revenue: '+inr(ctx.parsed.y)}}}}});
    const sources = new Map();
    m.bookings.forEach(b=>{const key=b.source||'Unspecified';sources.set(key,(sources.get(key)||0)+1);});
    if (!sources.size) document.getElementById('dmSourceWrap').innerHTML='<div class="dm-empty">No bookings in this period.</div>';
    else dashboardSourceChart = new Chart(document.getElementById('dmSourceChart'),{type:'doughnut',data:{labels:[...sources.keys()],datasets:[{data:[...sources.values()],backgroundColor:['#2563eb','#0d9488','#eab308','#7c3aed','#f97316','#64748b']}]},options:{responsive:true,maintainAspectRatio:false,cutout:'72%',plugins:{legend:{position:'bottom',labels:{boxWidth:10,font:{size:11}}}}}});

}

// Display formatting only: the underlying numbers remain unchanged.
function dmCompactValue(value) {
    const n=Number(value)||0;
    return (n<0?'−':'')+'₹'+Math.abs(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function dmCompactMoney(value){return '<span title="'+safeText(inr(value))+'">'+dmCompactValue(value)+'</span>';}
function dmMetricInfo(message){return '<i class="bi bi-info-circle dm-metric-info" tabindex="0" title="'+safeText(message)+'" aria-label="'+safeText(message)+'"></i>';}
function dmPeriodComparison(current,key) {
    const mode=byId('dmPeriod').value;
    if(mode==='all')return '';
    const p=dashboardPeriod(),start=new Date(p.from+'T12:00:00'),end=new Date(p.to+'T12:00:00');
    const priorStart=new Date(start),priorEnd=new Date(end);
    if(mode==='year'){priorStart.setFullYear(priorStart.getFullYear()-1);priorEnd.setFullYear(priorEnd.getFullYear()-1);}
    else {
        priorStart.setMonth(priorStart.getMonth()-1,1);
        const last=new Date(end.getFullYear(),end.getMonth(),0).getDate();
        priorEnd.setMonth(priorEnd.getMonth()-1,mode==='previous'?last:Math.min(end.getDate(),last));
    }
    const prev=dashboardMetrics({from:dashboardDate(priorStart),to:dashboardDate(priorEnd)});
    const has=key==='surplus'?prev.invoices.length+prev.expenses.length:prev.payments.length+prev.paid.length;
    if(!has)return '<small class="dm-comparison">No previous-period records</small>';
    const calc=m=>key==='surplus'?m.revenue-m.cost:m.receipts-m.disbursements;
    const diff=calc(current)-calc(prev),before=calc(prev);
    return '<small class="dm-comparison '+(diff>0?'positive':diff<0?'negative':'')+'" title="Previous period: '+safeText(inr(before))+'">'+(diff>0?'+':'')+(before?((diff/Math.abs(before))*100).toFixed(1)+'%':dmCompactValue(diff))+' vs previous period</small>';
}
