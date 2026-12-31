# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
import subprocess, concurrent.futures as cf, numpy as np
from run import *
# egg-box unevenness, crest to trough 1.6 mm, with crests W mm apart: how much of it is left after a wipe, for ball sizes and sand depths
def job(a):
    W,wn,br,mean=a; k=TAU/W; base=np.sin(k*X+.7)*np.sin(k*Y+.3); h=np.where(IN,mean+.8*base,0).astype(np.float32); tag=f"L{W}-{wn}-{br}-{mean}".replace(" ","_").replace(",",""); h.tofile(tag+".in")
    open(tag+".xy","w").write("\n".join(f"{x:.3f} {y:.3f}" for w in wipes[wn] for x,y in xy(w))); subprocess.run(["./sim",tag+".xy",tag+".in",tag+".out",str(br)],check=True)
    o=np.fromfile(tag+".out",np.float32).reshape(N,N); return a,float((o*base)[LOOK].sum()/(h*base)[LOOK].sum()-0*mean)
def left(a):
    a,_=job(a); W,wn,br,mean=a; tag=f"L{W}-{wn}-{br}-{mean}".replace(" ","_").replace(",",""); k=TAU/W; b=np.sin(k*X+.7)*np.sin(k*Y+.3); b=b-b[LOOK].mean(); f=lambda e: float((np.fromfile(tag+e,np.float32).reshape(N,N)*b)[LOOK].sum()); return a,f(".out")/f(".in")
jobs=[(W,w,br,m) for br,m in ((4.75,2.),(4.,2.),(4.75,3.),(6.,2.)) for w in ("in to out","in to out twice","out, then in","lines both ways") for W in (10,20,40,80)]
with cf.ThreadPoolExecutor(7) as ex: r=dict(ex.map(left,jobs))
for br,m in ((4.75,2.),(4.,2.),(4.75,3.),(6.,2.)):
    for w in ("in to out","in to out twice","out, then in","lines both ways"): print(f"ball {2*br:4.1f} mm, sand {m} mm, {w:16s}", "  ".join(f"{W} mm apart: {100*r[(W,w,br,m)]:3.0f}% left" for W in (10,20,40,80)))
