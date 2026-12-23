import pickle,math,numpy as np,networkx as nx
from shapely import wkb
from scipy.sparse import diags,identity,csc_matrix,lil_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
LAT0,LON0=50.42,5.985; KX=111320*math.cos(math.radians(LAT0));KY=111250
S=pickle.load(open('dl/segment.pkl','rb')); T=np.load('w/tum_local.npy')[:,:2]
G=nx.Graph()
for s in S:
    if s['class'] not in('primary','secondary','tertiary'):continue
    c=[(round((a[0]-LON0)*KX,1),round((a[1]-LAT0)*KY,1)) for a in wkb.loads(s['geometry']).coords]
    for a,b in zip(c,c[1:]): G.add_edge(a,b,w=math.dist(a,b))
N=np.array(list(G.nodes));tr=cKDTree(N)
near=lambda p:tuple(N[tr.query(p)[1]])
def path(*w):
    o=[]
    for a,b in zip(w,w[1:]):
        p=nx.shortest_path(G,near(a),near(b),weight='w'); o+=p if not o else p[1:]
    return np.array(o)
tt=cKDTree(T)
def tum(a,b):
    i,j=tt.query(a)[1],tt.query(b)[1]; return T[i:j+1] if j>=i else np.r_[T[i:],T[:j+1]]
nrm=path((-515,985),(-200,910),(0,890),(800,930),(1130,600),(920,60))
dn1=path((900,30),(440,-360),(60,-580)); 
msta=path((40,-590),(-1400,-1330),(-2090,-1735),(-2300,-1755),(-2400,-1752),(-2560,-1520),(-2450,-800),(-2650,150),(-1940,1140))
import sys
# Les Combes: a roundabout now sits on the old bend, so join the two surveyed straights with the arc tangent to both
def arc(p,u,q,v,R,n=9):   # p,u: point and direction in; q,v: point and direction out
    p,u,q,v=[np.array(t,float) for t in(p,u,q,v)];u/=np.hypot(*u);v/=np.hypot(*v)
    X=p+u*np.linalg.solve(np.c_[u,-v],q-p)[0];th=math.acos(u@v);T1=X-u*R*math.tan(th/2);sg=np.sign(u[0]*v[1]-u[1]*v[0])
    nn=np.array([-u[1],u[0]])*sg;return np.array([T1+nn*R+R*(u*math.sin(a)-nn*math.cos(a)) for a in np.linspace(0,th,n)])
combes=arc((-532,1150),(4,-75),(-423,928),(125,-15),100)
parts=[tum((-1400,2650),(-575,1450)), np.array([(-550,1340),(-538,1240),(-532,1150),(-528,1075)]), combes, np.array([q for q in nrm if q[0]>-436]), dn1, msta[1:],
  np.array([(-1868,1186),(-1812,1243),(-1735,1326)]), tum((-1610,1445),(-1300,2250)), np.array([(-1318,2380),(-1346,2512)])]
for p in parts: print(len(p),p[0].round(),p[-1].round(),round(np.hypot(*np.diff(p,axis=0).T).sum()))
P=np.concatenate(parts)
junk=[(440,-370,150),(-205,908,45),(-2345,-1762,75),(-2540,-1521,32),(-1918,1140,25)]
P=np.array([q for q in P if not any(math.dist(q,j[:2])<j[2] for j in junk)])
keep=[P[0]]
for q in P[1:]:
    if math.dist(q,keep[-1])>4: keep.append(q)
P=np.array(keep)
# regularised closed curve: stays on the data, minimises change of curvature
d=np.hypot(*(np.roll(P,-1,0)-P).T);cs=np.r_[0,np.cumsum(d)];L=cs[-1];step=2.0;n=int(L/step)
def fit(P,lam,it=4):
    d=np.hypot(*(np.roll(P,-1,0)-P).T);cs=np.r_[0,np.cumsum(d)];L=cs[-1];n=int(L/step);u=np.arange(n)*L/n
    Q=np.c_[np.interp(u,cs,np.r_[P[:,0],P[0,0]]),np.interp(u,cs,np.r_[P[:,1],P[0,1]])]
    lamv=np.full(n,3e6)
    for i,q in enumerate(Q):
        a=math.dist(q,(-1520,2905))
        if a<130: lamv[i]=3e2*(1e4**min(1,max(0,(a-60)/70)))
        if math.dist(q,(-960,2440))<230: lamv[i]=min(lamv[i],2e4)
    lam=diags(lamv)
    I=identity(n,format='csc')
    sh=lambda k:csc_matrix((np.ones(n),(np.arange(n),(np.arange(n)+k)%n)),shape=(n,n))
    D3=sh(2)-3*sh(1)+3*I-sh(-1); A=(I+D3.T@lam@D3).tocsc()
    return np.c_[spsolve(A,Q[:,0]),spsolve(A,Q[:,1])],Q
C,Q=fit(P,float(sys.argv[1]) if len(sys.argv)>1 else 3e4)
P0=P;dev=cKDTree(C).query(P)[0]
L=np.hypot(*(np.roll(C,-1,0)-C).T).sum()
print('length',round(L,1),'dev med/95/max',np.median(dev).round(2),np.percentile(dev,95).round(2),dev.max().round(2), P[dev.argmax()])
# old La Source hairpin start: rotate so s=0 is the 1967 line beside the old pits
i0=cKDTree(C).query((-1255,2762))[1]; C=np.roll(C,-i0,0)
a=C-np.roll(C,1,0);b=np.roll(C,-1,0)-C;k=2*(a[:,0]*b[:,1]-a[:,1]*b[:,0])/(np.hypot(*a.T)*np.hypot(*b.T)*np.hypot(*(a+b).T))
k=-k # right positive
s=np.r_[0,np.cumsum(np.hypot(*(np.roll(C,-1,0)-C).T))][:-1]
np.savez('w/line.npz',C=C,k=k,s=s,P=P)
# corners
on=np.abs(k)>1/900;i=0
while i<len(k):
    if on[i]:
        j=i
        while j<len(k) and on[j] and np.sign(k[j])==np.sign(k[i]): j+=1
        ang=np.degrees(k[i:j].sum()*step)
        if abs(ang)>5: m=i+np.abs(k[i:j]).argmax();print(f's={s[i]:.0f}-{s[j-1]:.0f} ang={ang:.0f} Rmin={1/abs(k[m]):.0f} at {C[m].round()}')
        i=j
    else:i+=1
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
f,ax=plt.subplots(2,1,figsize=(13,17),gridspec_kw=dict(height_ratios=[4,1]));ax[0].plot(*P.T,'r.',ms=3);ax[0].plot(*C.T,'b-',lw=1);ax[0].set_aspect('equal')
for q in range(0,int(L),500): i=np.searchsorted(s,q);ax[0].text(*C[min(i,len(C)-1)],str(q),fontsize=8)
ax[1].plot(s,k);ax[1].set_ylim(-.02,.02);ax[1].grid();plt.tight_layout();plt.savefig('w/line.png',dpi=75)
