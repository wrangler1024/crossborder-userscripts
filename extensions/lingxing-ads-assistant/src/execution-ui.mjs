import {creationCandidates,executionKey,incompleteChannelGroups,summarizeExecutionScope,buildCreationPayload,preflightCreation,executionFingerprint,runCreationBatch} from './execution.mjs';
import {createExecutionClient,createExecutionJournal} from './execution-client.mjs';
import {previewScope} from './persistence.mjs';
import {MIN_ACTIVE_STOCK,validSellableStock} from './model.mjs';
import {STANDARD_TEMPLATE,STANDARD_TEMPLATE_ID,TEMPLATE_STRATEGY_LABELS,diffTemplate} from './templates.mjs';
import {executionReportWorkbook,executionReportFilename} from './workbook.mjs';

export function openExecutionDialog({shadow,records,session,reader,transport,activeTemplate=null,XLSX=null,onBusy=()=>{}}){
  const create=(tag,attrs={},...children)=>{const node=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')node.className=v;else if(k.startsWith('on'))node.addEventListener(k.slice(2),v);else if(v!==undefined&&v!==false)node.setAttribute(k,String(v));}for(const child of children.flat())if(child!==undefined&&child!==null)node.append(child instanceof Node?child:document.createTextNode(String(child)));return node;};
  const candidates=creationCandidates(records),currentKeys=new Set(candidates.map(executionKey)),services=createExecutionClient(session,reader);
  const tpl=activeTemplate||STANDARD_TEMPLATE;
  const isNonStd=tpl.id!==STANDARD_TEMPLATE_ID;
  const tplDiffs=isNonStd?diffTemplate(tpl):[];
  let journal,entries=[],checks=[],selected=new Set(),selectionInitialized=false,busy=false,submitting=false,stopRequested=false,closed=false,pollTimer=null,pollCount=0,nonStdAck=!isNonStd;
  let scopeMode=candidates.length?'current':'all',statusFilter='all',showAllCompleted=false;
  const readController=new AbortController(),owner=crypto.randomUUID();
  const isAuthExpired=text=>/登录.{0,8}(过期|失效)|token.{0,12}(expired|invalid)|unauthoriz/i.test(String(text||''));
  const formatExecError=error=>{
    const text=error?.message||String(error||'操作失败');
    return isAuthExpired(text)?'领星登录态已失效：请刷新当前领星页面重新登录后，再打开助手点「检查创建结果」（本机创建记录已保存，不会丢失）。':text;
  };
  const activeScopeEntries=()=>scopeMode==='current'&&currentKeys.size>0?entries.filter(e=>currentKeys.has(e.key)):entries;
  const checkableEntry=(entry,automatic=false)=>{
    if(['not_sent','checking','complete'].includes(entry.status))return false;
    if(entry.status==='failed'&&entry.accepted!==true)return false;
    if(automatic&&['failed','review'].includes(entry.status))return false;
    return true;
  };
  const date=new Date(),pad=n=>String(n).padStart(2,'0');
  const startDate=create('input',{type:'date',id:'creation-date',value:`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`,onchange:()=>render()});
  const mode=create('select',{id:'creation-state',onchange:()=>render()},create('option',{value:'paused'},'暂停'),create('option',{value:'enabled'},'启用'));
  const message=create('p',{class:'creation-message',role:'status'},'正在加载创建记录…'),summary=create('div',{class:'creation-summary'}),modeHint=create('p',{class:'muted'}),channelAlert=create('div',{class:'creation-channel-alert',hidden:true}),issueSummary=create('div',{class:'creation-issue-summary',hidden:true}),completeSummary=create('div',{class:'creation-complete-summary',hidden:true}),filterBar=create('div',{class:'creation-filter-bar'}),body=create('tbody');
  const ackCheckbox=isNonStd?create('input',{type:'checkbox',id:'creation-nonstd-ack',checked:false,onchange:e=>{nonStdAck=e.target.checked;render();}}):null;
  const tplAudit=isNonStd?create('div',{class:'creation-tpl-audit non-std'},
    create('div',{class:'creation-tpl-audit-head'},create('span',{},`本次创建使用非标准模板：${tpl.name}（${tpl.version}）`),create('span',{class:'tpl-badge warn'},`偏离标准 ${tplDiffs.length} 项 · 需二次确认`)),
    create('div',{},`维护人：${tpl.owner||'未填写'} · 竞价策略：${TEMPLATE_STRATEGY_LABELS[tpl.strategy]||tpl.strategy} · 广告位加价：顶+${tpl.placements.top}% / 余+${tpl.placements.rest}% / 商品页+${tpl.placements.product}%`),
    tplDiffs.length?create('div',{style:'margin-top:5px'},tplDiffs.map(d=>create('span',{class:'tpl-diff-chip',style:'margin:2px 4px 2px 0'},`${d.label}: ${d.from} → `,create('b',{},d.to)))):null,
    create('label',{class:'creation-tpl-ack'},ackCheckbox,create('span',{},`我已核对上述非标准参数差异，确认按「${tpl.name} (${tpl.version})」提交创建`))
  ):null;
  function downloadBlob(data,type,filename){
    const url=URL.createObjectURL(new Blob([data],{type}));
    const link=create('a',{href:url,download:filename});
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function currentReport(overrideScope=scopeMode){
    const minStock=tpl.risk?.minEnableStock??MIN_ACTIVE_STOCK;
    return summarizeExecutionScope({candidates,checks,entries,scope:overrideScope,minEnableStock:minStock});
  }
  function exportExcelReport({failedOnly=false}={}){
    const report=currentReport();
    if(failedOnly&&!report.issueRows.length){message.textContent='当前视图下没有创建失败或异常记录。';return;}
    if(!failedOnly&&!report.rows.length){message.textContent='当前没有可导出的创建记录。';return;}
    if(!XLSX){
      message.textContent='当前环境未加载表格引擎，已改为导出原始 JSON。';
      exportRawJson();
      return;
    }
    const book=executionReportWorkbook(XLSX,report,{failedOnly});
    const bytes=XLSX.write(book,{type:'array',bookType:'xlsx',compression:true});
    const filename=executionReportFilename({scope:report.scope,failedOnly});
    downloadBlob(bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename);
    message.textContent=failedOnly
      ?`已导出失败与异常清单「${filename}」（${report.counts.mskuWithIssue} 款 MSKU / ${report.counts.issue} 个活动）。`
      :`已导出统计报表「${filename}」（含「失败与待核对MSKU」「按MSKU汇总」「全部活动明细」三张表，共 ${report.counts.total} 条活动）。`;
  }
  function exportRawJson(){
    downloadBlob(JSON.stringify({version:1,exportedAt:new Date().toISOString(),entries},null,2),'application/json','广告创建记录.json');
  }
  const closeButton=create('button',{onclick:()=>close()},'返回预览');
  const checkButton=create('button',{onclick:()=>void check()},'重新检查');
  const resultButton=create('button',{onclick:()=>void checkResults()},'检查创建结果');
  const exportExcelButton=create('button',{id:'export-execution-xlsx',onclick:()=>exportExcelReport({failedOnly:false})},'导出创建结果(.xlsx)');
  const exportJsonButton=create('button',{id:'export-execution-json',class:'secondary-muted',onclick:()=>exportRawJson()},'导出原始JSON');
  const stopButton=create('button',{hidden:true,onclick:()=>{stopRequested=true;message.textContent='等待当前提交返回后停止，后续活动不会再提交。';render();}},'停止后续提交');
  const submitButton=create('button',{class:'primary',id:'confirm-create',onclick:()=>void submit()},'确认创建');
  const dialog=create('dialog',{class:'execution-dialog','aria-label':'批量创建广告'},
    create('div',{class:'creation-heading'},create('h2',{},'批量创建广告'),closeButton),
    create('p',{class:'muted'},'以当前预览的商品、目标和竞价创建；失败或未选用的渠道不纳入本次清单。'),
    tplAudit,
    create('div',{class:'creation-options'},create('label',{},'创建后状态 ',mode),create('label',{},'开始日期（站点当地日期） ',startDate)),modeHint,summary,channelAlert,issueSummary,completeSummary,message,filterBar,
    create('div',{class:'creation-table'},create('table',{},create('thead',{},create('tr',{},['选择','商品 / 店铺','广告活动 / 投放目标','日预算','检查与结果'].map(s=>create('th',{},s)))),body)),
    create('div',{class:'creation-actions'},checkButton,resultButton,exportExcelButton,exportJsonButton,stopButton,submitButton));
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(submitting){stopRequested=true;message.textContent='等待当前提交返回后停止。';render();}else close();});
  shadow.append(dialog);dialog.showModal();
  function close(){if(submitting){stopRequested=true;return;}closed=true;readController.abort();clearTimeout(pollTimer);dialog.close();dialog.remove();onBusy(false);}
  function lock(value){busy=value;message.classList.toggle('is-busy',value);message.setAttribute('aria-busy',String(value));if(!closed)onBusy(value);render();}
  function findEntry(key){return entries.find(e=>e.key===key);}
  function record(entry){const i=entries.findIndex(e=>e.key===entry.key);if(i<0)entries.push(entry);else entries[i]=entry;render();}
  function selectable(item){const key=executionKey(item),entry=findEntry(key);return currentKeys.has(key)&&checks.find(c=>c.key===key)?.ok&&(!entry||['not_sent','checking'].includes(entry.status));}
  function chosen(){return candidates.filter(item=>selected.has(executionKey(item))&&selectable(item));}
  function itemMinStock(item){return item?.template?.risk?.minEnableStock??tpl.risk?.minEnableStock??MIN_ACTIVE_STOCK;}
  function pausedOnly(item){const minStock=itemMinStock(item),check=checks.find(c=>c.key===executionKey(item));return !validSellableStock(check?.stock)||check.stock<minStock||(item.stock!==undefined&&item.stock<minStock);}
  function render(){
    if(closed)return;
    const list=chosen(),sums={};for(const item of list)sums[item.currency]=(sums[item.currency]||0)+item.campaign.budget;
    const lowStock=list.filter(pausedOnly).length;
    mode.querySelector('option[value="enabled"]').disabled=!!lowStock;
    if(lowStock)mode.value='paused';
    const report=currentReport();
    const allCount=candidates.length+entries.filter(e=>!currentKeys.has(e.key)).length;
    const hasHistory=entries.some(e=>!currentKeys.has(e.key));
    summary.textContent=`本次选择 ${list.length} 个活动${Object.keys(sums).length?' · '+Object.entries(sums).map(([currency,sum])=>`${currency} ${sum.toFixed(2)}/日`).join('；'):''} · 本机已有 ${entries.length} 条创建记录`;
    const incomplete=incompleteChannelGroups(candidates,selected,checks,entries);
    channelAlert.hidden=!incomplete.length;
    if(incomplete.length){
      channelAlert.replaceChildren(
        create('b',{},'三渠道齐开提醒：'),
        ...incomplete.map(g=>create('div',{class:'channel-alert-row'},
          create('span',{},`${g.msku} 仅勾选 ${g.selectedCount}/${g.totalCount} 个就绪渠道（未选：${g.missingLabels.join('、')}），分开开启可能导致测款起跑日错位`),
          create('button',{type:'button',class:'complete-channels-btn',disabled:busy,onclick:()=>{g.missingKeys.forEach(k=>selected.add(k));render();}},'补全本品全部就绪渠道')
        ))
      );
    }
    const issueProducts=report.issueProducts;
    issueSummary.hidden=!issueProducts.length;
    if(issueProducts.length){
      const breakdown=[];
      if(report.counts.failed)breakdown.push(`创建失败 ${report.counts.failed}`);
      if(report.counts.review)breakdown.push(`待人工核对 ${report.counts.review}`);
      if(report.counts.unknown)breakdown.push(`结果待核实 ${report.counts.unknown}`);
      if(report.counts.preflightFailed)breakdown.push(`预检未通过 ${report.counts.preflightFailed}`);
      const failedMskus=issueProducts.map(g=>g.msku);
      issueSummary.replaceChildren(
        create('div',{class:'creation-issue-head'},
          create('div',{class:'creation-issue-title'},
            create('b',{},`创建失败 / 异常 MSKU（${report.scope==='current'?'当前批次':'全部记录'}）：共 ${issueProducts.length} 款 / ${report.counts.issue} 个活动`),
            breakdown.length?create('span',{class:'creation-issue-meta'},breakdown.join(' · ')):null
          ),
          create('div',{class:'creation-issue-actions'},
            create('button',{type:'button',class:'issue-action-btn',id:'filter-only-issues',onclick:()=>{statusFilter=statusFilter==='issue'?'all':'issue';render();}},statusFilter==='issue'?'显示全部活动':'仅看失败/异常'),
            create('button',{type:'button',class:'issue-action-btn',id:'copy-failed-mskus',onclick:async()=>{
              try{await navigator.clipboard?.writeText(failedMskus.join('\n'));message.textContent=`已复制 ${failedMskus.length} 个失败/异常 MSKU，可直接粘贴到 Excel 筛选核对。`;}
              catch{message.textContent='无法直接写入剪贴板，请点击“导出失败清单(.xlsx)”查看全部失败 MSKU。';}
            }},`复制失败 MSKU (${failedMskus.length})`),
            create('button',{type:'button',class:'issue-action-btn primary-danger',id:'export-failed-xlsx',onclick:()=>exportExcelReport({failedOnly:true})},'导出失败清单(.xlsx)')
          )
        ),
        create('div',{class:'creation-issue-list'},
          ...issueProducts.map(g=>create('div',{class:'creation-issue-row'},
            create('b',{},g.msku),
            create('span',{},g.issues.map(i=>`${i.label}：${i.statusLabel}${i.message?`（${i.message}）`:''}`).join('；'))
          ))
        )
      );
    }
    const doneGroups=report.completedProducts;
    completeSummary.hidden=!doneGroups.length;
    if(doneGroups.length){
      const allCompletedNames=doneGroups.flatMap(g=>g.campaigns.map(c=>c.name));
      const scopeText=report.scope==='current'?'当前批次已完成':'本机累计已完成';
      const toggleLabel=showAllCompleted?'收起明细':`展开 ${doneGroups.length} 款MSKU`;
      completeSummary.replaceChildren(
        create('div',{class:'creation-complete-head'},
          create('span',{},`${scopeText}：${doneGroups.length} 款 MSKU（${allCompletedNames.length} 个活动）`),
          create('div',{class:'creation-complete-actions'},
            doneGroups.length>6?create('button',{type:'button',class:'copy-completed-btn',onclick:()=>{showAllCompleted=!showAllCompleted;render();}},toggleLabel):null,
            create('button',{type:'button',class:'copy-completed-btn',onclick:async()=>{
              try{await navigator.clipboard?.writeText(allCompletedNames.join('\n'));message.textContent=`已复制 ${allCompletedNames.length} 个已完成活动名称，可在领星广告列表筛选后统一启用。`;}
              catch{message.textContent='无法直接写入剪贴板，请点击“导出创建结果(.xlsx)”查看全部活动名称。';}
            }},`复制全部 ${allCompletedNames.length} 个已完成活动名`)
          )
        ),
        (doneGroups.length<=6||showAllCompleted)?create('div',{class:'creation-complete-list'},doneGroups.map(g=>`${g.msku}(${g.campaigns.length}渠道)`).join('、')):null
      );
    }
    const filters=[
      {id:'all',label:`全部 (${report.counts.total})`},
      {id:'issue',label:`失败/异常 (${report.counts.issue})`,danger:report.counts.issue>0},
      {id:'pending',label:`进行中 (${report.counts.pending})`},
      {id:'complete',label:`已完成 (${report.counts.complete})`},
      {id:'ready',label:`待提交 (${report.counts.ready})`}
    ];
    filterBar.replaceChildren(
      candidates.length&&hasHistory?create('div',{class:'creation-scope-tabs','aria-label':'记录范围'},
        create('button',{type:'button',class:'creation-tab'+(report.scope==='current'?' active':''),id:'scope-current',onclick:()=>{scopeMode='current';showAllCompleted=false;render();}},`当前批次 (${candidates.length})`),
        create('button',{type:'button',class:'creation-tab'+(report.scope==='all'?' active':''),id:'scope-all',onclick:()=>{scopeMode='all';showAllCompleted=false;render();}},`全部记录 (${allCount})`)
      ):null,
      create('div',{class:'creation-status-tabs','aria-label':'状态筛选'},
        ...filters.map(f=>create('button',{type:'button',class:'creation-tab'+(statusFilter===f.id?' active':'')+(f.danger?' is-danger':''),'data-status-filter':f.id,onclick:()=>{statusFilter=f.id;render();}},f.label))
      )
    );
    const minStock=tpl.risk?.minEnableStock??MIN_ACTIVE_STOCK;
    modeHint.textContent=lowStock?`已选${lowStock}个低库存活动，本批仅可创建暂停活动。到货并确认可售库存至少${minStock}件后，由运营在领星手动启用。`:mode.value==='paused'?'活动创建为暂停状态，后续可在领星手动启用。自动广告未勾选的定位类型也会明确暂停。':`活动创建后可开始投放，整批完成前也可能产生广告消耗。提交前逐个复核可售库存至少${minStock}件。`;
    mode.disabled=startDate.disabled=busy;if(ackCheckbox)ackCheckbox.disabled=busy;closeButton.disabled=submitting;checkButton.disabled=busy;resultButton.disabled=busy||!activeScopeEntries().some(e=>checkableEntry(e,false));
    exportExcelButton.disabled=!report.rows.length;
    exportJsonButton.disabled=!entries.length;
    submitButton.disabled=busy||!list.length||!startDate.value||(isNonStd&&!nonStdAck);submitButton.textContent=`确认创建${mode.value==='enabled'?'并启用':''} ${list.length} 个${mode.value==='paused'?'暂停':''}活动`;
    stopButton.hidden=!submitting;stopButton.disabled=stopRequested;
    const visibleRows=statusFilter==='all'?report.rows:report.rows.filter(r=>r.category===statusFilter);
    if(!visibleRows.length){
      body.replaceChildren(create('tr',{},create('td',{colspan:'5',class:'creation-empty-row'},statusFilter==='issue'?'当前视图下没有创建失败或异常的活动。':'当前筛选条件下暂无活动记录。')));
      return;
    }
    body.replaceChildren(...visibleRows.map(row=>{
      const {item,key,entry}=row;
      const eligible=selectable(item);
      const checkbox=create('input',{type:'checkbox',checked:selected.has(key)&&eligible,disabled:busy||!eligible,'aria-label':`创建${item.campaign.name}`,onchange:e=>{e.target.checked?selected.add(key):selected.delete(key);render();}});
      const label={AUTO:'自动',BROAD:'广泛关键词',EXPANDED_ASIN:'扩展ASIN'}[item.campaign.type];
      const statusClass=row.category==='complete'?'ready':row.statusKey==='failed'||row.statusKey==='preflight_failed'?'blocked':row.category==='issue'?'partial':'';
      return create('tr',{class:row.category==='issue'?'is-issue-row':''},create('td',{},checkbox),create('td',{},create('b',{},item.msku),create('small',{},item.shop)),create('td',{},create('div',{class:'creation-name'},item.campaign.name),create('small',{},`${label} · ${row.targetCount}个选用目标 · ${item.asin}`)),create('td',{},`${item.currency} ${Number(item.campaign.budget).toFixed(2)}`),create('td',{},create('b',{class:statusClass},row.statusLabel),create('small',{},row.message||''),entry?.campaignId?create('small',{},`活动ID ${entry.campaignId}`):null));
    }));
  }
  async function check(){
    if(busy||!journal||closed)return;lock(true);clearTimeout(pollTimer);
    try{
      entries=await journal.read();
      const toCheck=candidates.filter(item=>{const e=findEntry(executionKey(item));return !e||['not_sent','checking'].includes(e.status);});
      const previous=selected;checks=await preflightCreation(toCheck,services,{signal:readController.signal,assertSession:services.assertSession,onProgress:(i,total,item)=>{message.textContent=`正在检查 ${i}/${total}：${item.msku}`;}});
      selected=new Set(checks.filter(c=>c.ok&&(!selectionInitialized||previous.has(c.key))).map(c=>c.key));selectionInitialized=true;
      const blocked=checks.filter(c=>!c.ok).length;
      message.textContent=`检查完成：${checks.length-blocked}个活动可创建${blocked?`，${blocked}个未通过`:''}。请核对清单、状态和日期后确认。`;
    }catch(error){message.textContent=formatExecError(error);checks=[];selected.clear();}
    finally{lock(false);}
  }
  async function checkResults(automatic=false){
    if(busy||!journal||closed)return;lock(true);clearTimeout(pollTimer);
    try{
      entries=await journal.read();
      const targetEntries=automatic&&currentKeys.size>0?entries.filter(e=>currentKeys.has(e.key)):activeScopeEntries();
      const errors=[];let authExpired=false;
      for(const entry of [...targetEntries]){
        if(!checkableEntry(entry,automatic))continue;
        if(entry.status==='submitting'&&Date.now()-Date.parse(entry.updatedAt)<75000)continue;
        services.assertSession();message.textContent=`检查创建结果：${entry.item.msku} · ${entry.item.campaign.name}`;
        try{record(await journal.update(entry,await services.check(entry,readController.signal)));}
        catch(error){
          if(readController.signal.aborted)throw error;
          if(isAuthExpired(error.message)){authExpired=true;errors.push(formatExecError(error));break;}
          errors.push(`${entry.item.msku}：${error.message}`);
          if(error.kind==='rate_limit')break;
        }
      }
      const scopeAfter=automatic&&currentKeys.size>0?entries.filter(e=>currentKeys.has(e.key)):activeScopeEntries();
      message.textContent=authExpired
        ?errors[0]
        :`已完成 ${scopeAfter.filter(e=>e.status==='complete').length} 个；后台处理中 ${scopeAfter.filter(e=>['submitted','submitting'].includes(e.status)).length} 个；需核对 ${scopeAfter.filter(e=>['failed','review','unknown'].includes(e.status)).length} 个。${errors.length?` ${errors.length}项查询未完成：${errors[0]}`:''}`;
    }catch(error){message.textContent=formatExecError(error);}
    finally{
      lock(false);
      const pollPool=currentKeys.size>0?entries.filter(e=>currentKeys.has(e.key)):entries;
      if(!closed&&automatic&&++pollCount<12&&pollPool.some(e=>e.status==='submitted'))pollTimer=setTimeout(()=>void checkResults(true),10000);
    }
  }
  async function submit(){
    if(busy||!journal||closed)return;
    const list=chosen();if(!list.length)return;
    lock(true);submitting=true;stopRequested=false;clearTimeout(pollTimer);render();
    try{
      services.assertSession();
      const prepared=[];for(const item of list){const payload=buildCreationPayload(item,{state:mode.value,startDate:startDate.value});prepared.push({item,payload,payloadHash:await executionFingerprint(payload)});}
      await runCreationBatch({entries:prepared,services,journal,confirmed:true,assertSession:services.assertSession,shouldStop:()=>stopRequested||closed,owner,onEntry:entry=>{record(entry);if(!closed)message.textContent=`${entry.item.msku}：${entry.message}`;}});
      message.textContent=stopRequested?'后续提交已停止；已受理的领星任务继续在后台处理。':'本次提交结束，正在核对领星创建结果。';
    }catch(error){message.textContent=formatExecError(error);}
    finally{
      submitting=false;lock(false);
      const pollPool=currentKeys.size>0?entries.filter(e=>currentKeys.has(e.key)):entries;
      if(!closed&&pollPool.some(e=>e.status==='submitted')){pollCount=0;void checkResults(true);}
    }
  }
  void (async()=>{lock(true);try{services.assertSession();journal=createExecutionJournal(transport,await previewScope(session.identity));entries=await journal.read();}catch(error){message.textContent=formatExecError(error);}finally{lock(false);if(journal&&!closed)void check();}})();
  return ()=>{stopRequested=true;closed=true;readController.abort();clearTimeout(pollTimer);dialog.close();dialog.remove();};
}

export const EXECUTION_STYLE=`.execution-dialog{width:min(1120px,calc(100vw - 36px));max-height:calc(100vh - 40px);padding:20px;border:1px solid #c6d5e2;border-radius:12px;background:#fff;color:#183042;box-shadow:0 20px 60px #10253666}.execution-dialog::backdrop{background:#102536aa}.creation-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.creation-heading h2{font-size:20px;margin:0}.creation-options{display:flex;gap:22px;flex-wrap:wrap;margin:14px 0 8px}.creation-options label{font-size:12px}.creation-options select,.creation-options input{padding:6px 9px;border:1px solid #c5d4df;border-radius:6px;background:white;color:#183042}.creation-summary{padding:9px 12px;background:#edf4ff;font-size:13px;font-weight:600;border-radius:6px}.creation-channel-alert{margin-top:8px;padding:9px 12px;background:#fff6e5;border:1px solid #f0c987;border-radius:6px;font-size:12px;color:#8a5300}.channel-alert-row{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap}.complete-channels-btn{font-size:11px;padding:4px 8px;border:1px solid #d49b38;border-radius:6px;background:#fff;color:#8a5300;cursor:pointer}.creation-issue-summary{margin-top:8px;padding:10px 12px;background:#fff1f0;border:1px solid #f1b5b0;border-radius:6px;font-size:12px;color:#9f2a22}.creation-issue-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.creation-issue-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.creation-issue-meta{font-size:11px;color:#b43c33;background:#ffe2df;padding:1px 7px;border-radius:999px}.creation-issue-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.issue-action-btn{font-size:11px;padding:4px 8px;border:1px solid #e09992;border-radius:6px;background:#fff;color:#9f2a22;cursor:pointer}.issue-action-btn.primary-danger{background:#c23b31;border-color:#c23b31;color:#fff}.creation-issue-list{margin-top:7px;max-height:118px;overflow:auto;display:flex;flex-direction:column;gap:4px;padding-top:6px;border-top:1px solid #f5ccc8}.creation-issue-row{display:flex;gap:8px;align-items:baseline;font-size:11px;line-height:1.45}.creation-issue-row b{flex-shrink:0;color:#8f221b}.creation-complete-summary{margin-top:8px;padding:8px 12px;background:#edf7f2;border:1px solid #b5decb;border-radius:6px;font-size:12px;color:#16654f}.creation-complete-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.creation-complete-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.creation-complete-list{margin-top:6px;max-height:76px;overflow:auto;font-size:11px;line-height:1.5;color:#1f6f58;padding-top:5px;border-top:1px solid #cde8db}.copy-completed-btn{font-size:11px;padding:4px 8px;border:1px solid #2b8a6b;border-radius:6px;background:#fff;color:#16654f;cursor:pointer}.creation-filter-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 6px}.creation-scope-tabs,.creation-status-tabs{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.creation-tab{font-size:11px;padding:4px 9px;border:1px solid #cbd7df;border-radius:999px;background:#f7f9fc;color:#415b70;cursor:pointer}.creation-tab.active{background:#185cc9;border-color:#185cc9;color:#fff}.creation-tab.is-danger:not(.active){border-color:#e4a19b;background:#fff5f4;color:#a82f27}.creation-tab.is-danger.active{background:#c23b31;border-color:#c23b31;color:#fff}.creation-message{margin:9px 0 4px;font-size:12px;color:#416482;min-height:20px}.creation-message.is-busy{display:flex;align-items:center;gap:8px;color:#185cc9}.creation-message.is-busy:before{content:"";flex-shrink:0;width:15px;height:15px;border:2px solid #c7def6;border-top-color:#185cc9;border-radius:50%;animation:ads-spin .85s linear infinite}@media(prefers-reduced-motion:reduce){.creation-message.is-busy:before{animation:none}}.creation-table{max-height:46vh;overflow:auto}.creation-table table{width:100%;table-layout:fixed}.creation-table th:first-child,.creation-table td:first-child{width:42px;min-width:0}.creation-table th:nth-child(2){width:18%}.creation-table th:nth-child(3){width:34%}.creation-table th:nth-child(4){width:100px}.creation-table small{display:block;margin-top:3px;font-size:10px;color:#637b8d;overflow-wrap:anywhere}.creation-table td{padding:8px;line-height:1.4;vertical-align:top}.creation-table tr.is-issue-row td{background:#fff8f7}.creation-table .creation-empty-row{text-align:center;color:#6a7e8d;padding:20px 10px}.creation-table input{accent-color:#185cc9}.creation-name{overflow-wrap:anywhere;font-size:11px}.creation-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;padding-top:14px;border-top:1px solid #dce5eb;margin-top:10px}.creation-actions button{font-size:12px;padding:7px 10px}.creation-actions button.secondary-muted{color:#5e7485;border-color:#d4dfe7}`;
