"""Draws the AI news scenes (320 x 160, clear background: the topic's own gradient shows through)."""
import math
from shapes import *

I="#1E1B4B"; C=CREAM; TEAL="#14B8A6"; CORAL="#FB7185"; SKY="#7DD3FC"; LEAF="#65A30D"; LILAC="#C4B5FD"; GREY="#CBD5E1"

def ln(d,c="#fff",w=3,**k): return path(d,**{**LINE,"stroke":c,"stroke_width":w,**k})
def shade(x,y,w,h,rx): return rect(x+4,y+5,w,h,rx,fill="#000",fill_opacity=.16)
def card(x,y,w,h,rx=8): return shade(x,y,w,h,rx)+rect(x,y,w,h,rx,fill=C)
def bars(x,y,widths,gap=9,h=4.5,c=I,op=.3): return "".join(rect(x,y+i*gap,w,h,h/2,fill=c,fill_opacity=op) for i,w in enumerate(widths))
def tick(x,y,s=1,c="#fff",w=3): return ln(f"M{r(x-6*s)} {r(y)}l{r(4.5*s)} {r(4.5*s)} {r(8*s)} {r(-9*s)}",c,w)
def star(x,y,s,c="#fff",op=.8): return path(f"M{x} {y-s}q{r(s*.15)} {r(s*.85)} {s} {s}q{r(-s*.85)} {r(s*.15)} {-s} {s}q{r(-s*.15)} {r(-s*.85)} {-s} {-s}q{r(s*.85)} {r(-s*.15)} {s} {-s}z",fill=c,fill_opacity=op)
def window(x,y,w,h):
    o=card(x,y,w,h)+path(f"M{x} {y+16}v-8a8 8 0 0 1 8 -8h{w-16}a8 8 0 0 1 8 8v8z",fill=I)
    return o+circ(x+10,y+8,2.5,fill=CORAL)+circ(x+18,y+8,2.5,fill=GOLD)+circ(x+26,y+8,2.5,fill=TEAL)
def robot(x,y,s=1,body=C,face=I,eye=SKY,mood="ok",ant=GOLD):
    """A plain little robot: x, y is the middle of its head."""
    b=ln("M0 -19v-8",body,3)+circ(0,-29,4,fill=ant)
    b+=rect(-29,-6,6,14,3,fill=body,fill_opacity=.75)+rect(23,-6,6,14,3,fill=body,fill_opacity=.75)
    b+=rect(-24,-19,48,38,13,fill=body)+rect(-18,-12,36,24,8,fill=face)
    if mood=="sad": b+=circ(-8,-1,3.2,fill=eye)+circ(8,-1,3.2,fill=eye)+ln("M-5 8q5 -4 10 0",eye,2.2)
    elif mood=="worry": b+=circ(-8,0,4.6,fill="#fff")+circ(8,0,4.6,fill="#fff")+circ(-6.5,0,2,fill=face)+circ(9.5,0,2,fill=face)+ln("M-13 -8l7 -2M13 -8l-7 -2",eye,2)
    else: b+=circ(-8,-2,3.2,fill=eye)+circ(8,-2,3.2,fill=eye)+ln("M-5 5q5 4 10 0",eye,2.2)
    b+=path("M-17 24h34q6 0 6 7v13h-46v-13q0 -7 6 -7z",fill=body)+circ(0,34,4,fill=ant)
    return g(b,transform=f"translate({r(x)} {r(y)})"+(f" scale({r(s) if s in (1,) else round(s,2)})" if s!=1 else ""))
def net(x,y,w,h,layers,c="#fff",hot=None,rad=4.5,op=.5):
    pts=[[(x+i*w/(len(layers)-1),y+(j+.5)*h/n) for j in range(n)] for i,n in enumerate(layers)]
    o="".join(ln(f"M{r(a)} {r(b)}L{r(p)} {r(q)}",c,1.4,stroke_opacity=op) for A,B in zip(pts,pts[1:]) for a,b in A for p,q in B)
    k=0
    for L in pts:
        for a,b in L: o+=circ(a,b,rad,fill=GOLD if k==hot else c); k+=1
    return o
def cloud(x,y,s,**k): return path(f"M{r(x-24*s)} {r(y+12*s)}a{r(13*s)} {r(13*s)} 0 0 1 {r(1*s)} {r(-26*s)}a{r(18*s)} {r(18*s)} 0 0 1 {r(34*s)} {r(-3*s)}a{r(15*s)} {r(15*s)} 0 0 1 {r(11*s)} {r(29*s)}z",**k)

def laptop():
    o=cloud(74,46,1.1,fill="#fff",fill_opacity=.28)+cloud(262,40,.8,fill="#fff",fill_opacity=.18)
    o+=ln("M104 56q22 -2 34 14",C,3,stroke_dasharray="1 7")
    o+=shade(100,38,128,84,9)+rect(100,38,128,84,9,fill=I)+rect(107,45,114,70,4,fill=C)
    o+=net(128,50,72,60,(3,4,2),I,4,5,.35)
    return o+path("M82 122h164l10 12a4 4 0 0 1 -3 6H75a4 4 0 0 1 -3 -6z",fill=C)+rect(144,124,40,5,2.5,fill=I,fill_opacity=.3)+star(248,84,9)+star(62,96,6)
def whirl():
    o=""
    for i in range(7):
        a=132-i*19; o+=ell(168,84,a,a*.5,fill="none",stroke="#fff",stroke_opacity=r1(.2+i*.1),stroke_width=r1(2+i*.35),transform=f"rotate({-14+i*7} 168 84)")
    o+=ell(168,84,17,10,fill=I)
    for x,y,s in ((58,62,5),(98,120,6),(262,112,5),(232,48,6.5),(120,54,4.5),(214,118,4)): o+=circ(x,y,s,fill=C)
    o+=ln("M284 40Q262 22 236 30",GOLD,3,stroke_dasharray="1 7")+circ(287,44,8,fill=GOLD)
    return o+g(robot(0,0,.62,mood="worry"),transform="translate(66 104) rotate(-16)")
r1=lambda n:f"{round(n,2):g}"
def medical():
    o=card(56,26,82,112)+rect(82,19,30,13,4,fill=I)+rect(89,46,16,34,3,fill=CORAL)+rect(80,55,34,16,3,fill=CORAL)
    o+=bars(68,94,(58,46,52),11)
    o+=shade(158,30,112,50,14)+path("M172 30h84a14 14 0 0 1 14 14v22a14 14 0 0 1 -14 14h-62l-16 14v-14h-6a14 14 0 0 1 -14 -14v-22a14 14 0 0 1 14 -14z",fill="#fff")
    o+=ln("M170 56h18l7 -14 10 27 8 -19 5 6h38",TEAL,3.5)
    o+=ln("M214 98v14a19 19 0 0 0 38 0v-14",I,5)+ln("M233 131q0 14 18 14t18 -16",I,5)+circ(269,122,9,fill=GOLD)+circ(269,122,4,fill=I)+circ(214,97,4,fill=C)+circ(252,97,4,fill=C)
    return o
def datacenter():
    o=""
    for i,x in enumerate((34,82,130)):
        o+=shade(x,24,42,104,5)+rect(x,24,42,104,5,fill=C if i!=1 else "#fff")
        for j in range(6):
            y=31+j*15.5; o+=rect(x+5,y,32,11,2.5,fill=I)+circ(x+11,y+5.5,2,fill=GOLD if (i+j*2)%5==0 else TEAL)+rect(x+17,y+4,15,3,1.5,fill="#fff",fill_opacity=.4)
    o+=rect(0,132,320,4,2,fill="#fff",fill_opacity=.45)
    o+=ln("M178 60q26 -28 58 -12",C,3,stroke_dasharray="1 7")+rect(236,34,30,28,4,fill=GOLD)+ln("M236 45h30M251 34v11",I,2.5)
    o+=shade(192,84,62,38,5)+rect(192,84,62,38,5,fill=C)+path("M256 94h22l16 16v12h-38z",fill=GOLD)+path("M262 99h13l9 10h-22z",fill=I)
    o+=net(202,91,42,24,(2,3,2),I,3,2.8,.5)
    return o+"".join(circ(x,124,9,fill=I)+circ(x,124,3.5,fill=C) for x in (208,238,276))
def guardrail():
    o=path("M124 160L150 52h24l72 108z",fill=I,fill_opacity=.55)+ln("M161 60l1 12M163 84",C,4)
    o+=ln("M20 152L138 58",C,8)+ln("M20 138L138 50",C,4)+"".join(ln(f"M{x} {y}v{h}",C,5) for x,y,h in ((40,126,32),(74,100,26),(106,76,20)))
    o+=ln("M304 146L186 58",C,8)+ln("M304 132L186 50",C,4)+"".join(ln(f"M{x} {y}v{h}",C,5) for x,y,h in ((284,121,32),(250,96,26),(218,73,20)))
    o+=g(robot(0,0,.95,mood="worry"),transform="translate(176 98)")
    o+=path("M250 16l22 38h-44z",fill=GOLD,stroke=GOLD,stroke_width=6,stroke_linejoin="round")+ln("M250 29v12",I,4.5)+circ(250,49,2.6,fill=I)
    return o+card(38,18,50,46,6)+"".join(tick(50,30+i*13,.6,TEAL,2.4)+rect(59,28+i*13,22,4,2,fill=I,fill_opacity=.35) for i in range(3))
def animation():
    o=""
    P=[(46,92),(103,62),(160,46),(217,62),(274,92)]
    o+=rect(-6,28,332,92,0,fill=I)+"".join(rect(8+i*20,33,10,7,2,fill=C,fill_opacity=.85)+rect(8+i*20,108,10,7,2,fill=C,fill_opacity=.85) for i in range(16))
    cols=["#A78BFA","#818CF8",SKY,"#5EEAD4","#FDE68A"]
    for i in range(5):
        x=20+i*57; o+=rect(x,46,52,56,4,fill=cols[i])
        o+=path(f"M{x} 96q13 -10 26 -2t26 -4v8a4 4 0 0 1 -4 4h-44a4 4 0 0 1 -4 -4z",fill=I,fill_opacity=.35)
        up=(0,8,12,8,0)[i]; wing=(-9,-4,6,-4,-9)[i]
        cx,cy=x+26,78-up
        o+=path(f"M{cx-12} {cy+1}q12 9 22 -3l7 -1 -6 -4q-3 -5 -9 -2 -6 5 -14 10z",fill=C)+path(f"M{cx-4} {cy}q-2 {wing} -12 {wing-4} 2 {-wing if wing<0 else -wing} 18 4z",fill=GOLD if i==2 else "#fff")+circ(cx+9,cy-3,1.3,fill=I)
    o+=rect(20,134,280,5,2.5,fill="#fff",fill_opacity=.4)+rect(20,134,146,5,2.5,fill=GOLD)+circ(166,136.500,8,fill=C)+circ(166,136.500,3.5,fill=GOLD)
    return o
def note(x,y,s,c): return g(ell(0,0,7,5.2,fill=c,transform="rotate(-20)")+ln("M6 -2v-30q2 9 13 12",c,3.4),transform=f"translate({x} {y}) scale({s})")
def stop(x,y,s):
    return circ(x,y,28*s,fill="#fff")+circ(x,y,24*s,fill="#E11D48")+rect(x-15*s,y-5.5*s,30*s,11*s,3*s,fill="#fff")
def music(banned=False):
    o=window(38,30,134,96)+bars(50,56,(40,64,30),12,5)+rect(96,56,34,5,2.5,fill=TEAL)+rect(86,80,50,5,2.5,fill=GOLD)+bars(62,92,(54,38),12,5)
    for i in range(5): o+=ln(f"M176 {58+i*10}q36 -16 72 0t76 0",C,1.8,stroke_opacity=.75)
    o+=note(194,84,1.1,"#fff")+note(222,74,1.1,GOLD)+note(288,92,1.1,"#fff")
    return o+(stop(250,112,1) if banned else note(256,110,1.1,"#fff")+star(212,124,7)+star(290,40,8))
def piano(banned=False):
    o=shade(40,72,240,68,8)+rect(40,72,240,68,8,fill=I)+rect(48,78,224,10,3,fill="#fff",fill_opacity=.16)+circ(58,83,3,fill=CORAL)+rect(212,80,52,6,3,fill=TEAL)
    for i in range(14): o+=rect(48+i*16,92,15,42,2.5,fill=GOLD if i==8 else C)
    o+="".join(rect(48+i*16+10.500,92,10,25,2,fill=I) for i in range(13) if i%7 not in (2,6))
    for i in range(5): o+=ln(f"M30 {18+i*9}h260",C,1.6,stroke_opacity=.6)
    o+=note(72,46,.9,"#fff")+note(112,36,.9,"#fff")+note(150,50,.9,"#fff")+note(188,32,.9,GOLD)
    return o+ln("M182 38V90",GOLD,2.4,stroke_dasharray="1 6")+(stop(244,36,.75) if banned else note(236,48,.9,"#fff")+note(268,36,.9,"#fff"))
def chip():
    o="".join(ln(f"M{x} -4V30l10 10V160",C,2.2,stroke_opacity=.3) for x in (20,262))+ln("M-4 56H60l12 12h26M-4 104H70l-10 -10h38M324 56H262l-12 12h-28M324 112H250l12 -14h-40",C,2.4,stroke_opacity=.55)
    for i in range(6): 
        t=122+i*15; o+=rect(t-3,22,6,116,2,fill=C)
    for i in range(6):
        t=43+i*15; o+=rect(102,t-3,116,6,2,fill=C)
    o+=rect(110,30,100,100,11,fill=I)+rect(118,38,84,84,7,fill="#312E81",stroke=GOLD,stroke_width=2.5)
    return o+net(133,46,54,68,(3,4,3),C,5,5,.45)+star(262,30,9)+circ(48,56,4,fill=GOLD)+circ(276,112,4,fill=GOLD)
def sandbox():
    o=""
    for x,t,m,l in ((42,C,"ok",TEAL),(178,C,"ok",GOLD)):
        o+=robot(x+50,64,.82,ant=l)
        o+=path(f"M{x} 88h100v46a6 6 0 0 1 -6 6h-88a6 6 0 0 1 -6 -6z",fill="#F2C67D")+path(f"M{x} 92q12 -9 25 -2t25 -3 25 4 25 -3v14h-100z",fill="#E0A84F")
        o+=rect(x-5,102,110,38,5,fill=t)+rect(x-5,114,110,3,fill=I,fill_opacity=.15)+rect(x-5,127,110,3,fill=I,fill_opacity=.15)+rect(x+2,102,7,38,fill=l)+rect(x+91,102,7,38,fill=l)
        o+=rect(x-1,24,102,78,10,fill="none",stroke="#fff",stroke_width=2.5,stroke_dasharray="6 6",stroke_opacity=.8)
    return o+circ(160,76,15,fill=I)+ln("M154 71h12l-4 -4M166 81h-12l4 4",C,2.6)
def agents():
    o=ln("M78 78Q160 6 242 78",C,3,stroke_dasharray="1 8")+ln("M104 104h112",C,3,stroke_dasharray="1 8")
    o+=robot(64,92,1.05,ant=TEAL)+robot(256,92,1.05,ant=CORAL)
    o+=card(128,34,64,82,6)+bars(138,46,(44,34),9)+rect(138,64,26,4.5,2.2,fill=GOLD)+bars(138,74,(40,30),9)
    o+=g(path("M0 0q4 -22 22 -30q0 20 -18 32z",fill="#fff")+ln("M-5 9l5 -10L16 -20",I,2.2),transform="translate(182 98)")
    return o+star(108,30,7)+star(214,28,6)
def code():
    o=window(48,22,170,112)
    rows=(((14,30,I,.75),(48,52,TEAL,1)),((26,44,GOLD,1),(74,30,I,.35)),((26,24,I,.35),(54,64,"#8B5CF6",.9)),((38,50,TEAL,1),(92,28,I,.35)),((26,36,I,.35),),((14,20,I,.75),))
    for i,row in enumerate(rows):
        for a,w,c,op in row: o+=rect(48+a,48+i*13,w,6,3,fill=c,fill_opacity=op)
    o+=shade(188,78,92,58,8)+rect(188,78,92,58,8,fill=I)+ln("M200 94l9 8 -9 8",GOLD,4)+rect(214,107,20,4.5,2,fill=C)+rect(200,120,46,4.5,2,fill="#fff",fill_opacity=.35)
    return o+ln("M250 40l-14 14 14 14M272 40l14 14 -14 14",C,5)
def money():
    o="".join(rect(38+i*34,132-h,24,h,4,fill="#fff",fill_opacity=.3+i*.1) for i,h in enumerate((22,36,52,74)))+rect(24,132,276,4,2,fill=C)
    o+=ln("M44 96L84 80 118 62 160 34",C,4)+ln("M144 32l18 -1 -1 18",C,4)
    def stack(x,n,c=GOLD):
        q=""
        for i in range(n):
            y=126-i*10; q+=path(f"M{x-24} {y-6}v6a24 7 0 0 0 48 0v-6z",fill="#C97F0A")+ell(x,y-6,24,7,fill=c)
        return q
    o+=stack(204,3)+stack(264,5)
    return o+circ(234,42,22,fill="#C97F0A")+circ(231,40,22,fill=GOLD)+circ(231,40,16,fill="none",stroke="#fff",stroke_opacity=.7,stroke_width=2)+ln("M224 31h14M224 37h14M224 31c13 0 13 12 0 12l10 9",I,2.8)
def law():
    o=card(44,22,88,116,7)+rect(58,36,46,7,3.5,fill=I)+bars(58,52,(60,52,58,40),11)+circ(110,116,13,fill="#E11D48")+star(110,116,8,"#fff",1)
    o+=rect(214,34,6,88,3,fill=C)+rect(192,122,50,8,4,fill=C)+circ(217,32,6,fill=GOLD)+ln("M168 48q49 -14 98 0",C,5)
    for x in (168,266): o+=ln(f"M{x} 48l-17 40M{x} 48l17 40",C,2)+path(f"M{x-22} 88h44q-3 17 -22 17t-22 -17z",fill=GOLD)
    return o
def research():
    o=g(card(0,0,80,104,6),transform="translate(58 30) rotate(-9)")+card(92,22,90,116,6)+rect(104,34,56,7,3.5,fill=I)+bars(104,48,(66,60),9)
    o+=ln("M106 76v36h64",I,2.5,stroke_opacity=.5)+ln("M110 106q22 -2 32 -14t26 -14",TEAL,3.5)+"".join(circ(x,y,2.8,fill=GOLD) for x,y in ((116,101),(130,103),(142,88),(156,86)))+bars(104,120,(62,44),8,4)
    o+=ln("M240 104l28 30",I,12)+ln("M240 104l28 30",GOLD,7)+circ(216,78,34,fill="#fff",fill_opacity=.35)+circ(216,78,34,fill="none",stroke=C,stroke_width=8)
    return o+net(198,60,36,36,(2,3,1),"#fff",4,4,.8)
def model():
    o=net(120,22,80,116,(3,5,4,2),"#fff",6,6.5,.35)
    o+=card(26,34,74,38,12)+path("M44 70l-4 14 18 -13z",fill=C)+bars(38,46,(50,34),10,5)
    o+=shade(222,84,76,40,12)+rect(222,84,76,40,12,fill=GOLD)+path("M278 122l6 14 -20 -13z",fill=GOLD)+rect(234,96,50,5,2.5,fill=I,fill_opacity=.75)+rect(234,106,34,5,2.5,fill=I,fill_opacity=.45)
    return o+star(250,46,10)+star(66,116,7)
def image():
    o=shade(66,22,138,106,6)+rect(66,22,138,106,6,fill=C)+rect(76,32,118,86,3,fill=SKY)+circ(168,54,11,fill=GOLD)
    o+=path("M76 118V92l28 -28 26 28 16 -14 48 34v6z",fill="#0F766E")+path("M76 118v-12q30 -12 58 0t60 -6v18z",fill="#5EEAD4")
    o+=g(rect(-5,-62,10,46,4,fill=I)+rect(-6,-20,12,12,2,fill=GREY)+path("M-7 -8h14q3 14 -7 24q-10 -10 -7 -24z",fill=CORAL),transform="translate(214 92) rotate(38)")
    o+=path("M224 134a30 24 0 1 1 54 -8q-4 8 -14 6t-10 8q0 8 -8 6t-22 -12z",fill=C)+"".join(circ(x,y,4.6,fill=c) for x,y,c in ((234,116,CORAL),(246,108,GOLD),(260,110,TEAL),(236,128,"#8B5CF6")))
    return o
def voice():
    o="".join(rect(24+i*13,80-h/2,6,h,3,fill=GOLD if i==5 else "#fff",fill_opacity=1 if i==5 else .7) for i,h in enumerate((14,30,50,26,66,84,48)))
    o+="".join(rect(212+i*13,80-h/2,6,h,3,fill="#fff",fill_opacity=.7) for i,h in enumerate((48,78,60,28,52,30,14)))
    o+=rect(140,20,40,72,20,fill=C)+"".join(rect(150,y,20,4,2,fill=I,fill_opacity=.4) for y in (38,48,58))+ln("M126 70a34 34 0 0 0 68 0M160 104v24",C,6)
    return o+rect(134,126,52,8,4,fill=C)+circ(160,78,4,fill=GOLD)
def robotics():
    o=rect(20,132,280,6,3,fill=C)+rect(48,112,58,22,5,fill=I)+rect(56,102,42,14,5,fill=GOLD)
    o+=ln("M77 102L104 50",C,15)+ln("M104 50L176 40",C,13)+ln("M176 40L200 68",C,10)
    o+="".join(circ(x,y,a,fill=I)+circ(x,y,a*.45,fill=GOLD) for x,y,a in ((77,102,10),(104,50,10),(176,40,9)))
    o+=ln("M200 68l-9 10v13M200 68l12 7 2 13",C,5)
    o+=rect(188,86,28,24,3,fill=GOLD)+ln("M188 94h28M202 86v8",I,2.2)
    o+=rect(228,104,34,28,3,fill=C)+rect(264,104,30,28,3,fill="#fff")+rect(244,76,34,28,3,fill=C)+"".join(rect(x,y,10,4,1,fill=I,fill_opacity=.4) for x,y in ((240,112),(274,112),(256,84)))
    return o
def security():
    o=path("M160 14l58 20v44q0 44 -58 68q-58 -24 -58 -68V34z",fill="#000",fill_opacity=.16,transform="translate(4 5)")+path("M160 14l58 20v44q0 44 -58 68q-58 -24 -58 -68V34z",fill=C)
    o+=path("M160 24l48 17v37q0 37 -48 57z",fill=I,fill_opacity=.1)
    o+=ln("M146 74v-12a14 14 0 0 1 28 0v12",I,6.5)+rect(134,72,52,40,8,fill=GOLD)+circ(160,88,5,fill=I)+ln("M160 90v10",I,4.5)
    def bug(x,y,a): return g(ell(0,0,10,13,fill=I)+circ(0,-14,6,fill=I)+ln("M-9 -5l-9 -5M-10 2h-10M-9 8l-8 6M9 -5l9 -5M10 2h10M9 8l8 6",I,2.8)+ln("M0 -10V12",CORAL,2)+circ(-4,-2,1.8,fill=CORAL)+circ(4,3,1.8,fill=CORAL),transform=f"translate({x} {y}) rotate({a})")
    return o+circ(54,92,27,fill="#fff",fill_opacity=.3)+bug(54,92,62)+circ(268,62,27,fill="#fff",fill_opacity=.3)+bug(268,62,-58)
def education():
    o=path("M160 58q-44 -22 -106 -12v84q62 -10 106 12z",fill=C)+path("M160 58q44 -22 106 -12v84q-62 -10 -106 12z",fill="#fff")+path("M160 58v84",stroke=I,stroke_opacity=.35,stroke_width=3)
    o+="".join(ln(f"M70 {66+i*14}q38 -4 74 7",I,3.4,stroke_opacity=.3) for i in range(4))
    o+=net(184,66,64,52,(3,4,2),I,4,4.5,.4)
    return o+path("M160 6l54 20 -54 20 -54 -20z",fill=I)+path("M130 37v14q30 14 60 0V37l-30 11z",fill="#312E81")+ln("M206 29v22",GOLD,3)+circ(206,55,5,fill=GOLD)
def jobs():
    o=rect(24,124,272,6,3,fill=C)+shade(58,52,92,72,9)+rect(58,52,92,72,9,fill=I)+ln("M88 52v-9a7 7 0 0 1 7 -7h18a7 7 0 0 1 7 7v9",C,6)+rect(58,78,92,5,fill="#fff",fill_opacity=.25)+rect(96,74,16,15,3,fill=GOLD)
    o+=robot(232,72,1.1)
    return o+ln("M168 56h24M168 56l8 -8M168 56l8 8M192 98h-24M192 98l-8 -8M192 98l-8 8",C,4)
def search():
    o=window(46,24,184,110)+rect(60,52,120,18,9,fill="#fff",stroke=I,stroke_opacity=.3,stroke_width=2)+rect(70,59,56,4.5,2.2,fill=I,fill_opacity=.45)+rect(60,80,60,44,5,fill=SKY)+path("M60 118l18 -18 14 14 10 -8 18 14v-1a5 5 0 0 1 -5 5h-50a5 5 0 0 1 -5 -5z",fill=TEAL)+bars(130,84,(66,54,62,40),11)
    return o+ln("M250 104l26 28",GOLD,10)+circ(230,82,28,fill="#fff",fill_opacity=.45)+circ(230,82,28,fill="none",stroke=GOLD,stroke_width=8)+star(230,82,12,I,1)
def phone():
    o=shade(118,12,82,138,13)+rect(118,12,82,138,13,fill=I)+rect(125,20,68,122,7,fill=C)+rect(148,23,22,4,2,fill=I)
    cols=(GOLD,TEAL,CORAL,SKY,"#8B5CF6",LEAF)
    o+="".join(rect(132+(i%3)*19,36+(i//3)*19,15,15,4,fill=c) for i,c in enumerate(cols))+rect(132,80,54,28,6,fill=I,fill_opacity=.1)+bars(138,87,(36,26),9)+rect(140,116,38,14,7,fill=GOLD)
    o+=card(34,44,66,34,10)+path("M84 76l12 10 -2 -14z",fill=C)+bars(45,55,(44,30),9)
    return o+shade(220,72,66,34,10)+rect(220,72,66,34,10,fill=GOLD)+path("M236 104l-12 10 2 -14z",fill=GOLD)+rect(231,83,44,4.5,2,fill=I,fill_opacity=.7)+rect(231,92,28,4.5,2,fill=I,fill_opacity=.4)
def energy():
    o=circ(258,44,20,fill=GOLD)+"".join(ln(f"M{r(258+math.cos(a)*27)} {r(44+math.sin(a)*27)}L{r(258+math.cos(a)*35)} {r(44+math.sin(a)*35)}",GOLD,4) for a in [i*math.pi/4 for i in range(8)])
    o+=rect(0,136,320,30,fill=I,fill_opacity=.35)
    for x,h,s in ((62,70,1),(118,88,1.2)):
        y=136-h; o+=path(f"M{x-3} 138L{x-1.5} {y}h3L{x+3} 138z",fill=C)+"".join(path(f"M0 0q7 -6 4 -{r(40*s)}q-8 {r(14*s)} -4 {r(40*s)}z",fill="#fff",transform=f"translate({x} {y}) rotate({a+(10 if s==1 else 40)})") for a in (0,120,240))+circ(x,y,4.500,fill=GOLD)
    o+=shade(168,84,58,52,5)+rect(168,84,58,52,5,fill=C)+"".join(rect(174,90+i*14.500,46,10,2.5,fill=I)+circ(180,95+i*14.500,2,fill=TEAL) for i in range(3))
    return o+ln("M124 126h26v-18h18",GOLD,3.5)+path("M254 84l-18 28h13l-4 24 21 -31h-14l7 -21z",fill=GOLD)
def science():
    o=""
    pts=[]
    for i in range(17):
        x=30+i*8.5; a=i*.62; y1,y2=80+math.sin(a)*34,80-math.sin(a)*34; pts.append((x,y1,y2))
        if i%2==0 and abs(math.sin(a))>.25: o+=ln(f"M{r(x)} {r(y1)}V{r(y2)}",GOLD if i==8 else "#fff",3.5,stroke_opacity=1 if i==8 else .55)
    for k in (1,2): o+=ln("M"+"L".join(f"{r(p[0])} {r(p[k])}" for p in pts),C if k==1 else "#fff",5)
    o+=path("M218 26h32v34l30 62a11 11 0 0 1 -10 16h-72a11 11 0 0 1 -10 -16l30 -62z",fill="#fff",fill_opacity=.35)+path("M204 92h60l15 31a10 10 0 0 1 -9 14h-72a10 10 0 0 1 -9 -14z",fill=TEAL)
    o+=ln("M218 28v32l-30 62a11 11 0 0 0 10 16h72a11 11 0 0 0 10 -16l-30 -62V28",C,5)+rect(210,20,48,9,4,fill=C)+circ(222,116,6,fill="#fff",fill_opacity=.7)+circ(244,106,4,fill="#fff",fill_opacity=.7)+circ(250,124,5,fill=GOLD)
    return o
def paper_news():
    o=g(card(0,0,120,100,5),transform="translate(150 28) rotate(8)")+card(64,24,152,114,6)+rect(76,36,86,10,3,fill=I)+rect(170,36,34,10,3,fill=GOLD)+rect(76,54,62,46,3,fill=I)+robot(107,76,.6)
    return o+bars(148,55,(56,50,56,42,52),10)+bars(76,108,(128,112,120),9)

# The words are what a screen reader says for each picture; news-topic.ts holds the same ones.
SCENES={
    "agents":(agents,"Two robots writing one page together"),
    "animation":(animation,"A film strip of a bird in flight, frame by frame"),
    "chip":(chip,"A computer chip with a small network of dots inside"),
    "code":(code,"A code editor and a command window"),
    "data-center":(datacenter,"Server racks and a delivery truck"),
    "education":(education,"An open book under a graduation cap"),
    "energy":(energy,"Wind turbines and the sun powering servers"),
    "guardrail":(guardrail,"A worried robot on a road between two guardrails"),
    "image":(image,"A picture being painted"),
    "jobs":(jobs,"A briefcase and a robot trading places"),
    "laptop":(laptop,"A laptop running a model of its own, away from the cloud"),
    "law":(law,"A legal paper and a pair of scales"),
    "medical":(medical,"A medical chart, a stethoscope and a chat message"),
    "model":(model,"A question going through a network and coming out as an answer"),
    "money":(money,"Coins beside a rising chart"),
    "music":(music,"Music notes coming out of a code window"),
    "music-stop":(lambda:music(True),"Music notes coming out of a code window, with a stop sign"),
    "news":(paper_news,"A newspaper with a robot on the front page"),
    "phone":(phone,"A phone with apps and chat messages"),
    "piano":(piano,"A music keyboard and notes"),
    "piano-stop":(lambda:piano(True),"A music keyboard and notes, with a stop sign"),
    "research":(research,"A research paper under a magnifying glass"),
    "robotics":(robotics,"A robot arm stacking boxes"),
    "sandbox":(sandbox,"Two robots, each inside a sandbox of its own"),
    "science":(science,"A strand of DNA and a lab flask"),
    "search":(search,"A web page under a magnifying glass"),
    "security":(security,"A shield and a lock with two bugs outside"),
    "voice":(voice,"A microphone and sound waves"),
    "whirl":(whirl,"A small robot being pulled toward a whirlpool"),
}
if __name__=="__main__":
    write({name:(lambda draw=draw,title=title:wrap(title,draw(),320,160)) for name,(draw,title) in SCENES.items()})
