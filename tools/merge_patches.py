"""변경 파일(patch_*.json)을 trip-data.json에 합친다. 앱의 patchApply(index.html)와 같은 규칙.

사용:
  python -I merge_patches.py "<00_현행 폴더>"            # 미리 보기(아무것도 안 바꿈)
  python -I merge_patches.py "<00_현행 폴더>" --write    # 백업 → 합치기 → 저장 → 변경 파일을 archive/patches/로 이동

저장 형식은 원본을 따른다: indent=2, 한글 그대로, 원본 줄바꿈(CRLF/LF)과 끝 줄바꿈 유무 유지.
경로가 없는 op는 건너뛰고 보고한다. op가 하나라도 건너뛰어진 변경 파일은 옮기지 않고 남겨 둔다.
"""
import copy, datetime, json, os, shutil, sys


def is_o(v):
    return isinstance(v, dict)


def step(cur, seg):
    if isinstance(cur, list):
        if isinstance(seg, int) and not isinstance(seg, bool):
            return seg, 0 <= seg < len(cur)
        if is_o(seg):
            for i, e in enumerate(cur):
                if is_o(e) and all(k in e and e[k] == v for k, v in seg.items()):
                    return i, True
            return None, False
        return None, False
    if is_o(cur) and isinstance(seg, str):
        return seg, True
    return None, False


def desc(p):
    return ' › '.join(s if isinstance(s, str) else json.dumps(s, ensure_ascii=False) for s in p)


def apply(base, patches):
    x = copy.deepcopy(base)
    warn, used, partial = [], [], []
    for pf in patches:
        ops = pf['data'].get('ops') if is_o(pf.get('data')) else None
        if not isinstance(ops, list):
            warn.append(f"{pf['name']} — ops 목록이 없음"); partial.append(pf['name']); continue
        n = 0
        for j, o in enumerate(ops):
            tag = f"{pf['name']} #{j + 1}"
            try:
                path = o.get('path') if is_o(o) else None
                if not isinstance(path, list) or not path:
                    raise ValueError('path가 비어 있음')
                cur = x
                for k in range(len(path) - 1):
                    i, ok = step(cur, path[k])
                    if not ok or (isinstance(cur, dict) and i not in cur):
                        raise ValueError('경로 없음: ' + desc(path[:k + 1]))
                    cur = cur[i]
                i, ok = step(cur, path[-1])
                op = o.get('op')
                if op == 'set':
                    if not ok: raise ValueError('경로 없음: ' + desc(path))
                    cur[i] = o.get('value')
                elif op == 'merge':
                    if not ok or not is_o(cur.get(i) if isinstance(cur, dict) else cur[i]) or not is_o(o.get('value')):
                        raise ValueError('merge 대상이 객체가 아님: ' + desc(path))
                    cur[i].update(o['value'])
                elif op == 'add':
                    tgt = (cur.get(i) if isinstance(cur, dict) else cur[i]) if ok else None
                    if not isinstance(tgt, list): raise ValueError('add 대상이 목록이 아님: ' + desc(path))
                    v = o.get('value')
                    idk = ('id' if 'id' in v else 'key' if 'key' in v else None) if is_o(v) else None
                    at = next((n_ for n_, e in enumerate(tgt) if is_o(e) and idk and e.get(idk) == v[idk]), -1) if idk else -1
                    if at >= 0: tgt[at] = v
                    else: tgt.append(v)
                elif op == 'remove':
                    if not ok or (isinstance(cur, dict) and i not in cur): raise ValueError('지울 항목 없음: ' + desc(path))
                    if isinstance(cur, list): cur.pop(i)
                    else: del cur[i]
                else:
                    raise ValueError('모르는 op: ' + str(op))
                n += 1
            except Exception as e:
                warn.append(f'{tag} — {e} (건너뜀)')
                if pf['name'] not in partial: partial.append(pf['name'])
        if n: used.append(pf['name'])
    return x, warn, used, partial


def main():
    try: sys.stdout.reconfigure(encoding='utf-8')
    except Exception: pass
    cur_dir = sys.argv[1]
    write = '--write' in sys.argv
    trip = os.path.join(cur_dir, 'trip-data.json')
    raw = open(trip, encoding='utf-8', newline='').read()
    base = json.loads(raw)
    names = sorted(f for f in os.listdir(cur_dir) if f.lower().startswith('patch_') and f.lower().endswith('.json'))
    patches = []
    for f in names:
        try:
            patches.append({'name': f, 'data': json.loads(open(os.path.join(cur_dir, f), encoding='utf-8-sig').read())})
        except Exception as e:
            print(f'[읽기 실패] {f}: {e}')
    if not patches:
        print('변경 파일 없음'); return
    x, warn, used, partial = apply(base, patches)
    print('적용한 파일:', used)
    for w in warn: print('[건너뜀]', w)
    if not write:
        print('미리 보기만 했습니다. 저장하려면 --write'); return
    if not used:
        print('적용된 op가 없어 저장하지 않습니다.'); return
    root = os.path.dirname(os.path.abspath(cur_dir))
    stamp = datetime.datetime.now().strftime('%Y-%m-%d_%H%M')
    bak = os.path.join(root, 'archive', f'trip-data_{stamp}_변경파일합치기전.json')
    shutil.copyfile(trip, bak)
    assert open(bak, 'rb').read() == raw.encode('utf-8'), '백업 불일치'
    if open(trip, encoding='utf-8', newline='').read() != raw:
        raise SystemExit('저장 직전 trip-data.json이 바뀌었습니다. 다시 실행하세요.')
    x.setdefault('meta', {})
    x['meta'].pop('patched', None)
    x['meta']['updated_at'] = datetime.datetime.now().strftime('%Y-%m-%dT%H:%M:00+09:00')
    x['meta']['updated_by'] = 'Claude'
    out = json.dumps(x, ensure_ascii=False, indent=2)
    if raw.rstrip('\r\n') != raw: out += '\n'
    if '\r\n' in raw: out = out.replace('\n', '\r\n')
    open(trip, 'w', encoding='utf-8', newline='').write(out)
    json.loads(open(trip, encoding='utf-8').read())
    pdir = os.path.join(root, 'archive', 'patches'); os.makedirs(pdir, exist_ok=True)
    for f in used:
        if f not in partial:
            shutil.move(os.path.join(cur_dir, f), os.path.join(pdir, f))
    print('백업:', bak)
    print('저장 완료. 옮긴 변경 파일:', [f for f in used if f not in partial])
    if partial: print('남겨 둔 변경 파일(건너뛴 op 있음):', partial)


if __name__ == '__main__':
    main()
