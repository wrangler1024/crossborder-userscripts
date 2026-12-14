// Counts use one row per store + local SKU. Gaps are event-weighted.
const ratio=(a,b)=>b>0?a/b:null;
const percent=x=>x==null?'—':(100*x).toFixed(2)+'%';
const median=values=>{
  if(!values.length) return null;
  const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return a.length%2?a[i]:(a[i-1]+a[i])/2;
};
function gapsFor(row) {
  const active=new Set(row.active), intervals=[];
  let firstGap=null;
  for(let i=0;i<row.repeats.length;i++) {
    const event=row.repeats[i];
    if(!active.has(event))continue;
    if(i===0) firstGap=days(row.first.date,event.date);
    else intervals.push(days(row.repeats[i-1].date,event.date));
  }
  return {firstGap,intervals};
}
const countries={CA:'加拿大',US:'美国',UK:'英国',GB:'英国',AU:'澳大利亚',AE:'阿联酋',JP:'日本',SA:'沙特',MX:'墨西哥',DE:'德国',FR:'法国',IT:'意大利',ES:'西班牙',NL:'荷兰',IN:'印度',BR:'巴西',SG:'新加坡',SE:'瑞典',PL:'波兰',BE:'比利时',IE:'爱尔兰'};
function siteOf(row) {
  const code=String(row.store).toUpperCase().split('-').reverse().find(s=>Object.hasOwn(countries,s));
  return code==='GB'?'UK':code||'其他';
}
function aggregate(rows) {
  const ok=rows.filter(x=>!x.pending),yes=ok.filter(x=>x.count>0);
  const first=[],gaps=[];let gapSkus=0;
  for(const x of yes) {
    const {firstGap,intervals}=gapsFor(x);
    if(firstGap!==null)first.push(firstGap);
    if(intervals.length)gapSkus++;
    gaps.push(...intervals);
  }
  const sum=k=>yes.reduce((s,x)=>s+x[k],0);
  const multi=yes.filter(x=>x.count>=2).length;
  const transferred=ok.filter(x=>x.transfer);
  return {quantityPending:ok.filter(x=>x.quantityPending).length,confirmed:ok.filter(x=>x.review).length,
    historyPending:rows.filter(x=>x.pending&&x.historyLinks?.length).length,transferCount:transferred.length,transferRepeat:transferred.filter(x=>x.count).length,
    transferPieces:transferred.reduce((s,x)=>s+x.pieces,0),total:rows.length,eligible:ok.length,yes:yes.length,pending:rows.length-ok.length,
    rate:ratio(yes.length,ok.length),allRate:ratio(yes.length,rows.length),coverage:ratio(ok.length,rows.length),
    multi,multiRate:ratio(multi,yes.length),frequency:[1,2,3].map(n=>yes.filter(x=>Math.min(x.count,3)===n).length),
    count:sum('count'),pieces:sum('pieces'),received:sum('received'),returned:sum('returned'),
    first:median(first),firstN:first.length,gap:median(gaps),gapN:gaps.length,gapSkus,
    gapBins:[0,1,2,3].map(i=>gaps.filter(g=>gapBin(g)===i).length)};
}
const gapBin=d=>d<=7?0:d<=14?1:d<=30?2:3;
const gapNames=['0–7 天','8–14 天','15–30 天','31 天以上'];
function breakdown(rows,mode='store',by='yes',direction=-1) {
  const groups=new Map();
  for(const x of rows) {
    const key=mode==='site'?siteOf(x):x.sid||x.store;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(x);
  }
  return [...groups].map(([id,group])=>({
    id,name:mode==='site'?(countries[id]?countries[id]+' · '+id:id):group[0].store,...aggregate(group)
  })).sort((a,b)=>{
    const x=a[by],y=b[by];
    if(x==null||y==null)return Number(x==null)-Number(y==null);
    return (x-y)*direction||b.eligible-a.eligible||a.name.localeCompare(b.name,'zh-CN');
  });
}

const categories={
  former:['历史配对待核','同一链接出现不同本地料号。先核实历史配对有效期和销售单位。'],
  relabel:['跨店采购后换标','核对换标前后的采购归属，换标不直接计返单。'],
  shop:['采购缺少店铺','查原采购计划、采购行和换标记录，确认实际采购店铺。'],
  components:['组件不齐或配比不符','核对各组件计量单位、拆单来源、历史用料及退货。'],
  estimate:['仅有配比推算','核对加工耗料与成品入库。只用现行配比的结果单独查看。'],
  merge:['多计划合并采购','核实多个计划是同一需求拆分，还是独立补货。'],
  unlinked:['采购行缺计划或归属冲突','核对没有计划号的采购行或冲突记录。'],
  shared:['组件共用或关系不明','查实际消耗去向，避免一笔采购同时计给多个组合。'],
  orphan:['完成计划缺有效采购单','查看原单是否作废、重开或未关联。'],
  cancelledOrder:['交易取消但采购单仍有效','核对交易取消原因、采购单状态及是否已重下单。'],
  cancelled:['交易取消但已入库','对照供应商交易、收货和退货出库。'],
  partial:['部分组件全退','核对换货或重买后能否配齐原组合。'],
  history:['缺同店有效首批','核对其他店铺的采购、换标、加工与整批退货情况。'],
  other:['其他待核','核对原始单据及当前账号可见范围。']
};
function reasonCode(row) {
  if(!row.pending)return '';
  if(row.historyLinks?.length)return 'former';
  if(row.audit?.code)return row.audit.code;
  const s=(row.issue||row.events.find(e=>e.status==='check')?.reason||'').split('；')[0];
  if(/缺店铺|店铺归属/.test(s))return 'shop';
  if(/组件不足|配比不一致|配比待核/.test(s))return 'components';
  if(/配比推算/.test(s))return 'estimate';
  if(/归属不唯一|不可见|对应单据不可确认/.test(s))return 'unlinked';
  if(/共用|配比未核实/.test(s))return 'shared';
  if(/计划缺有效/.test(s))return 'orphan';
  if(/交易取消但采购单仍有效/.test(s))return 'cancelledOrder';
  if(/取消/.test(s))return 'cancelled';
  if(/部分明细全退/.test(s))return 'partial';
  if(/首批/.test(s))return 'history';
  return 'other';
}
function pendingGroups(rows) {
  const result=new Map();
  for(const row of rows.filter(x=>x.pending)) {
    const code=reasonCode(row);
    if(!result.has(code)) result.set(code,{code,count:0,stores:new Set(),leads:0});
    const g=result.get(code);
    g.count++;g.stores.add(row.sid||row.store);
    if(row.count)g.leads++;
  }
  return [...result.values()].sort((a,b)=>b.count-a.count);
}
function selectDrill(row,filter) {
  if(!filter)return true;
  const {key,value}=filter;
  switch(key){
    case 'transfer':return !row.pending&&!!row.transfer;
    case 'transferRepeat':return !row.pending&&!!row.transfer&&row.count>0;
    case 'quantity':return !!row.quantityPending;
    case 'confirmed':return !row.pending&&!!row.review;
    case 'former':return row.pending&&!!row.historyLinks?.length;
    case 'site':return siteOf(row)===value;
    case 'store':return (row.sid||row.store)===value;
    case 'reason':return row.pending&&reasonCode(row)===value;
    case 'leads':return row.pending&&row.count>0;
    case 'frequency':return !row.pending&&Math.min(row.count,3)===Number(value);
    case 'gapAll':return !row.pending&&gapsFor(row).intervals.length>0;
    case 'gap':return !row.pending&&gapsFor(row).intervals.some(g=>gapBin(g)===Number(value));
    case 'first':return !row.pending&&gapsFor(row).firstGap!==null;
    case 'multi':return !row.pending&&row.count>=2;
    default:return true;
  }
}
