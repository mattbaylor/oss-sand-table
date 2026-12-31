# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
import math, os, subprocess, sys, concurrent.futures as cf
import numpy as np
sys.path.insert(0, "."); H=.5; N=440; R=97.4
yy=(np.arange(N)-N//2)*H; X,Y=np.meshgrid(yy,yy,indexing="ij"); D=np.hypot(X,Y); IN=D<105; LOOK=D<90
TAU=math.tau
def spiral(p,out=True,per=72,rim=1):
    n=int(R/p*per); a=[(TAU*i/per,i/n) for i in range(n+1)]+[(TAU*(n+i)/per,1) for i in range(1,per*rim+1)]
    return a if out else [(-t,r) for t,r in reversed(a)]
def loops(d,turns,c=.5):       # circles through the middle region and the rim, creeping round: moves sand in and out alike
    n=int(turns*90); return [(lambda x,y:(math.atan2(y,x),min(1,math.hypot(x,y))))(c*math.cos(a/turns*1.0)+(1-c)*math.cos(a),c*math.sin(a/turns)+(1-c)*math.sin(a)) for a in (TAU*i/90 for i in range(n+1))]
def rays(k):                   # out along one ray, a step along the rim, back in: never through the middle
    out=[]
    for i in range(k):
        t=TAU*i/k; s=TAU/k/2; a=[(t,.06+.94*j/12) for j in range(13)]; b=[(t+s,1-.94*j/12) for j in range(13)]; out+=a+b
    return out
def lines(p,turn=0):
    out=[]; k=int(2*R/p); 
    for i in range(k+1):
        y=(-1+2*i/k)*.9999; w=math.sqrt(1-y*y); xs=np.linspace(-w,w,31); xs=xs if i%2 else xs[::-1]; out+=[(math.atan2(y,x)+turn,math.hypot(x,y)) for x in xs]
    return out
def unwrap(p):
    o=[p[0]]
    for t,r in p[1:]: t+=TAU*round((o[-1][0]-t)/TAU); o.append((t,r))
    return o
def minutes(P,V=15,J=300):
    def inv(t,r): f=2*math.asin(max(0,min(1,r))*.99); m=(t+math.pi/2-f/2)/TAU*10240; return m,f/TAU*10240+.2*m
    s=0
    for (t0,r0),(t1,r1) in zip(P,P[1:]):
        n=max(1,math.ceil(max(abs(t1-t0)/.05,abs(r1-r0)/.01))); a=inv(t0,r0)
        for i in range(1,n+1):
            t,r=t0+(t1-t0)*i/n,r0+(r1-r0)*i/n; b=inv(t,r); s+=max(R*math.hypot((t1-t0)/n*r,(r1-r0)/n)/V,abs(b[0]-a[0])/J,abs(b[1]-a[1])/J); a=b
    return s/60
def xy(P):
    o=[]
    for (t0,r0),(t1,r1) in zip(P,P[1:]):
        n=max(1,math.ceil(abs(t1-t0)/.05)); o+=[(R*(r0+(r1-r0)*i/n)*math.cos(t0+(t1-t0)*i/n),R*(r0+(r1-r0)*i/n)*math.sin(t0+(t1-t0)*i/n)) for i in range(n)]
    t,r=P[-1]; return o+[(R*r*math.cos(t),R*r*math.sin(t))]
def blur(a,s):
    k=np.exp(-.5*(np.arange(-int(3*s/H),int(3*s/H)+1)*H/s)**2); f=lambda z: np.apply_along_axis(lambda v: np.convolve(v,k,"same"),1,np.apply_along_axis(lambda v: np.convolve(v,k,"same"),0,z))
    return f(np.where(IN,a,0))/np.maximum(f(IN.astype(float)),1e-9)
def score(h): b=blur(h,8)[LOOK]; return b.std(), np.percentile(b,99)-np.percentile(b,1), [round(float(h[(D>=a)&(D<a+15)].mean()),2) for a in range(0,105,15)]
rng=np.random.default_rng(3); bump=blur(rng.normal(size=(N,N)),14); bump/=bump[IN].std()
MEAN=2.0
starts={"higher in the middle":MEAN+.8*(1-2*(D/105)**2),"lower in the middle":MEAN-.8*(1-2*(D/105)**2),"higher on one side":MEAN+.8*X/105,"lumpy":MEAN+.45*bump,"flat":np.full((N,N),MEAN)}
wipes={"in to out":[spiral(4.5)],"in to out twice":[spiral(4.5)]*2,"out to in":[spiral(4.5,False)],"out, then in":[spiral(4.5),spiral(4.5,False)],"in, then out, twice":[spiral(4.5,False),spiral(4.5)]*2,"wide spiral 9 mm":[spiral(9)],"tight spiral 2.5 mm":[spiral(2.5)],"rays 70":[unwrap(rays(70))],"straight lines 4.5":[unwrap(lines(4.5))],"lines both ways":[unwrap(lines(4.5)),unwrap(lines(4.5,math.pi/2))],"loops":[unwrap(loops(0,68))],"loops, then in to out":[unwrap(loops(0,68)),spiral(4.5)]}
def job(a):
    sn,wn=a; tag=f"{sn}-{wn}".replace(" ","_").replace(",",""); h=np.where(IN,np.maximum(starts[sn],.1),0).astype(np.float32); h.tofile(tag+".in"); b0=score(h)
    p=[q for w in wipes[wn] for q in xy(w)]; open(tag+".xy","w").write("\n".join(f"{x:.3f} {y:.3f}" for x,y in p)); subprocess.run(["./sim",tag+".xy",tag+".in",tag+".out"],check=True)
    o=np.fromfile(tag+".out",np.float32).reshape(N,N); return sn,wn,b0,score(o),float(o.sum()/h.sum())
if __name__=="__main__":
    jobs=[(s,w) for w in wipes for s in starts]
    with cf.ThreadPoolExecutor(6) as ex: res=list(ex.map(job,jobs))
    for w in wipes: print(f"{w:22s} {sum(map(minutes,wipes[w])):5.1f} min")
    for sn,wn,a,b,m in sorted(res): print(f"{sn:21s} {wn:22s} spread {a[1]:.2f} -> {b[1]:.2f} mm, rms {a[0]:.2f} -> {b[0]:.2f}; {b[2]} kept {m:.3f}")
