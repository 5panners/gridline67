import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, pickle, sys, time
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
import os
REL='overturemaps-us-west-2/release/2026-12-16.0/'
x0,x1,y0,y1=5.90,6.07,50.36,50.47
flt=(pc.field('bbox','xmin')<x1)&(pc.field('bbox','xmax')>x0)&(pc.field('bbox','ymin')<y1)&(pc.field('bbox','ymax')>y0)
for theme,typ,cols in [('transportation','segment',['id','geometry','names','class','subtype','road_surface','width_rules']),('buildings','building',['id','geometry','names','height','class']),('base','land_use',['id','geometry','names','class','subtype']),('base','land',['id','geometry','names','class','subtype']),('base','water',['id','geometry','names','class','subtype'])]:
    t=time.time()
    try:
        d=ds.dataset(REL+f'theme={theme}/type={typ}/',filesystem=s3,format='parquet')
        cols=[c for c in cols if c in d.schema.names]
        tb=d.to_table(filter=flt,columns=cols); pickle.dump(tb.to_pylist(),open(f'dl/{typ}.pkl','wb')); print(typ,tb.num_rows,round(time.time()-t),'s',flush=True)
    except Exception as e: print(typ,'ERR',str(e)[:300],flush=True)
