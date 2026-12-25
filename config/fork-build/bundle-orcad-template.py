#!/usr/bin/env python3
"""把官方版的 orcad-template 放進自己編的 App，讓它自帶所有檔案、不引用 App 的 Resources。
用法: bundle-orcad-template.py <自己編的 Orca.app> <官方 Orca.app>。要在簽外層 App 之前執行。"""
import hashlib, json, os, plistlib, shutil, sys

app, official = sys.argv[1:]
version = lambda a: plistlib.load(open(f'{a}/Contents/Info.plist', 'rb'))['CFBundleShortVersionString']
if version(app) != version(official):
    sys.exit(f'版本不同：自編 {version(app)}，官方 {version(official)}')
source = f'{official}/Contents/Resources'
dest = f'{app}/Contents/Resources/orcad-template'
if os.path.exists(dest):
    sys.exit(f'{dest} 已存在')
shutil.copytree(f'{source}/orcad-template', dest, symlinks=True)
manifest_path = f'{dest}/orcad-template.json'
manifest = json.load(open(manifest_path))

def put(rel, at, expected):
    os.makedirs(os.path.dirname(at), exist_ok=True)
    shutil.copy2(f'{source}/{rel}', at)
    if expected and hashlib.sha256(open(at, 'rb').read()).hexdigest() != expected:
        sys.exit(f'雜湊不符：{rel}')

for name, rel in manifest.pop('packagedCommonPaths', {}).items():
    put(rel, f'{dest}/{name}', manifest['commonSha256'][name])
for target, info in manifest['targets'].items():
    if info.pop('packagedRipgrep', False):
        platform, arch = target.split('-')[:2]
        rel = f"ripgrep/{platform}-{arch}/rg{'.exe' if platform == 'win32' else ''}"
        if rel in info['files']:
            put(rel, f'{dest}/targets/{target}/{rel}', info['files'][rel])
        else:
            put(rel, f'{dest}/{rel}', manifest['commonSha256'][rel])
    if info.pop('packagedBrowser', False):
        name = info['browserName']
        put(name, f'{dest}/targets/{target}/{name}', info['browserSha256'])
json.dump(manifest, open(manifest_path, 'w'), indent=2)
print(f'orcad-template 放好了：{dest}')
