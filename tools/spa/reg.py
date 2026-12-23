import json,math,numpy as np
from scipy.spatial import cKDTree
LAT0,LON0=50.42,5.985; KX=111320*math.cos(math.radians(LAT0));KY=111250
g=json.load(open('dl/be.geojson'))['features'][0]['geometry']['coordinates']
G=np.array([[(a-LON0)*KX,(b-LAT0)*KY] for a,b in g])
T=np.loadtxt('dl/tum.csv',delimiter=',')
def dens(P,st=2):
    o=[]
    for a,b in zip(P,np.roll(P,-1,0)):
        n=max(1,int(np.hypot(*(b-a))/st)); o+= [a+(b-a)*k/n for k in range(n)]
    return np.array(o)
D=dens(G);tree=cKDTree(D)
best=None
for a0 in np.linspace(0,2*np.pi,24,endpoint=False):
    R=np.array([[np.cos(a0),-np.sin(a0)],[np.sin(a0),np.cos(a0)]]);s=1.;t=D.mean(0)-(R@T[:,:2].T).T.mean(0)
    for it in range(80):
        P=(s*R@T[:,:2].T).T+t; d,i=tree.query(P); Q=D[i]; w=d<np.percentile(d,85)
        A=T[w,:2];B=Q[w];ma,mb=A.mean(0),B.mean(0);U,S,V=np.linalg.svd((A-ma).T@(B-mb));dd=np.sign(np.linalg.det(V.T@U.T));R=V.T@np.diag([1,dd])@U.T
        s=(S*[1,dd]).sum()/((A-ma)**2).sum();t=mb-s*R@ma
    e=np.median(d)
    if best is None or e<best[0]: best=(e,np.percentile(d,90),d.max(),s,R,t)
print(best)
P=(best[3]*best[4]@T[:,:2].T).T+best[5]
np.save('w/tum_local.npy',np.c_[P,T[:,2:]])
print(P[::50].round(0).tolist())
