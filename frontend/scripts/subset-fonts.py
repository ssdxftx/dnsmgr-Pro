#!/usr/bin/env python3
"""
把随包字体裁成「这个界面真正用得到的字符」。

背景：Inter 与 Space Grotesk 都是从字体站直接下的完整版，一个 110 kB、一个 26 kB。
完整版里装着西里尔、希腊、IPA、箭头、几何图形甚至几个 emoji —— 这是个中文界面，
这些字形一个都用不上，但它们会跟着首屏一起下载。

做法：固定保留 ASCII / Latin-1 / 通用标点 / 箭头 / 数学符号 / 常用图形符号，
再把源码里实际出现过的、不在上述区间的字符补进去（比如 ⌘ ✓ ⚠）。
裁完把每个字体包含的码位写成 coverage.json，供断言检查「源码里的字符字体有没有」。

用法（改了文案、发现某处字变细之后跑一次）：

    cd frontend && python3 scripts/subset-fonts.py

需要 fonttools 与 brotli：

    pip3 install fonttools brotli

CI 不跑这个脚本（不需要字体工具链），只跑 check-shell.mjs 里那几条读 coverage.json 的断言。
"""
import json
import os
import re
import subprocess
import sys
from glob import glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_DIR = os.path.join(ROOT, 'src', 'aurora', 'fonts')
# 完整版字体放在打包目录之外：它们是素材，不是产物
ORIG_DIR = os.path.join(ROOT, 'fonts-src')
SRC = os.path.join(ROOT, 'src')

# 界面上会出现的标点与符号，按 Unicode 区块整段保留，不做逐字挑拣
BASE_RANGES = [
    (0x0020, 0x007E),  # 可打印 ASCII
    (0x00A0, 0x00FF),  # Latin-1：· ° × ÷ ¥ § ©
    (0x2000, 0x206F),  # 通用标点：— – ‘ ’ “ ” … ‰
    (0x2190, 0x21FF),  # 箭头：→ ↑ ↓
    (0x2200, 0x22FF),  # 数学：≈ ≠ ≤ ≥
    (0x25A0, 0x25FF),  # 几何：● ○ ■ □
]


def is_cjk(cp: int) -> bool:
    return (
        0x4E00 <= cp <= 0x9FFF
        or 0x3400 <= cp <= 0x4DBF
        or 0x3000 <= cp <= 0x303F  # 中文标点
        or 0xFF00 <= cp <= 0xFFEF  # 全角
    )


def base_cp(cp: int) -> bool:
    return any(a <= cp <= b for a, b in BASE_RANGES)


def scan_source() -> set:
    """源码里出现过的、可能需要字体的字符码位（排除 CJK 与基础区间）"""
    extra = set()
    files = []
    for pat in ('**/*.vue', '**/*.ts', '**/*.css'):
        files += glob(os.path.join(SRC, pat), recursive=True)
    for f in files:
        # 模板里的 {{ }} 与注释也会被扫到，多保留几个字符没有代价
        text = open(f, encoding='utf-8').read()
        for ch in text:
            cp = ord(ch)
            if cp < 0x20 or cp == 0x7F or is_cjk(cp) or base_cp(cp):
                continue
            extra.add(cp)
    return extra


def ranges_str(cps: set) -> str:
    """把码位集合压成 pyftsubset 认的 U+XXXX / U+XXXX-YYYY 串"""
    out, start, prev = [], None, None
    for cp in sorted(cps):
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            out.append((start, prev))
            start = prev = cp
    if start is not None:
        out.append((start, prev))
    return ','.join(f'U+{a:04X}' if a == b else f'U+{a:04X}-{b:04X}' for a, b in out)


def subset(src: str, dst: str, unicodes: str) -> int:
    subprocess.run(
        [
            'pyftsubset', src,
            f'--output-file={dst}',
            '--flavor=woff2',
            f'--unicodes={unicodes}',
            # 保留全部 OpenType 特性：tabnum 数字等宽、连字、替代字形都靠它
            '--layout-features=*',
            '--desubroutinize',  # 裁过的文件字符集不规则，反子程序化更小也更稳
        ],
        check=True,
        capture_output=True,
    )
    return os.path.getsize(dst)


def main() -> int:
    try:
        from fontTools.ttLib import TTFont
    except ImportError:
        print('需要 fonttools：pip3 install fonttools brotli', file=sys.stderr)
        return 1

    extra = scan_source()
    cps = set()
    for a, b in BASE_RANGES:
        cps.update(range(a, b + 1))
    cps |= extra
    # 只保留真实存在的码位，避免把代理区写进参数
    unicodes = ranges_str({c for c in cps if c <= 0x10FFFF})

    faces = ['inter-400', 'inter-500', 'inter-600', 'sg-500', 'sg-600', 'sg-700']
    coverage = {}
    before = after = 0
    for face in faces:
        path = os.path.join(FONT_DIR, face + '.woff2')
        # 从完整版裁：脚本要能反复跑，不能拿已经裁过的文件当输入
        src = os.path.join(ORIG_DIR, face + '.woff2')
        if not os.path.exists(src):
            print(f'缺少原始字体 {src}', file=sys.stderr)
            return 1
        size_before = os.path.getsize(src)
        size_after = subset(src, path, unicodes)
        before += size_before
        after += size_after
        cov = sorted(TTFont(path).getBestCmap().keys())
        coverage[face] = {'bytes': size_after, 'codepoints': cov}
        print(f'  {face:10s} {size_before/1024:6.1f} kB → {size_after/1024:5.1f} kB  ({len(cov)} 个码位)')

    out = os.path.join(FONT_DIR, 'coverage.json')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'generated_by': 'scripts/subset-fonts.py', 'faces': coverage}, f, indent=0)
    print(f'\n合计 {before/1024:.0f} kB → {after/1024:.0f} kB（{(1-after/before)*100:.0f}% off）')
    print(f'码位清单写到 {os.path.relpath(out, ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
