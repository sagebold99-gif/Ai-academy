"""Draws the four course cover scenes (480 x 200, transparent: the site's own gradient shows through)."""
import math, sys, os, re
GOLD="#F4A51C"; CREAM="#FFF8EB"
r=lambda n:f"{round(n,1):g}"
def wrap(title,body,defs=""):
    d=f"<defs>{defs}</defs>" if defs else ""
    s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 200" role="img"><title>{title}</title>{d}{body}</svg>\n'
    return re.sub(r">\s+<","><",s)
def rect(x,y,w,h,rx=0,**k): return f'<rect x="{r(x)}" y="{r(y)}" width="{r(w)}" height="{r(h)}"'+(f' rx="{r(rx)}"' if rx else "")+at(k)+"/>"
def circ(x,y,rad,**k): return f'<circle cx="{r(x)}" cy="{r(y)}" r="{r(rad)}"'+at(k)+"/>"
def ell(x,y,a,b,**k): return f'<ellipse cx="{r(x)}" cy="{r(y)}" rx="{r(a)}" ry="{r(b)}"'+at(k)+"/>"
def path(d,**k): return f'<path d="{d}"'+at(k)+"/>"
def at(k): return "".join(f' {a.replace("_","-")}="{v}"' for a,v in k.items())
def g(b,**k): return f"<g{at(k)}>{b}</g>"
LINE=dict(fill="none",stroke_linecap="round",stroke_linejoin="round")

def data_science():
    ink="#064E3B"; o=""
    # shop awning
    n=9; x0=142; w=(484-x0)/n
    aw=""
    for i in range(n):
        x=x0+i*w; c=CREAM if i%2==0 else "#0B7A5C"
        aw+=path(f"M{r(x)} -4h{r(w)}v26a{r(w/2)} {r(w/2)} 0 0 1 {r(-w)} 0z",fill=c)
    o+=rect(x0,38,484-x0,7,3,fill="#000",fill_opacity=.12)+aw
    # shelf
    o+=rect(150,170,320,9,3,fill=CREAM)+rect(150,176,320,3,1.5,fill=ink,fill_opacity=.25)
    o+=path("M178 179v12M442 179v12",stroke=CREAM,stroke_width=5,**LINE)
    cols=["#8C3B2A","#6FA52B","#E8622C","#D9A05B","#F6C443"]
    hs=[38,46,42,58,70]
    pts=[]
    jw=40; step=52
    for i,h in enumerate(hs+[84]):
        x=162+i*step; top=170-h
        fc=i==5
        if not fc:
            o+=rect(x,top,jw,h,8,fill="#fff",fill_opacity=.3)
            fill=h*.78 if i!=2 else h*.7
            y=170-fill
            o+=path(f"M{r(x+3)} {r(y)}q{r(jw/4)} -5 {r(jw/2-3)} 0t{r(jw/2-3)} 0V161a6 6 0 0 1 -6 6H{r(x+9)}a6 6 0 0 1 -6 -6z",fill=cols[i])
            # grains
            for a in range(7):
                gx=x+8+((a*17+i*5)%25); gy=y+8+a*(fill-16)/6
                o+=ell(gx,gy,2.1,1.5,fill="#fff",fill_opacity=.3)
            o+=rect(x,top,jw,h,8,fill="none",stroke="#fff",stroke_width=2)
            o+=path(f"M{r(x+7)} {r(top+9)}v{r(h*.35)}",stroke="#fff",stroke_opacity=.7,stroke_width=2.5,**LINE)
            o+=rect(x+3,top-8,jw-6,9,3,fill=ink)
        else:
            o+=rect(x,top,jw,h,8,fill="#fff",fill_opacity=.14,stroke="#fff",stroke_width=2,stroke_dasharray="5 4")
            o+=rect(x+3,top-8,jw-6,9,3,fill="none",stroke="#fff",stroke_width=2,stroke_dasharray="5 4")
        pts.append((x+jw/2,top-20))
    d="M"+"L".join(f"{r(x)} {r(y)}" for x,y in pts[:5])
    o+=path(d,stroke=CREAM,stroke_width=3,**LINE)
    o+=path(f"M{r(pts[4][0])} {r(pts[4][1])}L{r(pts[5][0])} {r(pts[5][1])}",stroke=GOLD,stroke_width=3.5,stroke_dasharray="1 7",**LINE)
    for i,(x,y) in enumerate(pts): o+=circ(x,y,6.5 if i==5 else 4.5,fill=GOLD if i==5 else CREAM,stroke=ink if i<5 else "#fff",stroke_width=2)
    # decision memo
    m=rect(4,5,84,104,6,fill="#000",fill_opacity=.15)+rect(0,0,84,104,6,fill=CREAM)
    m+=rect(26,-6,32,12,4,fill=ink)
    m+=rect(12,18,44,6,3,fill=ink)+"".join(rect(12,32+i*10,wd,4,2,fill=ink,fill_opacity=.3) for i,wd in enumerate((60,52)))
    m+="".join(rect(13+i*11,84-h,7,h,1.5,fill=c) for i,(h,c) in enumerate(((10,"#7CC4A8"),(16,"#7CC4A8"),(13,"#7CC4A8"),(26,GOLD))))
    m+=circ(69,84,12,fill="#059669")+path("M63 84l4 4 8-9",stroke="#fff",stroke_width=3,**LINE)
    o+=g(m,transform="translate(34 74) rotate(-5)")
    return wrap("Jars of dal on a grocery shop shelf that rise like a bar chart, beside a decision memo",o)

def machine_learning():
    ink="#4A0D78"; o=""
    # Charminar, far back
    ch=""
    for x in (0,74): 
        ch+=rect(x,30,14,120,2)+path(f"M{x-3} 30h20v-5h-20zM{x-2} 58h18v-5h-18zM{x-2} 92h18v-5h-18zM{x+1} 25q-1 -13 6 -18q7 5 6 18zM{x+6} 9h2v-9h-2z")
    ch+=path("M14 60h60v90h-10v-28a20 24 0 0 0 -40 0v28h-10z")+path("M14 58h60v-4h-60z")
    ch+="".join(path(f"M{18+i*11} 54v-9a4 4 0 0 1 8 0v9z") for i in range(5))+rect(14,36,60,4)
    o+=g(ch,fill="#fff",fill_opacity=.2,transform="translate(388 50)")
    o+=path("M-4 200h488",stroke="#fff",stroke_opacity=.2,stroke_width=4)
    # tree
    N={"r":(206,112),"a":(282,72),"b":(282,152),"1":(366,40),"2":(366,92),"3":(366,134),"4":(366,176)}
    def edge(p,q,**k):
        (x1,y1),(x2,y2)=N[p],N[q]; m=(x1+x2)/2
        return path(f"M{x1} {y1}C{r(m)} {y1} {r(m)} {y2} {x2} {y2}",**{**LINE,**k})
    for p,q in ("rb","a1","b3","b4"): o+=edge(p,q,stroke="#fff",stroke_opacity=.55,stroke_width=3)
    for p,q in ("ra","a2"): o+=edge(p,q,stroke=GOLD,stroke_width=5)
    o+=path("M112 112H206",stroke=GOLD,stroke_width=5,stroke_dasharray="1 9",**LINE)
    def split(k,on):
        x,y=N[k]; s=rect(x-17,y-17,34,34,10,fill=CREAM if on else "#fff",fill_opacity=1 if on else .85)
        c=ink
        if k=="r": s+=path(f"M{x-8} {y+8}v-6M{x} {y+8}v-11M{x+8} {y+8}v-16",stroke=c,stroke_width=4.5,**LINE)
        if k=="a": s+=circ(x,y,8.5,fill="none",stroke=c,stroke_width=3)+path(f"M{x} {y-5}v5l4 2.5",stroke=c,stroke_width=3,**LINE)
        if k=="b": s+=path(f"M{x-9} {y-3}l9 -7 9 7M{x-6} {y-3}v11h12v-11",stroke=c,stroke_width=3,**LINE)
        return s
    o+=split("r",1)+split("a",1)+split("b",1)
    for k,ok in (("1",0),("2",1),("3",1),("4",0)):
        x,y=N[k]; win=k=="2"
        if win: o+=circ(x,y,23,fill=GOLD,fill_opacity=.35)
        o+=circ(x,y,17 if win else 13,fill=GOLD if win else CREAM)
        c="#3B0764" if win else ("#7E22CE" if ok else "#BE185D")
        if ok: o+=path(f"M{x-6} {y}l4.5 4.5 8 -9",stroke=c,stroke_width=4 if win else 3,**LINE)
        else: o+=path(f"M{x-4} {y-4}l8 8m0 -8l-8 8",stroke=c,stroke_width=3,**LINE)
    # loan form
    m=rect(5,6,82,108,7,fill="#000",fill_opacity=.18)+rect(0,0,82,108,7,fill=CREAM)
    m+=circ(22,23,13,fill=ink)+path("M17 17h10M17 21.5h10M17 17c9 0 9 8.500 0 8.500l7 6",stroke="#fff",stroke_width=2.2,**LINE)
    m+=rect(42,15,30,6,3,fill=ink)+rect(42,26,22,4,2,fill=ink,fill_opacity=.3)
    for i,wd in enumerate((34,26,30)):
        y=48+i*17
        m+=rect(12,y,9,9,2.5,fill="none",stroke=ink,stroke_width=2)+rect(28,y+2,wd,5,2.5,fill=ink,fill_opacity=.35)
        if i<2: m+=path(f"M14 {y+4.5}l2 2.500 4.500 -5.500",stroke=GOLD,stroke_width=2.6,**LINE)
    o+=g(m,transform="translate(32 66) rotate(-6 41 54)")
    return wrap("A shop loan form going through a decision tree, one path in gold ending in yes, with the Charminar behind",o)

def bunch(cx,top,s,cols,stem="#3F6212",square=False):
    rows=[4,5,4,3,2,1]; b=""; rad=7.6*s
    b+=path(f"M{r(cx)} {r(top+4*s)}q{r(1*s)} {r(-9*s)} {r(7*s)} {r(-12*s)}",stroke=stem,stroke_width=r(3.5*s),**LINE)
    k=0; pos=[]
    for j,n in enumerate(rows):
        for i in range(n):
            x=cx+(i-(n-1)/2)*rad*1.72; y=top+rad+j*rad*1.48
            c=cols[(k*7+j*3)%len(cols)]; k+=1; pos.append((x,y))
            if square: continue
            b+=circ(x,y,rad,fill=c)+circ(x-rad*.3,y-rad*.35,rad*.27,fill="#fff",fill_opacity=.6)
    if not square: b+=path(f"M{r(cx-1*s)} {r(top+2*s)}c{r(-16*s)} {r(-15*s)} {r(-27*s)} {r(-3*s)} {r(-23*s)} {r(7*s)}c{r(9*s)} {r(5*s)} {r(19*s)} {r(2*s)} {r(23*s)} {r(-7*s)}z",fill="#65A30D")
    return b,pos,rad

def computer_vision():
    ink="#4C0519"; o=""
    PUR=["#5B2A86","#6D35A0","#4A2070","#7B45AD"]; GRN=["#A3C644","#8DB32F","#B7D65C","#9ABF3A"]
    # light cone + camera
    o+=path("M286 38L212 168H376L302 38z",fill="#fff",fill_opacity=.17)
    # belt
    o+=rect(-10,166,500,15,7.5,fill=ink)+"".join(circ(20+i*44,184,8.500,fill=CREAM)+circ(20+i*44,184,3,fill=ink) for i in range(11))
    o+=rect(-10,166,500,4,2,fill="#fff",fill_opacity=.25)
    # pixel bunch on the left
    b,pos,rad=bunch(118,72,1.3,PUR,square=True)
    cell=11; seen={}
    for x,y in pos:
        for dx in (-rad*.5,rad*.5):
            for dy in (-rad*.5,rad*.5):
                seen[(math.floor((x+dx)/cell),math.floor((y+dy)/cell))]=1
    P=PUR+["#8E5CC0","#9B6BD0"]
    for i,(a,c) in enumerate(sorted(seen)): o+=rect(a*cell,c*cell+2,cell-1,cell-1,1,fill=P[(a*5+c*3)%len(P)])
    for a,c in ((9,5),(8,5),(10,5),(8,6)): o+=rect(a*cell,c*cell+2,cell-1,cell-1,1,fill="#65A30D")
    for a,c,op in ((5,8,.7),(4,10,.5),(6,12,.6),(3,7,.35),(5,6,.45),(4,13,.3),(2,9,.25)): o+=rect(a*cell,c*cell+2,cell-1,cell-1,1,fill="#fff",fill_opacity=op)
    # two real bunches
    b1,p1,r1=bunch(294,70,1.27,PUR); b2,p2,r2=bunch(416,83,1.12,GRN); o+=b1+b2
    def box(x,y,w,h,c,sw,lab):
        L=14; s=rect(x,y,w,h,4,fill="none",stroke=c,stroke_opacity=.55,stroke_width=1.5)
        s+=path(f"M{x} {y+L}V{y}H{x+L}M{x+w-L} {y}H{x+w}V{y+L}M{x+w} {y+h-L}V{y+h}H{x+w-L}M{x+L} {y+h}H{x}V{y+h-L}",**{**LINE,"stroke":c,"stroke_width":sw})
        s+=rect(x,y-17,lab,14,4,fill=c)
        t=ink if c!="#fff" else "#9F1239"
        return s+rect(x+6,y-12,lab*.42,4,2,fill=t)+rect(x+lab*.42+11,y-12,lab*.3,4,2,fill=t,fill_opacity=.5)
    o+=box(246,58,96,104,GOLD,4.5,58)+box(374,70,84,92,"#fff",3.5,48)
    # one marked grape
    x,y=p2[7]; o+=circ(x,y,r2,fill="#8A5A2B")+circ(x,y,r2+4.5,fill="none",stroke="#fff",stroke_width=2.5,stroke_dasharray="4 3")
    # camera
    o+=rect(289,-6,10,14,fill=ink)+rect(264,4,60,28,7,fill=ink)+path("M278 32h32l-4 8h-24z",fill=ink)+circ(294,18,9,fill=CREAM)+circ(294,18,5,fill="#BE123C")+circ(292,16,1.7,fill="#fff")+circ(315,11,2.6,fill=GOLD)
    return wrap("A camera over a packing line finds bunches of grapes and marks one bad grape; the first bunch is still pixels",o)

def databases():
    ink="#7C2D12"; o=""
    # sun
    o+=circ(404,58,34,fill="#fff",fill_opacity=.22)+circ(404,58,24,fill="#fff",fill_opacity=.3)
    # water
    for y,op,a in ((150,.35,0),(166,.5,12),(182,.65,4)):
        d=f"M{-20+a} {y}"+"".join("q8 -6 16 0t16 0" for _ in range(17)); o+=path(d,stroke="#fff",stroke_opacity=op,stroke_width=2.5,**LINE)
    o+=rect(0,188,480,14,fill="#fff",fill_opacity=.14)
    # table rows as discs
    cx=322; rx=104; ry=19
    for i,c in enumerate((("#FDE6C8"),("#FFF1DC"),(CREAM))):
        y=178-i*17
        o+=path(f"M{cx-rx} {y-15}v14a{rx} {ry} 0 0 0 {2*rx} 0v-14z",fill=c)
        o+=path(f"M{cx-rx} {y-1}a{rx} {ry} 0 0 0 {2*rx} 0",fill="none",stroke=ink,stroke_opacity=.35,stroke_width=2)
        o+=circ(cx-78,y+5,2.6,fill="#0F766E")+rect(cx-66,y+8,24,3.500,1.7,fill=ink,fill_opacity=.4,transform=f"rotate(5 {cx-66} {y+8})")
    top=178-34-15
    o+=ell(cx,top,rx,ry,fill="#4D8B31")+ell(cx,top-2,rx-7,ry-4,fill="#66A83F")
    # palms
    def palm(x,y,h,lean,s):
        tx,ty=x+lean,y-h
        p=path(f"M{x} {y}Q{r(x+lean*.15)} {r(y-h*.6)} {r(tx)} {r(ty)}",stroke="#6B3A1E",stroke_width=r(5*s),**LINE)
        for ang,l in ((-168,30),(-140,29),(-100,24),(-55,27),(-20,30),(8,27),(165,25)):
            a=math.radians(ang); ex,ey=tx+math.cos(a)*l*s,ty+math.sin(a)*l*s*.7+10*s
            mx,my=tx+math.cos(a)*l*s*.55,ty+math.sin(a)*l*s*.9-5*s
            p+=path(f"M{r(tx)} {r(ty)}Q{r(mx)} {r(my-3*s)} {r(ex)} {r(ey)}Q{r(mx)} {r(my+6*s)} {r(tx)} {r(ty)}z",fill="#14532D" if ang in(-140,-55,165) else "#1F7A3D")
        return p+circ(tx-3*s,ty+4*s,3*s,fill="#8A5A2B")+circ(tx+3*s,ty+4.5*s,3*s,fill="#6B3A1E")
    o+=palm(396,126,78,14,1.15)+palm(250,122,54,-12,.95)
    # house
    o+=rect(286,88,84,40,fill=CREAM)+rect(286,88,84,6,fill=ink,fill_opacity=.18)
    o+=path("M274 91L298 58H358L382 91z",fill="#9A3412")+path("M298 58H358L352 46H304z",fill="#7C2D12")+path("M310 58l-9 33M328 58v33M346 58l9 33",stroke="#fff",stroke_opacity=.22,stroke_width=2,**LINE)
    o+=path("M312 57l16 -15 16 15z",fill=CREAM)+circ(328,52,2.8,fill=ink)
    o+=rect(319,100,18,28,2,fill="#0F766E")+circ(333,115,1.5,fill=CREAM)
    for x in (295,346): o+=rect(x,101,16,14,2,fill="#FDE68A")+path(f"M{x+8} 101v14M{x} 108h16",stroke=ink,stroke_width=1.6)
    o+=rect(280,127,96,4,2,fill="#FDE6C8")+"".join(rect(x,94,3.500,34,fill=ink) for x in (283,369))
    # boat
    o+=path("M92 160q8 14 26 14h44q20 0 32 -20q-22 8 -48 8t-54 -2z",fill="#5B2110")+path("M116 160q2 -22 24 -22t26 22z",fill="#FDE6C8")+path("M125 160q1 -14 8 -21M140 160v-22M156 160q-1 -14 -8 -21",stroke=ink,stroke_opacity=.4,stroke_width=1.8,**LINE)
    # search bar and link
    o+=path("M208 80C218 40 262 22 304 43",stroke="#fff",stroke_width=3,stroke_dasharray="1 7",**LINE)
    o+=rect(35,71,172,32,16,fill="#000",fill_opacity=.12)+rect(32,67,172,32,16,fill=CREAM)
    o+=circ(51,81,6.500,fill="none",stroke=ink,stroke_width=3)+path("M56 86l5 5",stroke=ink,stroke_width=3,**LINE)
    o+=rect(70,80,34,6,3,fill=ink,fill_opacity=.75)+rect(109,80,24,6,3,fill="#0F766E")+rect(138,80,40,6,3,fill=ink,fill_opacity=.45)
    return wrap("A Kerala homestay with palms by the water, standing on a stack of database layers, found by a search",o)

out=sys.argv[1]; os.makedirs(out,exist_ok=True)
for slug,f in {"data-science":data_science,"machine-learning":machine_learning,"computer-vision":computer_vision,"databases-in-practice":databases}.items():
    open(f"{out}/{slug}.svg","w").write(f())
