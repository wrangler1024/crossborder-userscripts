  const DAY = 86400000;
  let asOf = today();
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
  const start = n => n ? new Date(Date.parse(asOf) - (n - 1) * DAY).toISOString().slice(0, 10) : '';
  const last = list => list[list.length - 1];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  const missingFirst='未找到可确认的首批采购，请核对店铺、计划及组合关系';
  function summarize(row, period, includeTransfers=true) {
    const t=includeTransfers && row.transferProof;
    if(t && (!row.issue||row.issue===missingFirst)) {
      const anchor={date:t.date,transfer:t,qty:t.qty,count:0,received:0,returned:0,po:'',plan:'',status:'valid'};
      const purchases=row.events.map(e=>e.beforeReceipt?{...e,status:'valid',reason:''}:e);
      row={...row,transfer:t,issue:'',audit:null,events:[anchor,...purchases]};
    }
    const valid = row.events.filter(e => e.status === 'valid').sort((a, b) => a.date.localeCompare(b.date));
    const [first, ...repeats] = valid;
    const within = e => e.date >= start(period) && e.date <= asOf;
    const active = repeats.filter(within);
    const pending = !first || !!row.issue || row.events.some(e => e.status === 'check');
    const latest = last(repeats);
    const interval = repeats.length > 1 ? days(repeats.at(-2).date, latest.date) : null;
    const sum = key => active.reduce((n, e) => n + e[key], 0);
    return { ...row, first, repeats, latest, interval, active, pending,
      count: active.length, qty: sum('qty'), pieces: sum('count'), received: sum('received'), returned: sum('returned'),
      group: pending ? 'check' : active.length ? 'yes' : 'zero',
      ago: latest ? days(latest.date, asOf) : null };
  }
  const isListing = path => /^\/erp\/listing\/?$/.test(path);
