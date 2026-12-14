  // Presentation fixtures only. No extraction of the signed-in user's data.
  // Each tuple represents one plan after grouping, not one PO line.
  function sample(sku, name, store, art, parts, rows, owner, msku = sku) {
    const events = rows.map(([date, qty, received, returned = 0, reason = '', status = 'valid'], i) => {
      const count = qty * parts.reduce((s, x) => s + x, 0);
      const key = sku.split('-')[0] + '-' + String(i + 1).padStart(2, '0');
      return {
        date: '2026-' + date, qty, count, received: received ?? count, returned, status, reason,
        plan: 'DEMO-PP-' + key, po: 'DEMO-PO-' + key
      };
    });
    return { key: JSON.stringify([store,sku]), sku, msku, name, store, art, owner, parts, unit: parts.length === 1 && parts[0] === 1 ? '件' : '套', events };
  }
  const samples = [
    sample('ZP-1028-01', '拉链修复器 · 大中小组合', '枫叶店-CA', 'zip', [2], [
      ['10-28', 20], ['11-21', 20, 38, 2], ['11-23', 10], ['12-09', 30]
    ], '运营一组'),
    sample('PF-1023-04', '洗衣机宠物毛发去除器', '北辰店-CA', 'paw', [2, 2], [
      ['10-27', 20], ['11-18', 30], ['12-08', 50]
    ], '运营二组', 'PF-1023-4PK'),
    sample('BG-1007-02', '可折叠帆布收纳包', '海岸店-AU', 'bag', [1], [
      ['09-18', 20], ['10-04', 30], ['10-26', 40], ['11-16', 40], ['12-05', 50, 35]
    ], '运营二组'),
    sample('CL-1007-04', '猫咪安抚项圈 · 4 只装', '橡树店-UK', 'collar', [1], [
      ['10-12', 20], ['11-13', 20]
    ], '运营一组'),
    sample('HK-1106-12', '透明免打孔挂钩', '海岸店-AU', 'hook', [1], [
      ['11-06', 20], ['12-02', 60]
    ], '运营一组'),
    sample('BT-1112-06', '彩色硅胶束线带', '枫叶店-CA', 'tie', [1], [
      ['11-15', 30], ['12-01', 50, 0, 0, '等待付款，尚未确认采购。', 'skip']
    ], '运营二组'),
    sample('CP-1115-02', '陶瓷咖啡杯', '橡树店-UK', 'cup', [1], [
      ['11-16', 24], ['12-12', 48, 0]
    ], '运营一组'),
    sample('ST-1015-20', '星形贴纸 · 多色组合', '北辰店-CA', 'star', [2], [
      ['10-16', 20], ['11-28', 20, 40, 0, '组合装改为单品采购，需核对原销售 SKU 的归属。', 'check']
    ], '运营二组'),
    sample('PL-1012-01', '旅行收纳分装瓶', '海岸店-AU', 'bottle', [1], [
      ['10-14', 30], ['11-29', 40, 40, 0, '采购行与关联计划的店铺不一致，暂不计入。', 'check']
    ], '运营一组')
  ];

  const art = {
    zip: [ '#eef1f7', [0,1,2].map((n) => `<g transform="translate(${8+n*13} ${16-n*3}) rotate(19 5 13)"><rect x="1" width="11" height="12" rx="3" fill="${['#465069','#737f94','#25314b'][n]}"/><rect x="4" y="4" width="5" height="6" rx="1.5" fill="#c7d2e0"/><rect x="3" y="8" width="7" height="20" rx="2.5" stroke="#53627b" stroke-width="2.4" fill="none"/><path d="M4 21h5v5H4z" fill="#56617c"/></g>`).join('')],
    paw: ['#edf8ed', ['#52b493','#ff965b','#ff9959','#47af8b'].map((color,i)=>`<g transform="translate(${15+i%2*22} ${15+Math.floor(i/2)*21}) rotate(${i%2?15:-15})" fill="${color}"><path d="M-10 4Q-6-13 1-7Q11-1 9 7Q7 11 0 8Q-10 12-10 4" /><circle cx="-7" cy="-6" r="3"/><circle cy="-9" r="3"/><circle cx="7" cy="-6" r="3"/><ellipse cy="2" rx="4" ry="3" fill="#fff9"/></g>`).join('')],
    bag: ['#fff3e6','<path d="M18 22V13a8 8 0 0 1 16 0v9" fill="none" stroke="#ad774c" stroke-width="4"/><path d="M10 17h32l4 27H6z" fill="#e7b47a"/><path d="M11 18h26l1 26H7z" fill="#eec995"/><path d="M17 18v26m14-26v26" stroke="#b37648" stroke-width="3"/><rect x="20" y="26" width="8" height="5" fill="#fff5e1"/>'],
    collar: ['#f2effc',[0,1,2,3].map(i=>`<ellipse cx="25" cy="${35-i*6}" rx="16" ry="7" fill="none" stroke="${['#7453c5','#ae8cee','#6946bc','#906ada'][i]}" stroke-width="5"/>`).join('')+'<path d="M32 21h9v6h-9z" fill="#d2bbff"/>'],
    hook: ['#e9f5fb','<rect x="10" y="6" width="32" height="34" rx="7" fill="#c3ddea" stroke="#8bb2d4"/><rect x="14" y="9" width="24" height="26" rx="6" fill="#f7fcff"/><path d="M24 19v17a7 7 0 0 0 14 0v-5" fill="none" stroke="#6686a5" stroke-width="5" stroke-linecap="round"/>'],
    tie: ['#eff5fa',['#ee9a68','#4eaba1','#718bbb'].map((c,i)=>`<rect transform="rotate(35 26 26)" x="${12+i*11}" y="7" width="8" height="38" rx="4" fill="${c}"/><circle transform="rotate(35 26 26)" cx="${16+i*11}" cy="13" r="2" fill="white"/>`).join('')],
    cup: ['#ffefeb','<circle cx="37" cy="26" r="9" fill="none" stroke="#c87b68" stroke-width="5"/><path d="M7 15h29v21q0 6-6 6H13q-6 0-6-6z" fill="#e9a28b"/><ellipse cx="21.5" cy="15" rx="14" ry="5" fill="#bd6d57" stroke="#f8c9ac" stroke-width="3"/>'],
    star: ['#fff3df','<path fill="#ffb944" d="m26 5 6 14 15 1-11 11 3 15-13-8-14 8 4-15-11-11 15-1z"/>'],
    bottle: ['#e7f7f6','<rect x="15" y="12" width="22" height="33" rx="7" fill="#5db1b5"/><rect x="19" y="5" width="14" height="10" rx="2" fill="#2c6e80"/><path d="M15 24h22v12H15z" fill="#fff"/>']
  };
  const thumb = x => `<svg aria-hidden="true" class="pic" viewBox="0 0 52 52" style="background:${art[x.art][0]}">${art[x.art][1]}</svg>`;

  const preview = true;
  const dataLabel='模拟数据';
  const today=()=> '2026-12-14';
const initialRows=()=>samples;
