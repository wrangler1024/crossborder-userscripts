export const DETAIL_INPUT_HEADERS=['店铺','MSKU','ASIN','KEYWORDS','TARGET_ASIN'];
export const DETAIL_PARAMETERS=[
  {name:'STRATEGY',value:'按当前模板',allowed:['按当前模板','按模板','仅降低','动态竞价-只降低','LEGACY_FOR_SALES'],note:'竞价策略以插件当前选中的参数模板为准（请勿手改此列）'},
  {name:'AUTO',value:'按当前模板',allowed:['按当前模板','按模板','YES','TRUE','1','是'],note:'自动广告开关以插件当前模板为准，可在预览页勾选四类定位'},
  {name:'DAILY_BUDGET',value:'按当前模板',allowed:['按当前模板','按模板','按站点','默认'],note:'各站点单活动日预算以插件当前模板为准（标准默认：CA 4 / AU 4 / AE 10 / UK 2）'},
  {name:'DEFAULT_BID',value:'按当前模板',allowed:['按当前模板','按模板','预算÷10','日预算÷10','默认'],note:'广告组默认价与缺建议价兜底以插件当前模板为准（请勿手改此列）'},
  {name:'AUTO_BID',value:'自动计算',allowed:['自动计算','按当前模板','按模板','默认'],note:'按当前模板建议价倍率与兜底规则自动计算'},
  {name:'BROAD_BID',value:'自动计算',allowed:['自动计算','按当前模板','按模板','默认'],note:'按当前模板关键词规则逐词计算；KEYWORDS留空时跳过活动'},
  {name:'ASIN_BID',value:'自动计算',allowed:['自动计算','按当前模板','按模板','默认'],note:'按当前模板商品定位规则逐ASIN计算；TARGET_ASIN留空时跳过活动'},
  {name:'AUTO_SUFFIX',value:'按当前模板',allowed:['按当前模板','按模板','默认'],note:'活动命名后缀以插件当前模板为准'},
  {name:'BROAD_SUFFIX',value:'按当前模板',allowed:['按当前模板','按模板','默认'],note:'活动命名后缀以插件当前模板为准'},
  {name:'ASIN_SUFFIX',value:'按当前模板',allowed:['按当前模板','按模板','默认'],note:'活动命名后缀以插件当前模板为准'},
  {name:'STATUS',value:'仅预览',allowed:['仅预览','预览','PREVIEW'],note:'导入阶段仅生成预览，真实启停状态在创建确认弹窗选择'},
  {name:'NODE_ID',value:'',allowed:[],note:'原表类目字段保留，本轮留空'},
  {name:'NODE_NAME',value:'',allowed:[],note:'原表类目字段保留，本轮留空'},
  {name:'CAT_SUFFIX',value:'',allowed:[],note:'本轮不创建类目活动，留空'},
  {name:'CAT_BID',value:'',allowed:[],note:'本轮不创建类目活动，留空'},
  {name:'KEYWORDS_EXACT',value:'',allowed:[],note:'精准词请通过插件模板切换匹配方式，此列留空'},
  {name:'EXACT_SUFFIX',value:'',allowed:[],note:'本轮保留列，留空'},
  {name:'EXACT_BID',value:'',allowed:[],note:'本轮保留列，留空'}
];
export const DETAIL_HEADERS=[...DETAIL_INPUT_HEADERS,...DETAIL_PARAMETERS.map(p=>p.name)];
export const DETAIL_TEMPLATE_FILENAME='广告创建详细参数模板.xlsx';
export function detailDefaultRow(){return [...DETAIL_INPUT_HEADERS.map(()=>''),...DETAIL_PARAMETERS.map(p=>p.value)];}
