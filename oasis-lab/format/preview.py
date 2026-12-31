# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""One self-contained page: the line being drawn and the light moving over it. The light comes from thrl.py."""
import json, math, os
import thrl
LEDS = 43
def write(src, dst):
    items, info, problems = thrl.parse(open(src, "rb").read())
    keep = max(1, sum(1 for _ in thrl.play(items)) // 900); path = []; ring = []; at = []
    g = lambda c: round(255 * (12.92 * c if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055))
    for i, f in enumerate(thrl.play(items)):          # the scene is live, so sample while playing
        now, th, r, s, sc = f; p = [round(r * math.cos(th), 4), round(r * math.sin(th), 4)]
        if not path or math.dist(p, path[-1]) > .004: path.append(p)
        if i % keep == 0:
            ring.append([[g(c) for c in sc.at(k * 360 / LEDS, now, s, math.degrees(th))] for k in range(LEDS)]); at.append([len(path), round(now, 1)])
    data = json.dumps(dict(path=path, ring=ring, at=at, title=info.get("title", os.path.basename(src)), about=info.get("about", "")), separators=(",", ":")).replace("<", "\\u003c")
    open(dst, "w").write(PAGE.replace("__DATA__", data)); print(f"{dst}: {len(ring)} frames, {len(path)} points")
PAGE = """<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width"><title>THRL preview</title>
<style>:root{color-scheme:dark}body{margin:0;background:#15130f;color:#e8dfcf;font:16px/1.45 system-ui;display:grid;justify-items:center;padding:20px}
main{width:min(94vw,78vh,760px)}canvas{width:100%;display:block}h1{font-size:20px;margin:0}p{margin:2px 0 12px;color:#b5a88f}
.c{display:flex;gap:12px;align-items:center;margin-top:12px}button{font:inherit;padding:8px 18px;border:1px solid #6b5f49;border-radius:8px;background:#2a251c;color:inherit;min-width:88px}
input{flex:1;accent-color:#d9a860}output{min-width:4.5em;text-align:right;font-variant-numeric:tabular-nums}</style>
<main><h1></h1><p></p><canvas width=1200 height=1200></canvas><div class=c><button>Pause</button><input type=range min=0 aria-label="Place in the drawing"><output></output></div></main>
<script>const D=__DATA__,q=s=>document.querySelector(s),c=q("canvas"),x=c.getContext("2d"),W=1200,R=520,M=W/2,lin=v=>(v/255)**2.2;
q("h1").textContent=D.title;q("p").textContent=D.about;const sl=q("input"),b=q("button");sl.max=D.ring.length-1;
const X=p=>M+R*p[0],Y=p=>M-R*p[1],L=[...Array(43)].map((_,k)=>[1.06*Math.cos(k*2*Math.PI/43),1.06*Math.sin(k*2*Math.PI/43)]);
function shade(px,py,nx,ny,g){let o=[0,0,0];for(let k=0;k<43;k++){const c=g[k];if(!(c[0]+c[1]+c[2]))continue;const dx=L[k][0]-px,dy=L[k][1]-py,d=Math.hypot(dx,dy)+.12,
 f=nx===null?.05/d:Math.max(0,(dx*nx+dy*ny)/d)*.32/d;for(let i=0;i<3;i++)o[i]+=c[i]*f}return o}
const css=o=>"rgb("+o.map(v=>Math.round(255*Math.min(1,v)**(1/2.2))).join()+")";
function draw(i){const g=D.ring[i].map(c=>c.map(lin)),n=D.at[i][0];x.fillStyle="#15130f";x.fillRect(0,0,W,W);x.save();x.beginPath();x.arc(M,M,R*1.02,0,7);x.clip();
 const S=30;for(let a=-S;a<S;a++)for(let e=-S;e<S;e++){const u=(a+.5)/S,v=(e+.5)/S;if(u*u+v*v>1.15)continue;x.fillStyle=css(shade(u,v,null,0,g).map((z,k)=>z*1.6+.012));x.fillRect(M+R*a/S*1.03,M-R*(e+1)/S*1.03,R/S*1.03+1,R/S*1.03+1)}
 x.lineCap="round";const step=Math.max(1,Math.floor(n/5000));for(let k=step;k<n;k+=step){const p=D.path[k-step],r=D.path[k],dx=r[0]-p[0],dy=r[1]-p[1],l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l;
  for(const s of[1,-1]){x.strokeStyle=css(shade(r[0],r[1],nx*s,ny*s,g).map(z=>z*1.5+.004));x.lineWidth=3;x.beginPath();x.moveTo(X(p)-nx*s*2.4,Y(p)+ny*s*2.4);x.lineTo(X(r)-nx*s*2.4,Y(r)+ny*s*2.4);x.stroke()}}
 x.restore();D.ring[i].forEach((c,k)=>{x.fillStyle="rgb("+c.map(v=>Math.max(v,24)).join()+")";x.beginPath();x.arc(M+R*L[k][0],M-R*L[k][1],9,0,7);x.fill()});
 const p=D.path[n-1];x.fillStyle="#cfd3da";x.beginPath();x.arc(X(p),Y(p),11,0,7);x.fill();q("output").textContent=Math.floor(D.at[i][1]/60)+":"+String(Math.floor(D.at[i][1]%60)).padStart(2,"0")}
let i=0,on=!matchMedia("(prefers-reduced-motion: reduce)").matches;const show=()=>{sl.value=i;draw(i)};if(!on){i=D.ring.length-1;b.textContent="Play"}
b.onclick=()=>{on=!on;if(on&&i>=D.ring.length-1)i=0;b.textContent=on?"Pause":"Play"};sl.oninput=()=>{i=+sl.value;on=false;b.textContent="Play";draw(i)};
let last=0;function tick(t){if(on&&t-last>50){last=t;if(i<D.ring.length-1){i++;show()}else{on=false;b.textContent="Play"}}requestAnimationFrame(tick)}show();requestAnimationFrame(tick)</script></html>"""
