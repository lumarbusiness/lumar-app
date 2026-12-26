# Maakt de donkere-modus-regels voor styles.css: elke vaste lichte kleur krijgt een donkere tegenhanger.
# Gebruik: python3 tools/gen-dark.py  (vervangt het blok tussen de markers in styles.css)
import re, colorsys, pathlib
P = pathlib.Path(__file__).resolve().parent.parent / 'styles.css'
css = P.read_text()
START, END = '/* ==== DARK:GEN START ==== */', '/* ==== DARK:GEN END ==== */'
if START in css: css_src = css[:css.index(START)] + css[css.index(END) + len(END):]
else: css_src = css
SKIP = ('.sidebar', '.mtop', '.mbar', '.mtabs', '.upd-bar', '.toast', '.auth', '.launch-head', 'html', 'body', '.shell', '@media print', '.wordmark', 'dglass', '.ddock')
def hsl(h):
    h = h.lstrip('#'); h = ''.join(c*2 for c in h) if len(h) == 3 else h
    r, g, b = (int(h[i:i+2], 16) / 255 for i in (0, 2, 4))
    hh, l, s = colorsys.rgb_to_hls(r, g, b); return hh * 360, s, l
def dark_bg(h, border=False):
    H, S, L = hsl(h)
    if L < 0.82: return None
    if S < 0.3 or L > 0.97: return '#36322b' if border else ('#1d1b17' if L > 0.95 else '#24211c')
    if 80 <= H <= 170: return '#2b4a36' if border else '#1d3326'
    if H < 25 or H > 330: return '#5a3029' if border else '#3a2320'
    if 25 <= H < 70: return '#4a3d25' if border else '#3a3020'
    if 180 <= H <= 260: return '#2d3e5c' if border else '#1f2a3d'
    return '#36322b' if border else '#24211c'
def dark_fg(h):
    H, S, L = hsl(h)
    if L > 0.6: return None
    if S < 0.2: return '#ece5d6' if L < 0.3 else '#b8b09d'
    if 80 <= H <= 170: return '#86c79b'
    if H < 25 or H > 330: return '#f0a090'
    if 25 <= H < 70: return '#d9bd84'
    if 180 <= H <= 260: return '#9db4e6'
    return '#ece5d6'
HEX = re.compile(r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')
out = []
def walk(text, media=None):
    i = 0
    while i < len(text):
        j = text.find('{', i)
        if j < 0: break
        sel = text[i:j].strip()
        # zoek bijbehorende }
        depth, k = 1, j + 1
        while k < len(text) and depth:
            if text[k] == '{': depth += 1
            elif text[k] == '}': depth -= 1
            k += 1
        body = text[j+1:k-1]
        sel = re.sub(r'/\*.*?\*/', '', sel, flags=re.S).strip()
        if sel.startswith('@media') or sel.startswith('@supports'):
            if 'print' not in sel: walk(body, sel)
        elif sel.startswith('@'): pass
        elif not any(x in sel for x in SKIP):
            decls = []
            for d in body.split(';'):
                if ':' not in d: continue
                prop, val = d.split(':', 1); prop = prop.strip().lower(); val = val.strip()
                if not HEX.search(val): continue
                if prop == 'color' or prop == 'fill':
                    nv = HEX.sub(lambda m: dark_fg(m.group()) or m.group(), val)
                elif prop.startswith('background') or prop.startswith('border') or prop in ('box-shadow', 'outline', 'outline-color'):
                    border = not prop.startswith('background')
                    nv = HEX.sub(lambda m: dark_bg(m.group(), border) or m.group(), val)
                else: continue
                if nv != val: decls.append(f'{prop}: {nv}')
            if decls:
                sels = ', '.join(f'html[data-theme="dark"] {s.strip()}' for s in sel.split(',') if s.strip())
                rule = f'{sels} {{ {"; ".join(decls)}; }}'
                out.append(f'{media} {{ {rule} }}' if media else rule)
        i = k
walk(css_src)
block = START + '\n' + '\n'.join(out) + '\n' + END
P.write_text(css_src.rstrip() + '\n\n' + block + '\n')
print(len(out), 'regels')
