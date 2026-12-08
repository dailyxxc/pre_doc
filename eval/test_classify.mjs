/* test_classify.mjs —— 主诉归类的单元测试（纯规则，不调接口，零成本）
 * 运行：node eval/test_classify.mjs
 */
import { classifyComplaint } from '../src/engine.js';

const CASES = [
  // 常见直白说法
  ['我发烧三天了', 'fever'],
  ['烧到三十九度五', 'fever'],
  ['肚子疼', 'abdomen'],
  ['我头痛', 'headache'],
  ['最近老是咳嗽', 'cough'],
  // 带插话、口语化的说法（容易漏判的部分）
  ['我这几天肚子一阵一阵绞着疼', 'abdomen'],
  ['右边肚子下面绞着疼，大概两天', 'abdomen'],
  ['就是肚脐眼周围不得劲儿，隐隐的', 'abdomen'],
  ['胃这一块老是胀', 'abdomen'],
  ['拉肚子拉了三天', 'abdomen'],
  ['太阳穴两边一跳一跳地疼', 'headache'],
  ['脑袋昏昏沉沉还胀', 'headache'],
  ['咳了快一个月，有黄痰', 'cough'],
  ['嗓子痒，总想咳', 'cough'],
  // 非四类主诉，应落到 other 而不是硬套
  ['脖子后面酸胀，坐久了更明显', 'other'],
  ['脚踝扭了一下有点肿', 'other'],
  ['晚上老是出虚汗', 'other'],
  // 模糊/极短输入不应崩
  ['不舒服', 'other'],
  ['', 'other']
];

let pass = 0;
const fails = [];
for (const [text, expect] of CASES) {
  const r = classifyComplaint(text);
  if (r.tpl === expect) pass++;
  else fails.push({ text: text || '(空)', expect, got: r.tpl, chief: r.chief });
}

console.log(`主诉归类：${pass}/${CASES.length} 通过`);
if (fails.length) {
  console.log('未通过：');
  fails.forEach(f => console.log(`  "${f.text}"  期望 ${f.expect}，实际 ${f.got}（${f.chief}）`));
  process.exitCode = 1;
}