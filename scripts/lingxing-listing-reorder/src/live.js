const preview=false;
const dataLabel='领星数据 · 只读 0.7.0';
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const thumb = x => {
  const src=/^https:\/\/(m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|image\.distributetop\.com)\//i.test(x.pic)? x.pic : '';
  return src?`<img class="pic" src="${esc(src)}" referrerpolicy="no-referrer" loading="lazy" alt="">`:
    `<span class="placeholder">${icon('box',21)}</span>`;
};

// Cache the reconciled projection, never raw purchase responses. No disk or cross-tab transport.
const ttl=120000;
let recent=null, expiryTimer, reviewSession=null;
function clearReview() { reviewSession=null;dropCache(); }
function verifyReviewScope(scope) {
  if(reviewSession && (!scope.owner||!sameAccount(scope,reviewSession.scope)))clearReview();
}
function dropCache() {
  clearTimeout(expiryTimer);
  recent=null;
}
function scopeOf({app,vm,params}) {
  const state=app.$store?.state, identity=state?.myInfo;
  const {offset,length,...filter}=params;
  const key=JSON.stringify(filter);
  const owner=identity?.uid && identity.zid && state.auth
    ? JSON.stringify([String(identity.zid),String(identity.uid),state.userName,state.auth,state.perm_list])
    : '';
  return {app,vm,owner,key,date:today()};
}
function sameAccount(a,b) {
  return a.app===b.app && a.vm===b.vm && a.owner===b.owner && a.date===b.date;
}
function projectSubset(cache,listing) {
  const key=x=>JSON.stringify([x.sid,x.sku]);
  if(!listing.length||listing.some(x=>!x.active||!x.sku||!x.sid||!x.pid)) return null;
  const keys=new Set(listing.map(key));
  if(keys.size!==listing.length) return null;
  const output=[];
  for(const x of listing) {
    const old=cache.lookup.get(key(x));
    if(!old || old.pid!==x.pid || old.fnsku!==x.fnsku || old.msku!==x.msku || old.asin!==x.asin ||
        old.combo!==x.combo || old.store!==x.store || old.owner!==x.owner) return null;
    output.push({...old,name:x.name,pic:x.pic});
  }
  const direct=cache.result.erpRows?.filter(x=>keys.has(x.key));
  if(direct&&direct.length!==output.length)return null;
  const labels=new Map(output.map(x=>[x.key,x]));
  return {...cache.result,active:output.length,unmatched:0,rows:output,
    erpRows:direct?.map(x=>({...x,name:labels.get(x.key).name,pic:labels.get(x.key).pic}))};
}
function projectRows(snapshot,pack) {
  const verified=projectConfirmed(snapshot,pack);
  const result=reconcile(verified.snapshot);
  explainPending(result.rows,verified.snapshot);
  addStatusProofs(result.rows,verified.snapshot);
  for(const row of result.rows) {
    const check=verified.approved.get(row.key);
    if(check && (check.cross?row.transferProof?.pos.includes(check.po):
       row.events.some(e=>e.status==='valid'&&e.po.split('、').includes(check.po))))row.review=check;
    row.historyLinks=verified.former.get(row.key)||[];
  }
  return result;
}
async function loadLive(signal,progress,force=false) {
  const t=performance.now();
  if(force) dropCache();
  const ctx=listingContext(), scope=scopeOf(ctx);
  verifyReviewScope(scope);
  const fresh=()=>recent && scope.owner && sameAccount(scope,recent.scope) &&
    Date.now()>=recent.at && Date.now()-recent.at<ttl && performance.now()-recent.started<ttl;
  const verify=()=>{
    signal.throwIfAborted();
    const end=scopeOf(listingContext());
    if(!sameAccount(end,scope)||scope.key!==end.key) {
      if(!sameAccount(end,scope))clearReview();else dropCache();
      throw Error('Listing 账号、权限、日期或筛选已变化，请重新读取。');
    }
  };
  const finish=(result,at,mode)=>({...result,at,mode,ms:Math.round(performance.now()-t)});
  let listing;
  if(fresh()) {
    if (scope.key===recent.scope.key) return finish(recent.result,recent.at,'本页缓存');
    // A different filter must be confirmed by the ERP, never inferred from client-side text.
    listing=await readSource(ctx,'listing',signal,progress);
    verify();
    if (fresh()) {
      const subset=projectSubset(recent,listing);
      if (subset) return finish(subset,recent.at,'已刷新在售范围，采购用缓存');
    }
  }
  dropCache();
  const snapshot=await readAll(ctx,signal,progress,listing);
  verify();
  const firstPass=reconcile(snapshot);
  let targets=null,autoFailed=false;
  if(indexedReview){
    try { targets=await matchingTargets(indexedReview,scope,snapshot,firstPass); }
    catch { autoFailed=true; }
    verify();
  }
  const extra=await collectEvidence(ctx,snapshot,firstPass,signal,progress,targets);
  verify();
  const data={...snapshot,...extra};
  let activePack=null;
  if(targets){
    try { activePack=await restoreProofs(targets,data); }
    catch { autoFailed=true; }
    verify();
  }
  const result={...projectRows(data,activePack),limited:!!snapshot.limited,noLabels:!!snapshot.noLabels,noOutbound:!!snapshot.noOutbound,
    autoFailed,evidenceMissing:extra.missing||0};
  if(targets&&!autoFailed){
    result.erpRows=activePack.assignments.length||activePack.links.length?projectRows(data,null).rows:result.rows;
    if(!reviewSession)reviewSession={scope,automatic:true,off:false};
  }
  if(result.active && !result.rows.length) throw Error('当前在售 Listing 都缺少店铺或本地 SKU 配对。');
  if(result.rows.length && (!snapshot.plan.length || !snapshot.order.length || !snapshot.board.length))
    throw Error('采购来源为空，无法确认数据权限。请检查采购单和看板的查看范围。');
  const at=Date.now();
  if(!result.autoFailed && !result.evidenceMissing && !result.limited && (!result.noLabels||typeof ctx.app.$get!=='function') && !result.noOutbound && scope.owner && result.rows.length) {
    recent={result,scope,at,started:performance.now(),lookup:new Map(result.rows.map(x=>[x.key,x]))};
    expiryTimer=setTimeout(dropCache,ttl);
  }
  return finish(result,at,'实时读取');
}
const initialRows=()=>[];
