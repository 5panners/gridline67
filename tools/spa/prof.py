import numpy as np
from scipy.sparse import diags,identity,csc_matrix
from scipy.sparse.linalg import spsolve
from dem import eud,cop
q=np.load('w/line.npz');C,k=q['C'],q['k'];n=len(C)
d=np.hypot(*(np.roll(C,-1,0)-C).T);s=np.r_[0,np.cumsum(d)][:-1];L=d.sum();ds=L/n
# ground = lower of the two models, sampled on the road and just beside it (both see tree tops, rarely below ground)
tx=np.roll(C,-1,0)-np.roll(C,1,0);tx/=np.hypot(*tx.T)[:,None];rt=np.c_[tx[:,1],-tx[:,0]]
raw=np.min([f(*(C+rt*o).T) for f in(eud,cop) for o in(-12,0,12)],axis=0)
sh=lambda m:csc_matrix((np.ones(n),(np.arange(n),(np.arange(n)+m)%n)),shape=(n,n))
D2=sh(1)-2*sh(0)+sh(-1);D3=sh(2)-3*sh(1)+3*sh(0)-sh(-1)
def fit(y,w,l2,l3,p=.3,it=25):
    z=y.copy()
    for _ in range(it):
        W=diags(w*np.where(y>z,p,1-p)); z=spsolve((W+D2.T@diags(l2*np.ones(n))@D2+D3.T@diags(l3*np.ones(n))@D3).tocsc(),W@y)
    return z
w=np.ones(n)
forest=1+25*np.clip((s-8500)/300,0,1)*np.clip((13500-s)/200,0,1)+4*((s>900)&(s<8500))+400*np.clip((s-560)/80,0,1)*np.clip((1400-s)/200,0,1)   # last: a clump of trees above Raidillon reads as a 7 m hump
y=fit(raw,w,3e4*forest,3e6*forest,.25)
# Eau Rouge / Raidillon: a 30 m grid cannot hold the compression. Vertical curves built from the published ~17-18 %
# maximum gradient, tied to the fitted heights above and below.
def ramp(u,a,b): t=np.clip((u-a)/(b-a),0,1); return t*t*(3-2*t)
g=np.gradient(np.r_[y[-1],y,y[0]],ds)[1:-1]
import sys
i0=int(150/ds); i1=int(900/ds); u=s[i0:i1]
b=338;base=(1-ramp(u,b-15,b+52))*(-0.078)+ramp(u,b-15,b+52)*0.172
gg=base*(1-ramp(u,490,600))+ramp(u,490,600)*0.05
gg=gg*ramp(u,150,200)+g[i0:i1]*(1-ramp(u,150,200)); gg=gg*(1-ramp(u,640,820))+g[i0:i1]*ramp(u,640,820)
tot=y[i1]-y[i0];have=gg.sum()*ds
print('EauRouge: dem rise',tot.round(2),'curve rise',have.round(2))
corr=(tot-have)/((np.ones_like(u)*ramp(u,160,260)*(1-ramp(u,700,820))).sum()*ds)
gg=gg+corr*ramp(u,160,260)*(1-ramp(u,700,820)); print('added grade',corr.round(4))
y[i0:i1]=y[i0]+np.r_[0,np.cumsum(gg)[:-1]]*ds
y=fit(y,w,30,300,.5,1)
g=np.gradient(np.r_[y[-1],y,y[0]],ds)[1:-1];kv=np.gradient(g,ds)
if __name__=='__main__':
    print('min',y.min().round(1),s[y.argmin()].round(),'max',y.max().round(1),s[y.argmax()].round(),'relief',np.ptp(y).round(1))
    print('grade max',g.max().round(3),s[g.argmax()].round(),'min',g.min().round(3),s[g.argmin()].round())
    print('climb',np.maximum(np.diff(y),0).sum().round())
    for nm,a in dict(line=0,EauRouge=300,RaidTop=560,Kemmel=950,LesCombes=2020,HautCote=2550,Burn=3700,Malmedy=4450,Masta=6550,Stavelot=8400,Carriere=10620,Blanch=12570,LaSource=13680).items(): i=int(a/ds);print(nm,a,y[i].round(1),'grade',g[i].round(3))
    import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
    f,ax=plt.subplots(2,1,figsize=(16,10));ax[0].plot(s,raw,'.',ms=2,c='orange');ax[0].plot(s,y);ax[0].grid();ax[1].plot(s,g*100);ax[1].grid();plt.tight_layout();plt.savefig('w/prof.png',dpi=65)
np.savez('w/prof.npz',C=C,s=s,y=y,k=k,g=g,L=L)
