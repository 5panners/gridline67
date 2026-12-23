import numpy as np,math,tifffile
from PIL import Image
from scipy.ndimage import map_coordinates
LAT0,LON0=50.42,5.985; KX=111320*math.cos(math.radians(LAT0));KY=111250
z=14;n=2**z;x0,y0=8460,5523
import os
xs=range(8460,8469);ys=range(5523,5531)
E=np.vstack([np.hstack([np.array(Image.open(f'dl/terr/{x}_{y}.png').convert('RGB')).astype(float)@[256,1,1/256]-32768 for x in xs]) for y in ys])
def eud(x,y):
    lo=LON0+np.asarray(x)/KX;la=np.radians(LAT0+np.asarray(y)/KY)
    px=((lo+180)/360*n-x0)*256-.5;py=((1-np.arcsinh(np.tan(la))/np.pi)/2*n-y0)*256-.5
    return map_coordinates(E,[py,px],order=1)
c1=tifffile.imread('dl/cop.tif');c2=tifffile.imread('dl/cop2.tif');CC=np.hstack([c1,c2]).astype(float);H,W=c1.shape
def cop(x,y):
    lo=LON0+np.asarray(x)/KX;la=LAT0+np.asarray(y)/KY
    return map_coordinates(CC,[(51-la)*H-0,(lo-5)*W-0],order=1)
if __name__=='__main__':
    q=np.load('w/line.npz');C,s=q['C'],q['s'];a,b=eud(*C.T),cop(*C.T)
    print(E.shape,c1.shape,'lap eud',a.min(),a.max(),'cop',b.min(),b.max())
    import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
    f,ax=plt.subplots(figsize=(16,7));ax.plot(s,a,label='eudem');ax.plot(s,b,label='cop');ax.grid();ax.legend();plt.tight_layout();plt.savefig('w/dem.png',dpi=70)
    for i in range(0,len(s),100): print(int(s[i]),round(a[i],1),round(b[i],1),end=' | ')
