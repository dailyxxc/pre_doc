#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""构建脚本：把 src/engine.js 内联进 src/template.html，产出单文件 index.html

用法：python3 build.py
"""
import datetime
import io
import os

HERE = os.path.dirname(os.path.abspath(__file__))

with io.open(os.path.join(HERE, 'src', 'engine.js'), encoding='utf-8') as f:
    engine = f.read()

# engine.js 是 ESM（便于 eval 直接 import），内联时去掉 export 关键字
engine = engine.replace('export const ', 'const ').replace('export function ', 'function ')

with io.open(os.path.join(HERE, 'src', 'template.html'), encoding='utf-8') as f:
    tpl = f.read()

assert '/*__ENGINE__*/' in tpl, 'template.html 缺少 /*__ENGINE__*/ 占位符'

out = tpl.replace('/*__ENGINE__*/', engine)
stamp = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
out = out.replace(
    '<title>',
    '<!-- built %s · engine %d bytes · 由 build.py 生成，请勿直接修改 -->\n<title>' % (stamp, len(engine)),
    1,
)

dst = os.path.join(HERE, 'index.html')
with io.open(dst, 'w', encoding='utf-8') as f:
    f.write(out)

print('built -> %s (%d bytes)' % (dst, len(out)))
print('提示：提交前请确认 index.html 中不含任何 API Key。')