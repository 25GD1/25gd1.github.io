# -*- coding: utf-8 -*-
"""LMQX 数据体检：解析所有 txt 查询结果，找冲突。"""
import os, re, json, glob, collections

ROOT = r'C:\Users\21305\Desktop\X\LMQX'

rec_re = re.compile(r'【记录\s*(\d+)】')
kv_re = re.compile(r'^\s{2}([^\s：:][^：:]*?)[：:]\s*(.*)$')

def parse_file(path):
    with open(path, 'r', encoding='utf-8', errors='ignore') as f:
        text = f.read()
    text = text.replace('<b>', '').replace('</b>', '').replace('<br>', '\n')
    # 多段查询：每个"查询参数："
    lines = text.splitlines()
    params = []
    cur_param = None
    cur_rec = None
    recs = []
    for ln in lines:
        m = re.match(r'^查询参数：\s*(.*)$', ln.strip())
        if m:
            cur_param = m.group(1).strip()
            params.append(cur_param)
            cur_rec = None
            continue
        m = rec_re.search(ln)
        if m:
            cur_rec = {'_param': cur_param, '_no': m.group(1), '_file': rel(path), '_line': 0}
            recs.append(cur_rec)
            continue
        m = kv_re.match(ln)
        if m and cur_rec is not None:
            k = m.group(1).strip()
            v = m.group(2).strip()
            if k in cur_rec and cur_rec[k] != v:
                # 同键重复：保留首值，记多值
                cur_rec.setdefault('_dup', {})[k] = cur_rec[k] + ' | ' + v
            else:
                cur_rec[k] = v
    return params, recs

def rel(p):
    return os.path.relpath(p, ROOT)

all_recs = []
file_info = []
for dirpath, dirnames, filenames in os.walk(ROOT):
    if '_audit' in dirpath:
        continue
    for fn in filenames:
        if not fn.lower().endswith('.txt'):
            continue
        p = os.path.join(dirpath, fn)
        try:
            params, recs = parse_file(p)
        except Exception as e:
            print('ERR', p, e)
            continue
        for r in recs:
            r['_path'] = rel(p)
            r['_dir'] = rel(dirpath)
        all_recs.extend(recs)
        file_info.append((rel(p), len(recs), params[:2]))

print('文件数', len(file_info), '记录数', len(all_recs))
# 字段统计
cnt = collections.Counter()
for r in all_recs:
    for k in r:
        if not k.startswith('_'):
            cnt[k] += 1
for k, v in cnt.most_common(60):
    print(f'{k}\t{v}')

with open(os.path.join(ROOT, '_audit', 'records.json'), 'w', encoding='utf-8') as f:
    json.dump(all_recs, f, ensure_ascii=False, indent=1)

print('\n--- 文件清单 ---')
for fi in sorted(file_info):
    print(fi)
