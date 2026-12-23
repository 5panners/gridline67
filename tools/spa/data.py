import numpy as np,pickle,math,json,base64
from shapely import wkb,prepared
from shapely.geometry import Point,Polygon,LineString,box as sbox
from shapely.ops import unary_union
from shapely.strtree import STRtree
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
from dem import eud,cop,KX,KY,LAT0,LON0
P=np.load('w/prof.npz');C,s,y,L=P['C'],P['s'],P['y'],float(P['L']);n=len(C)
tx=np.roll(C,-1,0)-np.roll(C,1,0);tx/=np.hypot(*tx.T)[:,None];rt=np.c_[tx[:,1],-tx[:,0]]
tree=cKDTree(C);wrap=lambda d:(d+L/2)%L-L/2
# ---- ribbon limit: half way to any other leg of the lap, never past the centre of a bend
W=np.zeros((2,n))
for q,sd in enumerate((-1,1)):
    lim=np.full(n,80.)
    act=np.ones(n,bool)
    for t in np.arange(4,80.1,1.):
        dist,j=tree.query(C+rt*sd*t); bad=(np.abs(wrap(s[j]-s))>6+0.1*t)&(dist<t-0.25); hit=act&bad; lim[hit]=t-0.5; act&=~bad
    W[q]=lim
print('limited samples',(W<80).sum(1),[ (int(s[i]),W[0][i],W[1][i]) for i in range(6780,6880,6)])
# ---- terrain grid (game frame: x east, z south), tied to the road
CELL=50;GX=np.arange(-4200,2801,CELL);GZ=np.arange(-4600,3401,CELL)
X,Z=np.meshgrid(GX,GZ);T=np.minimum(eud(X,-Z),cop(X,-Z));T=gaussian_filter(T,.8)
def bil(G,x,z):
    u=(np.asarray(x)-GX[0])/CELL;v=(np.asarray(z)-GZ[0])/CELL;i=np.clip(u.astype(int),0,len(GX)-2);j=np.clip(v.astype(int),0,len(GZ)-2);u=u-i;v=v-j
    return G[j,i]*(1-u)*(1-v)+G[j,i+1]*u*(1-v)+G[j+1,i]*(1-u)*v+G[j+1,i+1]*u*v
for it in range(12):
    e=y-bil(T,C[:,0],-C[:,1]); num=np.zeros(T.shape);den=np.zeros(T.shape)
    u=(C[:,0]-GX[0])/CELL;v=(-C[:,1]-GZ[0])/CELL
    for di in range(-2,4):
        for dj in range(-2,4):
            i=u.astype(int)+di;j=v.astype(int)+dj;w=np.exp(-((i-u)**2+(j-v)**2)/(2*.8**2));np.add.at(num,(j,i),w*e);np.add.at(den,(j,i),w)
    T+=num/(den+.15)
e=y-bil(T,C[:,0],-C[:,1]);print('road vs terrain rms',e.std().round(2),'max',np.abs(e).max().round(2),T.shape)
# ---- forest mask
geom=lambda r:wkb.loads(r['geometry'])
def loc(g):
    from shapely.ops import transform
    return transform(lambda x,y,z=None:((np.asarray(x)-LON0)*KX,(np.asarray(y)-LAT0)*KY),g)
land=pickle.load(open('dl/land.pkl','rb'));from collections import Counter
print(Counter(r['class'] for r in land).most_common(12))
F=[loc(geom(r)).buffer(0) for r in land if r['class'] in('wood','forest') and geom(r).geom_type in('Polygon','MultiPolygon')]
st=STRtree(F);FC=20;fx=np.arange(-4200,2800,FC)+FC/2;fz=np.arange(-4600,3400,FC)+FC/2
pts=[Point(a,-b) for b in fz for a in fx];idx=st.query(pts,predicate='within')[0];M=np.zeros(len(pts),bool);M[idx]=True;M=M.reshape(len(fz),len(fx))
# permanent-circuit clearings: in 1967 the woods came down to the road
def at(x,yy): return M[np.clip(((-yy-fz[0])/FC+.5).astype(int),0,len(fz)-1),np.clip(((x-fx[0])/FC+.5).astype(int),0,len(fx)-1)]
sec=((s>620)&(s<1850))|((s>11900)&(s<13250))
for sd in(-1,1):
    far=sum(at(*(C+rt*sd*t).T).astype(int) for t in(60,80,100,120,140)); fill=sec&(far>=2)
    for t in range(14,80,6):
        ii=np.where(fill&(W[(sd+1)//2]>t))[0]; p=C[ii]+rt[ii]*sd*t
        M[((-p[:,1]-fz[0])/FC+.5).astype(int),((p[:,0]-fx[0])/FC+.5).astype(int)]=True
fr=[(at(*(C+rt*sd*25).T)).mean().round(2) for sd in(-1,1)];print('forest share roadside',fr,'mask',M.mean().round(2))
# ---- houses
B=pickle.load(open('dl/building.pkl','rb'));H=[]
modern=lambda q:(q[0]<-700 and q[1]>2000) or (q[0]<-1100 and q[1]>900 and q[0]>-2100) or (q[0]>-900 and q[0]<-450 and 950<q[1]<1400)
for r in B:
    g=loc(geom(r));c=np.array(g.centroid.coords[0]);d,i=tree.query(c)
    if d>170 or modern(c) or g.area<35 or g.area>650: continue
    R=np.array(g.minimum_rotated_rectangle.exterior.coords)[:4];a=R[1]-R[0];b=R[2]-R[1];la,lb=np.hypot(*a),np.hypot(*b)
    if lb>la:a,la,lb=b,lb,la
    if la>45 or lb<4: continue
    H.append((c[0],-c[1],la,lb,math.atan2(-a[1],a[0]),d-0,i))
print('houses',len(H),'within 25 m',sum(h[5]<25 for h in H),'within 12',[(int(s[h[6]]),round(h[5],1)) for h in H if h[5]<12])
np.savez('w/world.npz',W=W,T=T,GX=GX,GZ=GZ,M=M,H=np.array(H))
