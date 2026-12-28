"""日本の名所や施設の、知名度と別の呼び名を集める。使い方: python fetch_fame.py <保存先> <fetch_osm.py の保存先>
日本語版ウィキペディアの位置付きの記事について、記事名、位置、閲覧の多さ(QRank)、転送元の名前(略称や通称)を fame.tsv に書く。
記事に位置がないもの(相国寺など)は、OpenStreetMap の同じ番号(Wikidata)の場所から補う"""
import glob,gzip,os,re,sys,urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
W=sys.argv[1]; os.makedirs(W,exist_ok=True); WIKI='https://dumps.wikimedia.org/jawiki/latest/jawiki-latest-{}.sql.gz'
def get(n):
    u,f=('https://qrank.toolforge.org/download/qrank.csv.gz',W+'/qrank.csv.gz') if n=='qrank' else (WIKI.format(n),f'{W}/{n}.sql.gz')
    if not os.path.exists(f):
        with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'data-build/1.0'}),timeout=120) as r, open(f+'.part','wb') as o:
            while b:=r.read(1<<20): o.write(b)
        os.rename(f+'.part',f)
    return f
STR=r"'((?:[^'\\]|\\.)*)'"
def rows(n,rx,want=''):   # ダンプの行から、要る列だけを抜き出す
    r=re.compile(rx)
    for l in gzip.open(get(n),'rt',encoding='utf8',errors='replace'):
        if want in l: yield from r.findall(l)
clean=lambda s: re.sub(r'\\(.)',r'\1',s)
if __name__=='__main__':
    with ThreadPoolExecutor(3) as ex: list(ex.map(get,['qrank','geo_tags','redirect','page_props','page']))
    at={p:(float(a),float(b)) for p,a,b in rows('geo_tags',r"\(\d+,(\d+),'earth',1,(-?[\d.]+),(-?[\d.]+)") if 24<float(a)<45.6 and 122.9<float(b)<146}
    osm=defaultdict(list)
    for f in glob.glob(sys.argv[2]+'/*.names.tsv'):
        for l in open(f,encoding='utf8'):
            k,y,x,*_,q=l.rstrip('\n').split('\t')
            if q and not re.match('highway|amenity=parking|tourism=information',k): osm[q].append((float(y),float(x)))
    osm={q:max(l,key=lambda p:p) for q,l in osm.items() if max(a for a,_ in l)-min(a for a,_ in l)<.02 and max(b for _,b in l)-min(b for _,b in l)<.02}   # 離れた所にいくつもあるのは店の本部などの番号
    qid={p:q for p,q in rows('page_props',r"\((\d+),'wikibase_item','(Q\d+)'",'wikibase_item') if p in at or q in osm}; n=len(at)
    for p,q in qid.items():
        if p not in at: at[p]=osm[q]
    print('位置を補った記事',len(at)-n)
    want=set(qid.values()); rank={}
    for l in gzip.open(get('qrank'),'rt'):
        a,b=l.rstrip().split(',')
        if a in want: rank[a]=int(b)
    red={p:clean(t) for p,t in rows('redirect',r"\((\d+),0,"+STR)}
    title={}; other=defaultdict(list)
    for p,t in rows('page',r"\((\d+),0,"+STR):
        if p in at and p not in red: title[p]=clean(t)
        elif p in red: other[red[p]].append(clean(t).replace('_',' '))
    with open(W+'/fame.tsv','w',encoding='utf8') as o:
        for p,t in sorted(title.items(),key=lambda x:-rank.get(qid.get(x[0]),0)): o.write('\t'.join([t.replace('_',' '),f'{at[p][0]:.5f}',f'{at[p][1]:.5f}',qid.get(p,''),str(rank.get(qid.get(p),0)),';'.join(other.get(t,[])[:12])])+'\n')
    print('記事',len(title),'閲覧の分かるもの',len(rank))
