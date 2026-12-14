  let items=initialRows(), controller, coverage='', page=1;
  const pageSize=50;
  const id = 'lx-reorder-btn', hostId = 'lx-reorder-dialog';
  const state = { transfer:true,split:true,screen:'summary',dim:'site',orderBy:'yes',orderDir:-1,drill:null, period: 30, store: '', q: '', tab: 'all', sort: 'count', direction: -1, selected: '', help: false };
  const icons = {
    repeat:'M3 9a9 9 0 0 1 15-4l3 3m0-5v5h-5M21 15a9 9 0 0 1-15 4l-3-3m0 5v-5h5',
    box:'m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v10M7.5 4.5l9 5',
    chart:'M4 20v-5m6 5v-8m6 8v-4m5 4V9M3 10l7-6 5 4 6-6m-5 0h5v5',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    alert:'m10.3 4-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0ZM12 10v4m0 3h.01',
    download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 2.9q-1 .4-1 2.1M12 17h.01',
    close:'M6 6l12 12M18 6 6 18', search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM16 16l5 5',
    arrow:'M9 5l7 7-7 7', down:'M6 9l6 6 6-6', sort:'m7 8 5-5 5 5M7 16l5 5 5-5',
    shop:'M4 11v10h16V11M5 3h14l3 6a3.33 3.33 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.33 3.33 0 0 1 2 9l3-6ZM9 21v-6h6v6',
    list:'M4 5h.1M4 12h.1M4 19h.1M9 5h12M9 12h12M9 19h12',
    back:'M20 12H4m7-7-7 7 7 7'
  };
  const icon = (key, size = 16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
  const css = `
    :host { all:initial; color-scheme:light; --ink:#20263e;--soft:#6b728b;--violet:#5e52d6;--line:#e4e6f1;--faint:#f6f7fc;--warm:#ac671d;
      font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; color:var(--ink); }
    *,*::before,*::after{box-sizing:border-box}
    [hidden]{display:none!important}
    dialog{width:min(1440px,96vw);height:min(868px,93vh);max-width:none;max-height:none;border:none;border-radius:15px;margin:auto;padding:0;
      color:inherit;background:#f5f6fb;box-shadow:0 32px 100px #10153150;overflow:hidden;font:inherit;font-variant-numeric:tabular-nums}
    dialog::backdrop{background:rgba(19,23,46,.47);backdrop-filter:blur(2px)}
    dialog[open]{display:flex;flex-direction:column}
    h2,h3,p{margin:0}h2{font-size:20px;letter-spacing:.3px}h3{font-size:15px}
    button,input,select{font:inherit;color:inherit}button,select,summary{cursor:pointer}button{background:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;padding:0;white-space:nowrap}
    button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid #958af7;outline-offset:-2px}
    button:disabled{opacity:.45;cursor:default}svg{flex:none;vertical-align:middle}
    .row,header,footer,.identity,.kpi,.top,.tabbar,summary{display:flex;align-items:center}
    header,footer,.top,summary,.tabbar{justify-content:space-between}
    header{background:linear-gradient(110deg,#1c2244,#30295f 65%,#41316c);padding:15px 23px;color:white;gap:12px}
    header .logo{height:41px;width:41px;border:1px solid #ffffff42;box-shadow:inset 0 0 12px #a799ff20;background:#ffffff0e;display:grid;place-items:center;border-radius:12px;color:#dedaff}
    header .row{gap:12px}header p{font-size:12px;color:#d3d3ef;margin-top:1px}
    header .sample{font-size:12px;font-weight:500;color:#e2e0ff;background:#b4abff21;padding:2px 8px;border-radius:5px;border:1px solid #dad7ff40}
    header button{color:#edecff;font-size:13px;padding:6px 9px;border-radius:6px}
    header button:hover,header button[aria-expanded=true]{background:#ffffff20}
    .close{border:1px solid #ffffff38;padding:6px}
    .filters{padding:13px 21px;background:white;border-bottom:1px solid var(--line);font-size:13px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    .period{padding:3px;background:#f1f2f9;border-radius:8px;display:flex}
    .period button{border-radius:6px;padding:5px 15px;color:#565f78;font-weight:500}
    .period button:hover,.tabbar button:hover,th button:hover{color:var(--violet)}
    .period [aria-pressed=true]{color:white;background:linear-gradient(115deg,#5363dd,#7652d8);box-shadow:0 2px 4px #413aad26}
    .period [aria-pressed=true]:hover{color:white}
    .range,small,footer{font-size:12px;color:var(--soft)}
    .control,.export,.outline{height:35px;border:1px solid #daddEC;border-radius:7px;background:white;padding:0 11px;display:flex;position:relative;align-items:center;gap:8px}
    .control{color:#8389a2}.control:focus-within{border-color:#948bea;box-shadow:0 0 0 2px #6654ce11}
    .control input,.control select{width:100%;border:0;background:none;outline:none;color:var(--ink);padding:0;min-width:0}
    .control input::placeholder{color:#9196ac}
    .control select{appearance:none;position:absolute;inset:0;padding:0 28px 0 34px}
    .store{margin-left:auto;width:161px;justify-content:space-between}.query{width:246px}
    .export{color:#5045bd;border-color:#d1cbf3;font-weight:500}.export:hover,.outline:hover{background:#f2f0ff}
    .help{background:#eeecff;padding:12px 22px;color:#474069;border-bottom:1px solid #d7d3f3;font-size:13px;line-height:1.8;max-height:22vh;overflow:auto}
    .body{display:flex;min-height:0;flex:1;flex-direction:column;padding:16px 20px;gap:15px}
    .metrics{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}
    .kpi,.card{background:white;border-radius:11px;border:1px solid var(--line);box-shadow:0 2px 5px #20284b03}
    .kpi{padding:14px 16px;gap:13px;min-width:0}
    .kpi .symbol{width:39px;height:39px;flex:none;border-radius:12px;background:var(--bg);color:var(--fg);display:grid;place-items:center}
    .kpi span{color:var(--soft);font-size:13px}.kpi b{font-size:26px;line-height:1.3;display:block;font-weight:650;color:var(--ink)}
    .kpi em{font-size:12px;font-style:normal;margin-left:6px;font-weight:400;color:#8489a0}
    .main{display:grid;grid-template-columns:minmax(0,1fr) clamp(354px,29.7%,418px);min-height:0;flex:1;gap:15px}
    .card{min-width:0;overflow:hidden;display:flex;flex-direction:column}
    .tabbar,.top{padding:0 18px;border-bottom:1px solid var(--line);min-height:55px;gap:10px}
    .tabs{display:flex;gap:21px;align-self:stretch}
    .tabs button{font-size:13px;position:relative;color:#626b84}
    .tabs b{font-weight:500;font-size:12px;line-height:19px;padding:0 6px;background:#f0f2f7;border-radius:5px}
    .tabs button[aria-pressed=true]{font-weight:600;color:var(--violet)}
    .tabs button[aria-pressed=true]::after{content:"";position:absolute;bottom:0;left:0;right:0;height:3px;background:#6556dd;border-radius:2px}
    .tabs [aria-pressed=true] b{background:#eeecff}.tabs button[data-tab=check] b{color:var(--warm);background:#fff3dc}
    .table-wrap,.history{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#d7daea transparent}
    .table-wrap{flex:1}.table-wrap:focus-visible{outline:2px solid #a69df2;outline-offset:-2px}
    table{border-collapse:separate;border-spacing:0;table-layout:fixed;width:100%;min-width:757px;font-size:13px;text-align:left}
    th,td{padding:0 9px;border-bottom:1px solid #eceef6;white-space:nowrap;text-align:right}
    th{height:39px;position:sticky;top:0;background:#f8f9fd;color:#626983;font-size:12px;font-weight:500;z-index:1}
    th button{gap:3px;height:36px}th:not([aria-sort=none]) button{color:var(--violet)}
    th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left}
    th:first-child,td:first-child{padding-left:17px;width:28%}th:nth-child(2){width:12%}
    th:nth-child(3){width:11%}th:nth-child(4){width:13%}th:nth-child(5){width:15%}th:last-child{width:33px}
    td{height:63px}td:last-child{padding:0 14px 0 3px;color:#9ba2b7}
    tbody tr{cursor:pointer}tbody tr:hover{background:#f9f9ff}
    tbody tr.current{background:#f0efff}.current td:first-child{box-shadow:inset 3px 0 #6c5ade}.current td:last-child{color:var(--violet)}
    .identity{gap:10px;min-width:0;text-align:left;justify-content:flex-start;width:100%}
    .identity>span{display:block;min-width:0;flex:1}.identity b,.identity small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .identity b{font-weight:550}.identity small{margin-top:3px;font-size:11.5px;letter-spacing:.12px}
    .pic{height:38px;width:38px;border-radius:8px;flex:none;border:1px solid #172c5710}
    td small{display:block;margin-top:2px;font-size:11.5px}
    .freq{color:#5849c7;background:#eeecff;display:inline-flex;padding:2px 9px;border-radius:5px;font-weight:600;font-size:13px;align-items:center}
    .current .freq{background:#e1deff}.freq.zero{background:#f1f3f7;color:#727b92;font-weight:500}
    .warn,.freq.check{color:#9c5915;background:#fff1db}
    .bold{font-weight:600}.muted{color:#8990a5}
    .empty{margin:auto;text-align:center;padding:48px 12px;color:var(--soft);display:grid;justify-items:center;gap:12px}
    .empty strong{color:#484f6a;font-size:15px}
    .history{padding:14px 18px 8px;flex:1}
    .history .identity .pic{width:46px;height:46px;border-radius:10px}
    .history .identity b{font-size:15px}.history .identity small{font-size:12px}
    .stats{margin:12px 0 10px;display:grid;grid-template-columns:repeat(3,1fr);text-align:center;background:#f6f5ff;border-radius:8px;padding:11px 0}
    .stats>div+div{border-left:1px solid #dfdff3}.stats b{font-size:19px;display:block;color:#42398d;margin-top:2px}
    .info{font-size:12px;color:var(--soft);display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
    .info span+span:before{content:"";border-left:1px solid #dddfee;margin-right:8px}
    .history h4{margin:12px 0 8px;font-size:13px;display:flex;justify-content:space-between;align-items:center}
    .history h4 small{font-weight:400}.tag{padding:2px 7px;font-size:12px;border-radius:5px;font-weight:500}
    .tag.soft{background:#f1f0ff;color:#6152c6}.tag.neutral{background:#eff1f7;color:#59637b}
    .event{position:relative;margin-left:5px;padding:0 0 11px 18px;border-left:1px solid #dcddec}
    .event:last-child{border-color:transparent;padding-bottom:0}
    .event:before{content:'';position:absolute;top:5px;left:-5px;width:9px;height:9px;border-radius:100%;background:#9889ef;border:2px solid white;box-shadow:0 0 0 1px #b2a9ee}
    .event.first:before{background:#929bb6;box-shadow:0 0 0 1px #bac0cd}
    .event.recent:before{background:#6554d9;box-shadow:0 0 0 3px #e6e1ff}
    .event.excluded:before{background:#d7933e;box-shadow:0 0 0 1px #f7debc}
    .event summary{gap:7px;font-size:13px;list-style:none}.event summary::-webkit-details-marker{display:none}
    .event summary:hover{color:var(--violet)}
    .event summary b{margin-left:auto;font-size:14px}.event summary svg{color:#868aa6}
    .event[open] summary svg{transform:rotate(180deg)}
    .event p{margin-top:4px;font-size:12px;color:#656e88}
    .event .tag{min-width:68px;text-align:center}.event .track{height:5px;flex:1;min-width:35px;max-width:102px;border-radius:3px;background:#f0eff9;overflow:hidden}
    .event .track i{display:block;background:linear-gradient(90deg,#9e97ef,#7263df);height:100%;border-radius:3px}
    .event.first i{background:#b8bfd0}.event.excluded i{background:#d69b51}
    .event .ids{font-size:12px;border-radius:6px;background:#f7f8fd;padding:6px 10px;color:#535e79;line-height:1.8;margin:6px 0 1px;overflow-wrap:anywhere}
    .event .ids .row{gap:8px}.event .ids .row span{color:#707993}
    .notice{padding:8px 10px;border-radius:7px;background:#fff6e9;color:#946029;font-size:12px;margin-top:10px}
    footer{border-top:1px solid var(--line);padding:10px 21px;background:white;gap:8px}
    footer .row{gap:7px}footer .outline{height:30px;padding:0 19px;color:#454c64}
    .identity .mobile-store,.back{display:none}.go{color:#6554d9}
    @media(max-height:835px),(max-width:1290px){
      header{padding:10px 17px}.filters{padding:9px 15px;gap:8px}.period button{padding:5px 11px}
      .body{padding:12px;gap:11px}.main{gap:11px}.kpi{padding:9px 11px;gap:9px}.kpi b{font-size:22px}
      .metrics{gap:8px}.tabbar,.top{padding:0 14px;min-height:46px}.history{padding:12px 14px}
      .stats{margin:10px 0;padding:8px 0}.event{padding-bottom:9px}td{height:57px}.range{display:none}
      .query{width:211px}.identity{gap:7px}footer{padding:7px 15px}
    }
    @media(max-width:1199px){.main{grid-template-columns:minmax(0,1fr)}.main:not(.drill) aside,.main.drill .left{display:none}.back{display:inline-flex}
      .main.drill .history{width:100%;max-width:690px;margin:0 auto}.kpi .symbol{display:none}.kpi{text-align:center;justify-content:center}
      .query{width:198px}.store{width:145px}.tabbar h3{display:none}.tabbar{justify-content:flex-start}}
    @media(max-width:850px){
      .filters{gap:7px}.store{margin-left:0}.query{flex:1;min-width:150px}.kpi b{font-size:19px}.kpi span{font-size:12px}
      .kpi em{display:none}.kpi{padding:7px 2px}.metrics{gap:5px}.body{padding:8px;gap:8px}.tabs{gap:13px}
      .period button{padding:5px 8px}.tabbar{overflow:auto}header .row{gap:8px}header .logo,footer .row svg{display:none}
      h2{font-size:16px}.sample{font-size:11px!important}header button{font-size:12px;padding:4px}
    }
    @media(max-width:600px){header p,header .help-label,footer .footnote{display:none}.metrics{grid-template-columns:repeat(4,1fr)}.kpi:nth-child(4){display:none}
      .period{flex:1}.period button{flex:1}.store{width:120px}.export{font-size:12px}.tabs{gap:11px}.tabs b{display:none}.history{padding:10px}
      .event .track{display:none}header{padding:11px}.tabbar,.top{min-height:41px}.filters{padding:8px}.main.drill .stats b{font-size:16px}}
    @media(max-width:810px){
      table{min-width:0}th:first-child,td:first-child{width:auto;padding-left:11px}
      tr>:nth-child(2),tr>:nth-child(5),tr>:nth-child(6){display:none}
      .table-wrap .mobile-store{display:block;font-size:10.5px;color:#797f93}
      th:nth-child(3),th:nth-child(4){width:19%}th:last-child{width:22px}
      td:last-child{padding:0 6px 0 0}td{height:71px}th,td{padding:0 4px}
      .table-wrap .identity small{margin:0}.identity .pic{height:32px;width:32px}
      .table-wrap .identity b{font-size:12px}.table-wrap .identity small{font-size:10px}
      .freq{font-size:12px;padding:2px 6px}th button{font-size:11px;gap:1px}
    }
    @media(max-width:510px){
      .filters{display:grid;grid-template-columns:112px 1fr 34px;gap:6px}
      .export span{display:none}.export{padding:0}.control{padding:0 7px}.store{width:100%}.query{min-width:0;width:100%}
      .period{grid-column:1/-1}.filters select{padding:0 20px 0 28px}
      .tabbar h3{display:none}.tabs{width:100%;justify-content:space-between;gap:2px}.tabs b{display:inline-block;padding:0 4px}
      .kpi span{font-size:11px}.kpi b{font-size:17px}.history .identity b{font-size:13px}
      td small{font-size:10px}th:nth-child(3){width:64px}th:nth-child(4){width:68px}
      header .row{gap:5px}header{gap:3px;padding:10px 8px}h2{font-size:15px;letter-spacing:0}
    }
    @media(max-width:370px){.table-wrap .pic{display:none}header .sample{padding:1px 3px;font-size:10px!important}
      .kpi span{font-size:10px}header button{padding:2px}.stats small{font-size:11px}}
    .degraded{padding:7px 20px;background:#fff6dd;color:#995917;font-size:12px}
    .trace{font-size:12px;color:#14785e;background:#e9f7f2;border-radius:6px;padding:7px 9px;margin-top:6px;line-height:1.7}
    .store-title+small.verified{color:#18735e}
    .loading{margin:auto;width:min(470px,90%);text-align:center;background:white;padding:25px;border-radius:12px;border:1px solid var(--line)}
    .loading p{margin:10px 0;color:var(--soft)}.loading .row{font-size:13px;justify-content:space-between;margin:7px 0}
    .loading button{margin:12px auto auto;color:var(--violet)}
    .modes{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
    .transfer-label{color:#14776c;font-weight:550}
    .transfer-card{margin-top:11px;border-radius:8px;padding:10px 12px;background:#e9f7f3;color:#195f58;font-size:12px;line-height:1.9}
    .transfer-card .row{justify-content:space-between;gap:8px}.transfer-card strong{font-size:13px}
    .transfer-card .origin{color:#315f5d;margin-top:4px;border-top:1px solid #c7e6df;padding-top:5px}
    .transfer-card small{color:#356962}
    @media(max-width:1410px){.filters .range{display:none}}
    .infer{display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer}.infer input{accent-color:var(--violet)}
    .pic{object-fit:contain}.store-title{overflow:hidden;display:block;text-overflow:ellipsis}
    .identity .placeholder{display:grid;place-items:center;border-radius:7px;background:#f0f1fa;color:#7f85b3;width:37px;height:37px;flex:none}
    .history,.notice{overflow-wrap:anywhere}.ids span{white-space:nowrap}.event summary{gap:5px}
    .footnote{max-width:52vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .paging{flex:none}.paging .outline{padding:0 9px}
    @media(max-width:940px){.footnote{display:none}.infer{font-size:11px}}
    @media(max-height:600px){footer:has(.paging:not([hidden])){display:flex}}
    @media(max-height:600px){.metrics,header p,footer{display:none}.filters{padding:5px 9px}}
  `;

  const periods = [[30,'近 30 天'], [60,'近 60 天'], [90,'近 90 天'], [0,'累计']];
  const labels = { all:'全部', yes:'有返单', zero:'无返单', check:'待核' };
  const shell = () => `<style>${css}${analyticsStyle}</style>
    <dialog aria-labelledby="lxra-title">
      <header>
        <div class="row"><div class="logo">${icon('repeat',25)}</div>
          <div><div class="row"><h2 id="lxra-title">Listing 返单分析助手</h2><span class="sample">${preview?'原型 · ':''}${dataLabel}</span></div>
          <p><span id="scope">${preview?'在售 SKU 的返单频率与采购明细':'当前筛选全部页 · 在售 SKU'}　·　截至 ${asOf}</span></p></div>
        </div>
        <div class="row">${preview?'':`<button type="button" data-act="reload">${icon('repeat')}重新读取</button>`}<button type="button" data-act="help" aria-controls="rules" aria-expanded="false" aria-label="统计口径">${icon('help',17)}<span class="help-label">统计口径</span></button>
        <button type="button" data-act="close" class="close" title="关闭 (Esc)" aria-label="关闭窗口">${icon('close',18)}</button></div>
      </header>
      <section class="help" id="rules" hidden>
        <strong>分开判定</strong>　有首批和发货佐证、能排除本期新增采购但无法还原历史数量时，纳入返单率分母，数量留空。关闭后整款待核。已结束且无有效单据的计划、整批全退不计。同日同店同 SKU 多计划合并到同一实购行且数量一致只算一次。自动核验仅在本页内存进行，不回写 ERP。<br><strong>返单率</strong>　期内有有效返单的 SKU 数 ÷ 可判定的在售 SKU 数。待核不进分母。另列已确认返单数占全部在售的比例。多次返单占比按期内返单至少两次的款数除以期内返单款数。<br><strong>中位数</strong>　首返用时按本期首次返单的商品，从首批采购下单或转入入库算到首返下单。相邻返单以本期后一次下单为准，前一次可以在期外，每段计一次，首批到首返不计入。无样本显示横线。<br><strong>跨店转入首批</strong>　同一 SKU 的换标出入库、原采购及必要的加工记录均能对应，且转入早于本店首次有效下单，才以最早有效换标入库日为首批。原单归原店，换标不计采购或返单。本店后续的独立有效采购从第 1 次返单开始。关闭可按原口径对比。<br><strong>统计口径</strong>　以店铺和本地销售 SKU 分组，按北京时间下单日统计。首批实际入库后，独立计划的下单日不早于首次收货日才计返单。同计划拆单和拆组件只计一次。作废、1688 待买家付款、全退重买不计。交易取消与有效采购记录冲突时待核。归属不清的 SKU 整行待核，不进入数量和次数统计。<br>
        返单量沿用销售 SKU 的计划单位，采购件数为对应组件的实际下单量。入库、退货分列。最近返单、距今、最近两次返单间隔看完整历史。无返单指所选时间段内为零，可能有更早的返单。下方明细保留首批和区间外记录。${preview?'该离线版仅供演示。':'仅查当前账号可见记录。加工佐证要求已完成加工单、成品入库流水、对应组件采购与店铺能相互验证，按当时耗料折算采购套数。只有当前配比的记录须勾选后才纳入推算。关闭后结果在本页内保留两分钟，重新读取可强制刷新。未配对 Listing 单列排除。待核行不纳入次数和数量。'}${!preview&&indexedReview?' 自动归属须由本账号可见的发货批次与采购记录共同证实。可点「仅用 ERP」切换，比较同一批单据。':''}
      </section>
      <div class="degraded" hidden>加工记录不可用，本次仅确认能直接关联的计划。其他组合商品请核对加工单及批次流水查看权限。</div>
      <section class="loading" role="status" hidden></section>
      <section class="filters">
        <div class="period" role="group" aria-label="统计周期">${periods.map(([n,l])=>`<button data-period="${n}">${l}</button>`).join('')}</div>
        <span class="range"></span>
        <div class="modes">
          ${!preview||items.some(x=>x.transferProof)?'<label class="infer transfer-label"><input type="checkbox" id="transfer" checked>跨店转入首批</label>':''}
          ${preview?'':'<label class="infer"><input type="checkbox" id="infer">含配比推算</label>'}
        </div>
        <label class="control store">${icon('shop')}<select aria-label="选择店铺"><option value="">全部店铺</option></select>${icon('down',14)}</label>
        <label class="control query">${icon('search',17)}<input type="search" placeholder="搜索 SKU、MSKU 或品名" aria-label="搜索 SKU、MSKU 或品名" autocomplete="off"></label>
        <button type="button" class="export" data-act="export" aria-label="导出 CSV" title="导出当前列表 CSV">${icon('download')}<span>导出 CSV</span></button>
      </section>
      <section class="body">
        <div class="review-bar">
          <label class="infer"><input type="checkbox" id="split" checked>返单状态与数量分开判定</label>
          <div class="mini review-slices"></div>
          ${preview?'':`<div class="mini review-tools"><span role="status" id="proof-status"></span>
          <button type="button" id="review-toggle" hidden>仅用 ERP</button></div>`}
        </div>
        <section class="metrics" aria-label="统计概览"></section>
        <div class="view-nav"></div><section class="overview"></section><section class="main" hidden>
          <section class="card left">
            <div class="tabbar"><h3>SKU 返单清单</h3><div class="tabs" role="group" aria-label="返单状态"></div></div>
            <div class="table-wrap"></div>
          </section>
          <aside class="card" aria-label="返单明细">
            <div class="top"><button class="back go" data-act="back">${icon('back')}返回清单</button><h3>返单明细</h3><small>全部历史</small></div>
            <div class="history"></div>
          </aside>
        </section>
      </section>
      <footer><div class="row">${icon('list')}<span class="result" aria-live="polite"></span><span class="footnote"></span></div>
        <div class="row paging" hidden><button class="outline" data-act="prev">上一页</button><span></span><button class="outline" data-act="next">下一页</button></div>
        <button class="outline" data-act="close">关闭</button></footer>
    </dialog>`;

  function view() {
    const needle = state.q.trim().toLowerCase();
    const scope = items.filter(x => (!state.store || (x.sid||x.store) === state.store) &&
      [x.sku,x.msku,x.name,x.asin,x.owner,x.transferProof?.sn,x.transferProof?.sourceStore].some(v => v && v.toLowerCase().includes(needle)));
    const base=scope.map(x=>applyStatus(summarize(x.historyLinks?.length&&!x.issue?
      {...x,issue:'同一链接曾使用不同本地料号，确认包装与配对有效期后再统计'}:x.derived && !state.infer && !x.issue?
      {...x,issue:'只有按当前组件配比推算的历史，暂不纳入统计'}:x,state.period,state.transfer),state.period,state.split));
    const inList = state.drill?base.filter(x=>selectDrill(x,state.drill)):base;
    const counts = {all:inList.length,yes:0,zero:0,check:0};
    for (const row of inList)counts[row.group]++;
    const rows = inList.filter(x => state.tab === 'all' || state.tab === x.group);
    const value = x => x.pending ? null : state.sort === 'date' ? (x.latest ? Date.parse(x.latest.date) : null) : x[state.sort];
    rows.sort((a,b) => {
      const av = value(a), bv = value(b);
      if (av == null || bv == null) return Number(av == null) - Number(bv == null);
      return (av-bv) * state.direction || (a.ago ?? Infinity) - (b.ago ?? Infinity) || a.sku.localeCompare(b.sku);
    });
    return {counts,rows,base};
  }

  const identity = (x, button) => {
    const name = esc(x.name), sku = esc(x.sku);
    const inner = `${thumb(x)}<span><b>${name}</b><small>${sku}</small><small class="mobile-store">${esc(x.store)}</small></span>`;
    return button
      ? `<button type="button" class="identity" data-act="select" title="${name} · ${sku}">${inner}</button>`
      : `<div class="identity" title="${name} · ${sku}">${inner}</div>`;
  };
  const fmt = d => d === null ? '—' : d + ' 天';
  function table(rows) {
    if (!rows.length) return `<div class="empty">${icon('search',32)}<strong>当前条件下没有匹配的 SKU</strong><button class="outline" data-act="reset">清除筛选</button></div>`;
    const th = (key, label, hint) => {
      const selected = state.sort === key;
      const arrow = !selected ? icon('sort',13) : state.direction === 1 ? '↑' : '↓';
      return `<th aria-sort="${selected?(state.direction===1?'ascending':'descending'):'none'}"><button data-sort="${key}" title="${hint}，点击排序">${label} ${arrow}</button></th>`;
    };
    return `<table aria-label="在售 SKU 返单清单"><thead><tr><th>商品 / SKU</th><th>店铺</th>
      ${th('count','返单次数','所选周期内的有效返单次数')}${th('qty','返单量','所选周期内的计划量，按数值排序，注意单位')}
      ${th('date','最近返单','历史最近一次有效返单')}${th('interval','最近间隔','历史最近两次有效返单之间的天数')}<th></th>
      </tr></thead><tbody>${rows.map(x=>`<tr data-sku="${esc(x.sku)}" data-key="${esc(x.key)}">
        <td>${identity(x,true)}</td><td title="${esc(x.store)}"><span class="store-title">${esc(x.store.split('-').slice(0,2).join('-'))}</span>${x.quantityPending?'<small>仅判状态</small>':x.review?'<small class="verified">归属核验</small>':x.transfer?'<small class="verified">跨店转入首批</small>':x.derived?'<small>配比推算</small>':x.traced?'<small class="verified">加工佐证</small>':''}</td>
        <td><span class="freq ${x.group}">${x.pending?'待核':x.count+' 次'}</span></td>
        <td>${x.quantityPending?'<small>数量待核</small>':x.pending ? (x.count?`<small class="go">${x.count} 次线索</small>`:'—') : !x.count ? '—' : `<span class="bold">${x.qty} ${x.unit}</span>${x.unit==='套'?`<small>采购 ${x.pieces} 件</small>`:''}`}</td>
        <td>${!x.pending && x.latest?`${x.latest.date.slice(5)}<small>${x.ago===0?'今天':x.ago+' 天前'}</small>`:'—'}</td>
        <td>${!x.pending && x.interval!==null ? `<span class="bold">${fmt(x.interval)}</span>`:'<span class="muted">—</span>'}</td>
        <td>${icon('arrow',15)}</td></tr>`).join('')}</tbody></table>`;
  }

  function history(x) {
    if (!x) return `<div class="empty">${icon('box',32)}选择商品后查看采购记录</div>`;
    const events = [...x.events].sort((a,b) => b.date.localeCompare(a.date));
    const maxQty = Math.max(...events.map(e=>e.qty), 1);
    const combined = x.unit === '套';
    const unit = combined ? (x.parts.length ? '当前每套 '+x.parts.reduce((a,b)=>a+b,0)+' 件':'组合商品') : '单品采购';
    const period = periods.find(([n])=>state.period===n)[1];
    const kpis = [[period+'返单',x.count+' 次'],[x.active.some(e=>e.process?.converted||e.derived)?'返单折算量':'计划返单量',x.qty+' '+x.unit],['实际采购',x.pieces+' 件']];
    const t=x.transfer;
    const note = x.quantityPending?`<b>本期无返单 · 历史数量待核</b>${esc(x.statusProof.why)}。<br>采购 ${esc(x.statusProof.pos.join('、'))}<br>发货 ${esc(x.statusProof.shipments.join('、'))}<br>${esc(x.issue||'现行配比不能直接还原历史采购数量。')}`:x.pending ? `<b>${categories[reasonCode(x)][0]}</b>${esc(x.audit?.detail || '')} ${esc(x.audit?.code==='relabel'?'当前店铺缺同店首购。':x.issue || '归属待核，暂不计入返单统计。')}<br>${categories[reasonCode(x)][1]}${x.count?' 本期有 '+x.count+' 次返单线索，未计入汇总。':''}` :
      !x.count ? (x.latest ? '本期未返单，以下保留历史记录。':t?'本店尚无转入后的有效采购。':'目前只有首批有效采购。') : '';
    return `${identity(x,false)}
      <div class="info"><span>${esc(x.store)}</span><span>${esc(x.owner)}</span><span>${unit}</span></div>
      ${x.sku!==x.msku?`<small>MSKU　${esc(x.msku)}</small>`:''}
      ${x.review?`<div class="trace">经确认的原店 · ${esc(x.review.source)}<br>${esc(x.review.plan)} ／ ${esc(x.review.po)}<br>发货 ${esc(x.review.shipment)} · 批次 ${esc(x.review.batch)}<br>归属确认于 ${esc(x.review.reviewDate)}，本次只读核对</div>`:''}
      ${x.historyLinks?.length?`<div class="notice"><b>历史配对待核 · 未自动合并</b>同一 MSKU、FNSKU 曾按其他料号发货。${x.historyLinks.map(t=>`<div>${esc(t.sku)} · ${esc(t.po)} → ${esc(t.shipment)}</div>`).join('')}</div>`:''}
      ${x.derived&&!x.pending&&!x.quantityPending?'<div class="notice">含配比推算批次，仅供核对。当前配比无法证明历史成品归属。</div>':''}
      <div class="stats">${kpis.map(([l,v])=>`<div><small>${l}</small><b>${x.pending||x.quantityPending&&l!==kpis[0][0]?'—':v}</b></div>`).join('')}</div>
      ${t?`<div class="transfer-card">
        <div class="row"><strong>跨店转入首批</strong><span>${esc(t.at)} · ${t.qty} ${x.unit}</span></div>
        <div>${esc(t.sourceStore)} → ${esc(x.store)}</div>
        <div class="origin">换标单　${esc(t.sn)}<br>来源批次　${esc(t.from)} → ${esc(t.batch)}<br>
        原采购单　${esc(t.pos.join('、'))}<br>来源计划　${esc(t.plans.join('、'))}<br>
        ${t.origin.startsWith('PT')?'加工单':'来源入库单'}　${esc(t.origin)}</div>
        ${t.moved?`<div>后续换标转出 ${t.moved} ${x.unit} · ${esc(t.outgoing.join('、'))}</div>`:''}
        <small>原采购保留在原店，转入量不计采购。</small>
      </div>`:''}
      ${note?`<div class="notice">${note}</div>`:`<div class="info"><span>已入库 ${x.received} 件</span><span>退货 ${x.returned} 件</span><span>未入库差额 ${x.pieces-x.received-x.returned} 件</span></div>`}
      <h4>采购时间线<small>${events.length} 条记录 · ${x.traced||x.derived?'计划或折算量':'计划量'}（${x.unit}）</small></h4>
      ${events.map((e,i) => {
        if(e.transfer)return `<div class="event first"><div class="row" style="gap:8px"><span>${esc(e.date.slice(2))}</span><span class="tag soft">转入首批</span><strong>${e.qty} ${x.unit}</strong></div><p>${esc(e.transfer.sn)} · 不计返单</p></div>`;
        const first = e === x.first, rank = x.repeats.indexOf(e);
        const excluded = e.status !== 'valid', inRange = x.active.includes(e);
        const label = first ? '首批' : e.status==='check'?'待核':excluded?'未计入':`第 ${rank+1} 次返单`;
        const gap = rank<0 ? '' : rank===0 ? (t?'距转入 ':'距首批 ')+days(x.first.date,e.date)+' 天' : '距上次返单 '+days(x.repeats[rank-1].date,e.date)+' 天';
        const badge = excluded ? 'warn' : inRange ? 'soft' : 'neutral';
        const note = e.reason || [gap, rank>=0 && !inRange?'区间外':'', !excluded && !first && !e.received?'待到货':''].filter(Boolean).join(' · ');
        return `<details class="event ${first?'first':excluded?'excluded':i===0?'recent':''}" ${(e===x.latest || (!x.latest && i===0))?'open':''}>
          <summary><span>${esc(e.date.slice(2))}</span><span class="tag ${badge}">${label}</span><span class="track"><i style="width:${e.qty/maxQty*100}%"></i></span><b>${e.qty} ${x.unit}</b>${icon('down',13)}</summary>
          ${note?`<p>${esc(note)}</p>`:''}${e.derived?'<p>套数按当前组合配比推算</p>':''}
          <div class="ids"><div class="row"><span>计划编号</span>${esc(e.plan)}</div><div class="row"><span>采购单号</span>${esc(e.po)}</div>
          ${!e.receipt?'':`<div>首次收货　${esc(e.receipt)}</div>`}
          ${e.process?`<div class="trace">加工单　${esc(e.process.sn)}<br>入库批次　${esc(e.process.lots)}<br>${e.process.joint?'合并加工，本次分摊':'加工入库'} ${e.process.completed} 套${e.process.converted?' · 采购折算 '+e.qty+' 套':''}</div>`:''}
          ${e.merged?'<div class="trace">同日同店多计划合并至同一采购行，核对数量后计一次。</div>':''}
          ${e.process?.mixed?'<div class="trace">成品与组件按同日同次加工归并，仅计一批。</div>':''}
          ${e.process?.gross?`<div class="trace">加工批次 ${esc(e.process.gross.batch)} · 后续退 ${e.process.gross.returned} 件<br>${esc(e.process.gross.returns.join('、'))}</div>`:''}
          ${(e.lines||[]).map(l=>`<div>${esc(l.sku)} × ${l.count} 件</div>`).join('')}
          ${excluded?'':`<div class="row"><span>采购 ${e.count} 件</span><span>入库 ${e.received} 件</span><span>退货 ${e.returned} 件</span></div>`}</div>
        </details>`;
      }).join('')}`;
  }


  function csvText(lines) {
    const csvCell = raw => {
      let s = String(raw ?? '');
      if (/^\s*[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    return '\uFEFF'+lines.map(line=>line.map(csvCell).join(',')).join('\r\n');
  }
  function csvFor(rows) {
    const header = ['数据类型','统计起日','截至日期','店铺','SKU','MSKU','品名','状态','返单次数','计划返单量','计划单位','返单采购件数','入库件数','退货件数','历史最近返单日期','历史最近间隔天数','识别依据','待核原因','本期返单采购单号','佐证加工单号（历史）','成品入库批次（历史）','本期套数口径','首要待核类别','补充证据','核对建议','本期首返用时（天）','本期相邻返单间隔（天）','待核返单线索次数','跨店转入首批口径','首批类型','首批日期','原采购店铺','原采购计划','原采购单','换标单','来源批次','转入批次','首批转入数量（不计采购）','该批后续换标转出量','后续换标单','来源入库或加工单','状态判定','数量判定','判定依据','历史数量待核原因','佐证发货单','本地确认原店','确认计划号','历史料号提示','分开判定'];
    return csvText([header,...rows.map(x => [
      dataLabel, start(state.period) || '累计', asOf, x.store, x.sku, x.msku, x.name, labels[x.group],
      ...(x.pending ? Array(8).fill('') : [x.count,x.qty,x.unit,x.pieces,x.received,x.returned,x.latest?.date,x.interval ]),x.quantityPending?'仅判状态':x.review&&x.transfer?'确认归属后转入':x.review?'已确认归属':x.transfer?'跨店转入首批':x.derived?'配比推算':x.traced?'加工佐证':x.issue?'未确认':'关联计划',x.issue||'',x.pending?'':x.active.map(e=>e.po).join('、'),
      [...new Set(x.events.map(e=>e.process?.sn).filter(Boolean))].join('、'),
      [...new Set(x.events.map(e=>e.process?.lots).filter(Boolean))].join('、'),
      x.pending||x.unit!=='套'||!x.count?'':x.active.some(e=>e.derived||e.process?.converted)?'含折算':'计划量',
      x.pending?categories[reasonCode(x)][0]:'',x.audit?.detail||'',x.pending?categories[reasonCode(x)][1]:'',
      x.pending?'':gapsFor(x).firstGap,x.pending?'':gapsFor(x).intervals.join('、'),x.pending?x.count:'',
      state.transfer?'开启':'关闭',x.pending?'待核':x.transfer?'跨店转入首批':x.quantityPending?'仅判状态':'本店采购',x.pending?'':x.first?.date,
      x.transfer?.sourceStore,x.transfer?.plans.join('、'),x.transfer?.pos.join('、'),x.transfer?.sn,
      x.transfer?.from,x.transfer?.batch,x.transfer?.qty,x.transfer?.moved,x.transfer?.outgoing.join('、'),x.transfer?.origin,
      x.pending?'待核':x.count?'有返单':'无返单',x.pending?'未判定':x.quantityPending?'历史数量待核':x.derived?'配比推算':'可判定',evidenceLabels(x).join('、'),
      x.quantityPending?x.statusProof.why:'',x.review?.shipment||x.statusProof?.shipments.join('、'),x.review?.source,x.review?.plan,
      x.historyLinks?.map(l=>l.sku+' '+l.shipment).join('、'),state.split?'开启':'关闭'
    ])]);
  }
  function download() {
    const {base,rows}=view();
    const isSummary=state.screen==='summary';
    const detail=state.screen==='issues'?base.filter(x=>x.pending):rows;
    if (!(isSummary?base:detail).length) return;
    const link = document.createElement('a');
    link.download = '返单分析_'+scopeTitles[state.screen]+'_'+dataLabel+'_' + (state.period || '累计') + '_' + asOf + '.csv';
    link.href = URL.createObjectURL(new Blob([isSummary?summaryCsv(base):csvFor(detail)], {type:'text/csv;charset=utf-8'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  let host, root, dialog, trigger, previousFocus;
  const $ = selector => root.querySelector(selector);
  const all = selector => [...root.querySelectorAll(selector)];
  function choose(row) {
    state.selected = row?.key || '';
    for (const tr of all('tr[data-sku]')) {
      const selected = tr.dataset.key === state.selected;
      tr.classList.toggle('current', selected);
      tr.querySelector('button').setAttribute('aria-pressed', String(selected));
    }
    $('.history').innerHTML = history(row);
    $('.history').scrollTop = 0;
  }
  function render() {
    const {counts,rows,base} = view();
    const active = root.activeElement;
    const keepFocus = ['sort','tab'].find(k=>active?.dataset[k]);
    $('.range').textContent = (start(state.period) || '首批') + ' 至 ' + asOf;
    all('[data-period]').forEach(b=>b.setAttribute('aria-pressed', String(+b.dataset.period===state.period)));
    if(renderAnalytics(base,counts.all))return;
    $('.tabbar .tabs').innerHTML = Object.keys(labels).map(key=>`<button data-tab="${key}" aria-pressed="${key===state.tab}">${labels[key]}<b>${counts[key]}</b></button>`).join('');
        const pages=Math.max(1,Math.ceil(rows.length/pageSize));
    page=Math.min(pages,page);
    const visible=rows.slice((page-1)*pageSize,page*pageSize);
    $('.paging').hidden=pages===1;
    $('.paging span').textContent=page+' / '+pages;
    $('[data-act=prev]').disabled=page===1;
    $('[data-act=next]').disabled=page===pages;
    $('.table-wrap').innerHTML = table(visible);
    $('.table-wrap').scrollTop = 0;
    $('.result').textContent = `当前 ${rows.length} / ${counts.all} 款`;
    $('.export').disabled = !rows.length;
    $('.main').classList.remove('drill');
    choose(visible.find(x=>x.key===state.selected) || visible[0]);
    $('.footnote').textContent=coverage || ' · 点击商品行查看明细，展开批次核对单号';
    if (keepFocus) $(`[data-${keepFocus}="${active.dataset[keepFocus]}"]`)?.focus({preventScroll:true});
  }
  function resetList() {
    page=1;
    state.drill=null;
    state.tab = 'all';
    state.selected = '';
    render();
  }
  function click(e) {
    if(handleAnalytics(e))return;
    const button = e.target.closest('button');
    const tr = e.target.closest('tr[data-sku]');
    if (tr) {
      choose(view().rows.find(x=>x.key===tr.dataset.key));
      $('.main').classList.add('drill');
      if ($('.back').offsetWidth) $('.back').focus();
      return;
    }
    if (!button) return;
    const { period, tab, sort, act } = button.dataset;
    if (period) {
      state.period = Number(period);
      resetList();
    } else if (tab) {
      page=1; state.tab = tab; state.selected = ''; render();
    } else if (sort) {
      state.direction = sort === state.sort ? -state.direction : -1;
      page=1; state.sort = sort; state.selected = ''; render();
    } else if (act==='close') close();
    else if (act==='export') download();
    else if (act==='reload') refresh(true);
    else if (act==='prev'||act==='next') {
      page+=act==='next'?1:-1;
      state.selected='';render();
    }
    else if (act==='help') {
      state.help = !state.help;
      $('.help').hidden = !state.help;
      button.setAttribute('aria-expanded', String(state.help));
    } else if (act==='reset') {
      state.store = $('select').value = '';
      state.q = $('input[type=search]').value = '';
      resetList(); $('input[type=search]').focus();
    } else if (act==='back') {
      $('.main').classList.remove('drill');
      $('tr.current button')?.focus();
    }
  }
  function close(restore = true) {
    if (!host) return;
    controller?.abort(); controller=null;
    state.drill=null;state.tab='all';state.screen='summary';page=1;
    if(!preview){displayed=null;items=[];coverage='';state.q=state.store=state.selected='';}
    dialog.close();
    host.remove();
    host = root = dialog = null;
    if (restore && previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
    previousFocus = null;
  }
  function open() {
    if (host?.isConnected) return;
    previousFocus = trigger;
    state.help = false;
    host = document.createElement('div');
    host.id = hostId;
    root = host.attachShadow({mode:'open'});
    root.innerHTML = shell();
    document.body.appendChild(host);
    dialog = $('dialog');
    $('select').value = state.store;
    $('input[type=search]').value = state.q;
    $('select').addEventListener('change', e=>{state.store = e.target.value;resetList();});
    $('input[type=search]').addEventListener('input',e=>{state.q = e.target.value;resetList();});
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    dialog.addEventListener('click',e=>{
      if (e.target === dialog) {
        const b=dialog.getBoundingClientRect();
        if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom) close();
      } else click(e);
    });
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    state.transfer=!!$('#transfer');
    $('#transfer')?.addEventListener('change',e=>{state.transfer=e.target.checked;resetList();});
    bindReview();
    $('#split').checked=state.split;
    $('#split').addEventListener('change',e=>{state.split=e.target.checked;resetList();});
    dialog.showModal();
    if (preview) {
      setStores();render();
      $('[data-period][aria-pressed=true]').focus({preventScroll:true});
    } else {
      state.infer=false;
      $('#infer').addEventListener('change',e=>{state.infer=e.target.checked;resetList();});
      refresh();
    }
  }

  // Vue keeps inactive toolbars in the DOM. Prefer the current visible diagnostic button.
  function mount() {
    if (!(preview && document.documentElement.dataset.reorderDemo==='1') && !isListing(location.pathname)) {
      if(!preview) clearReview();
      close(false); trigger?.remove(); return;
    }
    const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const diag = [...document.querySelectorAll('.ak-operate-section #lx-test-diag-btn')].find(visible);
    const bar = diag?.parentElement || [...document.querySelectorAll('.ak-operate-section')].find(visible);
    if (!bar) { trigger?.remove(); return; }
    if (!trigger) {
      trigger = document.createElement('button');
      trigger.id = id;
      trigger.type = 'button';
      trigger.textContent = '返单分析';
      trigger.title = '按 SKU 查看返单频率、采购数量和批次明细（'+dataLabel+'）';
      trigger.setAttribute('aria-haspopup','dialog');
      trigger.className = 'el-button el-button--default el-button--compact is-round';
      trigger.style.cssText = 'margin-left:8px;font-weight:500;background:linear-gradient(115deg,#4d61db,#7050d8 65%,#8650cc)!important;border-color:transparent!important;color:white!important;box-shadow:0 3px 9px #6552d91c;flex-shrink:0';
      trigger.addEventListener('click', e=>{e.stopPropagation();open();});
    }
    if (diag && diag.nextElementSibling !== trigger) diag.after(trigger);
    else if (trigger.parentElement !== bar) bar.appendChild(trigger);
  }
  const sentinel = Symbol.for(preview?'samforo.listing.reorder.preview':'samforo.listing.reorder.live');
  if (window[sentinel]) return;
  let frame = 0;
  function schedule() {
    if (!frame) frame = requestAnimationFrame(()=>{frame = 0; mount();});
  }
  const invalidate=()=>{if (!preview) { clearReview();close(false); }};
  window.addEventListener('pagehide',invalidate);
  window.addEventListener('storage',invalidateScope);
  function invalidateScope() {
    if(preview||(!recent&&!reviewSession))return;
    try { if(!sameAccount(scopeOf(listingContext()),(recent||reviewSession).scope)) invalidate(); }
    catch {invalidate();}
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.body,{subtree:true,childList:true});
  window.addEventListener('popstate',schedule);
  window.addEventListener('resize',schedule);
  window.navigation?.addEventListener('navigatesuccess',schedule);
  window[sentinel] = () => {
    observer.disconnect(); cancelAnimationFrame(frame);
    window.removeEventListener('pagehide',invalidate);
    window.removeEventListener('storage',invalidateScope);
    if(!preview) clearReview();
    window.removeEventListener('popstate',schedule);
    window.removeEventListener('resize',schedule);
    window.navigation?.removeEventListener('navigatesuccess',schedule);
    close(false); trigger?.remove(); delete window[sentinel];
  };
  mount();
  if (preview && document.documentElement.dataset.reorderDemo==='1') open();