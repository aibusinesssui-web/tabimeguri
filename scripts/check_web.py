"""厳選スポットの公式サイトに接続し、題名を確かめる。使い方: python check_web.py"""
import json,re,subprocess,os,html
from concurrent.futures import ThreadPoolExecutor
R=os.path.dirname(os.path.abspath(__file__)); D=json.load(open(R+'/../public/data/curated.json',encoding='utf8'))['spots']
over={l.split('|')[0]:l.strip().split('|')[1] for l in open(R+'/curated_web.txt',encoding='utf8') if l.strip() and l[0]!='#'}
def f(s):
    u=over.get(s['name'],s.get('web',''))
    if not u: return
    h=u.replace('http://','https://'); root='/'.join(h.split('/')[:3])+'/'
    r=one(s,h)
    if r[1]!='200' and root.strip('/')!=h.strip('/'): r=one(s,root)
    if r[1]!='200' and '//www.' in root: r=one(s,root.replace('//www.','//'))
    elif r[1]!='200': r=one(s,root.replace('//','//www.',1))
    return r
def one(s,u):
    p=subprocess.run(['curl','-sL','-m','12','--max-filesize','3000000','-A','Mozilla/5.0','-w','\n%{http_code} %{url_effective}',u],capture_output=True)
    b=p.stdout; body,_,tail=b.rpartition(b'\n'); code,_,eff=tail.decode('latin1').partition(' ')
    m=re.search(rb'charset=["\']?([\w-]+)',body[:3000],re.I); enc=m.group(1).decode() if m else 'utf8'
    try: txt=body.decode(enc,'ignore')
    except LookupError: txt=body.decode('utf8','ignore')
    t=re.search(r'<title[^>]*>(.*?)</title>',txt,re.S|re.I); t=html.unescape(re.sub(r'\s+',' ',t.group(1))).strip()[:50] if t else ''
    k=re.sub(r'[ (].*','',s['name']); ks=[k,k[:2],k[-3:]]+s['alias']
    return s['name'],code,u,eff if eff.split('//')[-1].strip('/')!=u.split('//')[-1].strip('/') else '',t,any(x and x in t for x in ks)
with ThreadPoolExecutor(40) as e: r=[x for x in e.map(f,D) if x]
old={x[0]:x for x in r}
out=['# 名称|公式サイト(空欄は「載せない」)。check_web.py が接続を確認した結果']
for s in D:
    x=old.get(s['name']); ok=x and x[1]=='200'
    out.append(f"{s['name']}|{x[2] if ok else ''}")
open(R+'/curated_web.txt','w',encoding='utf8').write('\n'.join(out)+'\n')
print(len(r),'確認できた',sum(x[1]=='200' for x in r))
for x in r:
    if x[1]!='200': print(' 不可',x[1],x[0],x[2])
for x in r:
    if x[1]=='200' and not x[5]: print(' 題名要確認',x[0],x[2],'|',x[4])
