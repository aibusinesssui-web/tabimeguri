"""位置の誤った場所を public/data/find/ から外し、public/data/spots.json では正しい位置へ動かす。一覧は drop_places.txt(名称|緯度|経度|正しい緯度|正しい経度|根拠)。build_places.py も同じ一覧を見るので、作り直しても戻らない
使い方: python drop_places.py"""
import glob,json,os,hashlib
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=HERE+'/../public/data/find/'
def load(): return [(a[0],*map(float,a[1:5])) for a in (l.rstrip('\n').split('|') for l in open(HERE+'/drop_places.txt',encoding='utf8') if l.strip() and l[0]!='#')]
def bad(n,y,x,B=[]): B[:]=B or load() or [('',0,0,0,0)]; return any(n==a and abs(y-b)<.002 and abs(x-c)<.002 for a,b,c,*_ in B)
def main():
    done=0; dec=lambda s:(20+int(s[:5],36)/1e5,120+int(s[5:],36)/1e5); names={a[0] for a in load()}
    for f in glob.glob(OUT+'n-*.txt'):
        t=open(f,encoding='utf8',newline='').read()
        if not any('\n'+a+'\t' in '\n'+t for a in names): continue
        L=t.split('\n'); K=[l for l in L if not (l.split('\t')[0] in names and bad(l.split('\t')[0],*dec(l.split('\t')[1])))]
        if len(K)<len(L): open(f,'w',encoding='utf8',newline='').write('\n'.join(K)); done+=len(L)-len(K); print(os.path.basename(f),len(L)-len(K))
    for f in glob.glob(OUT+'t-*.json')+glob.glob(HERE+'/../public/data/shops/[if]-*.json'):   # 店と宿の一覧も同じ形
        t=open(f,encoding='utf8').read()
        if not any(json.dumps(a,ensure_ascii=False) in t for a in names): continue
        j=json.loads(t); o=j['o']; D=[i for i,n in enumerate(j['n']) if n in names and bad(n,(o[0]+j['y'][i])/1e5,(o[1]+j['x'][i])/1e5)]
        if not D: continue
        m=len(j['n']); new={str(i):str(k) for k,i in enumerate(i for i in range(m) if i not in D)}
        shop='/shops/' in f
        for k,v in j.items():
            if shop and k=='c': j[k]=[int(new[str(i)]) for i in v if str(i) in new]   # チェーン店の番号
            elif isinstance(v,list) and len(v)==m and k!='o': j[k]=[a for i,a in enumerate(v) if i not in D]
            elif isinstance(v,dict): j[k]={new[i]:a for i,a in v.items() if i in new}
        open(f,'w',encoding='utf8').write(json.dumps(j,ensure_ascii=False,separators=(',',':'))); done+=len(D); print(os.path.basename(f),len(D),m,'→',len(j['n']))
    if done:   # 版の番号を変えて、端末に残った古い一覧を読み直させる
        p=OUT+'index.json'; j=json.load(open(p,encoding='utf8')); j['version']=j['version'][:10]+'-'+hashlib.sha1((j['version']+str(sorted(load()))).encode()).hexdigest()[:9]; open(p,'w',encoding='utf8').write(json.dumps(j,ensure_ascii=False,separators=(',',':'))); print(j['version'])
    p=HERE+'/../public/data/spots.json'; s=json.load(open(p,encoding='utf8')); k=0
    for n,b,c,y,x in load():
        for i,m in enumerate(s['n']):
            if m==n and abs(s['y'][i]/1e5-b)<.002 and abs(s['x'][i]/1e5-c)<.002: s['y'][i],s['x'][i]=round(y*1e5),round(x*1e5); k+=1; print('spots',n)
    if k: open(p,'w',encoding='utf8').write(json.dumps(s,ensure_ascii=False,separators=(',',':')))
if __name__=='__main__': main()
