"""Overture Maps の公開データから日本の範囲を取り出す。
使い方: python fetch_overture.py <保存先フォルダ> [版 例:2026-12-16.0]   (pip install pyarrow)
        python fetch_overture.py --latest   最新の版の番号だけを表示する"""
import os, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq

BUCKET = 'overturemaps-us-west-2'

def latest():
    url = f'https://{BUCKET}.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/'
    return sorted(re.findall(r'<Prefix>release/(\d{4}-[\d.-]+)/</Prefix>', urllib.request.urlopen(url, timeout=30).read().decode()))[-1]

if sys.argv[1] == '--latest': print(latest()); sys.exit()
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
VERSION = sys.argv[2] if len(sys.argv) > 2 else latest()
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'))
f = ds.field
BOX = (f('bbox', 'xmin') > 122.9) & (f('bbox', 'xmax') < 146.0) & (f('bbox', 'ymin') > 24.0) & (f('bbox', 'ymax') < 45.6)

def get(name):
    places = name == 'places'
    d = ds.dataset(f'{BUCKET}/release/{VERSION}/theme=' + ('places/type=place/' if places else f'base/type={name}/'), filesystem=s3, format='parquet')
    cols = ['id', 'geometry', 'confidence', 'websites', 'names', 'basic_category', 'taxonomy', 'addresses', 'operating_status', 'phones', 'brand'] if places else ['id', 'names', 'wikidata', 'subtype', 'class', 'bbox', 'source_tags']
    t = d.to_table(columns=cols, filter=BOX if places else BOX & f('names').is_valid())
    pq.write_table(t, f'{OUT}/{name}.parquet'); print(name, t.num_rows, flush=True)

with ThreadPoolExecutor(5) as e: list(e.map(get, ['places', 'land_use', 'infrastructure', 'land', 'water']))
open(f'{OUT}/VERSION', 'w').write(VERSION.split('.')[0]); print('版', VERSION)
