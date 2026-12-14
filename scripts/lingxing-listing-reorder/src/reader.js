// Native read paths only. No credentials or persistent cache.
function listingContext() {
  const app = document.getElementById('app')?.__vue__;
  for (const bar of document.querySelectorAll('.ak-operate-section')) {
    if (!bar.getClientRects().length) continue;
    for (let e=bar; e; e=e.parentElement) {
      const vm=e.__vue__;
      if (vm?.$options?.name==='ScListing' && typeof vm.getParams==='function' &&
          typeof app?.$gwPost==='function' && typeof app?.$post==='function') {
        const params=JSON.parse(JSON.stringify(vm.getParams()));
        delete params.req_time_sequence;
        if (String(params.status || '1') !== '1') throw Error('请在 Listing 页面选择「在售」或全部状态。');
        return {app, vm, params:{...params, status:1}};
      }
    }
  }
  throw Error('未找到当前 Listing 子体列表，请等页面加载完成后重试。');
}

const textOf = x => String(x ?? '').trim();
const uid = x => Number(x)>0 ? String(x) : '';
const ids = x => Array.isArray(x) ? x.map(textOf).filter(Boolean) : textOf(x).split(/[,，;；\s]+/).filter(Boolean);
const dateOf = x => {
  const d=textOf(x).slice(0,10);
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) ? d : '';
};
function amount(v) {
  if (v==null || v==='' || !Number.isFinite(Number(v)) || Number(v)<0) return null;
  return Number(v);
}
const sources = {
  listing: {
    label:'在售 Listing', path:'/listing-api/api/product/showOnline',
    key:x=>JSON.stringify([x.store_id,x.msku,x.asin,x.fnsku]),
    pick:x=>({fnsku:textOf(x.fnsku),sid:uid(x.store_id),store:textOf(x.seller_name),sku:textOf(x.local_sku),msku:textOf(x.msku),
      pid:uid(x.product_id), asin:textOf(x.asin), name:textOf(x.local_name || x.item_name), owner:textOf(x.principal_realname),
      combo:Number(x.product_type)===2,active:Number(x.status)===1, pic:textOf(x.small_image_url)})
  },
  plan: {
    label:'采购计划看板', path:'/api/purchase_report/planBoard',
    params:{time_type:'1', search_field:'sku',search_value:'',senior_search_list:'[]',range_select:'""'},
    key:x=>x.plan_sn,
    pick:x=>({logId:textOf(x.plan_id),plan:textOf(x.plan_sn),store:textOf(x.seller_name),sid:uid(x.seller_id),sku:textOf(x.sku),pid:uid(x.product_id),
      qty:amount(x.quantity_plan),created:dateOf(x.creator_time),status:Number(x.status),
      links:(x.items||[]).map(item=>({po:textOf(item.purchase_order_sn),id:textOf(item.item_id),sku:textOf(item.sku)}))})
  },
  order: {
    label:'采购单',path:'/api/purchase/orderListsV2',
    params:{sort_type:'desc',sort_field:'create_time',search_field_time:'create_time',max_item_number:200},
    key:x=>x.order_sn,
    pick:x=>{
      if (!Array.isArray(x.item_list) || Number(x.item_num)!==x.item_list.length)
        throw Error('采购单明细未完整返回，已停止统计。');
      return {po:textOf(x.order_sn),status:Number(x.status),label:textOf(x.status_text),sub:textOf(x.sub_status_text),
        date:dateOf(x.order_time),created:dateOf(x.create_time),
        lines:x.item_list.filter(i=>!Number(i.is_delete)&&!Number(i.is_gift)).map(i=>({
          id:textOf(i.id),plans:ids(i.plan_sn),sku:textOf(i.sku),pid:uid(i.product_id),sid:uid(i.sid),
          count:amount(i.quantity_real),received:amount(i.quantity_entry),returned:amount(i.quantity_return),
          first:amount(i.is_first_purchase),combos:(i.combo_product_list||[]).map(c=>textOf(c.combo_sku)).filter(Boolean)
        }))};
    }
  },
  board: {
    label:'采购单看板',size:1000,path:'/api/purchase_report/purchaseOrderBoard',
    params:{display_dimension:'detail',time_type:'1',search_field:'sku',search_value:'',senior_search_list:[],range_select:'[]'},
    key:x=>JSON.stringify([x.purchase_order_sn,x.item_id,x.sku,x.relation_plan,x.seller_id,x.fnsku]),
    pick:x=>({po:textOf(x.purchase_order_sn),items:ids(x.item_id),sku:textOf(x.sku),order:dateOf(x.order_time),orderAt:textOf(x.order_time),
      receipt:dateOf(x.receive_time),plans:ids(x.relation_plan),sid:uid(x.seller_id)})
  }
};


Object.assign(sources,{
  batches:{
    label:'加工入库流水',method:'$get',path:'/api/batch_statement/list',size:1000,
    params:{statement_type_list:'17',search_field:'batch_number',time_filter_field:'operate_time',sort_field:'batch_time',sort_type:'desc'},
    key:x=>textOf(x.batch_state_id||x.batch_no),
    pick:x=>{
      if (!String(x.type).startsWith('17')) throw Error('加工入库筛选异常');
      return {batch:textOf(x.batch_no),sn:textOf(x.order_sn),pid:uid(x.product_id),sku:textOf(x.sku),
        qty:amount(x.good_num),sid:uid(x.store_id),at:textOf(x.batch_time),from:ids(x.source_batch_no),sources:ids(x.source_order_sn),date:dateOf(x.batch_time),plans:ids(x.plan_sn),pos:ids(x.purchase_order_sns)};
    }
  },
  labels:{
    label:'换标入库流水',method:'$get',path:'/api/batch_statement/list',size:1000,
    params:{statement_type_list:'16',search_field:'batch_number',time_filter_field:'operate_time',sort_field:'batch_time',sort_type:'desc'},
    key:x=>textOf(x.batch_state_id||x.batch_no),
    pick:x=>{
      if(!String(x.type).startsWith('16'))throw Error('换标入库筛选异常');
      return {batch:textOf(x.batch_no),sn:textOf(x.order_sn),pid:uid(x.product_id),sku:textOf(x.sku),
        sid:uid(x.store_id),qty:amount(x.good_num),date:dateOf(x.batch_time),plans:ids(x.plan_sn),pos:ids(x.purchase_order_sns),
        type:textOf(x.type),at:textOf(x.batch_time),from:ids(x.source_batch_no),source:ids(x.source_order_sn)};
    }
  },
  dispatches:{
    label:'发货出库流水',method:'$get',path:'/api/batch_statement/list',size:1000,maximum:4000,
    params:{statement_type_list:'37',search_field:'batch_number',time_filter_field:'operate_time',sort_field:'batch_time',sort_type:'desc'},
    key:x=>JSON.stringify([x.batch_state_id,x.order_sn,x.batch_no,x.type,x.product_id,x.store_id,x.good_num,x.qc_num,x.batch_time]),
    pick:x=>{
      if(!String(x.type).startsWith('37')||!x.batch_state_id||!x.batch_no||!x.order_sn||!x.sku)
        throw Error('发货出库流水不完整');
      return ledgerEntry(x);
    }
  },
  outbound:{
    label:'换标出库流水',method:'$get',path:'/api/batch_statement/list',size:1000,
    params:{statement_type_list:'34',search_field:'batch_number',time_filter_field:'operate_time',sort_field:'batch_time',sort_type:'desc'},
    // A split may debit the same original batch more than once on the same order.
    key:x=>JSON.stringify([x.order_sn,x.batch_no,x.type,x.product_id,x.store_id,x.good_num,x.batch_time]),
    pick:x=>{
      if(!String(x.type).startsWith('34'))throw Error('换标出库筛选异常');
      return {batch:textOf(x.batch_no),sn:textOf(x.order_sn),pid:uid(x.product_id),sku:textOf(x.sku),
        sid:uid(x.store_id),qty:Number(x.good_num),type:textOf(x.type),at:textOf(x.batch_time),
        plans:ids(x.plan_sn),pos:ids(x.purchase_order_sns)};
    }
  },
  assembly:{
    label:'加工单',path:'/api/storage_process/lists',flat:true,
    params:{type:1,status:2,sort_field:'create_time',sort_type:'desc',search_field_time:'create_time',search_field:'process_sn',search_value:'',senior_search_list:[]},
    key:x=>x.process_sn,
    pick:x=>({sn:textOf(x.process_sn),complete:Number(x.type)===1&&Number(x.status)===2,
      products:(x.product_list||[]).map(p=>({pid:uid(p.product_id),sku:textOf(p.sku),sid:uid(p.seller_id),qty:amount(p.quantity),
        parts:(p.item_list||[]).map(c=>({pid:uid(c.product_id),sku:textOf(c.sku),sid:uid(c.seller_id),qty:amount(c.quantity_process)}))}))})
  }
});

// One queue across all sources. Paging never changes the native Listing component.
function limiter(signal,limit=5) {
  const queue=[];
  let running=0;
  const drain=()=>{
    while(queue.length&&running<limit){
      const {fn,resolve,reject}=queue.shift();
      if(signal.aborted){reject(signal.reason);continue;}
      running++;
      Promise.resolve().then(()=>{signal.throwIfAborted();return fn();})
        .then(resolve,reject).finally(()=>{running--;drain();});
    }
  };
  return fn=>new Promise((resolve,reject)=>{queue.push({fn,resolve,reject});drain();});
}
async function workers(n,parallel,fn) {
  let next=0,failed=false;
  const values=new Array(n);
  async function run() {
    while(next<n&&!failed) {
      const i=next++;
      try { values[i]=await fn(i); }
      catch(e) { failed=true;throw e; }
    }
  }
  await Promise.all(Array.from({length:Math.min(n,parallel)},run));
  return values;
}
async function readSource(context,type,signal,progress,onFirst) {
  const spec=sources[type], seen=new Set(), size=spec.size||200;
  const params=type==='listing'?context.params:{...spec.params,start_date:'',end_date:''};
  const method=spec.method||(type==='listing'?'$gwPost':'$post');
  const request=context.request||limiter(signal);
  let total,done=0;
  async function page(offset,length) {
    signal.throwIfAborted();
    let result;
    try {
      result=await request(()=>context.app[method](spec.path,{...params,offset,length},{},null,null,
        'reorder-read-'+type+'-'+offset));
    } catch {
      signal.throwIfAborted();
      throw Error(spec.label+'读取失败，请检查登录状态、查看权限或网络后重试。');
    }
    signal.throwIfAborted();
    const data=spec.flat?result:result?.data;
    if (Number(result?.code)!==1 || !Array.isArray(data?.list) || data.total==null ||
        !Number.isSafeInteger(Number(data.total)) || Number(data.total)<0)
      throw Error(spec.label+'返回异常，请检查权限后重试。');
    total ??= Number(data.total);
    if(spec.maximum&&total>spec.maximum)throw Error('改用按商品核对');
    if (total!==Number(data.total)) throw Error(spec.label+'在查询中发生变化，请重新读取。');
    if (data.list.length>Math.min(length,total-offset) || (offset>0 && data.list.length!==Math.min(length,total-offset))
        || (!data.list.length&&total>0)) throw Error(spec.label+'分页不完整，已停止统计。');
    const rows=data.list.map(raw=>{
      const k=spec.key(raw);
      if (!k || seen.has(k)) throw Error(spec.label+'存在重复行或缺失标识，已停止统计。');
      seen.add(k);
      return spec.pick(raw);
    });
    done+=rows.length;
    progress(spec.label,done,total);
    return rows;
  }
  const first=await page(0,size);
  signal.throwIfAborted();
  onFirst?.(first);
  if(first.length===total) return first;
  const stride=first.length, pages=Math.ceil(total/stride);
  if(pages>500) throw Error(spec.label+'数据量超过分页上限。');
  const rest=await workers(pages-1,type==='listing'?4:type==='order'||type==='plan'?3:2,i=>page((i+1)*stride,stride));
  if(done!==total) throw Error(spec.label+'分页不完整，已停止统计。');
  return first.concat(...rest);
}

async function productBatches(context,ids,combo,signal,progress) {
  const request=context.request||limiter(signal);
  let done=0;
  const chunks=await workers(Math.ceil(ids.length/500),2,async n=>{
    const batch=ids.slice(n*500,n*500+500), wanted=new Set(batch);
    signal.throwIfAborted();
    const res=await request(()=>context.app.$post('/api/product/lists',{is_aux:0,is_combo:combo,product_type:[combo?2:1],
      selected_product_ids:batch.join(','),length:500,offset:0},{},null,null,'reorder-product-'+combo+'-'+n));
    signal.throwIfAborted();
    if(Number(res?.code)!==1||!Array.isArray(res.list)||Number(res.total)!==res.list.length)
      throw Error('组合商品清单不完整，已停止统计。');
    const mapped=res.list.map(x=>{
      if(!wanted.delete(uid(x.id))) throw Error('组合商品筛选未生效或重复。');
      if (!combo) return [uid(x.id),(x.comboProducts||[]).map(y=>textOf(y.sku))];
      return {pid:uid(x.id),sku:textOf(x.sku),parts:(x.sonProducts||[]).map(c=>({
        pid:uid(c.id),sku:textOf(c.sku),ratio:amount(c.quantity)
      }))};
    });
    done+=batch.length;
    progress(combo?'组合产品':'核对组件',done,ids.length);
    return mapped;
  });
  return chunks.flat();
}

async function readBundles(context,listing,signal,progress) {
  const productIds=[...new Set(listing.filter(x=>x.active&&x.combo&&x.pid).map(x=>x.pid))];
  const bundles=await productBatches(context,productIds,1,signal,progress);
  const parts=bundles.flatMap(x=>x.parts);
  const children=[...new Set(parts.map(x=>x.pid).filter(Boolean))];
  const parents=new Map(await productBatches(context,children,0,signal,progress));
  for(const part of parts) part.parents=parents.get(part.pid)||[];
  return bundles;
}

async function readAll(context,signal,progress,alreadyListed) {
  // One shared ceiling, including overlapping Listing and procurement pages.
  const ctx={...context,request:limiter(signal,6)};
  const read=type=>readSource(ctx,type,signal,progress);
  let history,dispatches;
  const begin=page=>{
    if(!history&&page.some(x=>x.active&&x.sid&&x.sku)){
      history=Promise.all([read('plan'),read('order'),read('board')]);
      // The listing might still be paginating if a core source rejects.
      history.catch(()=>{});
      if(typeof ctx.app.$get==='function'&&page.filter(x=>x.active&&x.combo).length>=50){
        // Discard the entire optional index on any error. Exact SKU queries
        // remain authoritative for materials and for anything not covered.
        dispatches=read('dispatches').catch(()=>null);
      }
    }
  };
  const listing=alreadyListed || await readSource(ctx,'listing',signal,progress,begin);
  if (!listing.some(x=>x.active&&x.sid&&x.sku)) return {listing,plan:[],order:[],board:[],bundles:[]};
  const hasBundles=listing.some(x=>x.active&&x.combo&&x.pid);
  async function traces() {
    if(!hasBundles) return {batches:[],assembly:[]};
    try {
      const [batches,assembly]=await Promise.all([read('batches'),read('assembly')]);
      if(!batches.length||!assembly.length) throw Error('无可见加工记录');
      return {batches,assembly};
    } catch {
      signal.throwIfAborted();
      return {batches:[],assembly:[],limited:true};
    }
  }
  async function relabels() {
    if(typeof ctx.app.$get!=='function') return {labels:[],noLabels:true};
    const [ins,outs]=await Promise.allSettled([read('labels'),read('outbound')]);
    signal.throwIfAborted();
    const labels=ins.value||[],outbound=outs.value||[];
    return {labels,outbound,noLabels:ins.status==='rejected',noOutbound:outs.status==='rejected'||(labels.length>0&&!outbound.length)};
  }
  begin(listing);
  const [[plan,order,board],extra,bundles,labels,shipped]=await Promise.all([
    history,traces(),readBundles(ctx,listing,signal,progress),relabels(),dispatches
  ]);
  signal.throwIfAborted();
  return {listing,plan,order,board,bundles,...extra,...labels,dispatches:shipped};
}
