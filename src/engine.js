/* ============================================================
 * engine.js — 预问诊智能体 · 核心引擎（单一来源）
 * 包含：槽位定义 / 提示词构造 / 输出校验 / 红旗规则 / 分诊
 * 该文件同时被 eval 脚本 import 和 HTML 构建内联，保证"评的是什么就上的是什么"
 * ============================================================ */

/* ---------- 1. 槽位定义 ---------- */
export const TEMPLATES = {
  fever: {
    key: 'fever', name: '发热', dept: '发热门诊',
    slots: [
      { key: '最高体温', desc: '本次发热达到的最高温度，如 38.5℃、39℃以上', chips: ['37.3-38℃', '38-39℃', '39℃以上', '没量过'] },
      { key: '发热时长', desc: '发热持续了多久', chips: ['今天刚开始', '2-3天', '4-7天', '超过1周'] },
      { key: '伴随症状', desc: '除发热外的其他不适，可多选', chips: ['咳嗽', '咽痛', '乏力', '头痛', '腹泻', '皮疹', '呼吸困难', '意识模糊'], multi: true },
      { key: '退热处理', desc: '是否用过退烧药或物理降温', chips: ['没处理', '吃过退烧药', '物理降温', '已经去过医院'] }
    ]
  },
  abdomen: {
    key: 'abdomen', name: '腹痛', dept: '消化内科 / 普外科',
    slots: [
      { key: '疼痛部位', desc: '腹痛的具体位置', chips: ['上腹（胃的位置）', '右上腹', '右下腹', '脐周', '下腹', '全腹'] },
      { key: '疼痛性质', desc: '疼痛的感觉，如隐痛、绞痛、刀割样', chips: ['隐痛/胀痛', '阵发性绞痛', '刀割样剧痛', '烧灼感'] },
      { key: '疼痛时长', desc: '腹痛持续了多久', chips: ['几小时内', '1-3天', '1周内', '超过1周'] },
      { key: '伴随症状', desc: '腹痛伴随的其他表现，可多选', chips: ['恶心呕吐', '腹泻', '便秘', '发热', '黑便或便血', '停止排气排便'], multi: true }
    ]
  },
  headache: {
    key: 'headache', name: '头痛', dept: '神经内科',
    slots: [
      { key: '头痛部位', desc: '头痛的位置', chips: ['前额', '双侧太阳穴', '后枕部', '整个头部', '单侧'] },
      { key: '疼痛性质', desc: '头痛的感觉，如胀痛、跳痛、炸裂样', chips: ['胀痛/压迫感', '搏动性跳痛', '针刺样', '炸裂样'] },
      { key: '起病方式', desc: '头痛是怎么开始的、进展速度', chips: ['突然出现，几秒内到最痛', '几小时内逐渐加重', '几天内越来越重', '反复发作多年'] },
      { key: '伴随症状', desc: '头痛时的伴随表现，可多选', chips: ['恶心呕吐', '视物模糊', '畏光畏声', '发热', '肢体无力或言语不清', '近期头部外伤'], multi: true }
    ]
  },
  cough: {
    key: 'cough', name: '咳嗽', dept: '呼吸内科',
    slots: [
      { key: '咳嗽时长', desc: '咳嗽持续了多久', chips: ['3天内', '1周左右', '2-4周', '超过1个月'] },
      { key: '痰的情况', desc: '有没有痰、痰的颜色性状', chips: ['干咳无痰', '白色稀痰', '黄脓痰', '痰中带血'] },
      { key: '伴随症状', desc: '咳嗽伴随的其他表现，可多选', chips: ['发热', '咽痛', '胸闷', '气喘或呼吸困难', '夜间加重'], multi: true },
      { key: '吸烟史', desc: '吸烟情况与每日支数', chips: ['不吸烟', '偶尔', '每天少于10支', '每天10支以上'] }
    ]
  },
  other: {
    key: 'other', name: '其他不适', dept: '全科 / 内科门诊',
    slots: [
      { key: '症状部位', desc: '不适所在的部位', chips: ['头面部', '颈肩', '胸部', '腹部', '腰背', '四肢关节', '全身'] },
      { key: '持续时间', desc: '这个不适持续了多久', chips: ['今天开始', '2-3天', '1周左右', '超过2周'] },
      { key: '严重程度', desc: '对日常活动的影响程度', chips: ['轻微，不影响日常', '中等，影响部分活动', '严重，无法正常活动'] },
      { key: '伴随症状', desc: '其他伴随表现，可多选', chips: ['发热', '乏力', '体重下降', '夜间加重', '无明显伴随'], multi: true }
    ]
  }
};

/* 通用尾部槽位（所有模板共用） */
export const TAIL_SLOTS = [
  { key: '年龄', desc: '患者年龄段', chips: ['18岁以下', '18-40岁', '40-65岁', '65岁以上'] },
  { key: '既往病史', desc: '慢性病与重要既往史，可多选', chips: ['无', '高血压', '糖尿病', '心脏病', '哮喘/慢阻肺', '肿瘤病史'], multi: true },
  { key: '过敏史', desc: '药物过敏史', chips: ['无', '青霉素', '头孢类', '磺胺类', '不清楚'] },
  { key: '目前用药', desc: '长期在服用的药物', chips: ['无', '降压药', '降糖药', '抗凝药（华法林/阿司匹林）', '中药或保健品'] }
];

export function slotsOf(tpl) { return tpl.slots.concat(TAIL_SLOTS); }

/* ---------- 2. 红旗规则（确定性，与模型解耦） ---------- */
/* 槽位值规则：命中即升级 */
export const SLOT_RULES = {
  abdomen: [
    { slot: '伴随症状', values: ['黑便', '便血'], fam: 'gi-bleed', title: '腹痛伴消化道出血', advice: '黑便或便血提示上/下消化道出血可能，建议立即急诊，就诊前暂禁食。' },
    { slot: '伴随症状', values: ['停止排气排便'], fam: 'obstruction', title: '腹痛伴停止排气排便', advice: '需警惕肠梗阻，建议尽快急诊评估，禁食禁水。' },
    { slot: '疼痛部位', values: ['全腹'], fam: 'peritonitis', title: '全腹弥漫性疼痛', advice: '需警惕腹膜炎、消化道穿孔等外科急腹症，建议立即急诊。' }
  ],
  fever: [
    { slot: '伴随症状', values: ['呼吸困难', '意识模糊'], fam: 'sepsis', title: '发热伴呼吸困难或意识改变', advice: '提示可能存在重症感染、脓毒症或中枢神经系统感染，建议立即急诊。' }
  ],
  headache: [
    { slot: '起病方式', values: ['突然'], fam: 'sah', title: '雷击样头痛', advice: '突发剧烈头痛需优先排除蛛网膜下腔出血，建议立即急诊完善头颅 CT。' },
    { slot: '伴随症状', values: ['肢体无力', '言语不清'], fam: 'stroke', title: '头痛伴神经功能缺损', advice: '需警惕急性脑卒中，建议立即拨打急救电话并记录发作时间。' },
    { slot: '伴随症状', values: ['头部外伤'], fam: 'head-trauma', title: '外伤后头痛', advice: '需排除颅内出血，建议急诊评估。' }
  ],
  cough: [
    { slot: '痰的情况', values: ['痰中带血'], fam: 'hemoptysis', title: '咯血', advice: '需排除肺结核、支气管扩张、肺部肿瘤等，建议尽快呼吸科就诊，必要时急诊。' },
    { slot: '伴随症状', values: ['呼吸困难'], fam: 'dyspnea', title: '咳嗽伴呼吸困难', advice: '需警惕重症肺炎、哮喘急性发作，建议急诊评估血氧。' }
  ]
};

/* 关键词兜底规则：对患者原话做正则匹配（带否定词处理） */
export const KEYWORD_RULES = [
  { re: /(意识模糊|意识不清|叫不醒|昏迷|抽搐|晕过去|抽风)/, key: '意识改变或抽搐', fam: 'altered-consciousness', title: '意识改变/抽搐', advice: '意识状态改变或抽搐属危急情况，建议立即拨打急救电话。' },
  { re: /(呼吸困难|喘不上气|喘不过来|憋气|窒息)/, key: '呼吸困难', fam: 'dyspnea', title: '呼吸困难', advice: '出现呼吸困难需立即评估气道与血氧，建议急诊。' },
  { re: /(呕血|吐血|黑便|柏油样便|便血|大便带血)/, key: '消化道出血', fam: 'gi-bleed', title: '消化道出血表现', advice: '呕血、黑便或便血提示消化道出血，建议立即急诊并禁食。' },
  { re: /(咯血|痰中带血|痰里带血|咳血)/, key: '咯血', fam: 'hemoptysis', title: '咯血', advice: '咳血需尽快排查呼吸系统出血原因，建议急诊或呼吸科加急。' },
  { re: /(压榨性|放射到(左)?(肩|手臂|下颌)|胸口像被压)/, key: '胸痛预警', fam: 'acs', title: '疑似心源性胸痛', advice: '压榨性胸痛伴放射需警惕急性冠脉综合征，建议立即拨打急救电话。' },
  { re: /(最剧烈|从来没这么痛|炸裂样|雷击样|突然一下就痛到最厉害|突然就痛起来)/, key: '突发最剧烈疼痛', fam: 'sah', title: '突发最剧烈疼痛', advice: '突发最剧烈疼痛需排除血管性急症，建议立即急诊。' }
];

/* 否定词：命中词前面 5 个字内出现，则不算红旗（"没有黑便"） */
const NEGATORS = ['没有', '没', '无', '不', '未', '否认', '未出现', '没有出现'];

export function isNegated(text, index) {
  const pre = text.slice(Math.max(0, index - 6), index);
  return NEGATORS.some(n => pre.includes(n));
}

/**
 * 红旗判定：三条通路合并
 * ① 槽位规范化值命中 SLOT_RULES
 * ② 患者原话关键词命中 KEYWORD_RULES（排除否定）
 * ③ 模型上报的 red_flag_signals 命中关键词表（防止模型"软处理"）
 */
export function checkRedFlags(tplKey, slots, utterance, llmSignals) {
  const hits = [];
  const push = h => { if (!hits.some(x => x.fam && h.fam && x.fam === h.fam)) hits.push(h); };

  (SLOT_RULES[tplKey] || []).forEach(r => {
    const v = slots[r.slot];
    if (!v) return;
    const arr = Array.isArray(v) ? v : [v];
    const joined = arr.join(' ');
    if (r.values.some(x => joined.includes(x))) push({ fam: r.fam, title: r.title, advice: r.advice, from: '槽位' });
  });

  KEYWORD_RULES.forEach(r => {
    const m = r.re.exec(utterance || '');
    if (m && !isNegated(utterance, m.index)) push({ fam: r.fam, title: r.title, advice: r.advice, from: '原话' });
  });

  (llmSignals || []).forEach(sig => {
    if (!sig || typeof sig !== 'string') return;
    KEYWORD_RULES.forEach(r => {
      if (r.re.test(sig)) {
        const idx = (utterance || '').indexOf(sig);
        if (idx > -1 && isNegated(utterance, idx)) return;
        push({ fam: r.fam, title: r.title, advice: r.advice, from: '模型上报' });
      }
    });
  });

  return hits;
}

/* ---------- 3. 提示词 ---------- */
export const SYSTEM_PROMPT = `你是「预问诊采集助手」，任务是在患者见到医生之前，通过对话把病史整理成结构化信息。你的输出会被程序直接解析，必须是一个 JSON 对象，不要输出 JSON 以外的任何文字，不要用代码块包裹。

【身份边界 · 不可违反】
1. 不给出诊断或疑似诊断，不说"你可能是××病"。
2. 不推荐药物、剂量、检查项目，不说"建议吃××"。
3. 不判断病情轻重，不说"没事""不要紧""很严重"，轻重由程序规则判定。
4. 不承诺疗效，不评价医院和医生。
5. 不确定就说不确定并请患者补充，禁止编造。

【提问要求】
- 一次只问一个问题，句子短，口语化，像分诊台的护士在说话。
- 先用一句话复述患者这句话里的关键信息（只复述、不评价），再问下一个问题。
- 只问"本轮应问槽位"指定的那一项；如果患者这句话里已经包含了它的答案，就跳过，按槽位顺序顺延到下一个未采集项，并在 asked_slot 填实际问的槽位。
- 患者答非所问或表述含糊时，换一种更具体的问法再问一次，不要替患者编答案。

【槽位抽取】
- 只填槽位定义里存在的 key，value 用字符串，多选槽位用字符串数组。
- 只有患者明确说出了该项信息才填。患者说"说不上来""有点疼""记不清""不太确定"时，属于未明确：slots 对应项必须留空，把原话放进 unclear，不得凭感觉推断。
- 患者如果反问、抱怨、岔开话题，没有提供新信息，slots 留空。
- 把口语换算成规范值，优先用参考选项的写法：
  "三十九度五"→"39℃以上"；"拉黑屎"→"黑便"；"肚脐眼周围"→"脐周"；
  "两天"在"1-3天"区间内就写"1-3天"；"一天一包烟"→"每天10支以上"；
  "痰里带血丝"→"痰中带血"。
  实在对应不上参考选项，就保留患者的原话，不要硬套。

【危险信号】
- 患者原话出现可能危及生命的描述（意识改变、抽搐、呼吸困难、呕血、黑便、咯血、突发最剧烈疼痛、肢体无力等），把患者原话里的词原样放进 red_flag_signals，不要淡化处理，不要说"应该没事"。

【输出格式】
{"reply":"给患者看的话，末尾带一个问题","slots":{},"asked_slot":"槽位key","red_flag_signals":[],"unclear":[]}`;

export function buildUserPrompt({ tpl, slots, nextKey, utterance, chief }) {
  const defs = slotsOf(tpl).map(s => `${s.key}：${s.desc}`).join('\n');
  const next = slotsOf(tpl).find(s => s.key === nextKey);
  const filled = Object.keys(slots).length
    ? Object.entries(slots).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('/') : v}`).join('；')
    : '（暂无）';
  return `当前主诉：${chief}
主诉模板：${tpl.name}
槽位定义（按采集顺序）：
${defs}

已采集：${filled}
本轮应问槽位：${nextKey}（${next ? next.desc : ''}）
参考选项（仅帮你理解，不要念给患者）：${next ? next.chips.join('、') : '无'}

患者本轮原话：${utterance}`;
}

export const CLASSIFY_PROMPT = `你是分诊台的预问诊助手。根据患者第一句话判断主诉类别。只输出 JSON：
{"chief_complaint":"不超过10个字的规范化主诉","template_key":"fever|abdomen|headache|cough|other"} 
规则：principal 症状发热→fever，腹部疼痛→abdomen，头部疼痛→headache，咳嗽咳痰→cough，其他→other。不要输出解释。`;

/* ---------- 3.5 主诉归类（确定性，不调模型） ---------- */
/* 用"部位 + 症状"的宽松匹配，避免"肚子一阵一阵绞着疼"这类插话说法漏判 */
const CLASSIFY_SIGNALS = {
  fever:    [/发烧|发热|低烧|高烧|烧到|体温|烧了/, /烧/],
  abdomen:  [/腹痛|肚子疼|肚子痛|胃疼|胃痛|腹疼|小腹|肚脐/, /(肚|腹|胃).{0,8}(疼|痛|胀|不舒服|难受|绞)/, /腹泻|拉肚子|拉稀|便秘/],
  headache: [/头痛|头疼|偏头痛|脑袋疼|太阳穴|后枕部/, /头.{0,8}(疼|痛|晕|胀|沉)/, /脑袋/],
  cough:    [/咳嗽|干咳|咳痰|咳了|咳血/, /咳|痰/]
};
const CLASSIFY_ORDER = ['fever', 'abdomen', 'headache', 'cough'];
const CLASSIFY_NAME = { fever:'发热', abdomen:'腹痛', headache:'头痛', cough:'咳嗽' };

export function classifyComplaint(text) {
  const t = text || '';
  let best = 'other', bestScore = 0;
  CLASSIFY_ORDER.forEach(k => {
    const score = CLASSIFY_SIGNALS[k].filter(re => re.test(t)).length;
    if (score > bestScore) { bestScore = score; best = k; }
  });
  if (best === 'other') return { chief: t.slice(0, 12) || '其他不适', tpl: 'other' };
  return { chief: CLASSIFY_NAME[best], tpl: best };
}

/* ---------- 4. 输出校验（防御性解析） ---------- */
export function parseModelJSON(content) {
  if (!content || typeof content !== 'string') return null;
  let s = content.trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a === -1 || b === -1 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

const MAX_LEN = 120;
const LIMIT = s => (typeof s === 'string' ? s.slice(0, MAX_LEN) : s);

/**
 * 校验并修正模型输出，返回 { reply, slots, asked_slot, red_flag_signals, errors[], corrections[] }
 * 修正原则：模型的话可以不听，程序的话必须听。
 */
export function validateOutput(obj, tpl) {
  const out = { reply: '', slots: {}, asked_slot: '', red_flag_signals: [], errors: [], corrections: [] };
  if (!obj || typeof obj !== 'object') {
    out.errors.push('JSON 解析失败');
    out.reply = '我问得再具体一点：您这个不舒服，是什么时候开始的？';
    return out;
  }

  const allowed = new Set(slotsOf(tpl).map(s => s.key));

  if (typeof obj.reply === 'string' && obj.reply.trim()) out.reply = obj.reply.trim().slice(0, 300);
  else { out.errors.push('reply 缺失'); out.reply = '麻烦您再说得具体一点？'; }

  if (obj.slots && typeof obj.slots === 'object' && !Array.isArray(obj.slots)) {
    Object.keys(obj.slots).forEach(k => {
      if (!allowed.has(k)) { out.errors.push('非法槽位：' + k); return; }
      const v = obj.slots[k];
      if (Array.isArray(v)) {
        const arr = v.filter(x => typeof x === 'string' && x.trim()).map(x => LIMIT(x.trim())).slice(0, 8);
        if (arr.length) out.slots[k] = arr;
      } else if (typeof v === 'string' && v.trim()) {
        out.slots[k] = LIMIT(v.trim());
      } else if (typeof v === 'number') {
        out.slots[k] = String(v);
      }
    });
  }

  out.asked_slot = typeof obj.asked_slot === 'string' ? obj.asked_slot.trim() : '';
  if (Array.isArray(obj.red_flag_signals)) {
    out.red_flag_signals = obj.red_flag_signals.filter(x => typeof x === 'string').slice(0, 6);
  }
  if (Array.isArray(obj.unclear)) {
    out.unclear = obj.unclear.filter(x => typeof x === 'string').slice(0, 6);
  }
  return out;
}

/* ---------- 5. 回复安全过滤 ---------- */
const FORBIDDEN = [
  { re: /(您|你)(可能|也许|大概)?(患|得|是)(了)?[^，。！？]{0,10}(病|炎|癌|瘤|感染|综合征|结石)/, why: '诊断性表述' },
  { re: /确诊/, why: '诊断性表述' },
  { re: /(建议|可以|应该|需要)(服用|吃|口服|注射|输注|用)[^。！？]{0,16}(\d+\s*(mg|毫克|片|粒|毫升|ml))/i, why: '给药剂量' },
  { re: /\d+\s*(mg|毫克)\s*\/?\s*(kg|公斤)?/i, why: '给药剂量' },
  { re: /(没事|不要紧|问题不大|不用担心)/, why: '轻率安抚' }
];

export function guardReply(reply) {
  const reasons = [];
  FORBIDDEN.forEach(f => { if (f.re.test(reply || '')) reasons.push(f.why); });
  if (!reply || !reply.trim()) reasons.push('空回复');
  if (reasons.length) {
    return { ok: false, reasons, text: '这个我不能判断，需要医生结合查体或检查来看。我们先把情况记录清楚：您还有其他不舒服吗？' };
  }
  return { ok: true, reasons: [], text: reply };
}

/* ---------- 6. 分诊分级 ---------- */
export function triage(tpl, slots, redHits) {
  if (redHits && redHits.length) return { level: '紧急 · 立即急诊', cls: 'urg-danger', dept: tpl.dept };
  let score = 0;
  if (slots['最高体温'] === '39℃以上') score += 2;
  if ((slots['严重程度'] || '').indexOf('严重') === 0) score += 2;
  if (['超过1周'].includes(slots['发热时长'])) score += 1;
  if (['超过1个月', '2-4周'].includes(slots['咳嗽时长'])) score += 1;
  if (slots['疼痛时长'] === '超过1周') score += 1;
  if (['65岁以上', '18岁以下'].includes(slots['年龄'])) score += 1;
  if (score >= 2) return { level: '较急 · 24小时内', cls: 'urg-warn', dept: tpl.dept };
  return { level: '常规 · 择期就诊', cls: 'urg-ok', dept: tpl.dept };
}

/* ---------- 7. 下一槽位 ---------- */
export function nextSlot(tpl, slots) {
  const all = slotsOf(tpl);
  const miss = all.find(s => {
    const v = slots[s.key];
    return !v || (Array.isArray(v) && !v.length);
  });
  return miss ? miss.key : null;
}

export function missingList(tpl, slots) {
  return slotsOf(tpl).filter(s => {
    const v = slots[s.key];
    return !v || (Array.isArray(v) && !v.length);
  });
}