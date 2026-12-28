export const TEMPLATE_SCHEMA='lingxing-ads-template-v1';
export const TEMPLATE_CATALOG_SCHEMA='lingxing-ads-template-catalog-v1';
export const STANDARD_TEMPLATE_ID='team-standard-v1';
export const PRESETS_URL='https://ads.samforo.icu/userscripts/lingxing-ads-assistant/presets.json';
export const PRESETS_FALLBACK_URL='https://cdn.jsdelivr.net/gh/wrangler1024/crossborder-userscripts@main/scripts/lingxing-ads-assistant/presets.json';
export const PRESETS_RAW_FALLBACK_URL='https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ads-assistant/presets.json';
export const MAX_TEMPLATE_FILE_BYTES=256*1024;
export const MAX_TEMPLATES_STORAGE_BYTES=512*1024;

// SHA-256('lingxing-ads-maintainer-uid-v1:' + uid) for authorized team maintainers.
export const DEFAULT_MAINTAINER_UID_HASHES=Object.freeze([
  'a2dab631886db472fdea9c5c2fd1a79ea13235ab8f52b8d883e7f2a90de896c5',
  '495487eb9b8734576a1d541610a3c41dee4a34d0f510539566adc58cd74853c1',
  '2b38f391d46c138d7b2b29ffd037e4963324acc80fa17c29845a411e5303e45b',
  '01a3bd3b8f55e0a2b823061a1ab3f4bbb6e57bfb9fb536c9d1a90908caacd57e'
]);

export const TEMPLATE_SITE_ORDER=Object.freeze(['CA','AU','AE','UK']);
// Native Lingxing SP seller form bounds inspected on 2026-11-10.
export const CREATE_LIMITS=Object.freeze({
  CA:{bid:[.02,1000],budget:[1,1000000]},
  AU:{bid:[.02,1410],budget:[1.4,1500000]},
  AE:{bid:[.1,3670],budget:[4,3700000]},
  UK:{bid:[.02,1000],budget:[1,1000000]}
});
export const TEMPLATE_CURRENCIES=Object.freeze({CA:'CAD',AU:'AUD',AE:'AED',UK:'GBP'});
export const TEMPLATE_STRATEGY_LABELS=Object.freeze({
  legacyForSales:'动态竞价-只降低',
  autoForSales:'动态竞价-提高和降低',
  manual:'固定竞价'
});
export const TEMPLATE_API_STRATEGIES=Object.freeze({
  legacyForSales:'LEGACY_FOR_SALES',
  autoForSales:'AUTO_FOR_SALES',
  manual:'MANUAL'
});
export const TEMPLATE_KW_MATCH_LABELS=Object.freeze({
  BROAD:'广泛匹配',
  PHRASE:'词组匹配',
  EXACT:'精准匹配'
});
export const TEMPLATE_KW_BID_EXPR=Object.freeze({
  BROAD:'KEYWORD_BROAD_MATCH',
  PHRASE:'KEYWORD_PHRASE_MATCH',
  EXACT:'KEYWORD_EXACT_MATCH'
});
export const TEMPLATE_TARGET_MATCH_LABELS=Object.freeze({
  asinExpandedFrom:'扩展定位',
  asinSameAs:'精准定位'
});

const tplClone=value=>JSON.parse(JSON.stringify(value));
const tplClean=value=>String(value??'').trim();
const tplRound2Down=value=>Math.floor(Number(value)*100+1e-8)/100;
const tplNum=(value,fallback)=>{const n=Number(value);return Number.isFinite(n)?n:fallback;};
const tplOptionalInt=(value,fallback)=>{
  if(value===undefined)return fallback;
  if(value===null||tplClean(value)==='')return null;
  const n=Number(value);
  return Number.isFinite(n)?Math.round(n):NaN;
};
export function formatTemplateTargetRange(minCount,maxCount){
  if(minCount===null&&maxCount===null)return '不限制';
  if(minCount===null)return `最多${maxCount}个`;
  if(maxCount===null)return `最少${minCount}个`;
  return `${minCount}–${maxCount}个`;
}

export function createStandardTemplate(){
  return {
    id:STANDARD_TEMPLATE_ID,
    name:'团队标准模板 · 精铺首轮测款',
    version:'v1.0',
    source:'official',
    locked:true,
    owner:'团队标准基线',
    updatedAt:'2026-12-28',
    expiresAt:'',
    description:'沿用现行精铺首轮测款标准口径：CA 4 / AU 4 / AE 10 / UK 2；有建议下限时紧密/同类/手动×90%、宽泛/关联×75%；缺建议价按日预算÷10（宽泛/关联×85%）；只降低、广告位加价0%、启用库存≥10件。',
    strategy:'legacyForSales',
    placements:{top:0,rest:0,product:0},
    channels:{
      auto:{enabled:true,suffix:'自动'},
      keywords:{enabled:true,matchType:'BROAD',maxCount:5,suffix:'手动-关键词'},
      targets:{enabled:true,matchType:'asinExpandedFrom',minCount:3,maxCount:5,suffix:'手动-商品投放'}
    },
    bidRules:{
      autoCloseSubMult:0.9,
      autoLooseCompMult:0.75,
      autoLooseCompFallbackMult:0.85,
      keywordMult:0.9,
      targetMult:0.9
    },
    risk:{
      defaultState:'paused',
      minEnableStock:10
    },
    sites:{
      CA:{budget:4,maxBid:0.65,fallbackMode:'budget_div',fallbackDivisor:10,fallbackFixed:0.4,kwFallbackDivisor:10,kwFallbackFixed:0.4},
      AU:{budget:4,maxBid:0.65,fallbackMode:'budget_div',fallbackDivisor:10,fallbackFixed:0.4,kwFallbackDivisor:10,kwFallbackFixed:0.4},
      AE:{budget:10,maxBid:1.6,fallbackMode:'budget_div',fallbackDivisor:10,fallbackFixed:1,kwFallbackDivisor:10,kwFallbackFixed:1},
      UK:{budget:2,maxBid:0.35,fallbackMode:'budget_div',fallbackDivisor:10,fallbackFixed:0.2,kwFallbackDivisor:10,kwFallbackFixed:0.2}
    }
  };
}

export const STANDARD_TEMPLATE=Object.freeze(createStandardTemplate());

export function normalizeTemplate(raw,{source,locked}={}){
  const base=createStandardTemplate();
  if(!raw||typeof raw!=='object')return base;
  const out=tplClone(base);
  if(tplClean(raw.id))out.id=tplClean(raw.id).slice(0,80);
  if(raw.name!==undefined)out.name=tplClean(raw.name).slice(0,80);
  if(raw.version!==undefined)out.version=tplClean(raw.version).slice(0,32)||'v1.0';
  if(source!==undefined)out.source=source;
  else if(['official','team','imported','draft'].includes(raw.source))out.source=raw.source;
  if(locked!==undefined)out.locked=!!locked;
  else if(typeof raw.locked==='boolean')out.locked=raw.locked;
  if(out.id===STANDARD_TEMPLATE_ID){out.source='official';out.locked=true;}
  if(raw.owner!==undefined)out.owner=tplClean(raw.owner).slice(0,60);
  if(raw.updatedAt!==undefined)out.updatedAt=tplClean(raw.updatedAt).slice(0,32);
  if(raw.expiresAt!==undefined)out.expiresAt=tplClean(raw.expiresAt).slice(0,32);
  if(raw.description!==undefined)out.description=tplClean(raw.description).slice(0,400);
  if(raw.strategy!==undefined)out.strategy=tplClean(raw.strategy);
  if(raw.placements&&typeof raw.placements==='object'){
    out.placements={
      top:tplNum(raw.placements.top,base.placements.top),
      rest:tplNum(raw.placements.rest,base.placements.rest),
      product:tplNum(raw.placements.product,base.placements.product)
    };
  }
  if(raw.channels&&typeof raw.channels==='object'){
    if(raw.channels.auto&&typeof raw.channels.auto==='object'){
      out.channels.auto={
        enabled:raw.channels.auto.enabled!==false,
        suffix:tplClean(raw.channels.auto.suffix||base.channels.auto.suffix).slice(0,40)
      };
    }
    if(raw.channels.keywords&&typeof raw.channels.keywords==='object'){
      out.channels.keywords={
        enabled:raw.channels.keywords.enabled!==false,
        matchType:tplClean(raw.channels.keywords.matchType||base.channels.keywords.matchType),
        maxCount:tplOptionalInt(raw.channels.keywords.maxCount,base.channels.keywords.maxCount),
        suffix:tplClean(raw.channels.keywords.suffix||base.channels.keywords.suffix).slice(0,40)
      };
    }
    if(raw.channels.targets&&typeof raw.channels.targets==='object'){
      out.channels.targets={
        enabled:raw.channels.targets.enabled!==false,
        matchType:tplClean(raw.channels.targets.matchType||base.channels.targets.matchType),
        minCount:tplOptionalInt(raw.channels.targets.minCount,base.channels.targets.minCount),
        maxCount:tplOptionalInt(raw.channels.targets.maxCount,base.channels.targets.maxCount),
        suffix:tplClean(raw.channels.targets.suffix||base.channels.targets.suffix).slice(0,40)
      };
    }
  }
  if(raw.bidRules&&typeof raw.bidRules==='object'){
    out.bidRules={
      autoCloseSubMult:tplNum(raw.bidRules.autoCloseSubMult,base.bidRules.autoCloseSubMult),
      autoLooseCompMult:tplNum(raw.bidRules.autoLooseCompMult,base.bidRules.autoLooseCompMult),
      autoLooseCompFallbackMult:tplNum(raw.bidRules.autoLooseCompFallbackMult,base.bidRules.autoLooseCompFallbackMult),
      keywordMult:tplNum(raw.bidRules.keywordMult,base.bidRules.keywordMult),
      targetMult:tplNum(raw.bidRules.targetMult,base.bidRules.targetMult)
    };
  }
  if(raw.risk&&typeof raw.risk==='object'){
    out.risk={
      defaultState:['paused','enabled'].includes(raw.risk.defaultState)?raw.risk.defaultState:base.risk.defaultState,
      minEnableStock:Math.round(tplNum(raw.risk.minEnableStock,base.risk.minEnableStock))
    };
  }
  if(raw.sites&&typeof raw.sites==='object'){
    for(const code of TEMPLATE_SITE_ORDER){
      const src=raw.sites[code],def=base.sites[code];
      if(!src||typeof src!=='object')continue;
      const budget=tplNum(src.budget,def.budget);
      const fallbackDivisor=tplNum(src.fallbackDivisor,def.fallbackDivisor);
      const kwFallbackDivisor=tplNum(src.kwFallbackDivisor,fallbackDivisor);
      const fallbackFixed=tplNum(src.fallbackFixed,Number((budget/10).toFixed(2)));
      const kwFallbackFixed=tplNum(src.kwFallbackFixed,fallbackFixed);
      out.sites[code]={
        budget,
        maxBid:tplNum(src.maxBid,def.maxBid),
        fallbackMode:src.fallbackMode==='fixed'?'fixed':'budget_div',
        fallbackDivisor,
        fallbackFixed,
        kwFallbackDivisor,
        kwFallbackFixed
      };
    }
  }
  return out;
}

export function computeTemplateFallbackBase(tpl,siteCountry,channelKey){
  const t=tpl||STANDARD_TEMPLATE;
  const s=t.sites?.[siteCountry];
  if(!s)throw new Error(`模板缺少站点配置：${siteCountry}`);
  if(channelKey==='keywords'){
    if(s.fallbackMode==='fixed'){
      const v=Number(s.kwFallbackFixed);
      return {base:v,label:`固定备用 ${v.toFixed(2)}`};
    }
    const div=Number(s.kwFallbackDivisor||s.fallbackDivisor||10);
    return {base:s.budget/div,label:`日预算÷${div}`};
  }
  if(s.fallbackMode==='fixed'){
    const v=Number(s.fallbackFixed);
    return {base:v,label:`固定备用 ${v.toFixed(2)}`};
  }
  const div=Number(s.fallbackDivisor||10);
  return {base:s.budget/div,label:`日预算÷${div}`};
}

export function validateTemplate(tpl){
  const errs=[];
  if(!tpl||typeof tpl!=='object')return ['模板数据结构无效'];
  if(!tplClean(tpl.id))errs.push('模板标识不能为空');
  if(!tplClean(tpl.name))errs.push('模板名称不能为空');
  if(!Object.hasOwn(TEMPLATE_STRATEGY_LABELS,tpl.strategy))errs.push('竞价策略无效');
  for(const [k,label] of [['top','搜索结果顶部加价'],['rest','其余搜索位置加价'],['product','商品页面加价']]){
    const v=Number(tpl.placements?.[k]);
    if(!Number.isInteger(v)||v<0||v>900)errs.push(`${label}需为0–900的整数百分比`);
  }
  const ch=tpl.channels||{};
  if(!ch.auto?.enabled&&!ch.keywords?.enabled&&!ch.targets?.enabled)errs.push('至少需要开启一个广告渠道');
  if(!tplClean(ch.auto?.suffix)||/[\u0000-\u001f\u007f]/.test(ch.auto.suffix))errs.push('自动广告命名后缀无效');
  if(!tplClean(ch.keywords?.suffix)||/[\u0000-\u001f\u007f]/.test(ch.keywords.suffix))errs.push('关键词活动命名后缀无效');
  if(!tplClean(ch.targets?.suffix)||/[\u0000-\u001f\u007f]/.test(ch.targets.suffix))errs.push('商品投放命名后缀无效');
  if(!Object.hasOwn(TEMPLATE_KW_MATCH_LABELS,ch.keywords?.matchType))errs.push('关键词匹配方式无效');
  if(!Object.hasOwn(TEMPLATE_TARGET_MATCH_LABELS,ch.targets?.matchType))errs.push('商品定位方式无效');
  const kwMax=ch.keywords?.maxCount;
  if(kwMax!==null&&(!Number.isInteger(kwMax)||kwMax<1||kwMax>500))errs.push('关键词数量上限需留空（不限制）或为1–500的整数');
  const tgtMin=ch.targets?.minCount,tgtMax=ch.targets?.maxCount;
  if(tgtMin!==null&&(!Number.isInteger(tgtMin)||tgtMin<1||tgtMin>500))errs.push('定位ASIN最少数量需留空（不限制）或为1–500的整数');
  if(tgtMax!==null&&(!Number.isInteger(tgtMax)||tgtMax<1||tgtMax>500))errs.push('定位ASIN最多数量需留空（不限制）或为1–500的整数');
  if(tgtMin!==null&&tgtMax!==null&&tgtMax<tgtMin)errs.push('定位ASIN最多数量不能小于最少数量');
  for(const [k,label,min,max] of [
    ['autoCloseSubMult','自动紧密/同类建议价倍率',0.3,1.5],
    ['autoLooseCompMult','自动宽泛/关联建议价倍率',0.3,1.5],
    ['autoLooseCompFallbackMult','自动宽泛/关联缺价梯度',0.3,1.2],
    ['keywordMult','关键词建议价倍率',0.3,1.5],
    ['targetMult','商品定位建议价倍率',0.3,1.5]
  ]){
    const v=Number(tpl.bidRules?.[k]);
    if(!Number.isFinite(v)||v<min||v>max)errs.push(`${label}需在${Math.round(min*100)}%–${Math.round(max*100)}%之间`);
  }
  const minStock=Number(tpl.risk?.minEnableStock);
  if(!Number.isInteger(minStock)||minStock<1||minStock>500)errs.push('允许直接启用的最低可售库存需为1–500的整数');
  for(const code of TEMPLATE_SITE_ORDER){
    const s=tpl.sites?.[code],lim=CREATE_LIMITS[code],cur=TEMPLATE_CURRENCIES[code];
    if(!s||typeof s!=='object'){errs.push(`缺少${code}站点配置`);continue;}
    if(!Number.isFinite(s.budget)||s.budget<lim.budget[0]||s.budget>lim.budget[1])errs.push(`${code}日预算需在${cur} ${lim.budget[0]}–${lim.budget[1]}之间`);
    if(!Number.isFinite(s.maxBid)||s.maxBid<lim.bid[0]||s.maxBid>lim.bid[1])errs.push(`${code}安全竞价上限需在${cur} ${lim.bid[0]}–${lim.bid[1]}之间`);
    if(!['budget_div','fixed'].includes(s.fallbackMode))errs.push(`${code}缺建议价模式无效`);
    if(s.fallbackMode==='budget_div'){
      if(!Number.isFinite(s.fallbackDivisor)||s.fallbackDivisor<2||s.fallbackDivisor>50||!Number.isFinite(s.kwFallbackDivisor)||s.kwFallbackDivisor<2||s.kwFallbackDivisor>50){
        errs.push(`${code}缺建议价除数（日预算÷N）需在2–50之间`);
      }else{
        const minFb=tplRound2Down(Math.min((s.budget/s.fallbackDivisor)*(tpl.bidRules?.autoLooseCompFallbackMult??0.85),s.budget/s.kwFallbackDivisor));
        if(minFb<lim.bid[0])errs.push(`${code}算出的最低备用价(${minFb.toFixed(2)})低于平台下限 ${cur} ${lim.bid[0]}`);
      }
    }else{
      const minFb=tplRound2Down(Math.min(Number(s.fallbackFixed)*(tpl.bidRules?.autoLooseCompFallbackMult??0.85),Number(s.kwFallbackFixed)));
      if(!Number.isFinite(s.fallbackFixed)||!Number.isFinite(s.kwFallbackFixed)||minFb<lim.bid[0]||s.fallbackFixed>lim.bid[1]||s.kwFallbackFixed>lim.bid[1]){
        errs.push(`${code}固定备用价超出平台允许范围 ${cur} ${lim.bid[0]}–${lim.bid[1]}`);
      }
    }
  }
  return errs;
}

export function diffTemplate(tpl,focusSite=null){
  const std=STANDARD_TEMPLATE;
  if(!tpl||tpl.id===std.id)return [];
  const diffs=[];
  if(tpl.strategy!==std.strategy)diffs.push({label:'竞价策略',from:TEMPLATE_STRATEGY_LABELS[std.strategy],to:TEMPLATE_STRATEGY_LABELS[tpl.strategy]||tpl.strategy});
  for(const [k,name] of [['top','搜索顶部加价'],['rest','其余位置加价'],['product','商品页加价']]){
    if(Number(tpl.placements?.[k])!==Number(std.placements[k]))diffs.push({label:name,from:`${std.placements[k]}%`,to:`+${tpl.placements[k]}%`});
  }
  if(tpl.channels?.auto?.enabled!==std.channels.auto.enabled)diffs.push({label:'自动广告渠道',from:'开启',to:tpl.channels.auto.enabled?'开启':'关闭'});
  if(tpl.channels?.keywords?.enabled!==std.channels.keywords.enabled){
    diffs.push({label:'关键词渠道',from:'开启',to:tpl.channels.keywords.enabled?'开启':'关闭'});
  }else{
    if(tpl.channels?.keywords?.matchType!==std.channels.keywords.matchType){
      diffs.push({label:'关键词匹配',from:TEMPLATE_KW_MATCH_LABELS[std.channels.keywords.matchType],to:TEMPLATE_KW_MATCH_LABELS[tpl.channels.keywords.matchType]});
    }
    if((tpl.channels?.keywords?.maxCount??null)!==(std.channels.keywords.maxCount??null)){
      const kwFmt=v=>v===null?'不限制':`${v}个`;
      diffs.push({label:'关键词数量上限',from:kwFmt(std.channels.keywords.maxCount),to:kwFmt(tpl.channels.keywords.maxCount)});
    }
  }
  if(tpl.channels?.targets?.enabled!==std.channels.targets.enabled){
    diffs.push({label:'商品定位渠道',from:'开启',to:tpl.channels.targets.enabled?'开启':'关闭'});
  }else{
    if(tpl.channels?.targets?.matchType!==std.channels.targets.matchType){
      diffs.push({label:'商品定位方式',from:TEMPLATE_TARGET_MATCH_LABELS[std.channels.targets.matchType],to:TEMPLATE_TARGET_MATCH_LABELS[tpl.channels.targets.matchType]});
    }
    if((tpl.channels?.targets?.minCount??null)!==(std.channels.targets.minCount??null)||(tpl.channels?.targets?.maxCount??null)!==(std.channels.targets.maxCount??null)){
      diffs.push({label:'定位ASIN数量范围',from:formatTemplateTargetRange(std.channels.targets.minCount,std.channels.targets.maxCount),to:formatTemplateTargetRange(tpl.channels.targets.minCount,tpl.channels.targets.maxCount)});
    }
  }
  if(Math.abs(tpl.bidRules.autoCloseSubMult-std.bidRules.autoCloseSubMult)>1e-6||Math.abs(tpl.bidRules.autoLooseCompMult-std.bidRules.autoLooseCompMult)>1e-6){
    diffs.push({label:'自动建议价倍率',from:`${Math.round(std.bidRules.autoCloseSubMult*100)}%/${Math.round(std.bidRules.autoLooseCompMult*100)}%`,to:`${Math.round(tpl.bidRules.autoCloseSubMult*100)}%/${Math.round(tpl.bidRules.autoLooseCompMult*100)}%`});
  }
  if(Math.abs(tpl.bidRules.autoLooseCompFallbackMult-std.bidRules.autoLooseCompFallbackMult)>1e-6){
    diffs.push({label:'自动宽泛/关联缺价梯度',from:`${Math.round(std.bidRules.autoLooseCompFallbackMult*100)}%`,to:`${Math.round(tpl.bidRules.autoLooseCompFallbackMult*100)}%`});
  }
  if(Math.abs(tpl.bidRules.keywordMult-std.bidRules.keywordMult)>1e-6)diffs.push({label:'关键词建议价倍率',from:`${Math.round(std.bidRules.keywordMult*100)}%`,to:`${Math.round(tpl.bidRules.keywordMult*100)}%`});
  if(Math.abs(tpl.bidRules.targetMult-std.bidRules.targetMult)>1e-6)diffs.push({label:'商品定位建议价倍率',from:`${Math.round(std.bidRules.targetMult*100)}%`,to:`${Math.round(tpl.bidRules.targetMult*100)}%`});
  if(tpl.risk.minEnableStock!==std.risk.minEnableStock)diffs.push({label:'启用最低库存',from:`${std.risk.minEnableStock}件`,to:`${tpl.risk.minEnableStock}件`});
  const sitesToCheck=focusSite?[focusSite]:TEMPLATE_SITE_ORDER;
  for(const code of sitesToCheck){
    const a=tpl.sites?.[code],b=std.sites[code],cur=TEMPLATE_CURRENCIES[code];
    if(!a)continue;
    if(Math.abs(a.budget-b.budget)>1e-6)diffs.push({label:`${code}日预算`,from:`${cur} ${b.budget}`,to:`${cur} ${a.budget}`});
    if(Math.abs(a.maxBid-b.maxBid)>1e-6)diffs.push({label:`${code}安全上限`,from:`${cur} ${b.maxBid.toFixed(2)}`,to:`${cur} ${a.maxBid.toFixed(2)}`});
    const fbA=computeTemplateFallbackBase(tpl,code,'auto'),fbB=computeTemplateFallbackBase(std,code,'auto');
    if(Math.abs(fbA.base-fbB.base)>1e-6||a.fallbackMode!==b.fallbackMode)diffs.push({label:`${code}无建议价兜底(自动/ASIN)`,from:`${fbB.label}(${tplRound2Down(fbB.base).toFixed(2)})`,to:`${fbA.label}(${tplRound2Down(fbA.base).toFixed(2)})`});
    const kwA=computeTemplateFallbackBase(tpl,code,'keywords'),kwB=computeTemplateFallbackBase(std,code,'keywords');
    if(Math.abs(kwA.base-kwB.base)>1e-6||(a.fallbackMode==='budget_div'&&a.kwFallbackDivisor!==b.kwFallbackDivisor))diffs.push({label:`${code}无建议价兜底(关键词)`,from:`${kwB.label}(${tplRound2Down(kwB.base).toFixed(2)})`,to:`${kwA.label}(${tplRound2Down(kwA.base).toFixed(2)})`});
  }
  return diffs;
}

export function templateSnapshotOf(tpl){
  const t=normalizeTemplate(tpl);
  return {
    id:t.id,
    name:t.name,
    version:t.version,
    source:t.source,
    owner:t.owner,
    strategy:t.strategy,
    placements:tplClone(t.placements),
    channels:tplClone(t.channels),
    bidRules:tplClone(t.bidRules),
    risk:tplClone(t.risk),
    sites:tplClone(t.sites)
  };
}

export function serializeTemplatePackage(tpl,now=new Date().toISOString()){
  const normalized=normalizeTemplate(tpl);
  const errs=validateTemplate(normalized);
  if(errs.length)throw new Error(errs.join('；'));
  return {schema:TEMPLATE_SCHEMA,exportedAt:now,template:normalized};
}

export function parseTemplateFileText(rawText){
  if(typeof rawText!=='string'||!rawText.trim())throw new Error('模板文件为空');
  if(new TextEncoder().encode(rawText).length>MAX_TEMPLATE_FILE_BYTES)throw new Error('模板文件超过256KB上限');
  let parsed;
  try{parsed=JSON.parse(rawText);}catch{throw new Error('文件不是有效的JSON格式，请选择主管导出的模板文件');}
  const candidate=parsed?.template||(Array.isArray(parsed?.templates)?parsed.templates[0]:parsed);
  if(!candidate||typeof candidate!=='object'||!candidate.sites||!candidate.channels||!candidate.bidRules){
    throw new Error('该文件不是有效的广告参数模板文件（缺少站点/渠道/竞价规则）');
  }
  if(candidate.id===STANDARD_TEMPLATE_ID){
    throw new Error('不能覆盖内置团队标准模板，请主管以新模板标识导出后再导入');
  }
  const normalized=normalizeTemplate(candidate,{source:'imported',locked:true});
  const errs=validateTemplate(normalized);
  if(errs.length)throw new Error(errs.join('；'));
  return normalized;
}

export async function hashMaintainerUid(uid,cryptoApi=globalThis.crypto){
  const text=tplClean(uid);
  if(!text||!cryptoApi?.subtle)return null;
  const bytes=await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode('lingxing-ads-maintainer-uid-v1:'+text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

export function isMaintainerHash(uidHash,remoteHashes=[]){
  if(!uidHash||typeof uidHash!=='string')return false;
  const set=new Set([...DEFAULT_MAINTAINER_UID_HASHES,...(Array.isArray(remoteHashes)?remoteHashes.filter(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)):[])]);
  return set.has(uidHash.toLowerCase());
}

export function mergeTemplateCatalog({remoteTemplates=[],importedTemplates=[],draftTemplates=[],isMaintainer=false}={}){
  const byId=new Map();
  const std=createStandardTemplate();
  byId.set(std.id,std);
  const remoteIds=new Set([std.id]);
  for(const raw of (remoteTemplates||[])){
    const norm=normalizeTemplate(raw,{source:raw?.id===STANDARD_TEMPLATE_ID?'official':'team',locked:true});
    if(validateTemplate(norm).length)continue;
    byId.set(norm.id,norm);
    remoteIds.add(norm.id);
  }
  const cleanedImported=[];
  for(const raw of (importedTemplates||[])){
    const norm=normalizeTemplate(raw,{source:'imported',locked:true});
    if(norm.id===STANDARD_TEMPLATE_ID||remoteIds.has(norm.id)||validateTemplate(norm).length)continue;
    byId.set(norm.id,norm);
    cleanedImported.push(norm);
  }
  const cleanedDrafts=[];
  for(const raw of (draftTemplates||[])){
    const norm=normalizeTemplate(raw,{source:'draft',locked:false});
    if(norm.id===STANDARD_TEMPLATE_ID||validateTemplate(norm).length)continue;
    cleanedDrafts.push(norm);
    if(isMaintainer)byId.set(norm.id,norm);
  }
  return {templates:[...byId.values()],cleanedImported,cleanedDrafts};
}

export async function fetchRemotePresets({fetcher=fetch,url=PRESETS_URL,fallbackUrl=PRESETS_FALLBACK_URL,fallbackUrls=null,timeoutMs=8000}={}){
  const candidates=Array.isArray(fallbackUrls)?[url,...fallbackUrls]:[url,fallbackUrl,PRESETS_RAW_FALLBACK_URL];
  const urls=[...new Set(candidates.filter(Boolean))];
  let lastError=null;
  for(const targetUrl of urls){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const response=await fetcher(targetUrl,{method:'GET',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const data=await response.json();
      if(!data||!Array.isArray(data.templates))throw new Error('团队模板清单格式无效');
      const maintainerUidHashes=Array.isArray(data.maintainerUidHashes)?data.maintainerUidHashes.filter(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)):[];
      const templates=[];
      for(const raw of data.templates){
        const norm=normalizeTemplate(raw,{source:raw?.id===STANDARD_TEMPLATE_ID?'official':'team',locked:true});
        if(!validateTemplate(norm).length)templates.push(norm);
      }
      return {maintainerUidHashes,templates,fetchedAt:new Date().toISOString(),sourceUrl:targetUrl};
    }catch(error){
      lastError=error;
    }finally{
      clearTimeout(timer);
    }
  }
  throw lastError||new Error('团队模板清单拉取失败');
}
