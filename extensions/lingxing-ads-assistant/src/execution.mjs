import {AUTO_TYPES,SITES,MODEL_VERSION,MIN_ACTIVE_STOCK,validSellableStock,assertCreationStock,clean,resolveProfile,validateProduct} from './model.mjs';
import {CREATE_LIMITS,STANDARD_TEMPLATE,TEMPLATE_STRATEGY_LABELS,normalizeTemplate,validateTemplate,computeTemplateFallbackBase} from './templates.mjs';
import {finalPreviewPlans} from './preview.mjs';

export const EXECUTION_VERSION=1;
export const EXECUTION_STATE_LABELS=Object.freeze({checking:'提交前复核',submitting:'提交中',not_sent:'尚未提交',submitted:'后台创建中',unknown:'结果待核实',failed:'创建失败',review:'待人工核对',complete:'已完成',preflight_failed:'预检未通过',ready:'可创建',paused_only:'仅可暂停创建',unchecked:'待检查'});
export const EXECUTION_CHANNEL_LABELS=Object.freeze({AUTO:'自动广告',BROAD:'广泛关键词',EXPANDED_ASIN:'扩展ASIN'});
export const AUTO_EXPRESSIONS=Object.freeze({CLOSE_MATCH:'queryHighRelMatches',LOOSE_MATCH:'queryBroadRelMatches',SUBSTITUTES:'asinSubstituteRelated',COMPLEMENTS:'asinAccessoryRelated'});
const executionClone=value=>JSON.parse(JSON.stringify(value));
const sameAmount=(a,b)=>Number.isFinite(Number(a))&&Math.abs(Number(a)-Number(b))<.000001;
const validEntityId=value=>typeof value==='string'&&/^[1-9]\d*$/.test(value);
const validCreationText=value=>typeof value==='string'&&value===clean(value)&&!/[\u0000-\u001f\u007f]/.test(value);
// Creation accepts "1"/"2"; the native structure readback returns numeric 1/2.
const sameTargetingType=(actual,expected)=>['1','2'].includes(String(actual))&&String(actual)===String(expected);
export function executionKey(item){return JSON.stringify([String(item.profileId),item.campaign.name]);}
export function incompleteChannelGroups(candidates,selectedKeys,checks,entries=[]){
  const byProduct=new Map();
  const channelLabels={AUTO:'自动广告',BROAD:'广泛关键词',EXPANDED_ASIN:'扩展ASIN'};
  for(const item of candidates||[]){
    const key=executionKey(item);
    const check=checks?.find(c=>c.key===key);
    const entry=entries?.find(e=>e.key===key);
    if(!check?.ok||(entry&&!['not_sent','checking'].includes(entry.status)))continue;
    const pid=`${item.profileId}:${item.msku}`;
    if(!byProduct.has(pid))byProduct.set(pid,{profileId:item.profileId,shop:item.shop,msku:item.msku,items:[]});
    byProduct.get(pid).items.push({key,type:item.campaign.type,label:channelLabels[item.campaign.type]||item.campaign.type});
  }
  const alerts=[];
  for(const group of byProduct.values()){
    if(group.items.length<2)continue;
    const chosen=group.items.filter(x=>selectedKeys.has(x.key));
    if(chosen.length>0&&chosen.length<group.items.length){
      const missing=group.items.filter(x=>!selectedKeys.has(x.key));
      alerts.push({
        profileId:group.profileId,
        shop:group.shop,
        msku:group.msku,
        selectedCount:chosen.length,
        totalCount:group.items.length,
        missingKeys:missing.map(x=>x.key),
        missingLabels:missing.map(x=>x.label)
      });
    }
  }
  return alerts;
}
export function completedProductGroups(entries=[]){
  const byProduct=new Map();
  for(const entry of entries||[]){
    if(entry?.status!=='complete'||!entry.item)continue;
    const item=entry.item,pid=`${item.profileId}:${item.msku}`;
    if(!byProduct.has(pid))byProduct.set(pid,{profileId:item.profileId,shop:item.shop,msku:item.msku,campaigns:[]});
    byProduct.get(pid).campaigns.push({name:item.campaign.name,type:item.campaign.type,campaignId:entry.campaignId||null,state:entry.payload?.groups?.[0]?.campaigns?.[0]?.state||entry.creationState||'paused'});
  }
  return [...byProduct.values()];
}
export function extractCampaignBatchTime(name){
  const match=String(name||'').match(/(\d{4}-\d{2}-\d{2}-\d{2}:\d{2}:\d{2})$/);
  return match?match[1]:'';
}
const EXECUTION_ISSUE_RANK=Object.freeze({failed:0,review:1,unknown:2,preflight_failed:3});
export function summarizeExecutionScope({candidates=[],checks=[],entries=[],scope='current',minEnableStock=MIN_ACTIVE_STOCK}={}){
  const currentKeys=new Set((candidates||[]).map(executionKey));
  const entryMap=new Map((entries||[]).filter(e=>e?.key).map(e=>[e.key,e]));
  const checkMap=new Map((checks||[]).filter(c=>c?.key).map(c=>[c.key,c]));
  const effectiveScope=scope==='current'&&currentKeys.size>0?'current':'all';
  const items=effectiveScope==='current'
    ?[...(candidates||[])]
    :[...(candidates||[]),...(entries||[]).filter(e=>e?.item&&!currentKeys.has(e.key)).map(e=>e.item)];
  const rows=items.map(item=>{
    const key=executionKey(item);
    const entry=entryMap.get(key)||null;
    const check=checkMap.get(key)||null;
    const itemMin=item?.template?.risk?.minEnableStock??minEnableStock??MIN_ACTIVE_STOCK;
    const pausedOnly=!validSellableStock(check?.stock)||check.stock<itemMin||(item.stock!==undefined&&item.stock<itemMin);
    let statusKey,category;
    if(entry){
      if(entry.status==='complete'){statusKey='complete';category='complete';}
      else if(['failed','review','unknown'].includes(entry.status)){statusKey=entry.status;category='issue';}
      else if(['submitted','submitting','checking'].includes(entry.status)){statusKey=entry.status;category='pending';}
      else if(entry.status==='not_sent'&&check&&!check.ok){statusKey='preflight_failed';category='issue';}
      else{statusKey=entry.status;category='ready';}
    }else if(check){
      if(!check.ok){statusKey='preflight_failed';category='issue';}
      else{statusKey=pausedOnly?'paused_only':'ready';category='ready';}
    }else{
      statusKey='unchecked';category='ready';
    }
    const statusLabel=EXECUTION_STATE_LABELS[statusKey]||statusKey;
    const channelType=item?.campaign?.type||'';
    const channelLabel=EXECUTION_CHANNEL_LABELS[channelType]||channelType;
    const targetCount=Array.isArray(item?.campaign?.groups?.[0]?.targets)?item.campaign.groups[0].targets.length:0;
    const creationState=entry?.payload?.groups?.[0]?.campaigns?.[0]?.state||entry?.creationState||'';
    const startDate=entry?.payload?.start_date||entry?.startDate||'';
    const message=statusKey==='preflight_failed'?(check?.message||entry?.message||''):(entry?.message||check?.message||'');
    return {
      key,item,entry,check,
      inCurrentBatch:currentKeys.has(key),
      profileId:String(item.profileId||''),
      shop:item.shop||'',
      country:item.country||'',
      currency:item.currency||'',
      msku:item.msku||'',
      asin:item.asin||'',
      channelType,channelLabel,
      campaignName:item.campaign?.name||'',
      budget:item.campaign?.budget,
      targetCount,
      creationState,startDate,
      statusKey,statusLabel,category,
      message,
      campaignId:entry?.campaignId||'',
      adGroupId:entry?.adGroupId||'',
      batchTime:extractCampaignBatchTime(item.campaign?.name),
      startedAt:entry?.startedAt||'',
      updatedAt:entry?.updatedAt||''
    };
  });
  const issueRows=rows.filter(r=>r.category==='issue').sort((a,b)=>(EXECUTION_ISSUE_RANK[a.statusKey]??9)-(EXECUTION_ISSUE_RANK[b.statusKey]??9));
  const completedRows=rows.filter(r=>r.category==='complete');
  const pendingRows=rows.filter(r=>r.category==='pending');
  const readyRows=rows.filter(r=>r.category==='ready');
  const byProduct=new Map();
  for(const row of rows){
    const pid=`${row.profileId}:${row.msku}`;
    if(!byProduct.has(pid))byProduct.set(pid,{profileId:row.profileId,shop:row.shop,country:row.country,msku:row.msku,asin:row.asin,totalCount:0,completeCount:0,issueCount:0,pendingCount:0,readyCount:0,channels:{AUTO:'',BROAD:'',EXPANDED_ASIN:''},issues:[],completedCampaigns:[]});
    const g=byProduct.get(pid);
    g.totalCount++;
    if(row.category==='complete'){g.completeCount++;g.completedCampaigns.push({name:row.campaignName,type:row.channelType,campaignId:row.campaignId||null,state:row.creationState||'paused'});}
    else if(row.category==='issue'){g.issueCount++;g.issues.push({key:row.key,type:row.channelType,label:row.channelLabel,statusKey:row.statusKey,statusLabel:row.statusLabel,message:row.message,campaignName:row.campaignName});}
    else if(row.category==='pending'){g.pendingCount++;}
    else{g.readyCount++;}
    if(Object.hasOwn(g.channels,row.channelType))g.channels[row.channelType]=g.channels[row.channelType]?`${g.channels[row.channelType]} / ${row.statusLabel}`:row.statusLabel;
  }
  const mskuSummaries=[...byProduct.values()].map(g=>({
    ...g,
    issueDetail:g.issues.map(i=>`${i.label}（${i.statusLabel}${i.message?`：${i.message}`:''}）`).join('；')
  })).sort((a,b)=>(b.issueCount>0?1:0)-(a.issueCount>0?1:0)||b.issueCount-a.issueCount||b.pendingCount-a.pendingCount);
  const issueProducts=mskuSummaries.filter(g=>g.issueCount>0);
  const completedProducts=mskuSummaries.filter(g=>g.completeCount>0).map(g=>({profileId:g.profileId,shop:g.shop,msku:g.msku,campaigns:g.completedCampaigns}));
  return {
    scope:effectiveScope,
    rows,issueRows,completedRows,pendingRows,readyRows,
    mskuSummaries,issueProducts,completedProducts,
    counts:{
      total:rows.length,
      complete:completedRows.length,
      issue:issueRows.length,
      failed:issueRows.filter(r=>r.statusKey==='failed').length,
      review:issueRows.filter(r=>r.statusKey==='review').length,
      unknown:issueRows.filter(r=>r.statusKey==='unknown').length,
      preflightFailed:issueRows.filter(r=>r.statusKey==='preflight_failed').length,
      pending:pendingRows.length,
      ready:readyRows.length,
      mskuTotal:mskuSummaries.length,
      mskuWithIssue:issueProducts.length,
      mskuAllComplete:mskuSummaries.filter(g=>g.totalCount>0&&g.completeCount===g.totalCount).length
    }
  };
}
export function creationCandidates(records){
  return finalPreviewPlans(records).flatMap(p=>p.campaigns.map(c=>({model:MODEL_VERSION,profileId:p.profileId,shop:p.shop,country:p.country,currency:p.currency,msku:p.product.msku,asin:p.product.asin,parent:p.product.parent||'',stock:p.product.stock,...(p.template?{template:executionClone(p.template)}:{}),campaign:executionClone(c)})));
}
function resolveItemTemplate(item){
  if(!item?.template)return STANDARD_TEMPLATE;
  const tpl=normalizeTemplate(item.template);
  const errs=validateTemplate(tpl);
  if(errs.length)throw new Error(`模板参数校验未通过：${errs[0]}`);
  return tpl;
}
export function validateCreationItem(item){
  const c=item?.campaign,siteBase=SITES[item?.country],limits=CREATE_LIMITS[item?.country];
  if(!siteBase||item.currency!==siteBase.currency||!validEntityId(item.profileId)||!item.shop||!item.msku||!/^[A-Z0-9]{10}$/.test(item.asin||''))throw new Error('店铺、商品或站点信息不完整');
  const tpl=resolveItemTemplate(item),siteCfg=tpl.sites[item.country];
  // Older execution receipts have no stock snapshot; live stock is still required by preflight.
  if(item.stock!==undefined&&!validSellableStock(item.stock))throw new Error('未取得有效可售库存');
  if(item.model!==MODEL_VERSION||!['AUTO','BROAD','EXPANDED_ASIN'].includes(c?.type))throw new Error('创建模型或广告类型不符');
  const expectedStrategyLabel=TEMPLATE_STRATEGY_LABELS[tpl.strategy]||'动态竞价-只降低';
  const expectedPlacements=tpl.placements||{top:0,rest:0,product:0};
  if(!clean(c.name)||!validCreationText(c.name)||c.name.length>250||!Array.isArray(c.groups)||c.groups.length!==1)throw new Error('活动名称或广告组数量不符合预览模型');
  if(!sameAmount(c.budget,siteCfg.budget)||c.currency!==siteBase.currency||c.bidding!==expectedStrategyLabel||c.audienceAdjustment!==0||['top','rest','product'].some(k=>Number(c.placements?.[k])!==Number(expectedPlacements[k])))throw new Error('预算、策略或加价已偏离确认模型');
  const g=c.groups[0];
  const chKey=c.type==='AUTO'?'auto':c.type==='BROAD'?'keywords':'targets';
  if(!tpl.channels[chKey]?.enabled)throw new Error('所选模板已关闭此广告渠道');
  const expectedDefaultBid=Math.floor(computeTemplateFallbackBase(tpl,item.country,chKey).base*100+1e-8)/100;
  if(!clean(g.name)||!validCreationText(g.name)||g.name.length>250||!validCreationText(item.msku)||!sameAmount(g.defaultBid,expectedDefaultBid)||g.products?.length!==1||g.products[0].msku!==item.msku||g.products[0].asin!==item.asin)throw new Error('广告组默认价或主推商品不一致');
  if(!Array.isArray(g.targets)||!g.targets.length)throw new Error('没有选用投放目标');
  const maxKw=tpl.channels.keywords.maxCount,minTgt=tpl.channels.targets.minCount,maxTgt=tpl.channels.targets.maxCount;
  const kwTooMany=c.type==='BROAD'&&maxKw!==null&&maxKw!==undefined&&g.targets.length>maxKw;
  const tgtOutOfRange=c.type==='EXPANDED_ASIN'&&((minTgt!==null&&minTgt!==undefined&&g.targets.length<minTgt)||(maxTgt!==null&&maxTgt!==undefined&&g.targets.length>maxTgt));
  if((c.type==='AUTO'&&g.targets.length>4)||kwTooMany||tgtOutOfRange)throw new Error('投放目标数量不符合模板要求');
  const kwMatch=tpl.channels.keywords.matchType||'BROAD',targetMatch=tpl.channels.targets.matchType||'asinExpandedFrom';
  const seen=new Set();
  for(const t of g.targets){
    if(t.state!=='enabled'||!Number.isFinite(t.bid)||t.bid<limits.bid[0]||t.bid>limits.bid[1]||!sameAmount(t.bid,Math.round(t.bid*100)/100))throw new Error(`目标竞价不在本站允许范围 ${limits.bid[0]}–${limits.bid[1]} ${siteBase.currency}，请返回预览核对`);
    const valid=c.type==='AUTO'?AUTO_TYPES.includes(t.type)&&t.value==='':c.type==='BROAD'?t.type===kwMatch&&validCreationText(t.value)&&t.value.length>0&&t.value.length<=80:t.type===targetMatch&&/^[A-Z0-9]{10}$/.test(t.value)&&t.value!==item.asin;
    if(!valid)throw new Error('投放类型或目标内容与预览模型不符');
    const key=c.type==='AUTO'?t.type:t.value.toLowerCase();if(seen.has(key))throw new Error('投放目标重复');seen.add(key);
  }
  return item;
}
export function buildCreationPayload(item,{state='paused',startDate}={}){
  validateCreationItem(item);
  const tpl=resolveItemTemplate(item);
  const parsedDate=new Date(startDate+'T00:00:00Z');
  if(!['paused','enabled'].includes(state)||!/^\d{4}-\d{2}-\d{2}$/.test(startDate||'')||!Number.isFinite(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==startDate)throw new Error('请选择有效开始日期和创建状态');
  if(item.stock!==undefined)assertCreationStock(item.stock,state,tpl.risk.minEnableStock);
  const c=item.campaign,g=c.groups[0],auto=c.type==='AUTO',keyword=c.type==='BROAD';
  const kwMatch=tpl.channels.keywords.matchType||'BROAD';
  const targetMatch=tpl.channels.targets.matchType||'asinExpandedFrom';
  const strategy=tpl.strategy||'legacyForSales';
  const targeting=auto?'1':'2',targetType=auto?'':keyword?'KEYWORD':'TARGET';
  const adjustments=[{predicate:'placementTop',percentage:Number(c.placements?.top)||0},{predicate:'placementRestOfSearch',percentage:Number(c.placements?.rest)||0},{predicate:'placementProductPage',percentage:Number(c.placements?.product)||0}];
  const group={negative_keywords:[],keywords:[],negative_targets:[],targets:[],state:'enabled',sponsored_type:'sp',targeting_type:targeting,keyword_name:keyword?'关键词':'',target_type:targetType,match_type:auto?'':keyword?kwMatch:'ASIN',default_bid:String(g.defaultBid),custom_name:g.name};
  if(auto)group.targets=AUTO_TYPES.map(type=>{const selected=g.targets.find(t=>t.type===type);return {expression_type:'auto',state:selected?'enabled':'paused',sponsored_type:'sp',bid:String(selected?.bid??g.defaultBid),expression:[{type:AUTO_EXPRESSIONS[type]}]};});
  else if(keyword)group.keywords=g.targets.map(t=>({state:'enabled',sponsored_type:'sp',keyword_text:t.value,match_type:kwMatch,bid:String(t.bid)}));
  else group.targets=g.targets.map(t=>({state:'enabled',sponsored_type:'sp',bid:String(t.bid),expression:[{type:targetMatch,value:t.value}]}));
  return {profile_id:item.profileId,portfolio_id:0,budget:String(c.budget),start_date:startDate,strategy,default_bid:String(g.defaultBid),build_type:2,ex_option:{type:0,option:[]},adjustments,keyword_match_type_list:[kwMatch],keyword_text_list:{},campaign_name_template:[{index:0,tag:'TAG_CUSTOM',value:c.name}],ad_group_name_template:[{index:0,tag:'TAG_CUSTOM',value:g.name}],groups:[{skus:[{state:'enabled',sku:item.msku,asin:item.asin,sponsored_types:['sp']}],campaigns:[{state,sponsored_type:'sp',campaign_negative_keywords:[],campaign_negative_targets:[],custom_name:c.name,keyword_name:group.keyword_name,target_type:targetType,match_type:'',targeting_type:targeting,strategy,budget:String(c.budget),ad_groups:[group],adjustments}]}]};
}
export async function executionFingerprint(payload,cryptoApi=globalThis.crypto){
  const bytes=await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export function parseSubmission(result){
  // A successful HTTP envelope only means that the group was accepted for background jobs.
  if(result?.code!==1||result.success===false)return {status:'unknown',message:clean(result?.msg||result?.message)||'ERP未确认受理结果，请检查后再处理'};
  if(!Array.isArray(result.data)||result.data.length!==1||String(result.data[0]?.index)!=='0')return {status:'unknown',message:'ERP受理回执格式未能确认，请检查创建结果'};
  const row=result.data[0];
  if(row.code!=='SUCCESS')return {status:'failed',message:clean(row.message||row.msg||row.code)||'ERP返回创建失败，请核对日志'};
  return {status:'submitted',accepted:true,message:'领星已受理，等待后台完成；请检查创建结果',groupUuid:typeof row.group_uuid==='string'?row.group_uuid:null,transactionUuid:typeof row.transaction_uuid==='string'?row.transaction_uuid:null};
}
export async function preflightCreation(items,services,{state='paused',signal,onProgress=()=>{},assertSession=()=>{}}={}){
  const rules=await services.permissions(signal);assertSession();
  const missing=[['new_ad/build/super/index','查看'],['new_ad/build/super/edit','编辑']].filter(([key])=>!rules.includes(key));
  if(missing.length)return items.map(item=>({key:executionKey(item),item,ok:false,message:`当前账号缺少超级结构${missing.map(([,label])=>label).join('、')}权限，请管理员在领星角色功能权限中开通后重新检查`}));
  const profiles=await services.profiles(signal);assertSession();
  const products=new Map(),parents=new Map(),results=[];
  for(const [index,item] of items.entries()){
    if(signal?.aborted)throw new DOMException('已停止检查','AbortError');assertSession();onProgress(index+1,items.length,item);
    let stock;
    try{
      validateCreationItem(item);
      const profile=resolveProfile({site:item.shop},profiles);
      if(profile.profile_id!==item.profileId||profile.country!==item.country||profile.type==='vendor')throw new Error('店铺标识或账号类型已变化，请重新校验商品');
      const key=JSON.stringify([item.profileId,item.msku,item.asin]);
      if(!products.has(key)){
        const record={msku:item.msku,asin:item.asin,parent:item.parent};
        const product=validateProduct(record,profile,await services.products(profile,item.msku,signal));
        const eligibility=await services.eligibility(item,signal),rows=eligibility?.data?.productResponseList;
        const matches=Array.isArray(rows)?rows.filter(p=>p.productDetails?.sku===item.msku&&p.productDetails?.asin===item.asin):[];
        if(matches.length!==1||matches[0].overallStatus!=='ELIGIBLE')throw new Error(matches[0]?.eligibilityStatusList?.map(e=>e.message).filter(Boolean).join('；')||'未能确认商品广告资格');
        products.set(key,product);
        if(product.parent){const parentKey=JSON.stringify([item.profileId,product.parent]);const prev=parents.get(parentKey);if(prev&&prev!==key)throw new Error('本批同父产品存在多个主推子体');parents.set(parentKey,key);}
      }
      const tpl=resolveItemTemplate(item),minStock=tpl.risk.minEnableStock;
      stock=products.get(key).stock;assertCreationStock(stock,state,minStock);
      const existing=await services.findCampaigns(item,signal);assertSession();
      results.push({key:executionKey(item),ok:existing.length===0,item,stock,minEnableStock:minStock,pausedOnly:stock<minStock,message:existing.length?'同名广告活动已存在，已阻止重复创建':stock<minStock?`可售库存${stock}，仅可创建暂停活动；到货后请在领星手动启用`:'库存、资格及名称检查通过',existingIds:existing.map(c=>c.campaign_id)});
    }catch(error){if(signal?.aborted||error.kind==='rate_limit')throw error;results.push({key:executionKey(item),ok:false,item,stock,message:error.message});}
  }
  // If two selected children share a parent, block both, not only the second one.
  for(const result of results){const p=products.get(JSON.stringify([result.item.profileId,result.item.msku,result.item.asin]));if(!p?.parent)continue;const siblings=[...products.entries()].filter(([key,value])=>JSON.parse(key)[0]===result.item.profileId&&value.parent===p.parent);if(siblings.length>1){result.ok=false;result.message='本批同父产品存在多个主推子体';}}
  return results;
}
const LOG_METHOD_LABELS=Object.freeze({createCampaigns:'创建活动',createAdGroups:'创建广告组',createProductAds:'创建商品广告',createKeywords:'创建关键词',createTargets:'创建商品投放',updateTargets:'配置自动投放',createNegativeKeywords:'创建否定关键词',createNegativeTargets:'创建否定投放'});
function extractLogErrorText(value){
  if(!value)return '';
  if(typeof value==='string')return clean(value);
  if(typeof value==='object'){
    for(const key of ['message','msg','error_msg','error_message','err_msg','fail_reason','description','reason','code']){
      const text=clean(value[key]);
      if(text)return text;
    }
  }
  return '';
}
function extractLogTargetLabel(target){
  if(!target||typeof target!=='object')return '';
  if(clean(target.keyword_text))return clean(target.keyword_text);
  if(clean(target.sku))return clean(target.sku);
  if(Array.isArray(target.expression)){
    const expr=target.expression.map(e=>clean(e?.value)||clean(e?.type)).filter(Boolean).join(':');
    if(expr)return expr;
  }
  return clean(target.asin)||'';
}
export function summarizeCreationLogFailure(relevant=[],campaign=null){
  const parts=[];
  for(const row of relevant||[]){
    const stepLabel=LOG_METHOD_LABELS[row?.create_methon]||clean(row?.create_methon)||'创建步骤';
    const allSubs=[...(row?.keywords||[]),...(row?.targets||[]),...(row?.children||[]),...(row?.product_ads||[])];
    const failedSubs=allSubs.filter(t=>t?.error||Number(t?.status)===4);
    if(failedSubs.length){
      const details=[];
      for(const sub of failedSubs.slice(0,3)){
        const label=extractLogTargetLabel(sub);
        const err=extractLogErrorText(sub?.error)||extractLogErrorText(sub);
        if(label&&err)details.push(`「${label}」${err}`);
        else if(label)details.push(`「${label}」失败`);
        else if(err)details.push(err);
      }
      const suffix=failedSubs.length>3?` 等${failedSubs.length}项`:'';
      const head=`${stepLabel}失败（${failedSubs.length}/${allSubs.length}）`;
      parts.push(details.length?`${head}：${details.join('；')}${suffix}`:head);
      continue;
    }
    if(Number(row?.status)===4){
      const rowErr=extractLogErrorText(row?.error)||extractLogErrorText(row);
      parts.push(rowErr?`${stepLabel}失败：${rowErr}`:`${stepLabel}失败`);
    }
  }
  const hasCampaignId=validEntityId(campaign?.campaign_id);
  const tail=hasCampaignId?'；活动已生成，请勿重复新建，请打开领星日志核对':'；请打开领星日志核对';
  if(!parts.length)return hasCampaignId?'领星创建日志包含失败步骤；活动已生成，请勿重复新建，请打开领星日志核对':'领星创建日志包含失败步骤，请打开领星日志核对';
  const joined=parts.join('；');
  const body=joined.length>220?`${joined.slice(0,220)}…`:joined;
  return `${body}${tail}`;
}
function executionTargetKey(t){return t.keyword_text?`${String(t.match_type||'').toUpperCase()}:${t.keyword_text.toLowerCase()}`:(t.expression||[]).map(e=>`${e.type}:${e.value||''}`).join('|');}
export function inspectCreatedGroup(item,payload,group,logs){
  const c=group?.campaigns?.find(x=>x.custom_name===item.campaign.name);
  if(!c||String(group.profile_id)!==item.profileId)return {status:'unknown',message:'尚未找到对应创建结构'};
  const expected=payload.groups[0].campaigns[0],g=c.ad_groups?.find(x=>x.custom_name===expected.ad_groups[0].custom_name),eg=expected.ad_groups[0];
  const relevant=(logs||[]).filter(r=>r.campaign?.custom_name===item.campaign.name||(c.uuid&&String(r.campaign_uuid)===String(c.uuid)));
  if(relevant.some(r=>Number(r.status)===4||[...(r.children||[]),...(r.targets||[]),...(r.keywords||[]),...(r.product_ads||[])].some(t=>t.error||Number(t.status)===4))){
    return {
      status:'failed',
      message:summarizeCreationLogFailure(relevant,c),
      ...(validEntityId(c.campaign_id)?{campaignId:c.campaign_id}:{}),
      ...(validEntityId(g?.ad_group_id)?{adGroupId:g.ad_group_id}:{})
    };
  }
  const hasBase=validEntityId(c.campaign_id)&&validEntityId(g?.ad_group_id);
  const groupLogs=relevant.filter(r=>r.ad_group?.ad_group_id===g?.ad_group_id);
  const productLog=groupLogs.find(r=>r.create_methon==='createProductAds'&&Number(r.status)===1&&r.product_ads?.some(a=>a.sku===item.msku&&a.asin===item.asin&&validEntityId(a.ad_id)));
  const expectedTargets=[...eg.keywords,...eg.targets],actualTargets=[...(g?.keywords||[]),...(g?.targets||[])];
  const loggedTargets=groupLogs.filter(r=>Number(r.status)===1&&!String(r.create_methon).toLowerCase().includes('negative')).flatMap(r=>[...(r.keywords||[]),...(r.targets||[]),...(r.children||[])]);
  const allTargetsCreated=expectedTargets.every(t=>loggedTargets.some(a=>executionTargetKey(a)===executionTargetKey(t)&&validEntityId(t.keyword_text?a.keyword_id:a.target_id)));
  const pending=!hasBase||!productLog||!allTargetsCreated||!relevant.length||relevant.some(r=>Number(r.status)!==1)||Number(group.build_status)!==1;
  if(pending)return {status:'submitted',message:'领星后台仍在创建，稍后检查结果',campaignId:c.campaign_id||null,adGroupId:g?.ad_group_id||null};
  const expectedAdj=new Map((expected.adjustments||[]).map(a=>[a.predicate,Number(a.percentage)||0]));
  const adjMismatch=!Array.isArray(c.adjustments)||c.adjustments.some(a=>Number(a.percentage)!==(expectedAdj.get(a.predicate)??0));
  const mismatch=group.campaigns.length!==1||c.ad_groups.length!==1||group.skus?.length!==1||group.skus[0].sku!==item.msku||group.skus[0].asin!==item.asin||group.skus[0].state!=='enabled'||c.start_date!==payload.start_date||c.sponsored_type!=='sp'||!sameTargetingType(c.targeting_type,expected.targeting_type)||!sameTargetingType(g.targeting_type,eg.targeting_type)||g.match_type!==eg.match_type||!sameAmount(c.budget,expected.budget)||!sameAmount(g.default_bid,eg.default_bid)||c.strategy!==expected.strategy||c.state!==expected.state||g.state!=='enabled'||adjMismatch||(c.shopper_cohort_bidding||[]).some(a=>Number(a.percentage)!==0)||actualTargets.length!==expectedTargets.length||expectedTargets.some(t=>{const matches=actualTargets.filter(a=>executionTargetKey(a)===executionTargetKey(t));return matches.length!==1||matches[0].state!==t.state||!sameAmount(matches[0].bid,t.bid);});
  if(mismatch)return {status:'review',message:'活动已生成，但配置回读与预览不同，请在领星核实',campaignId:c.campaign_id,adGroupId:g.ad_group_id};
  const ids=relevant.flatMap(r=>r.product_ads||[]).filter(a=>a.sku===item.msku&&a.asin===item.asin).map(a=>a.ad_id);
  return {status:'complete',message:expected.state==='paused'?'创建完成，活动已暂停':'创建完成，活动已启用',campaignId:c.campaign_id,adGroupId:g.ad_group_id,adIds:ids};
}
export async function runCreationBatch({entries,services,journal,confirmed=false,assertSession=()=>{},shouldStop=()=>false,onEntry=()=>{},owner,now=()=>new Date().toISOString()}){
  if(!confirmed)throw new Error('请先确认创建清单');
  const results=[];
  for(const entry of entries){
    if(shouldStop())break;assertSession();
    const claim=await journal.claim({...entry,key:executionKey(entry.item),owner,startedAt:now()});
    if(!claim.claimed){const result={...claim.entry,message:'本地已记录此名称的提交，跳过重复发送'};results.push(result);onEntry(result);continue;}
    let saved=claim.entry,stopForRateLimit=false;onEntry(saved);
    try{
      assertSession();
      // Recheck mutable inventory and eligibility immediately before this particular submission.
      const checks=await preflightCreation([entry.item],services,{state:entry.payload?.groups?.[0]?.campaigns?.[0]?.state||'invalid',assertSession});
      if(!checks[0].ok){saved=await journal.update(saved,{status:'not_sent',message:checks[0].message});results.push(saved);onEntry(saved);continue;}
      assertSession();
      if(shouldStop()){saved=await journal.update(saved,{status:'not_sent',message:'已停止，尚未提交'});results.push(saved);onEntry(saved);break;}
      saved=await journal.update(saved,{status:'submitting',message:'正在提交领星，请勿重复操作'});
      const response=await services.submit(entry.item,entry.payload,{confirmed:true});
      saved=await journal.update(saved,parseSubmission(response));
    }catch(error){
      stopForRateLimit=error.kind==='rate_limit';
      const status=saved.status==='submitting'?'unknown':'not_sent';
      try{saved=await journal.update(saved,{status,message:status==='unknown'?`提交结果待核实：${error.message}`:error.message});}catch{saved={...saved,status:'unknown',message:'提交后本地记录未能更新，请检查创建结果，勿重新提交'};}
    }
    results.push(saved);onEntry(saved);
    if(saved.status==='unknown'||stopForRateLimit||shouldStop())break;
  }
  return results;
}
