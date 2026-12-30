# 旅めぐり

日本国内の旅のための地図アプリ。寺社、城、史跡、博物館、景勝地、温泉を、有名どころから無名の古墳や巨木まで約10万か所収録しています。ブラウザで動き、ホーム画面に追加して使えます。

## 動かす

```bash
npm install
npm run dev
```

`npm test` で自動テスト、`npm run build` で公開用ファイル(`dist/`)を作ります。

## しくみ

- 「行きたい」「行った」や旅程、好みの記録は端末のブラウザ内(localStorage)に保存します。設定画面で同期を始めたときだけ、端末の中で暗号にしたものを Cloudflare D1 に預け、つないだ端末でそろえます(`src/lib/sync.ts`、`src/lib/merge.ts`、`functions/api/sync.js`)。鍵のもとになるコードはサーバーに送りません。
- 徒歩と車は、位置情報に合わせて曲がり角を知らせます(`src/lib/guide.ts`)。画面を消すと止まります。
- 住所と地名の検索には、国土地理院の住所検索を使います。
- 地図は OpenFreeMap、徒歩と車の道順は同じ地図データから端末の中で計算し、航空写真は国土地理院(縮小時は EOxCloudless 2020。CC BY-NC-SA 4.0 なので、収益化するときは契約するか差し替えます)、説明と写真は Wikipedia / Wikimedia Commons から、表示のたびに読み込みます。
- 飲食店や買い物などの普通の店は、背景地図(OpenStreetMap)に含まれるものを、街なかまで拡大したときに表示します。
- 食事と宿の検索は、Overture Maps から作った全国の一覧(`public/data/shops/`)を、見ている範囲だけ読み込みます。設定画面で本人の無料キーを入れると、ホットペッパーの営業時間・予算・写真と、楽天トラベルの料金・評価・空室を重ねます。
- 検索は、全国の店・施設・公園・駐車場などの一覧(`public/data/find/`)から、打った言葉で始まる部分だけを読み込みます。打った言葉は外のサービスに送りません。住所だけは、番号までの位置を調べるために公開の住所データ(`functions/api/addr/` が取り次ぎ)と国土地理院に問い合わせます。
- 特別展などの会期は、収録スポットの公式サイトを読んで取り出します。ドメインの一覧 `public/data/sites.txt` は、ビルドのたびに作り直します。
- サーバー側の処理は、ホットペッパーへの取り次ぎ(`functions/api/hotpepper.js`)、公式サイトの取り次ぎ(`functions/api/site.js`)、同期の預かり(`functions/api/sync.js`)だけです(Cloudflare Pages Functions)。`npm run dev` では動きません。
- 電車とバスの経路は、公開の時刻表を集めた [Transitous](https://transitous.org/sources/) に問い合わせます(`src/lib/rail.ts`)。非商用で、コードを公開しているアプリだけが使えます。路線名のない便には、国土数値情報から作った `public/data/lines.json` で名前を付けます。旅程には、選んだ便を取り込むか、乗換案内の結果を貼り付けるか、手で入力します。入れていない区間は距離からの目安です。
- 運賃は、時刻表には入っていないため、`src/lib/fare.ts` が JR の営業キロと各社の運賃表(`public/data/fares.json`、`scripts/build_fares.py` で作成)から計算します。大人のきっぷの額の目安で、特急料金、バス、一部のケーブルカーは含みません。
- 番線は時刻表に入っていないため、日本語版ウィキペディアの各駅の記事にある「のりば」の表から、路線と向きごとにふだん使われる番線を取り出しています(`public/data/platforms.json`、約6,100駅。`scripts/fetch_platforms.py` で記事を取り、`scripts/build_platforms.py` で作成)。どの便に当てはまるかは `src/lib/platform.ts` が決め、はっきりしないときは出しません。その日の変更は反映されません
- 号車のメモ(`src/lib/cars.ts`)は、自分で書き残したものを、同じ路線・同じ向き・同じ乗り換えのときに出します。端末に保存し、同期とバックアップに含みます
- 自分で登録した路線(`src/lib/lines.ts`、`src/ui/LineForm.tsx`)は、停留所・時刻・曜日・運賃を端末に保存し、直通の便としても、電車やほかのバスとの乗り継ぎにも使います。同期とバックアップに含みます。外のサービスには送りません
- 公開データのないケーブルカーやロープウェイ、宮島の船など51路線は、各社の公式ページで確かめた時刻と運賃を `scripts/rail_hand.json` に手で入れています。`scripts/rail_hand.py` が日ごとの運行に直してバスと同じ検索に加え、毎週、公式ページが変わっていないかを見ます(公式サイトが転載を断っている路線のデータは、このリポジトリに入れていません。サーバーに `functions/_closed/` があるときだけ、合言葉を入れた端末に便を返します。決まりの確認は `python scripts/test_rail_hand.py`)。便には確かめた日と公式ページへのリンクを付けます。時刻表がなく次々に出る所は、目安の時刻を入れ、路線の名前に「約1分おき」のように付けます。その駅は `public/data/bus/hills.json` に書き出し、検索でも出します
- まだ時刻表を載せていないバスは、国土数値情報のバス停留所データ(2022年、541の会社や市町村、約15万3千か所)から `public/data/nobus/` を作り(`scripts/build_nobus.py`)、同じ系統が出発地と目的地の近くを通るときなどに、便の一覧の上で知らせます(`src/lib/missing.ts`)。バスの時刻表を足したら作り直します
- Transitous に入っていないバスと船は、[GTFSデータリポジトリ](https://gtfs-data.jp/)と、会社や都道府県のページ(`scripts/bus_sources.json`。場所を探すのに [Transitland Atlas](https://github.com/transitland/transitland-atlas) を使用)で公開されている時刻表を `scripts/fetch_bus.py` と `scripts/build_bus.py` で小さくまとめ(`public/data/bus/`)、`functions/api/bus.js` が頼まれた区間の便だけを返します。アプリ側の `src/lib/bus.ts` が電車の便とつなぎます。`scripts/check_bus.py` で元のデータと突き合わせてから入れます。会社ごとの使用条件は `public/data/bus/feeds.json` にあり、CC BY-SA 2.1 JP のもの(鳥取県の公開分)を加工した部分は、同じ CC BY-SA 2.1 JP で使えます。
- 駅の画面の発車時刻も Transitous から取ります。遅れと運休は入りません。
- 経路とストリートビューは Google Maps Embed API(無料)でアプリ内に開きます。設定画面でAPIキーを入れるまでは、Google マップを別に開きます。
- 圏外で開くための処理は `src/sw.js`(ビルドのときにファイルの一覧を入れて `sw.js` として出力)。旅程ごとの保存は `src/lib/offline.ts`。開発中(`npm run dev`)は動きません。
- 天気は Open-Meteo の予報です。場所は約5km四方に丸めて送ります。
- 旅程の共有は、内容をリンクの `#` より後ろに入れます。サーバーには送られません。
- スポットと駅の一覧は `public/data/` にあり、Overture Maps(OpenStreetMap を含む)から作っています。

## 公開

Cloudflare Pages が `main` への変更を受け取り、自動でビルドして https://tabimeguri.pages.dev に配信します。

- ビルドコマンド `npm run build`、出力フォルダ `dist`。Node.js の版は `.node-version`
- 同期には D1 データベースが要ります。Pages プロジェクトの Settings > Bindings で、変数名 `DB` として結び付け、再デプロイします。表は初めて使うときに自動で作られます。結び付けるまで同期は「用意できていない」と表示され、ほかの機能はそのまま動きます
- 通信先の制限は `public/_headers`。新しい外部サービスを使うときは、ここにも接続先を足します

## データの作り直し

配信元のリポジトリでは、毎月27日に GitHub Actions(`.github/workflows/data.yml`。公開版には含めていません)が新しい版を取り込みます。`scripts/check_data.py` の検査、テスト、ビルドのすべてに通ったときだけ `main` に入ります。GitHub の Actions の画面から手動でも動かせます。手元で行うときは次の順です。

```bash
pip install -r scripts/requirements.txt
python scripts/fetch_overture.py work      # 日本の範囲を取得(約600MB)
python scripts/match_curated.py work work/curated_match.json
python scripts/build_data.py work
python scripts/clean_spots.py              # 位置が明らかに違う項目を除く
python scripts/build_shops.py work         # 全国の飲食店と宿
python scripts/clean_names.py              # 中国語に訳された名前と、宿に紛れた酒屋を除く
python scripts/fetch_osm.py osm            # OpenStreetMap から営業時間と決済方法を取り出す(約3GBを地方ごとに読む)
python scripts/fetch_fame.py wiki osm         # 名所や施設の知名度と別の呼び名(ウィキペディアと QRank)
python scripts/rank_spots.py wiki osm         # 抜けていた有名な寺社や城を足し、地元の人が訪れる寺社に印を付ける
python scripts/build_hours.py osm          # 同じ店・宿・見どころに重ねる。何度動かしても同じ結果になる
python scripts/build_places.py work osm wiki  # 全国の場所の検索(public/data/find)。容量が大きいので、毎月の更新では1月と7月だけ作り直す
python scripts/check_data.py <前の public/data>   # 大きく崩れていないかの検査
```

- `scripts/curated.txt` 厳選スポット(説明、滞在時間の目安)
- `scripts/overrides.txt` 位置の補正
- `scripts/spot_places.txt` 厳選の一覧にない見どころの、位置の補正
- `scripts/drop.txt` 違う場所に登録された有名な場所の一覧
- `scripts/curated_web.txt` 公式サイト。`python scripts/check_web.py` で接続を確認できます

スポットのIDは名前と位置から作るため、作り直しても保存した記録は引き継がれます。

開発の段階は [docs/ROADMAP.md](docs/ROADMAP.md) にあります。

## 使用許諾と連絡先

- プログラムは MIT License です([LICENSE](LICENSE))。
- `public/data/` のデータには、もとのデータの条件がそれぞれ適用されます。おもな出どころは Overture Maps Foundation と OpenStreetMap contributors(ODbL)、国土数値情報(鉄道データ、国土交通省、CC BY 4.0、加工して作成)、運賃は[まなびの運賃](https://github.com/Subara3/manabi-no-unchin)(Subara3、CC BY 4.0、加工して作成)と [MARS for Windows](https://www.swa785.net/pub/mars/)(SWA)の営業キロです。全部の一覧はアプリの設定画面の「出典」にあります。
- `public/data/platforms.json`(番線の一覧)は、[ウィキペディア](https://ja.wikipedia.org/)の各駅の記事を加工したもので、[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ja) で使えます。加工したものを配るときも、同じ条件になります
- 連絡は、このリポジトリの Issues へお願いします。
