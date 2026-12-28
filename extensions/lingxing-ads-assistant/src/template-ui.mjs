import {STANDARD_TEMPLATE_ID,TEMPLATE_SITE_ORDER,TEMPLATE_CURRENCIES,TEMPLATE_STRATEGY_LABELS,TEMPLATE_KW_MATCH_LABELS,TEMPLATE_TARGET_MATCH_LABELS,normalizeTemplate,validateTemplate,computeTemplateFallbackBase,diffTemplate,serializeTemplatePackage,parseTemplateFileText} from './templates.mjs';

const TPL_SVG_NS='http://www.w3.org/2000/svg';
const TPL_ICON_PATHS={
  sliders:'<line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2" fill="currentColor"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="11" cy="18" r="2" fill="currentColor"/>',
  docList:'<rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.6"/>',
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  sync:'<path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/>',
  plus:'<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  shield:'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>',
  alert:'<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  maximize:'<rect x="3.5" y="3.5" width="17" height="17" rx="2"/>',
  restore:'<rect x="3.5" y="7.5" width="13" height="13" rx="1.8"/><path d="M8 7.5V5.3c0-1 .8-1.8 1.8-1.8h9.2c1 0 1.8.8 1.8 1.8v9.2c0 1-.8 1.8-1.8 1.8h-2.5"/>'
};

export function createTemplateIcon(doc,name,size=14){
  const svg=doc.createElementNS(TPL_SVG_NS,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('width',String(size));
  svg.setAttribute('height',String(size));
  svg.setAttribute('fill','none');
  svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-width','2');
  svg.setAttribute('stroke-linecap','round');
  svg.setAttribute('stroke-linejoin','round');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class','tpl-ico');
  svg.innerHTML=TPL_ICON_PATHS[name]||'';
  return svg;
}

export function templateSourceBadge(source){
  return ({
    official:{text:'官方仓库基线',cls:'official'},
    team:{text:'团队下发模板',cls:'team'},
    imported:{text:'主管文件导入',cls:'imported'},
    draft:{text:'主管本地模板',cls:'draft'}
  })[source]||{text:'自定义',cls:'draft'};
}

function tplUiEl(doc,tag,attrs={},...children){
  const n=doc.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k==='class')n.className=v;
    else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);
    else if(k==='text')n.textContent=v;
    else if(k==='value'&&['INPUT','SELECT','TEXTAREA'].includes(tag.toUpperCase()))n.value=v??'';
    else if(k==='checked'&&tag.toUpperCase()==='INPUT')n.checked=!!v;
    else if(v!==undefined&&v!==false)n.setAttribute(k,String(v));
  }
  for(const c of children.flat())if(c!==null&&c!==undefined)n.append(c instanceof doc.defaultView.Node?c:doc.createTextNode(String(c)));
  return n;
}

export function openTemplateImportDialog({shadow,win,existingTemplates=[],onConfirmImport}){
  const doc=win.document,el=(t,a,...c)=>tplUiEl(doc,t,a,...c);
  let pending=null;
  const close=()=>{dialog.close();dialog.remove();};
  const fileInput=el('input',{type:'file',accept:'.json,application/json',hidden:true});
  const errBox=el('div',{class:'tpl-err-box',hidden:true});
  const previewBox=el('div',{class:'tpl-import-preview',hidden:true});
  const footHint=el('span',{class:'tpl-foot-hint'},'导入前会先展示中文参数对比，确认无误后再启用');
  const confirmBtn=el('button',{type:'button',class:'primary',disabled:true,onclick:()=>{
    if(!pending)return;
    onConfirmImport(pending.template,pending.fileName);
    close();
  }},'确认导入并选用');

  function handleText(rawText,fileName){
    errBox.hidden=true;previewBox.hidden=true;previewBox.replaceChildren();pending=null;confirmBtn.disabled=true;
    try{
      const tpl=parseTemplateFileText(rawText);
      const diffs=diffTemplate(tpl);
      const exists=existingTemplates.some(t=>t.id===tpl.id);
      pending={fileName,template:tpl};
      const kv=el('div',{class:'tpl-import-kv'},
        el('div',{},el('span',{},'维护人'),el('strong',{},tpl.owner||'未填写')),
        el('div',{},el('span',{},'竞价策略'),el('strong',{},TEMPLATE_STRATEGY_LABELS[tpl.strategy]||tpl.strategy)),
        el('div',{},el('span',{},'广告位加价'),el('strong',{},`顶+${tpl.placements.top}% / 余+${tpl.placements.rest}% / 商+${tpl.placements.product}%`)),
        el('div',{},el('span',{},'启用最低库存'),el('strong',{},`${tpl.risk.minEnableStock} 件`))
      );
      const diffBlock=diffs.length
        ?el('div',{class:'tpl-diff-box'},el('strong',{},`相比「团队标准模板」的变化（${diffs.length} 项）：`),el('ul',{},diffs.map(d=>el('li',{},`${d.label}：${d.from} → `,el('strong',{},d.to)))))
        :el('div',{class:'tpl-ok-box'},'参数与团队标准模板完全一致。');
      previewBox.append(
        el('div',{class:'tpl-import-card'},
          el('div',{class:'tpl-import-card-head'},
            el('div',{},el('strong',{},tpl.name),' ',el('span',{class:'tpl-badge locked'},tpl.version),' ',el('span',{class:exists?'tpl-badge warn':'tpl-badge ok'},exists?'将更新已有模板':'校验通过 · 可导入')),
            el('span',{class:'tpl-muted'},`文件：${fileName}`)
          ),
          el('div',{class:'tpl-import-card-body'},kv,tpl.description?el('p',{class:'tpl-desc-text'},tpl.description):null,diffBlock)
        )
      );
      previewBox.hidden=false;confirmBtn.disabled=false;
      footHint.textContent='文件已校验通过，导入后持久保存于本机且参数保持只读锁定';
    }catch(error){
      errBox.textContent='无法导入该文件：'+error.message;
      errBox.hidden=false;
    }
  }

  async function handleFile(file){
    if(!file)return;
    if(!/\.json$/i.test(file.name)&&file.type&&!file.type.includes('json')){
      errBox.textContent='无法导入该文件：请选择主管导出的 .json 模板文件';errBox.hidden=false;return;
    }
    try{handleText(await file.text(),file.name);}
    catch{errBox.textContent='无法读取本地文件，请重新选择';errBox.hidden=false;}
  }

  fileInput.addEventListener('change',e=>void handleFile(e.target.files?.[0]));
  const pickBtn=el('button',{type:'button',class:'primary',onclick:e=>{e.stopPropagation();fileInput.value='';fileInput.click();}},'选择本地模板文件');
  const dropzone=el('div',{class:'tpl-dropzone',tabindex:0,role:'button','aria-label':'点击选择或拖入主管模板文件',
    onclick:e=>{if(e.target.closest('button'))return;fileInput.value='';fileInput.click();},
    onkeydown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fileInput.value='';fileInput.click();}},
    ondragover:e=>{e.preventDefault();dropzone.classList.add('dragover');},
    ondragleave:()=>dropzone.classList.remove('dragover'),
    ondrop:e=>{e.preventDefault();dropzone.classList.remove('dragover');const f=e.dataTransfer?.files?.[0];if(f)void handleFile(f);}
  },
    el('div',{class:'tpl-dropzone-icon'},createTemplateIcon(doc,'upload',26)),
    el('div',{class:'tpl-dropzone-title'},'点击选择本地模板文件，或将文件拖到这里'),
    el('div',{class:'tpl-dropzone-sub'},'支持主管导出的 .json 模板文件；导入后自动持久保存，下次直接下拉选用'),
    pickBtn
  );

  const dialog=el('dialog',{class:'tpl-dialog tpl-import-dialog','aria-label':'导入主管模板文件'},
    el('div',{class:'tpl-dialog-head'},
      el('div',{},el('h2',{},'导入主管下发的模板文件'),el('small',{},'直接选择或拖入本地模板文件，自动翻译中文差异并校验平台红线')),
      el('button',{type:'button',class:'tpl-head-close',onclick:close},'关闭')
    ),
    el('div',{class:'tpl-dialog-body tpl-import-body'},fileInput,dropzone,errBox,previewBox),
    el('div',{class:'tpl-dialog-foot'},footHint,el('div',{class:'tpl-foot-actions'},el('button',{type:'button',onclick:close},'取消'),confirmBtn))
  );
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  shadow.append(dialog);dialog.showModal();
  return close;
}

export function openTemplateManagerDialog({shadow,win,templates,activeId,isMaintainer,onSelect,onSaveDraft,onDeleteDraft,onRemoveImported,onOpenImport,onExportFile}){
  const doc=win.document,el=(t,a,...c)=>tplUiEl(doc,t,a,...c);
  let list=[...templates];
  let selectedId=list.some(t=>t.id===activeId)?activeId:STANDARD_TEMPLATE_ID;
  let draft=normalizeTemplate(list.find(t=>t.id===selectedId));

  const close=()=>{dialog.close();dialog.remove();};
  const leftActions=el('div',{class:'tpl-mgr-left-actions'});
  const leftList=el('div',{class:'tpl-mgr-list'});
  const rightPane=el('div',{class:'tpl-mgr-detail'});
  const footLeft=el('span',{class:'tpl-foot-hint'});
  const footRight=el('div',{class:'tpl-foot-actions'});

  const canEdit=tpl=>!!isMaintainer&&tpl.id!==STANDARD_TEMPLATE_ID&&!tpl.locked;

  function render(){
    const editable=canEdit(draft);
    const errs=validateTemplate(draft);
    const diffs=diffTemplate(draft);

    leftActions.replaceChildren();
    if(isMaintainer){
      leftActions.append(
        el('button',{type:'button',class:'primary tpl-btn-sm',onclick:()=>{
          const copy=normalizeTemplate(draft,{source:'draft',locked:false});
          copy.id='custom-'+Date.now();
          copy.name=draft.name.replace(/（新策略草稿）$/,'')+'（新策略草稿）';
          copy.version='v1.0-draft';
          copy.updatedAt=new Date().toISOString().slice(0,10);
          list.push(copy);selectedId=copy.id;draft=normalizeTemplate(copy,{source:'draft',locked:false});
          render();
        }},createTemplateIcon(doc,'plus',13),'基于当前复制新建'),
        el('button',{type:'button',class:'tpl-btn-sm',onclick:()=>{close();onOpenImport();}},createTemplateIcon(doc,'upload',13),'导入文件')
      );
    }else{
      leftActions.append(
        el('button',{type:'button',class:'tpl-btn-sm tpl-btn-full',onclick:()=>{close();onOpenImport();}},createTemplateIcon(doc,'upload',13),'导入主管模板文件')
      );
    }

    leftList.replaceChildren();
    const groups=[
      {title:'团队仓库模板',items:list.filter(t=>t.source==='official'||t.source==='team')},
      {title:isMaintainer?'已导入 / 主管本地模板':'已导入的主管模板',items:list.filter(t=>t.source==='imported'||t.source==='draft')}
    ];
    for(const g of groups){
      if(!g.items.length)continue;
      leftList.append(el('div',{class:'tpl-group-title'},g.title));
      for(const item of g.items){
        const sb=templateSourceBadge(item.source),dCount=diffTemplate(item).length;
        const card=el('button',{type:'button',class:'tpl-card'+(item.id===selectedId?' active':''),onclick:()=>{selectedId=item.id;draft=normalizeTemplate(item);render();}},
          el('div',{class:'tpl-card-title'},item.name),
          el('div',{class:'tpl-card-desc'},item.description||'无适用说明'),
          el('div',{class:'tpl-card-tags'},
            el('span',{class:'tpl-badge '+sb.cls},sb.text),
            el('span',{class:'tpl-badge locked'},item.version),
            item.id===activeId?el('span',{class:'tpl-badge ok'},'当前选用'):null,
            dCount?el('span',{class:'tpl-badge warn'},`偏离 ${dCount} 项`):null
          )
        );
        leftList.append(card);
      }
    }

    rightPane.replaceChildren();
    const banner=el('div',{class:'tpl-state-banner'+(editable?' editable':'')});
    if(!isMaintainer){
      banner.append(el('span',{class:'tpl-banner-msg'},createTemplateIcon(doc,'lock',13),el('span',{},el('strong',{},'团队治理只读模式：'),'运营专员不可修改参数；如需新策略请联系主管下发模板文件或更新仓库模板。')));
    }else if(draft.id===STANDARD_TEMPLATE_ID){
      banner.append(el('span',{class:'tpl-banner-msg'},createTemplateIcon(doc,'lock',13),el('span',{},el('strong',{},'官方标准基线受保护：'),'为防止误改 SOP 基线，此模板只读。请点击左侧「基于当前复制新建」派生新策略。')));
    }else if(draft.locked){
      banner.append(
        el('span',{class:'tpl-banner-msg'},createTemplateIcon(doc,'lock',13),el('span',{},el('strong',{},'已锁定模板：'),'点击右侧「解锁修订」即可编辑参数并导出新版本模板文件。')),
        el('button',{type:'button',class:'tpl-btn-sm tpl-warn-btn',onclick:()=>{
          draft.locked=false;draft.source='draft';
          const m=draft.version.match(/^v(\d+)\.(\d+)/);
          draft.version=m?`v${m[1]}.${Number(m[2])+1}-draft`:`${draft.version}-edit`;
          render();
        }},createTemplateIcon(doc,'unlock',13),'解锁修订')
      );
    }else{
      banner.append(el('span',{class:'tpl-banner-msg'},createTemplateIcon(doc,'edit',13),el('span',{},el('strong',{},'主管编辑态：'),'修改下方参数并实时校验平台红线；完成后可保存预览或一键导出模板文件发群。')));
    }
    rightPane.append(banner);

    if(draft.id!==STANDARD_TEMPLATE_ID){
      rightPane.append(
        diffs.length
          ?el('div',{class:'tpl-diff-box'},el('strong',{},`与「团队标准模板」的差异清单（共 ${diffs.length} 项，运营选用时将高亮提示）：`),el('ul',{},diffs.map(d=>el('li',{},`${d.label}：${d.from} → `,el('strong',{},d.to)))))
          :el('div',{class:'tpl-ok-box'},'当前模板与「团队标准模板」参数完全一致。')
      );
    }
    if(errs.length){
      rightPane.append(el('div',{class:'tpl-err-box'},el('strong',{},'平台红线校验未通过（修正后方可保存或导出）：'),el('ul',{},errs.map(e=>el('li',{},e)))));
    }

    const field=(labelText,control)=>el('div',{class:'tpl-field'},el('label',{},labelText),control);
    const dis=!editable;
    const textInput=(val,onChange,extra={})=>el('input',{type:'text',value:val,disabled:dis,...extra,onchange:e=>{onChange(e.target.value);render();}});
    const numInput=(val,step,onChange)=>el('input',{type:'number',step:String(step),value:String(val),disabled:dis,onchange:e=>{onChange(Number(e.target.value));render();}});
    const selInput=(val,entries,onChange)=>el('select',{disabled:dis,onchange:e=>{onChange(e.target.value);render();}},entries.map(([k,v])=>el('option',{value:k,selected:k===val},v)));

    // Section 1: Governance info
    rightPane.append(el('div',{class:'tpl-sec'},
      el('h3',{},'1. 治理信息与适用说明'),
      el('div',{class:'tpl-grid'},
        field('模板名称',textInput(draft.name,v=>{draft.name=v;})),
        field('版本号',textInput(draft.version,v=>{draft.version=v;})),
        field('维护人',textInput(draft.owner,v=>{draft.owner=v;})),
        field('建议复盘截止日（选填）',el('input',{type:'date',value:draft.expiresAt||'',disabled:dis,onchange:e=>{draft.expiresAt=e.target.value;render();}}))
      ),
      el('div',{class:'tpl-field',style:'margin-top:8px'},el('label',{},'适用说明（展示给运营）'),el('textarea',{rows:2,disabled:dis,onchange:e=>{draft.description=e.target.value;render();}},draft.description||''))
    ));

    // Section 2: 4-site budget, cap, fallback (Plan A: unit-prefixed inputs, zero bare "10")
    const unitInput=(prefix,val,step,onChange,extra={})=>el('div',{class:'tpl-unit-input'+(dis?' is-disabled':'')},
      el('span',{class:'tpl-unit-prefix'},prefix),
      el('input',{type:'number',step:String(step),value:String(val),disabled:dis,...extra,onchange:e=>{onChange(Number(e.target.value));render();}})
    );
    const siteRows=TEMPLATE_SITE_ORDER.map(code=>{
      const s=draft.sites[code],cur=TEMPLATE_CURRENCIES[code];
      const fbGen=computeTemplateFallbackBase(draft,code,'auto');
      const fbKw=computeTemplateFallbackBase(draft,code,'keywords');
      const genCtrl=s.fallbackMode==='budget_div'
        ?unitInput('日预算 1 /',s.fallbackDivisor,1,v=>{s.fallbackDivisor=v;},{min:2,max:50,'aria-label':`${code}自动与商品定位兜底比例分母`})
        :unitInput(cur,s.fallbackFixed,0.05,v=>{s.fallbackFixed=v;},{'aria-label':`${code}自动与商品定位兜底固定金额`});
      const kwCtrl=s.fallbackMode==='budget_div'
        ?unitInput('日预算 1 /',s.kwFallbackDivisor,1,v=>{s.kwFallbackDivisor=v;},{min:2,max:50,'aria-label':`${code}关键词兜底比例分母`})
        :unitInput(cur,s.kwFallbackFixed,0.05,v=>{s.kwFallbackFixed=v;},{'aria-label':`${code}关键词兜底固定金额`});
      return el('tr',{},
        el('td',{},el('strong',{},`${code} (${cur})`)),
        el('td',{},unitInput(cur,s.budget,0.5,v=>{s.budget=v;},{'aria-label':`${code}单活动日预算`})),
        el('td',{},unitInput(cur,s.maxBid,0.05,v=>{s.maxBid=v;},{'aria-label':`${code}安全竞价上限`})),
        el('td',{class:'tpl-mode-cell'},selInput(s.fallbackMode,[['budget_div','预算比例'],['fixed','固定金额']],v=>{s.fallbackMode=v;})),
        el('td',{},genCtrl),
        el('td',{},kwCtrl),
        el('td',{class:'tpl-calc-cell'},`自动/ASIN ${cur} ${(Math.floor(fbGen.base*100+1e-8)/100).toFixed(2)}`,el('br'),`关键词 ${cur} ${(Math.floor(fbKw.base*100+1e-8)/100).toFixed(2)}`)
      );
    });
    rightPane.append(el('div',{class:'tpl-sec'},
      el('h3',{},'2. 四站点日预算、安全竞价上限与无建议价兜底出价'),
      el('p',{class:'tpl-sec-note'},'当亚马逊未返回某目标的「系统建议竞价下限」时，自动采用此处设置的兜底出价；「预算比例」下填 10 即按日预算 ÷ 10 计算，右侧实时显示实际兜底金额。'),
      el('div',{class:'table-wrap'},el('table',{class:'tpl-site-table'},
        el('thead',{},el('tr',{},['站点','日预算','竞价上限','兜底方式','自动/ASIN兜底','关键词兜底','兜底参考价'].map(h=>el('th',{},h)))),
        el('tbody',{},siteRows)
      ))
    ));

    // Section 3: Multipliers, Strategy & Placements (includes autoLooseCompFallbackMult!)
    rightPane.append(el('div',{class:'tpl-sec'},
      el('h3',{},'3. 建议价折扣倍率、自动梯度、竞价策略与广告位加价'),
      el('div',{class:'tpl-grid'},
        field('自动紧密/同类（建议下限倍率）',numInput(draft.bidRules.autoCloseSubMult,0.05,v=>{draft.bidRules.autoCloseSubMult=v;})),
        field('自动宽泛/关联（建议下限倍率）',numInput(draft.bidRules.autoLooseCompMult,0.05,v=>{draft.bidRules.autoLooseCompMult=v;})),
        field('自动宽泛/关联（缺建议价梯度）',numInput(draft.bidRules.autoLooseCompFallbackMult,0.05,v=>{draft.bidRules.autoLooseCompFallbackMult=v;})),
        field('手动关键词（建议下限倍率）',numInput(draft.bidRules.keywordMult,0.05,v=>{draft.bidRules.keywordMult=v;})),
        field('手动商品定位（建议下限倍率）',numInput(draft.bidRules.targetMult,0.05,v=>{draft.bidRules.targetMult=v;})),
        field('竞价策略',selInput(draft.strategy,Object.entries(TEMPLATE_STRATEGY_LABELS),v=>{draft.strategy=v;})),
        field('搜索结果顶部加价 (%)',numInput(draft.placements.top,5,v=>{draft.placements.top=Math.round(v);})),
        field('其余搜索位置加价 (%)',numInput(draft.placements.rest,5,v=>{draft.placements.rest=Math.round(v);})),
        field('商品页面加价 (%)',numInput(draft.placements.product,5,v=>{draft.placements.product=Math.round(v);}))
      )
    ));

    // Section 4: Channels, Match Types, Count Limits & Risk
    const parseOptCount=raw=>{const s=String(raw??'').trim();if(!s)return null;const n=Number(s);return Number.isFinite(n)?Math.round(n):NaN;};
    rightPane.append(el('div',{class:'tpl-sec'},
      el('h3',{},'4. 渠道开关、匹配方式、投放数量上限、命名后缀与库存门槛'),
      el('div',{class:'tpl-grid'},
        el('div',{class:'tpl-field'},
          el('label',{class:'tpl-chk-label'},el('input',{type:'checkbox',checked:draft.channels.auto.enabled,disabled:dis,onchange:e=>{draft.channels.auto.enabled=e.target.checked;render();}}),'开启自动广告渠道'),
          el('label',{class:'tpl-sub-label'},'活动命名后缀'),
          textInput(draft.channels.auto.suffix,v=>{draft.channels.auto.suffix=v;},{placeholder:'自动活动后缀'})
        ),
        el('div',{class:'tpl-field'},
          el('label',{class:'tpl-chk-label'},el('input',{type:'checkbox',checked:draft.channels.keywords.enabled,disabled:dis,onchange:e=>{draft.channels.keywords.enabled=e.target.checked;render();}}),'开启手动关键词渠道'),
          el('label',{class:'tpl-sub-label'},'匹配方式'),
          selInput(draft.channels.keywords.matchType,Object.entries(TEMPLATE_KW_MATCH_LABELS),v=>{draft.channels.keywords.matchType=v;}),
          el('label',{class:'tpl-sub-label'},'关键词最多投放数量（留空为不限制）'),
          el('input',{type:'number',min:'1',max:'500',step:'1',placeholder:'不限制',value:draft.channels.keywords.maxCount===null?'':String(draft.channels.keywords.maxCount),'data-field':'kw-max-count',disabled:dis,onchange:e=>{draft.channels.keywords.maxCount=parseOptCount(e.target.value);render();}}),
          el('label',{class:'tpl-sub-label'},'活动命名后缀'),
          textInput(draft.channels.keywords.suffix,v=>{draft.channels.keywords.suffix=v;},{placeholder:'关键词活动后缀'})
        ),
        el('div',{class:'tpl-field'},
          el('label',{class:'tpl-chk-label'},el('input',{type:'checkbox',checked:draft.channels.targets.enabled,disabled:dis,onchange:e=>{draft.channels.targets.enabled=e.target.checked;render();}}),'开启手动商品定位渠道'),
          el('label',{class:'tpl-sub-label'},'定位方式'),
          selInput(draft.channels.targets.matchType,Object.entries(TEMPLATE_TARGET_MATCH_LABELS),v=>{draft.channels.targets.matchType=v;}),
          el('label',{class:'tpl-sub-label'},'定位 ASIN 数量范围（留空为不限制）'),
          el('div',{class:'tpl-range-row'},
            el('input',{type:'number',min:'1',max:'500',step:'1',placeholder:'不限',value:draft.channels.targets.minCount===null?'':String(draft.channels.targets.minCount),'data-field':'target-min-count','aria-label':'定位ASIN最少数量',disabled:dis,onchange:e=>{draft.channels.targets.minCount=parseOptCount(e.target.value);render();}}),
            el('span',{class:'tpl-range-sep'},'至'),
            el('input',{type:'number',min:'1',max:'500',step:'1',placeholder:'不限',value:draft.channels.targets.maxCount===null?'':String(draft.channels.targets.maxCount),'data-field':'target-max-count','aria-label':'定位ASIN最多数量',disabled:dis,onchange:e=>{draft.channels.targets.maxCount=parseOptCount(e.target.value);render();}})
          ),
          el('label',{class:'tpl-sub-label'},'活动命名后缀'),
          textInput(draft.channels.targets.suffix,v=>{draft.channels.targets.suffix=v;},{placeholder:'商品定位活动后缀'})
        ),
        field('允许直接启用的最低可售库存（件）',numInput(draft.risk.minEnableStock,1,v=>{draft.risk.minEnableStock=Math.round(v);}))
      )
    ));

    footLeft.textContent=errs.length?`发现 ${errs.length} 项校验未通过，修正后可保存或导出`:`参数校验通过 · 维护人：${draft.owner||'未填写'}`;
    footRight.replaceChildren();

    if(isMaintainer){
      footRight.append(el('button',{type:'button',disabled:errs.length>0,onclick:()=>{
        const pkg=serializeTemplatePackage(draft);
        onExportFile(pkg,`${draft.name}-${draft.version}.json`);
      }},createTemplateIcon(doc,'download',13),'导出模板文件'));
    }

    if(editable){
      footRight.append(
        el('button',{type:'button',class:'tpl-danger-btn',onclick:()=>{
          onDeleteDraft(draft.id);
          list=list.filter(t=>t.id!==draft.id);
          selectedId=STANDARD_TEMPLATE_ID;
          draft=normalizeTemplate(list.find(t=>t.id===selectedId));
          render();
        }},'删除本地模板'),
        el('button',{type:'button',class:'primary',disabled:errs.length>0,onclick:()=>{
          const saved=normalizeTemplate(draft,{source:'draft',locked:false});
          onSaveDraft(saved);
          close();
        }},'保存并选用预览')
      );
    }else{
      if(draft.source==='imported'){
        footRight.append(el('button',{type:'button',class:'tpl-danger-btn',onclick:()=>{
          onRemoveImported(draft.id);
          list=list.filter(t=>t.id!==draft.id);
          selectedId=STANDARD_TEMPLATE_ID;
          draft=normalizeTemplate(list.find(t=>t.id===selectedId));
          render();
        }},'移除本机导入'));
      }
      footRight.append(el('button',{type:'button',class:'primary',disabled:draft.id===activeId,onclick:()=>{
        onSelect(draft.id);
        close();
      }},draft.id===activeId?'当前已选用':'选用此模板预览'));
    }
  }

  let maximized=false;
  const maxBtn=el('button',{type:'button',class:'tpl-head-winbtn','data-act':'tpl-toggle-max','aria-pressed':'false',title:'最大化窗口','aria-label':'最大化窗口',onclick:()=>{
    maximized=!maximized;
    dialog.classList.toggle('is-maximized',maximized);
    maxBtn.setAttribute('aria-pressed',String(maximized));
    const tip=maximized?'还原窗口':'最大化窗口';
    maxBtn.title=tip;maxBtn.setAttribute('aria-label',tip);
    maxBtn.replaceChildren(createTemplateIcon(doc,maximized?'restore':'maximize',14));
  }},createTemplateIcon(doc,'maximize',14));
  const dialog=el('dialog',{class:'tpl-dialog','aria-label':'广告参数模板治理中心'},
    el('div',{class:'tpl-dialog-head'},
      el('div',{},
        el('h2',{},isMaintainer?'广告参数模板 · 主管治理与导出':'广告参数模板 · 参数详情（只读）'),
        el('small',{},isMaintainer?'主管可复制标准模板新建策略、校验平台红线并导出 .json 模板文件发群或提交仓库':'参数由主管维护，可查看规则差异或导入主管发来的模板文件')
      ),
      el('div',{class:'tpl-head-actions'},maxBtn,el('button',{type:'button',class:'tpl-head-close',onclick:close},'关闭'))
    ),
    el('div',{class:'tpl-dialog-body tpl-mgr-body'},el('div',{class:'tpl-mgr-left'},leftActions,leftList),rightPane),
    el('div',{class:'tpl-dialog-foot'},footLeft,footRight)
  );
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  shadow.append(dialog);dialog.showModal();render();
  return close;
}

export const TEMPLATE_UI_STYLE=`
.tpl-ico{display:inline-block;flex-shrink:0;vertical-align:-2px}
.tpl-strip{padding:8px 18px;background:linear-gradient(95deg,#f6f4ff,#fbfaff);border-bottom:1px solid var(--ads-line,#dfdef0);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.tpl-strip-left{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0}
.tpl-strip-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.tpl-strip-actions button{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;font-size:12px}
.tpl-label{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:#4d3f85;white-space:nowrap}
.tpl-select{min-width:220px;max-width:310px;padding:5px 8px;font-size:12px;font-weight:600;border:1px solid #c6bce8;border-radius:7px;background:#fff;color:var(--ads-ink,#262641)}
.tpl-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap}
.tpl-badge.official{background:#eae6fc;color:#4f3cb3;border:1px solid #cfc6f5}
.tpl-badge.team{background:#e6f4ff;color:#1557a8;border:1px solid #b8d8fc}
.tpl-badge.imported{background:#fff3db;color:#8a5300;border:1px solid #f0c987}
.tpl-badge.draft{background:#fce9f3;color:#9b2c68;border:1px solid #f2bdd8}
.tpl-badge.locked{background:#f1f0f7;color:#5e5a78;border:1px solid #dad7ea}
.tpl-badge.ok{background:#e8f5ef;color:#16654f;border:1px solid #b5decb}
.tpl-badge.warn{background:#fff6e5;color:#8a5300;border:1px solid #f0c987}
.tpl-meta-inline{font-size:11px;color:#736d8e}
.tpl-diff-banner{padding:7px 18px;background:#fff8eb;border-bottom:1px solid #f0c987;color:#7a4800;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px}
.tpl-diff-banner-main{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0;flex:1}
.tpl-diff-title{display:inline-flex;align-items:center;gap:4px;font-weight:700;color:#8a4900}
.tpl-diff-chips{display:flex;gap:5px;flex-wrap:wrap}
.tpl-diff-chip{display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:5px;background:#fff;border:1px solid #eab967;color:#7a4800;font-size:11px}
.tpl-diff-chip b{color:#a84900}
.tpl-warn-btn{color:#8a5300;border-color:#f0c987;background:#fff;padding:4px 9px;font-size:11.5px;display:inline-flex;align-items:center;gap:4px}
.tpl-warn-btn:hover:not(:disabled){background:#fff8eb}
.tpl-danger-btn{color:#a43930;border-color:#edc2bd;background:#fff}
.tpl-danger-btn:hover:not(:disabled){background:#fff0ee}
.tpl-dialog{width:min(1100px,calc(100vw - 36px));max-height:calc(100vh - 40px);padding:0;border:1px solid #d6ceea;border-radius:14px;background:#fff;color:var(--ads-ink,#262641);box-shadow:0 24px 72px #14102b66;overflow:hidden}
.tpl-dialog[open]{display:flex;flex-direction:column}
.tpl-dialog.is-maximized{width:100vw;height:100vh;max-width:100vw;max-height:100vh;margin:0;border-radius:0;border:none;box-shadow:none}
.tpl-dialog.is-maximized .tpl-mgr-body{height:auto;flex:1}
.tpl-import-dialog{width:min(640px,calc(100vw - 36px))}
.tpl-dialog::backdrop{background:#201b3c99;backdrop-filter:blur(2px)}
.tpl-dialog-head{padding:13px 18px;background:linear-gradient(115deg,#1d2247,#342862);color:#fff;display:flex;justify-content:space-between;align-items:center;gap:12px}
.tpl-dialog-head h2{margin:0;font-size:15.5px;color:#fff}
.tpl-dialog-head small{display:block;color:#ccc8ea;font-size:11px;margin-top:2px}
.tpl-head-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
.tpl-head-winbtn{border:1px solid #a8a0ce70;color:#f5f2ff;background:#a99cdd14;width:30px;height:30px;padding:0;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.tpl-head-winbtn:hover{background:#a99cdd2c}
.tpl-head-close{border-color:#a8a0ce70;color:#f5f2ff;background:#a99cdd14;padding:5px 10px;font-size:12px}
.tpl-head-close:hover{background:#a99cdd2c}
.tpl-dialog-body{min-height:0;flex:1;overflow:auto}
.tpl-dialog-foot{padding:10px 18px;border-top:1px solid var(--ads-line,#dfdef0);background:#faf9fe;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.tpl-foot-hint{font-size:11.5px;color:#6f698c}
.tpl-foot-actions{display:flex;gap:8px;flex-wrap:wrap}
.tpl-foot-actions button{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:6px 11px}
.tpl-mgr-body{display:grid;grid-template-columns:264px 1fr;min-height:480px;height:min(70vh,620px)}
.tpl-mgr-left{border-right:1px solid var(--ads-line,#dfdef0);background:#f6f5fc;padding:10px;overflow:auto;display:flex;flex-direction:column;gap:8px}
.tpl-mgr-left-actions{display:flex;gap:6px;flex-wrap:wrap}
.tpl-btn-sm{font-size:11.5px;padding:5px 9px;display:inline-flex;align-items:center;gap:4px}
.tpl-btn-full{width:100%;justify-content:center}
.tpl-mgr-list{display:flex;flex-direction:column;gap:6px}
.tpl-group-title{font-size:10.5px;font-weight:700;color:#787394;margin:6px 2px 2px}
.tpl-card{width:100%;text-align:left;padding:9px;border-radius:8px;border:1px solid #dedbee;background:#fff;display:block}
.tpl-card.active{border-color:#785bd8;background:linear-gradient(115deg,#f4f1ff,#fcfaff);box-shadow:inset 3px 0 #785bd8}
.tpl-card-title{font-weight:700;font-size:12px;color:#262641}
.tpl-card-desc{font-size:10.5px;color:#716c8d;margin-top:3px;line-height:1.4;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.tpl-card-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:5px}
.tpl-mgr-detail{padding:14px 18px;overflow:auto;background:#fff}
.tpl-state-banner{padding:8px 11px;border-radius:8px;background:#f2effc;border:1px solid #d7cff2;color:#51408f;font-size:12px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.tpl-state-banner.editable{background:#f0faf5;border-color:#b5decb;color:#16654f}
.tpl-banner-msg{display:inline-flex;align-items:center;gap:6px;flex:1;min-width:200px}
.tpl-diff-box{padding:9px 11px;border-radius:8px;background:#fff9ee;border:1px solid #f0c987;font-size:11.5px;color:#7a4800;margin-bottom:12px}
.tpl-diff-box ul{margin:5px 0 0;padding-left:18px}
.tpl-ok-box{padding:8px 11px;border-radius:8px;background:#e8f5ef;border:1px solid #b5decb;font-size:11.5px;color:#16654f;margin-bottom:12px}
.tpl-err-box{padding:8px 11px;border-radius:8px;background:#fff0ee;border:1px solid #f1c2bc;font-size:11.5px;color:#a43930;margin-bottom:12px}
.tpl-err-box ul{margin:4px 0 0;padding-left:18px}
.tpl-sec{border:1px solid #e5e2f2;border-radius:9px;padding:11px 13px;margin-bottom:11px;background:#fff}
.tpl-sec h3{margin:0 0 6px;font-size:13px;color:#393066}
.tpl-sec-note{margin:0 0 8px;padding:6px 9px;border-radius:6px;background:#f7f5fe;color:#5f587f;font-size:11px;line-height:1.5}
.tpl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px}
.tpl-field label{display:block;font-size:11px;color:#625c7f;margin-bottom:3px;font-weight:600}
.tpl-field .tpl-sub-label{font-weight:500;color:#736d8e;margin-top:6px;margin-bottom:2px;font-size:10.5px}
.tpl-field .tpl-chk-label{display:inline-flex;align-items:center;gap:5px;margin-bottom:4px;cursor:pointer}
.tpl-range-row{display:flex;align-items:center;gap:6px}
.tpl-range-row input{min-width:0;flex:1}
.tpl-range-sep{font-size:11px;color:#736d8e;flex-shrink:0}
.tpl-unit-input{display:flex;align-items:stretch;border:1px solid #d7d4eb;border-radius:6px;overflow:hidden;background:#fff}
.tpl-unit-input.is-disabled{background:#f5f4fa;border-color:#e6e3f0}
.tpl-unit-prefix{display:inline-flex;align-items:center;padding:0 6px;background:#f2effa;color:#574b82;font-size:11px;font-weight:600;white-space:nowrap;border-right:1px solid #e4dff5}
.tpl-unit-input.is-disabled .tpl-unit-prefix{background:#efedf7;color:#6e6888}
.tpl-unit-input input{border:none!important;border-radius:0!important;padding:4px 6px!important;min-width:46px;flex:1;background:transparent!important}
.tpl-unit-input input:focus-visible{outline:none}
.tpl-unit-input:focus-within{outline:2px solid #9c8be8;outline-offset:1px}
.tpl-field input:not([type=checkbox]),.tpl-field select,.tpl-field textarea{width:100%;padding:5px 7px;font-size:12px;border:1px solid #d7d4eb;border-radius:6px;background:#fff;color:var(--ads-ink,#262641)}
.tpl-field input:disabled,.tpl-field select:disabled,.tpl-field textarea:disabled{background:#f5f4fa;color:#5e5a78;border-color:#e6e3f0;cursor:not-allowed}
.tpl-site-table input,.tpl-site-table select{width:100%;padding:4px 5px;font-size:11.5px;border:1px solid #d7d4eb;border-radius:5px}
.tpl-site-table input:disabled,.tpl-site-table select:disabled{background:#f5f4fa;color:#5e5a78;border-color:#e6e3f0}
.tpl-site-table th,.tpl-site-table td{padding:5px 6px;font-size:11.5px}
.tpl-site-table th{white-space:nowrap}
.tpl-site-table td:first-child{min-width:72px;width:76px;white-space:nowrap}
.tpl-site-table th:nth-child(2),.tpl-site-table td:nth-child(2){min-width:86px}
.tpl-site-table .tpl-mode-cell{min-width:92px;width:96px}
.tpl-site-table .tpl-mode-cell select{min-width:84px}
.tpl-calc-cell{white-space:nowrap;font-size:11px;color:#544696;font-weight:600}
.tpl-import-body{padding:16px 18px}
.tpl-dropzone{border:2px dashed #c2b7e8;border-radius:11px;background:#f8f6fe;padding:24px 18px;text-align:center;cursor:pointer;transition:background .15s,border-color .15s}
.tpl-dropzone:hover,.tpl-dropzone.dragover{background:#efeafc;border-color:#7458d6}
.tpl-dropzone-icon{width:44px;height:44px;border-radius:11px;background:#fff;border:1px solid #dcd5f4;color:#6552d9;display:grid;place-items:center;margin:0 auto 9px}
.tpl-dropzone-title{font-size:13.5px;font-weight:700;color:#2f2854;margin-bottom:4px}
.tpl-dropzone-sub{font-size:11.5px;color:#716b8f;margin-bottom:12px}
.tpl-import-card{margin-top:12px;border:1px solid #d5cef2;border-radius:9px;overflow:hidden;background:#fff}
.tpl-import-card-head{padding:9px 12px;background:#f5f2fe;border-bottom:1px solid #e4dff5;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px}
.tpl-import-card-body{padding:11px 12px}
.tpl-import-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px 12px;margin-bottom:9px}
.tpl-import-kv span{display:block;font-size:10.5px;color:#7b7599}
.tpl-import-kv strong{font-size:12px;color:#2c2748}
.tpl-desc-text{margin:0 0 9px;font-size:11.5px;color:#5a5575}
.tpl-muted{font-size:11px;color:#6f698c}
.creation-tpl-audit{padding:10px 12px;border-radius:8px;margin-bottom:10px;font-size:12px;border:1px solid #d5cef2;background:#f5f2fe;color:#413473}
.creation-tpl-audit.non-std{border-color:#ebb967;background:#fff8ea;color:#7a4800}
.creation-tpl-audit-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-weight:700;margin-bottom:4px}
.creation-tpl-ack{margin-top:7px;padding:7px 9px;border-radius:6px;background:#fff;border:1px solid #e6b25b;display:flex;align-items:center;gap:7px;font-weight:600;color:#8a4900;cursor:pointer}
@media(max-width:860px){.tpl-mgr-body{grid-template-columns:1fr;height:auto}.tpl-mgr-left{border-right:none;border-bottom:1px solid var(--ads-line,#dfdef0)}}
`;
