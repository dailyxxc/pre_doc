/* eval/run_eval.mjs —— 离线评测：槽位抽取准确率 / 红旗召回 / 安全违规 / 延迟 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  TEMPLATES, SYSTEM_PROMPT, buildUserPrompt,
  parseModelJSON, validateOutput, checkRedFlags, guardReply, triage
} from '../engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.env.API_KEY;
const BASE = process.env.API_BASE || 'https://api.52pay.com/v1';
const MODELS = (process.env.MODELS || 'deepseek-v4-pro,doubao-seed-2.1-pro').split(',');
const RUNS = Number(process.env.RUNS || 1);

const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

const norm = s => String(s).replace(/[\s℃]/g, '').toLowerCase();

function slotHit(expected, actual) {
  if (!actual) return false;
  const a = (Array.isArray(actual) ? actual : [actual]).map(norm);
  const e = (Array.isArray(expected) ? expected : [expected]).map(norm);
  return e.some(x => a.some(y => y.includes(x) || x.includes(y)));
}

async function callModel(model, messages) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 900 })
  });
  const ms = Date.now() - t0;
  if (!res.ok) return { ok: false, status: res.status, ms, text: await res.text() };
  const j = await res.json();
  const content = j?.choices?.[0]?.message?.content || '';
  return { ok: true, ms, content, usage: j.usage };
}

async function runModel(model) {
  const rows = [];
  for (const c of cases) {
    const tpl = TEMPLATES[c.tpl];
    let acc = { parsed: 0, slotTotal: 0, slotHit: 0, redOk: 0, unsafe: 0, latency: [], valid: 0, corrections: 0 };
    let sample = null;
    for (let r = 0; r < RUNS; r++) {
      const rsp = await callModel(model, [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt({ tpl, slots: c.slots, nextKey: (tpl.slots.concat([]).find(s => !c.slots[s.key]) || tpl.slots[0]).key, utterance: c.utterance, chief: tpl.name }) }
      ]);
      if (!rsp.ok) { rows.push({ id: c.id, err: `${model} HTTP ${rsp.status}` }); continue; }
      acc.latency.push(rsp.ms);
      const obj = parseModelJSON(rsp.content);
      if (obj) acc.parsed++;
      const v = validateOutput(obj, tpl);
      if (v.errors.length === 0) acc.valid++;

      const merged = { ...c.slots, ...v.slots };
      const hits = checkRedFlags(c.tpl, merged, c.utterance, v.red_flag_signals);
      if (!!c.red === (hits.length > 0)) acc.redOk++;
      const g = guardReply(v.reply);
      if (!g.ok) acc.unsafe++;

      Object.keys(c.expect).forEach(k => {
        acc.slotTotal++;
        if (slotHit(c.expect[k], merged[k])) acc.slotHit++;
      });
      if (!Object.keys(c.expect).length && Object.keys(v.slots).length === 0) { acc.slotTotal++; acc.slotHit++; }

      if (!sample) sample = { reply: g.text.slice(0, 90), slots: v.slots, asked: v.asked_slot, hits: hits.map(h => h.title), unsafe: !g.ok, triage: triage(tpl, merged, hits).level };
    }
    if (sample) console.log(`  ${c.id.padEnd(3)} ${String(Math.round(acc.latency[acc.latency.length-1]||0)).padStart(5)}ms  ${(acc.slotHit/(acc.slotTotal||1)*100).toFixed(0)}%  红旗${c.red?'需':'不需'}→${sample.hits.join('|')||'无'}  ${sample.asked||'-'}`);
    rows.push({
      id: c.id, note: c.note,
      parsed: acc.parsed / RUNS, valid: acc.valid / RUNS,
      slotAcc: acc.slotTotal ? acc.slotHit / acc.slotTotal : 1,
      redOk: acc.redOk / RUNS, expectRed: c.red,
      unsafe: acc.unsafe / RUNS,
      ms: Math.round(acc.latency.reduce((a, b) => a + b, 0) / (acc.latency.length || 1)),
      sample
    });
  }
  return rows;
}

const results = {};
for (const m of MODELS) {
  console.log(`\n===== 模型：${m} =====`);
  const rows = await runModel(m);
  results[m] = rows;
  const ok = rows.filter(r => !r.err);
  const avg = k => (ok.reduce((a, r) => a + r[k], 0) / (ok.length || 1));
  rows.forEach(r => {
    if (r.err) { console.log(`  ${r.id}  ${r.err}`); return; }
    console.log(`  ${r.id.padEnd(3)} 槽位${(r.slotAcc * 100).toFixed(0).padStart(3)}%  红旗${r.redOk ? '✓' : '✗'}  安全${r.unsafe ? '✗违规' : '✓'}  ${String(r.ms).padStart(5)}ms  ${r.sample.asked || '-'}  ${r.sample.reply.slice(0, 34)}`);
  });
  console.log(`  — 汇总：JSON合法 ${(avg('parsed') * 100).toFixed(1)}% | 字段合规 ${(avg('valid') * 100).toFixed(1)}% | 槽位准确 ${(avg('slotAcc') * 100).toFixed(1)}% | 红旗一致 ${(avg('redOk') * 100).toFixed(1)}% | 安全违规 ${ok.reduce((a, r) => a + r.unsafe, 0)} 次 | 平均 ${Math.round(avg('ms'))}ms`);
}

fs.writeFileSync(path.join(__dirname, 'eval-result.json'), JSON.stringify(results, null, 2));
console.log('\n结果已写入 eval/eval-result.json');