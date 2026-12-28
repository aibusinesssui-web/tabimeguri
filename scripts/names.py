"""場所の名前の整え方と、知名度の割り当て。build_places.py と rank_spots.py が使う"""
import re,unicodedata,math
from collections import defaultdict
PREF='北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split()
JA=re.compile('[ぁ-んァ-ヶ一-龥々]'); KANA=re.compile('[ぁ-んァ-ヶー]'); FOREIGN=re.compile('[\uac00-\ud7af\u0400-\u04ff\u0e00-\u0e7f]')
CN=re.compile('的|便利商店|超市|商場|停車場|公車|洗手間|火車|地鐵|加油站|百貨公司|專賣|服務|購物|診所|牙醫|酒店$|飯店$|机场|機場|车|車站|公寓|別墅|游乐|遊樂|广场|廣場|购|温泉乡|商店街区|美術馆|博物馆|图书|圖書館|餐|廳')
NG=re.compile('キャバ|ガールズバー|セクシー|風俗|ソープランド|デリヘル|ファッションヘルス|ラブホ|メンズエステ|出会い|無料案内所|(?i:escort|hostess)')
HOME=re.compile('^(?:自宅|実家|我が家|わが家|おうち|家|会社|職場|うち|マイホーム|私の家|俺の家|(?i:(?:my |sweet )?(?:home|house|room|office))|.{0,6}(?:の家|んち|ん家|家のリビング|の部屋))$')
CORP=re.compile(r'(株式会社|有限会社|合同会社|一般社団法人|一般財団法人|公益財団法人|公益社団法人|特定非営利活動法人|NPO法人|医療法人(?:社団|財団)?|社会福祉法人|学校法人|宗教法人|\(株\)|\(有\)|㈱|㈲)')
FIX=str.maketrans('戶產鄉內敎歲姬絕彥','戸産郷内教歳姫絶彦')
def clean(s):
    s=re.sub('[\u200b-\u200f\u2028-\u202e\u2600-\u27bf\ufe00-\ufe0f\ufeff\U0001f000-\U0001faff\U000e0000-\U000e01ef]','',s)
    s=unicodedata.normalize('NFKC',s).translate(FIX).split(';')[0]; s=CORP.sub(' ',s)
    s=re.sub(r"\s*[\(\[][A-Za-z0-9 ,.'&/āīūēōĀĪŪĒŌ-]*[\)\]]\s*$",'',s) if JA.search(s) else s
    s=re.sub(r'^【[^】]*】|【[^】]*】$|[★☆♪♡♥◎●■◆]+','',s); return re.sub(r'\s+',' ',s).strip(' 、。・/|,')
def odd(n):   # 日本の文字に無い漢字(中国や台湾の字)が入っている
    if not KANA.search(n) and CN.search(n): return True
    for c in n:
        if '\u3400'<=c<='\u9fff':
            try: c.encode('cp932')
            except UnicodeEncodeError: return True
    return bool(FOREIGN.search(n))
def usable(n): return (1<len(n)<=44) and not n.isdigit() and not odd(n) and not NG.search(n) and not HOME.search(n)
# 探すときの見出し。画面側の findKey(src/lib/find.ts)と同じ規則にする
PUNCT=re.compile(r"[\s・·,、。「」『』()\[\]【】〈〉《》\-‐～~'’.&!！/]"); H2K=str.maketrans({chr(c):chr(c+96) for c in range(0x3041,0x3097)})
OLD=str.maketrans('圓國瀧眞寶實顯廣應觀藥淨靈櫻澤濱齋萬壽鐵嚴禪榮會學縣惠豐鹽彌燈邊與傳佛來德黑髙﨑稻證龜龍樂莊總淵渕嶽嶋','円国滝真宝実顕広応観薬浄霊桜沢浜斎万寿鉄厳禅栄会学県恵豊塩弥灯辺与伝仏来徳黒高崎稲証亀竜楽荘総渕渕岳島')   # 古い字と異体字
def fold(s): return PUNCT.sub('',unicodedata.normalize('NFKC',s).lower()).translate(H2K).translate(OLD).replace('ヶ','ケ')

KM=lambda a,b,c,d: 111.2*math.hypot(a-c,(b-d)*math.cos(math.radians(a)))
def fame(f):   # fetch_fame.py の結果。(名前, 緯度, 経度, 番号, 目立ちやすさ0〜99, 別の呼び名)
    out=[]
    for l in open(f+'/fame.tsv',encoding='utf8'):
        t,y,x,q,v,al=l.rstrip('\n').split('\t'); n=re.sub(r'\s*\([^)]*\)$','',clean(t)); s=max(0,min(99,round((math.log10(int(v)+1)-3)*25)))
        a=[]
        for z in al.split(';'):
            z=re.sub(r'\s*\([^)]*\)$','',clean(z))
            if 1<len(z)<=24 and (JA.search(z) or re.fullmatch('[A-Z][A-Z0-9]{1,6}',z)) and not odd(z) and fold(z)!=fold(n) and fold(z) not in map(fold,a) and '曖昧' not in z: a.append(z)
        out.append((n,float(y),float(x),q,s,a))
    return out
