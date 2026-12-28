"""Shapes shared by the card pictures: courses.py (course cards) and news.py (AI news cards)."""
import os, re, sys
GOLD="#F4A51C"; CREAM="#FFF8EB"
r=lambda n:f"{round(n,1):g}"
def wrap(title,body,w=480,h=200):
    s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img"><title>{title}</title>{body}</svg>\n'
    return re.sub(r">\s+<","><",s)
def rect(x,y,w,h,rx=0,**k): return f'<rect x="{r(x)}" y="{r(y)}" width="{r(w)}" height="{r(h)}"'+(f' rx="{r(rx)}"' if rx else "")+at(k)+"/>"
def circ(x,y,rad,**k): return f'<circle cx="{r(x)}" cy="{r(y)}" r="{r(rad)}"'+at(k)+"/>"
def ell(x,y,a,b,**k): return f'<ellipse cx="{r(x)}" cy="{r(y)}" rx="{r(a)}" ry="{r(b)}"'+at(k)+"/>"
def path(d,**k): return f'<path d="{d}"'+at(k)+"/>"
def at(k): return "".join(f' {a.replace("_","-")}="{v}"' for a,v in k.items())
def g(b,**k): return f"<g{at(k)}>{b}</g>"
LINE=dict(fill="none",stroke_linecap="round",stroke_linejoin="round")

def write(scenes):
    """Writes every scene as <folder>/<name>.svg; the folder is the script's argument."""
    out=sys.argv[1]; os.makedirs(out,exist_ok=True)
    for name,draw in scenes.items():
        with open(f"{out}/{name}.svg","w") as f: f.write(draw())
