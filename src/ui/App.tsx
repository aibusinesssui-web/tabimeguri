import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { cellsOf, loadDataset, loadNear, loadStations, type Dataset } from '../lib/data';
import { mapDrawn, mapShown } from '../lib/shown';
import { activeCount, EMPTY_FILTER, filterSpots, sortSpots, withinView, type Filter, type SortKey } from '../lib/filter';
import { distanceKm } from '../lib/geo';
import { actions, getState, reconcileWith, shopOf, today, useSaveFailed, useStore, type Own } from '../lib/store';
import { newOwn, ownLabel, ownName, PRIVATE, sortOwn, type OwnKind } from '../lib/own';
import { placedAt, type Level } from '../lib/address';
import { INN_GROUPS, loadIndex, plainName, useAddress, useLoad, type What } from '../lib/places';
import type { Hit } from '../lib/search';
import { isShopKind, type Shop } from '../lib/shops';
import { useLineForm } from '../lib/lines';
import { minutesOf, showNav, useNavView, useRoads, type Want } from '../lib/nav';
import type { Move } from '../lib/road';
import { localFirst, minutes, unpack, useFares, useRailSorted, type RailAsk } from '../lib/rail';
import { stationPlace } from '../lib/search';
import { toDay } from '../lib/suggest';
import { addDays, duration, PACE_KMH, pointOf, realMode, type RoadLookup, type Trip } from '../lib/trip';
import { tidyKept, useOnline } from '../lib/offline';
import { readLink } from '../lib/share';
import { readCode, startSync } from '../lib/sync';
import { GROUPS, type LatLon, type Spot, type Station } from '../lib/types';
import { Detail, SpotHead } from './Detail';
import { StampMoment } from './Stamp';
import { countEat, EatFilter, EatPanel, ShopRow, startEat, type EatState, type EatTarget } from './EatPanel';
import { Filters } from './Filters';
import { OwnCard, OwnDot, OwnHead } from './Own';
import { PLAIN } from './plain';
import { GroupIcon, IconBack, IconClose, IconFilter, IconFlag, IconFold, IconGear, IconLayers, IconLocate, IconMap, IconMinus, IconPin, IconPlan, IconPlus, IconRoute, ShopIcon } from './icons';
import { MapView, START, type Chosen, type Fly, type Me, type RoutePart, type RouteStop, type Via, type View } from './MapView';
import { pickTrip as pickRail, RailHead, useStep } from './RailPanel';
import { located, NavPanel, RailNav, RouteBar, RouteHead, RoutePicker, startNav, type NavState } from './NavPanel';
import { LineForm } from './LineForm';
import { MyList, type ListTab } from './MyList';
import { Settings } from './Settings';
import { PEEK, PEEK_MAP, Sheet, snapHeight, type Snap } from './Sheet';
import { GooglePanel } from './GooglePanel';
import { GuideHead, say, TurnBar, useGuide } from './Guide';
import { startSuggest, Suggest, type SuggestState } from './Suggest';
import { ShopCard, ShopHead } from './ShopCard';
import { StationCard } from './Station';
import { SpotRow } from './SpotRow';
import { Trips, type TripSel } from './Trips';
import { useEat } from './useEat';
import { sameWord, useFound } from './useFound';
import { huntable, ShowHunt, watchable } from './Shows';
import { again, checkShows, newsKey, stale, useShowBox } from '../lib/shows';
import { SHOP_COLOR } from './colors';

type Tab = 'map' | 'trip' | 'list' | 'set';
const NO_SPOTS: Spot[] = []; const NO_ROUTE: RouteStop[] = []; const NO_MARKS = {}; const NO_OWN: Own[] = []; const NO_VIA: Via[] = [];
const useMedia = (q: string) => {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const l = matchMedia(q); const f = () => set(l.matches); f(); l.addEventListener('change', f); return () => l.removeEventListener('change', f); }, [q]);
  return m;
};
const useHeight = () => {
  const [h, set] = useState(innerHeight);
  useEffect(() => { const f = () => set(innerHeight); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return h;
};
/** 画面のキーボードが隠している高さ。出ていなければ 0 */
const useKeyboard = () => {
  const [k, set] = useState(0);
  useEffect(() => { const v = window.visualViewport; if (!v) return; const f = () => { const h = Math.round(innerHeight - v.height - v.offsetTop); set(v.scale < 1.05 && h > 120 && document.activeElement?.matches('input,textarea') ? h : 0); };
    v.addEventListener('resize', f); v.addEventListener('scroll', f); addEventListener('focusout', f); return () => { v.removeEventListener('resize', f); v.removeEventListener('scroll', f); removeEventListener('focusout', f); }; }, []);
  return k;
};
/** 画面の端の切り欠きや操作バーの幅。CSS の env() は計算に使えないので、要素の高さとして測る */
const useSafe = (h: number) => useMemo(() => {
  const px = (v: string) => { const e = document.createElement('div'); e.style.cssText = `position:fixed;visibility:hidden;height:var(${v})`; document.body.append(e); const n = e.offsetHeight; e.remove(); return n; };
  return { t: px('--safe-t'), b: px('--safe-b') };
}, [h]);
const NAV = 62; const LOCATED = 'tabimeguri:located';
const GEO_ERR: Record<number, string> = {
  1: '現在地の利用が許可されていません。端末の設定で許可するか、「地図の中心から」を選んでください。',
  2: '現在地を取得できませんでした。電波の届く場所でもう一度試してください。',
  3: '現在地の取得に時間がかかっています。もう一度試してください。',
};
const PAGE = 40;
/** 検索欄を触ったときに出す、ふだんよく探すもの */
const EVERYDAY = [['コンビニ', 'buy'], ['駐車場', 'car'], ['ガソリンスタンド', 'car'], ['トイレ', 'wc'], ['薬局', 'med']] as const;

export function App() {
  const st = useStore(); const saveFailed = useSaveFailed();
  const wide = useMedia('(min-width: 760px)'); const vh = useHeight(); const sideW = useMedia('(min-width: 1000px)') ? 420 : 350;
  const [tab, setTab] = useState<Tab>('map');
  const safe = useSafe(vh); const navOpen = useNavView(); const sheetVh = vh - NAV - safe.b - safe.t - (navOpen && !wide ? 122 : tab !== 'map' ? -64 : 0);
  // キーボードが出ている間は、候補の一覧を検索欄のすぐ下からキーボードの上までに出す
  const kb = useKeyboard(); const [typing, setTyping] = useState(false);
  useEffect(() => { if (kb) { const e = document.activeElement; if (e?.matches('.scroll input[type=search]')) e.closest('.field')?.scrollIntoView({ block: 'start' }) ?? e.scrollIntoView({ block: 'start' }); } }, [kb > 0]);
  const [bare, setBare] = useState(false); const [folded, setFolded] = useState(false); const side = folded ? 0 : sideW; const zoomer = useRef<((d: number) => void) | null>(null);
  const sysDark = useMedia('(prefers-color-scheme: dark)');
  const dark = st.settings.theme === 'auto' ? sysDark : st.settings.theme === 'dark';
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]').forEach((m) => { m.content = dark ? '#1c1c1e' : '#f2f2f4'; }); }, [dark]);

  const [ds, setDs] = useState<Dataset | null>(null);
  const [early, setEarly] = useState<Dataset | null>(null); // 全国ぶんが届くまで、見えている範囲だけを先に出す
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const boot = useCallback(() => {
    setLoadError(null);
    mapDrawn.then(() => loadDataset(mapShown)).then((d) => { reconcileWith(d.spots); setDs(d); }).catch((e: unknown) => setLoadError(e instanceof Error ? e.message : '読み込みに失敗しました'));
  }, []);
  useEffect(boot, [boot]);
  // 圏外などで読めなくても、全国ぶんを待つだけでよいので何も出さない
  const cells = useMemo(() => (ds || !view || view.zoom < 11 ? '' : cellsOf(view.bounds).join()), [!!ds, view]);
  useEffect(() => { if (ds || !view) return; let live = true; loadNear(cells ? cells.split(',') : []).then((d) => { if (live) setEarly(d); }).catch(() => undefined); return () => { live = false; }; }, [!!ds, !view, cells]);
  useEffect(() => { if (ds) setEarly(null); }, [ds]);

  const [f, setF] = useState<Filter>(EMPTY_FILTER);
  const [showFilters, setShowFilters] = useState(false);
  // ジャンルのボタンは、検索欄を触ったときと、選んでいる間だけ出す。地図に触れたら片づける
  const [chipsOpen, setChipsOpen] = useState(false);
  useEffect(() => { if (!chipsOpen) return; const f = (e: PointerEvent) => { if ((e.target as Element).closest?.('.maplibregl-map,.tabs,.tools')) setChipsOpen(false); }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true); }, [chipsOpen]);
  const [sort, setSort] = useState<SortKey>('renown');
  const [limit, setLimit] = useState(PAGE);
  const [snap, setSnap] = useState<Snap>('peek');
  const [selId, setSelId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [shop, setShopNow] = useState<Shop | null>(null);
  // 自分で立てたピンや自宅。残すまでは、ここにだけある仮のピン
  const [ownAt, setOwnAt] = useState<Own | null>(null); const [moving, setMoving] = useState(false); const [placed, setPlaced] = useState<Level | null>(null); /* 住所から位置がどこまで分かったか */ const [gone, setGone] = useState<Own | null>(null); const holdKind = useRef<OwnKind | null>(null);
  const ownSaved = ownAt ? st.own?.find((x) => x.id === ownAt.id) : undefined; const own = ownSaved ?? ownAt; const card = !!shop || !!own;
  const setShop = (s: Shop | null) => { setShopNow(s); setOwnAt(null); setMoving(false); };
  const [tripSel, setTripSel] = useState<TripSel | null>(null);
  const [sug, setSug] = useState<SuggestState | null>(null);
  const [eat, setEat] = useState<EatState | null>(null); const putEat = (p: Partial<EatState>) => { setEat((x) => (x ? { ...x, ...p } : x)); setLimit(PAGE); };
  const [eatSet, setEatSet] = useState(false); // 店の条件を決める画面を開いているか
  const [fly, setFly] = useState<Fly | null>(null);
  const flyTo = (p: LatLon, o: { jump?: boolean; course?: number; zoom?: number; radiusKm?: number; fit?: LatLon[] } = {}) => setFly((x) => ({ lat: p.lat, lon: p.lon, ...o, key: (x?.key ?? 0) + 1 }));

  useEffect(startSync, []); const [offered, setOffered] = useState(''); // 開いたリンクに入っていた同期のコード
  // 現在地
  const [me, setMe] = useState<Me | null>(null);
  const [locating, setLocating] = useState(false); const [lost, setLost] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const watch = useRef<number | null>(null);
  const locate = useCallback((then?: (p: Me) => void, quiet = false, live = false) => {
    if (!navigator.geolocation) { if (!quiet) setGeoError(GEO_ERR[2]!); return; }
    setLocating(true); setGeoError(null);
    let first = true;
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = navigator.geolocation.watchPosition((p) => {
      const m = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
      setMe(m); setLocating(false); setGeoError(null); setLost(false);
      if (first) { first = false; try { localStorage.setItem(LOCATED, '1'); } catch { /* 次も許可の状態で判断する */ } then?.(m); }
    }, (e) => { setLocating(false); if (e.code !== 3) setLost(true); if (first && !quiet) setGeoError(GEO_ERR[e.code] ?? GEO_ERR[2]!); }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: live ? 1000 : 30_000 });
  }, []);
  // 開いたときは現在地から始める。少し前まで見ていた場所があれば、そこから続ける。先に操作を始めていたら動かさない
  useEffect(() => {
    let busy = false; const touch = () => { busy = true; }; addEventListener('pointerdown', touch, { capture: true, once: true });
    const begin = () => locate((m) => { if (!busy && !START?.fresh) flyTo(m, { zoom: 14, jump: true }); }, true);
    let used = false; try { used = !!localStorage.getItem(LOCATED); } catch { /* 許可の状態だけで判断する */ }
    if (used || !START) begin(); else navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted') begin(); }).catch(() => undefined);
    return () => removeEventListener('pointerdown', touch, { capture: true });
  }, [locate]);
  useEffect(() => () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); }, []);

  // 一覧と絞り込みに使う現在地。GPSの小さな揺れで全件を計算し直さないよう、ある程度動いたときだけ変える
  const hereRef = useRef<LatLon | null>(null);
  const here = useMemo(() => {
    const p = hereRef.current;
    if (!me || (p && distanceKm(p, me) < Math.max(0.05, (f.radiusKm ?? 0) * 0.02))) return p;
    return (hereRef.current = { lat: me.lat, lon: me.lon });
  }, [me, f.radiusKm]);
  // 「地図の中心から」は、選んだ時点の中心で固定する
  const [anchor, setAnchor] = useState<LatLon | null>(null);

  const change = (p: Partial<Filter>) => {
    const n = { ...f, ...p };
    // 大分類を絞ったら、外れた細かいジャンルの指定も外す
    if (p.groups?.length && ds) n.genres = n.genres.filter((g) => n.groups.includes(ds.genreOf.get(g)!.group));
    setF(n); setLimit(PAGE);
    if (('radiusKm' in p || 'origin' in p) && n.radiusKm !== null) {
      const km = n.radiusKm;
      if (n.origin === 'me') { if (me) flyTo(me, { radiusKm: km }); else locate((m) => flyTo(m, { radiusKm: km })); }
      else if (view) { setAnchor(view.center); flyTo(view.center, { radiusKm: km }); }
    }
  };

  const q = useDeferredValue(f);
  // 詳細を見ている間は一覧の範囲を止めておき、戻ったときに同じ一覧を出す
  const [listView, setListView] = useState<View | null>(null);
  const returning = useRef(false); const returnTo = useRef<View | null>(null);
  const onView = useCallback((v: View) => { returning.current = false; setView(v); }, []);
  useEffect(() => { if (!selId && !card && !returning.current) setListView(view); }, [selId, card, view]);
  const center = listView?.center ?? null;
  const origin: LatLon | null = f.radiusKm !== null && f.origin === 'center' ? anchor : here;
  const filterOrigin = q.radiusKm === null ? null : q.origin === 'center' ? anchor : here;
  const unlocated = f.radiusKm !== null && !origin;
  const marks = st.marks;
  const src = ds ?? early;
  const filtered = useMemo(() => {
    if (!src) return [];
    // 現在地が決まる前に「距離内」を空振りさせない
    const eff = q.radiusKm !== null && !filterOrigin ? { ...q, radiusKm: null } : q;
    return filterSpots(src.spots, eff, { origin: filterOrigin, been: (id) => !!marks[id]?.been, hidden: (id) => !!marks[id]?.hide });
  }, [src, q, filterOrigin, marks]);
  // 絞り込み中は、保存した場所の旗も条件に合うものだけを地図に出す
  const shownMarks = useMemo(() => {
    if (!q.text.trim() && !q.groups.length && !activeCount(q)) return marks;
    const ids = new Set(filtered.map((s) => s.id));
    return Object.fromEntries(Object.entries(marks).filter(([id]) => ids.has(id)));
  }, [q, filtered, marks]);
  const scoped = q.text.trim() !== '' || (q.radiusKm !== null && !!filterOrigin);
  const found = useMemo(() => (scoped || !listView ? filtered : withinView(filtered, listView.bounds)), [filtered, scoped, listView]);
  const listed = useMemo(() => sortSpots(found, sort, sort === 'near' ? origin ?? center : origin, q.text, limit), [found, sort, origin, center, q.text, limit]);

  // 食事と宿。探している間は、地図も一覧も店だけにする
  const eatFrom = useMemo(() => { const b = listView?.bounds; if (eat?.within && eat.at) return eat.at; if (eat?.target) return eat.target.at; return here && b && here.lat > b.south && here.lat < b.north && here.lon > b.west && here.lon < b.east ? here : center; }, [eat?.target, eat?.within, eat?.at, here, listView]);
  const found2 = useEat(eat, listView?.bounds, eatFrom); const kinds = useLoad(eat ? 'kinds' : null, loadIndex);
  // ふだんの検索。見ている場所を起点に、全国の場所から探す。打っている間に地図が動いても、起点は変えない
  const word = eat || navOpen ? '' : q.text.trim(); const lone = !f.groups.length && !activeCount(f);
  const [askAt, setAskAt] = useState<View | null>(null); useEffect(() => { if (!word) setAskAt(null); else if (!askAt) setAskAt(view); }, [word, view, askAt]);
  const navView = navOpen;
  const [stations, setStations] = useState<Station[]>([]);
  const lining = !!useLineForm();
  useEffect(() => { if ((f.text || chipsOpen || tab === 'trip' || navView || lining) && !stations.length) loadStations().then(setStations).catch(() => undefined); }, [f.text, tab, navView, lining, stations.length]);
  const found3 = useFound(lone ? word : '', askAt?.center ?? null, ds, stations); const hits = found3.hits; const searching = !!word && lone;

  const homes = useAddress(eat ? '' : q.text);
  const byId = useMemo(() => new Map(src?.spots.map((s) => [s.id, s]) ?? []), [src]);
  const selected = useMemo<Spot | null>(() => {
    if (!selId) return null;
    const s = byId.get(selId); if (s) return s;
    const m = marks[selId]; return m && !isShopKind(m.spot.group) ? { ...m.spot, group: m.spot.group, fame: 0, conf: 1 } : null;
  }, [selId, byId, marks]);
  // 行った館の特別展を、開いて少したってから静かに調べる。見つけたらマイリストに印だけつける
  const box = useShowBox(); const [listTab, setListTab] = useState<ListTab>('want'); const news = useMemo(() => Object.values(marks).some((m) => again(m, box, st.shows).slice(0, 3).some((s) => !box.seen.includes(newsKey(m.spot.id, s)))), [marks, box, st.shows]);
  useEffect(() => {
    if (!ds) return; const t = setTimeout(() => { if (!navigator.onLine) return; for (const s of Object.values(marks).filter((m) => m.been?.length || m.want).flatMap((m) => { const x = byId.get(m.spot.id); return x && watchable(x) && stale(x.id) ? [x] : []; }).slice(0, 10)) void checkShows(s, ds.spots); }, 8000); return () => clearTimeout(t);
  }, [ds]);
  // 送られてきた旅程のリンクで開いたとき
  const [incoming, setIncoming] = useState<Trip | null>(null);
  useEffect(() => {
    const look = () => { if (location.hash.startsWith('#sync=')) { const c = readCode(location.hash); history.replaceState(null, '', location.pathname); if (c) { setOffered(c); go('set'); } else setNote('同期のリンクを読めませんでした。途中で切れていないか確かめてください。'); return; }
      if (!location.hash.startsWith('#trip=')) return; const h = location.hash; history.replaceState(null, '', location.pathname); void readLink(h).then((t) => { if (!t) { setNote('旅程のリンクを読めませんでした。途中で切れていないか確かめてください。'); return; } setIncoming(t); setSug(null); setTripSel(null); setTab('trip'); setSelId(null); setShop(null); setSnap('full'); }); };
    look(); addEventListener('hashchange', look); return () => removeEventListener('hashchange', look);
  }, []);
  // 圏外になったら一度だけ知らせる
  const online = useOnline(); const [note, setNote] = useState('');
  useEffect(() => { setNote(online ? '' : '圏外です。保存した旅程のまわりの地図と、記録や旅程は見られます。'); }, [online]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 7000); return () => clearTimeout(t); }, [note]);
  useEffect(() => tidyKept(new Set(st.trips.map((t) => t.id))), []);
  const lastSnap = useRef<Snap>('peek');
  const openShopRef = useRef<(s: Shop) => void>(() => undefined);
  const open = useCallback((id: string, fromMap = false) => {
    const kept = byId.has(id) ? undefined : marks[id]?.spot ?? st.trips.flatMap((t) => t.days.flatMap((d) => d.stops)).find((x) => x.spot?.id === id)?.spot;
    const asShop = kept && shopOf(kept); if (asShop) { openShopRef.current(asShop); return; }
    const s = byId.get(id) ?? marks[id]?.spot; if (!s) return;
    setFolded(false); setBare(false); setTrail((t) => (selId && selId !== id ? [...t, selId] : t)); setSelId(id); setShop(null); setShowFilters(false);
    if (!selId && !card) { lastSnap.current = snap; returnTo.current = fromMap ? null : view; }
    setSnap((x) => (x === 'full' && !fromMap ? 'full' : 'half'));
    setTimeout(() => flyTo(s, { zoom: Math.max(view?.zoom ?? 0, fromMap ? 0 : 14) }), 0);
  }, [byId, marks, st.trips, selId, card, snap, view]);
  const openShop = (s: Shop, list = false) => {
    if (!selId && !card) { lastSnap.current = snap; returnTo.current = list ? view : null; }
    setFolded(false); setBare(false); setShop(s); setSelId(null); setTrail([]); setShowFilters(false); setTab((x) => (list && x !== 'trip' ? 'map' : x)); if (!wide) setSnap('half'); setTimeout(() => flyTo(s, list ? { zoom: Math.max(view?.zoom ?? 0, 15.5) } : {}), 0);
  };
  /** ピンを開く。check は、登録した直後に位置を確かめてもらうとき */
  const openOwn = (o: Own, list = false, check: boolean | Level = false) => {
    if (!selId && !card) { lastSnap.current = snap; returnTo.current = null; } setTab((x) => (x === 'set' || x === 'list' ? 'map' : x)); if (tab === 'set' || tab === 'list') lastSnap.current = 'peek';
    setFolded(false); setBare(false); setShop(null); setOwnAt(o); setMoving(check !== false); setPlaced(typeof check === 'number' ? check : null); setSelId(null); setTrail([]); setShowFilters(false); if (!wide) setSnap('half'); setTimeout(() => flyTo(o, list ? { zoom: Math.max(view?.zoom ?? 0, check === false ? 15 : typeof check !== 'number' || check === 4 ? 18.4 : check === 3 ? 17.6 : 16) } : {}), 0);
  };
  const changeOwn = (id: string, p: Partial<Own>) => { if (p.lat !== undefined) setPlaced(null); const kept = getState().own?.find((x) => x.id === id); if (kept) actions.putOwn({ ...kept, ...p }); else setOwnAt((x) => (x?.id === id ? { ...x, ...p } : x)); };
  const hold = (p: LatLon) => { if (navView) return; openOwn(newOwn(p, holdKind.current ? { kind: holdKind.current } : {})); holdKind.current = null; };
  const pinFromMap = (k: OwnKind) => { go('map'); holdKind.current = k; setNote(`${ownLabel(k)}の場所まで地図を動かし、そこを長く押してください。`); };
  useEffect(() => { if (!gone) return; const x = setTimeout(() => setGone(null), 8000); return () => clearTimeout(x); }, [gone]);
  openShopRef.current = (s) => openShop(s, true);
  const lookFor = (what: What, target?: EatTarget, text = '', hits: Shop[] = []) => {
    showNav(null); setShop(null); setSelId(null); setTrail([]); setShowFilters(false); setFolded(false); setBare(false); setTab('map'); setLimit(PAGE); setEatSet(false);
    const t = target && st.trips.find((x) => x.id === target.trip); setEat({ ...startEat(what, t ? addDays(t.date, Math.max(0, t.days.findIndex((d) => d.id === target!.day))) : today(), target), text }); if (text) change({ text: '' });
    if (!wide) setSnap(target || text ? 'half' : 'peek'); const z = what === 'food' ? 15 : 13;
    if (target) setTimeout(() => flyTo(target.at, { zoom: z }), 0); else if (hits.length) setTimeout(() => flyTo(hits[0]!, { fit: hits.slice(0, 10) }), 0); else if (view && view.zoom < z - 1) setTimeout(() => flyTo(view.center, { zoom: z - 1 }), 0);
  };
  const openHit = (h: Hit) => { (document.activeElement as HTMLElement | null)?.blur(); if (h.spot) open(h.spot.id); else { openShop(h.place!, true); if (h.place!.label === '地名') setTimeout(() => flyTo(h.place!, { zoom: /[都道府県]$/.test(h.name) ? 8 : 11.5 }), 0); } };
  // 検索を確定したら、いちばん合うものへ地図を動かす。店の一覧が届くまでは待つ
  const [goFor, setGoFor] = useState('');
  useEffect(() => {
    if (!goFor) return; if (f.text.trim() !== goFor) { setGoFor(''); return; } if (q.text !== f.text || !ds || !stations.length || !lone || !askAt) { if (!lone) setGoFor(''); return; }
    const mine = sortOwn(st.own ?? []).find((o) => plainName(ownName(o)) === plainName(goFor)); if (mine) { openOwn(mine, true); setGoFor(''); return; }
    if (homes[0]) { openOwn(newOwn(homes[0], { addr: homes[0].name }), true); setGoFor(''); return; }
    if (found3.loading) return; setGoFor(''); const top = hits[0]; if (!top) return;
    const kinds = !!found3.ask?.near; const second = hits[1];
    // はっきり1つに決まるときは開く。種類で探したときや、似たものが並ぶときは、地図に並べて選んでもらう
    if (!kinds && (hits.length === 1 || sameWord(top.name, goFor) || top.spot?.alias?.some((a) => sameWord(a, goFor)) || !second || top.score - second.score > 0.6)) { openHit(top); return; }
    const l = kinds ? hits.slice(0, 8) : hits.filter((h) => h.main); const at = found3.ask?.at; if (!wide) setSnap('half');
    flyTo(top, { fit: [...(at ? [at] : []), ...(kinds || (top.km ?? 999) > 60 ? l : l.filter((h) => (h.km ?? 999) < 60))].slice(0, 9) });
  }, [goFor, f.text, q.text, ds, stations.length, lone, askAt, hits, homes, found3.loading]);
  const endEat = () => { const t = eat?.target; setEat(null); if (t) goTrip(t.trip, t.day); else if (!wide) setSnap('peek'); };
  const back = () => {
    const p = trail.at(-1);
    if (p) { setTrail(trail.slice(0, -1)); setSelId(p); const s = byId.get(p); if (s) flyTo(s); }
    else closeAll(true);
  };
  const closeAll = (restore = false) => {
    const v = returnTo.current; returnTo.current = null;
    if (restore && v) { returning.current = true; flyTo(v.center, { zoom: v.zoom }); }
    setSelId(null); setShop(null); setTrail([]); setSnap(lastSnap.current);
  };
  const pick = (id: string | null) => {
    if (over) { if (!id) closeOver(); return; }
    if (navView) { if (!wide && !id) { if (snap !== 'peek') setSnap('peek'); else setBare(!bare); } return; }
    if (id) open(id, true);
    else if (selId || card) closeAll();
    else if (!wide && snap !== 'peek') setSnap('peek');
    else if (!wide) setBare(!bare); // 何もない所を押すと、地図だけにする・戻す
  };
  const go = (t: Tab) => { holdKind.current = null; showNav(null); setEat(null); setFolded(false); setBare(false); setTab(t); setSelId(null); setShop(null); setTrail([]); setShowFilters(false); setSnap(t === 'map' ? 'peek' : t === 'trip' && (tripSel || sug?.list) ? 'half' : 'full'); };
  // 開いている旅程の1日を、番号つきで地図に出す
  const trip = tripSel ? st.trips.find((t) => t.id === tripSel.trip) : undefined; const tripDay = trip?.days.find((d) => d.id === tripSel!.day) ?? trip?.days[0];
  const kmh = PACE_KMH[st.settings.pace]; const plan = sug?.list?.[sug.at];
  const sugDay = useMemo(() => (plan ? toDay(plan, kmh) : null), [plan, kmh]);
  const day = sug ? sugDay ?? undefined : tripDay;
  // 行き先への道順
  const [nav, setNav] = useState<NavState | null>(null); const navSnap = useRef<Snap>('half');
  const byRail = nav?.mode === 'rail'; const roadMode: Move = nav && nav.mode !== 'rail' ? nav.mode : 'walk';
  const editNav = (f: (s: NavState) => NavState) => setNav((x) => (x ? f(x) : x));
  useEffect(() => { if (navView) { navSnap.current = snap; setNav(startNav(navView, me)); setFolded(false); setBare(false); if (!me && !navView.from) locate((m) => editNav((x) => located(x, m)), true); } else setNav(null); }, [navView]);
  useEffect(() => { if (nav && !wide) setSnap(nav.edit ? 'full' : byRail ? 'half' : 'peek'); }, [nav?.edit, !nav, wide, byRail]);
  // 経路を見ているまま駅を開く。閉じると、もとの経路に戻る
  const [over, setOver] = useState<{ shop: Shop | null; own: Own | null; snap: Snap } | null>(null); const under = () => { if (over) { setShop(over.shop); if (over.own) setOwnAt(over.own); setOver(null); } };
  useEffect(() => { under(); framed.current = ''; }, [navView]);
  const closeOver = () => { if (over) { setSnap(over.snap); under(); } };
  const openStation = (raw: string, p: LatLon) => { const s = stationPlace({ name: raw.replace(/駅$/, ''), lat: p.lat, lon: p.lon, pref: '', ferry: false }); if (!navView) { openShop(s); return; } if (going) return; if (!over) setOver({ shop, own: ownAt, snap }); setShop(s); setBare(false); if (!wide) setSnap('half'); };
  const closeNav = () => { showNav(null); if (!wide) setSnap(tab === 'map' && !selId && !card ? 'peek' : navSnap.current === 'peek' ? 'half' : navSnap.current); };
  const navWants = useMemo<Record<Move, Want> | null>(() => (nav?.from && nav.to && !nav.edit ? { walk: { from: nav.from, to: nav.to, mode: 'walk' }, car: { from: nav.from, to: nav.to, mode: 'car', toll: nav.toll } } : null), [nav?.from, nav?.to, nav?.edit, nav?.toll]); const navWant = navWants && nav && !byRail ? navWants[roadMode] : null;
  const railAsk = useMemo<RailAsk | null>(() => { if (!byRail || !nav?.from || !nav.to || nav.edit) return null; const secret = (p: LatLon) => (st.own ?? []).some((o) => PRIVATE.includes(o.kind) && distanceKm(o, p) < 0.05);
    return { from: nav.from, to: nav.to, at: nav.when.at, by: nav.when.by, local: nav.local ?? localFirst(nav.from, nav.to), kmh, blur: { from: secret(nav.from), to: secret(nav.to) } }; }, [byRail, nav?.from, nav?.to, nav?.edit, nav?.when, nav?.local, kmh, st.own]);
  const rail = useRailSorted(railAsk, nav?.sort ?? 'dep'); const railFares = useFares(typeof rail.answer === 'object' ? rail.answer.trips : undefined); const trainTrip = byRail && nav ? pickRail(rail.answer, nav.when, nav.trip, nav.sort ?? 'dep', railFares) : undefined;
  const stepRail = useStep(rail, trainTrip, useCallback((id: string) => setNav((x) => (x ? { ...x, trip: id } : x)), []));
  const onTrip = tab === 'trip' && !!day && !navView;
  const legs = useMemo(() => (onTrip ? day!.stops.slice(1).flatMap((s, i) => {
    const a = pointOf(day!.stops[i]!); const b = pointOf(s); if (!a || !b) return []; const km = distanceKm(a, b); const mode = realMode(s.leg, km);
    return [{ a, b, way: mode === 'transit' ? s.leg.way : undefined, rides: s.leg.rides, want: mode === 'transit' || km < 0.02 ? null : { from: a, to: b, mode, toll: s.leg.toll } as Want }];
  }) : []), [onTrip, day?.stops]);
  const rough = useMemo<Want[]>(() => trainTrip?.legs.flatMap((l) => (l.walk && l.rough && distanceKm(l.from, l.to) > 0.03 ? [{ from: l.from, to: l.to, mode: 'walk' as const }] : [])) ?? [], [trainTrip?.id]);
  const wants = useMemo(() => (navWants && nav ? [...rough, navWants[roadMode], ...(nav.go ? [] : [navWants[roadMode === 'car' ? 'walk' : 'car']])] : legs.flatMap((l) => (l.want ? [l.want] : []))) , [navWants, nav?.mode, legs, rough]);
  const answer = useRoads(wants); const navAnswer = navWant ? answer(navWant) : undefined;
  // 案内。現在地を追って地図も動かす。指で動かしたら追うのをやめ、現在地のボタンで戻る
  const [follow, setFollow] = useState(true); const going = !!nav?.go;
  const guide = useGuide(going, typeof navAnswer === 'object' ? navAnswer : null, nav?.from ?? null, me, roadMode, (p) => minutesOf(p, roadMode, kmh), (p) => editNav((x) => ({ ...x, from: p, fromName: '現在地' })));
  const onRoad = guide && !guide.off ? { lon: guide.s.p[0], lat: guide.s.p[1] } : me; const course = guide && !guide.arrived ? guide.s.course : null;
  const startGuide = () => { say('案内を始めます'); setFollow(true); setSnap('peek'); setFolded(false);
    locate((m) => editNav((x) => ({ ...x, go: true, ...(x.fromName === '現在地' && x.from && distanceKm(x.from, m) < 0.03 ? {} : { from: { lat: m.lat, lon: m.lon }, fromName: '現在地' }) })), false, true); };
  const endGuide = () => { window.speechSynthesis?.cancel(); editNav((x) => ({ ...x, go: false })); };
  useEffect(() => { if (going && follow && onRoad && course !== null) flyTo(onRoad, { zoom: nav?.mode === 'car' ? 16.2 : 17.2, course }); }, [guide, follow]);
  const roads = useCallback<RoadLookup>((from, to, mode, toll) => { const p = answer({ from, to, mode, toll }); return typeof p === 'object' ? { km: p.km, min: minutesOf(p, mode, kmh) } : undefined; }, [answer, kmh]);
  const parts = useMemo<RoutePart[]>(() => {
    const draw = (w: Want, line: [number, number][]): RoutePart => ({ kind: w.mode, line: [[w.from.lon, w.from.lat], ...line, [w.to.lon, w.to.lat]] });
    if (guide) return guide.arrived ? [] : [{ kind: roadMode, line: guide.rest }];
    if (trainTrip) return trainTrip.legs.map((l, i) => l.walk ? { kind: 'step', line: l.rough ? [l.path[0]!, ...(typeof answer({ from: l.from, to: l.to, mode: 'walk' }) === 'object' ? (answer({ from: l.from, to: l.to, mode: 'walk' }) as { line: [number, number][] }).line : []), l.path.at(-1)!] : [...(i === 0 && nav?.from ? [[nav.from.lon, nav.from.lat] as [number, number]] : []), ...l.path, ...(i === trainTrip.legs.length - 1 && nav?.to ? [[nav.to.lon, nav.to.lat] as [number, number]] : [])] } : { kind: 'rail', line: l.path, color: l.color });
    if (navView && !navWant) return []; if (navWant) return typeof navAnswer === 'object' ? [draw(navWant, navAnswer.line)] : [];
    return legs.flatMap(({ a, b, want: w, way }) => {
      const l = way?.map((x) => ({ c: x.c, line: unpack(x.p, 5) })).filter((x) => x.line.length > 1) ?? []; const [p0, p1] = [l[0]?.line[0], l.at(-1)?.line.at(-1)];
      // 取り込んだ便の線路と歩く道。場所を入れ替えたあとの古い線は使わない
      if (p0 && p1 && distanceKm(a, { lon: p0[0], lat: p0[1] }) < 5 && distanceKm(b, { lon: p1[0], lat: p1[1] }) < 5) return l.map((x, i): RoutePart => (x.c ? { kind: 'rail', line: x.line, color: x.c } : { kind: 'step', line: [...(i ? [] : [[a.lon, a.lat] as [number, number]]), ...x.line, ...(i === l.length - 1 ? [[b.lon, b.lat] as [number, number]] : [])] })); 
      const p = w ? answer(w) : undefined; return [w && typeof p === 'object' ? draw(w, p.line) : { kind: 'guess', line: [[a.lon, a.lat], [b.lon, b.lat]] }]; });
  }, [navWant, navAnswer, legs, answer, guide, trainTrip?.id]);
  const vias = useMemo<Via[]>(() => {
    if (trainTrip) return trainTrip.legs.flatMap((l) => l.mid.map((m) => ({ lat: m.lat, lon: m.lon, name: m.name }))); if (!onTrip) return NO_VIA;
    return legs.flatMap(({ way, rides }) => { let i = 0; return (way ?? []).flatMap((x): Via[] => { if (!x.c) return []; const p = unpack(x.p, 5); const r = rides?.[i++]; const a = p[0]; const b = p.at(-1); return a && b ? [{ lon: a[0], lat: a[1], name: r?.from ?? '', big: true }, { lon: b[0], lat: b[1], name: r?.to ?? '', big: true }] : []; }); });
  }, [trainTrip?.id, legs, onTrip]);
  // 便を変えただけで、線がもう画面に入っているときは、地図を動かさない
  const framed = useRef('');
  useEffect(() => { if (byRail && nav?.from && nav.to && !nav.edit) { const ends = `${nav.from.lat},${nav.from.lon}|${nav.to.lat},${nav.to.lon}`; const v = view?.bounds; if (trainTrip && framed.current === ends && v && trainTrip.legs.every((l) => l.path.every(([x, y]) => x > v.west && x < v.east && y > v.south && y < v.north))) return; if (trainTrip) framed.current = ends; const a = nav.from; const b = nav.to; const l = trainTrip?.legs.flatMap((x) => x.path.map(([lon, lat]) => ({ lat, lon }))) ?? []; setTimeout(() => flyTo(b, { fit: [a, b, ...l] }), 0); } }, [byRail, trainTrip?.id, nav?.from, nav?.to, nav?.edit]);
  useEffect(() => { if (navWant && !going) { const l = typeof navAnswer === 'object' ? navAnswer.line.map(([lon, lat]) => ({ lat, lon })) : []; setTimeout(() => flyTo(navWant.to, { fit: [navWant.from, navWant.to, ...l] }), 0); } }, [navWant, navAnswer, going]);
  const route = useMemo<RouteStop[]>(() => (navView ? [...(nav?.from && !nav.go ? [{ ...nav.from, id: 'from', n: '出', name: nav.fromName }] : []), ...(nav?.to ? [{ ...nav.to, id: 'to', n: '着', name: nav.toName }] : []), ...(trainTrip?.legs.flatMap((l, i) => (l.walk ? [] : [{ lat: l.from.lat, lon: l.from.lon, id: `r${i}`, n: '', name: l.from.name }, ...(trainTrip.legs[i + 1]?.walk !== false ? [{ lat: l.to.lat, lon: l.to.lon, id: `s${i}`, n: '', name: l.to.name }] : [])])) ?? [])] : onTrip || (eat?.target && tripDay) ? (onTrip ? day! : tripDay!).stops.flatMap((s, i) => { const p = pointOf(s); return p ? [{ ...p, id: s.id, n: i + 1, name: s.name }] : []; }) : NO_ROUTE), [onTrip, day?.stops, navView, nav?.from, nav?.to, nav?.go, eat?.target, tripDay, trainTrip?.id]);
  const routeKey = route.map((s) => `${s.lat},${s.lon}`).sort().join('|');
  useEffect(() => { if (route.length && !navView && !eat) setTimeout(() => flyTo(route[0]!, route.length > 1 ? { fit: route } : { zoom: 14 }), 0); }, [routeKey, day?.id]);
  const pickTrip = (s: TripSel | null) => { setTripSel(s); if (!wide) setSnap(s ? 'half' : 'full'); };
  const suggest = (target?: TripSel) => {
    const t = target && st.trips.find((x) => x.id === target.trip); const i = t ? t.days.findIndex((d) => d.id === target!.day) : -1;
    setSug(startSuggest(me ? { p: { lat: me.lat, lon: me.lon }, name: '現在地' } : null, target, t ? addDays(t.date, i) : undefined, t ? t.days[i]?.start : undefined)); setTab('trip'); if (!wide) setSnap('full');
  };
  const updateSug = (fn: (s: SuggestState) => SuggestState) => { if (sug) { const x = fn(sug); if (!wide && !!x.list !== !!sug.list) setSnap(x.list ? 'half' : 'full'); } setSug((s) => (s ? fn(s) : s)); };
  const goTrip = (t: string, d: string) => { setSug(null); go('trip'); setTripSel({ trip: t, day: d }); if (!wide) setSnap('half'); };

  const full = !wide && typing && kb > 0 && !!(eat ? eat.text : f.text); // 打っている間は、候補を広く見せる
  const chipsOn = !!eat || chipsOpen || f.groups.length > 0;
  const peek = navView || tab === 'map' && !selId && !card && !showFilters ? PEEK_MAP : PEEK; const sheetH = snapHeight(snap === 'full' ? 'half' : snap, sheetVh, peek);
  const pad = useMemo(() => (wide ? { bottom: 0, left: side, top: 0 } : { bottom: bare ? safe.b : sheetH + NAV + safe.b, left: 0, top: (bare ? 8 : navView ? 172 : tab === 'map' ? (chipsOn ? 118 : 70) : 8) + safe.t }), [wide, side, sheetH, safe, tab, bare, navView, chipsOn]);
  const circle = useMemo(() => (eat ? (eat.within && eat.at ? { center: eat.at, km: eat.within } : null) : f.radiusKm !== null && origin ? { center: origin, km: f.radiusKm } : null), [f.radiusKm, origin, eat?.within, eat?.at, !eat]);
  const n = activeCount(f);
  const heading = !ds ? '読み込み中' : q.text.trim() ? `「${q.text.trim()}」` : scoped ? `${q.origin === 'me' ? '現在地' : '地図の中心'}から${q.radiusKm}km以内` : 'この範囲の見どころ';
  const listKey = `${heading}|${sort}|${f.groups}|${f.genres}|${f.renown}|${f.hideBeen}`;
  useEffect(() => setLimit(PAGE), [listKey]);

  const active: { t: string; off: Partial<Filter> }[] = [
    ...(f.radiusKm !== null ? [{ t: `${f.origin === 'me' ? '現在地' : '中心'}から${f.radiusKm}km${unlocated ? '(未適用)' : ''}`, off: { radiusKm: null } }] : []),
    ...(f.renown !== 'all' ? [{ t: f.renown === 'known' ? '有名どころ' : '穴場だけ', off: { renown: 'all' as const } }] : []),
    ...f.genres.map((g) => ({ t: ds?.genreOf.get(g)?.label ?? g, off: { genres: f.genres.filter((x) => x !== g) } })),
    ...(f.hideBeen ? [{ t: '行った場所を隠す', off: { hideBeen: false } }] : []),
  ];

  const search = (
    <div className="search">
      <IconSearchBox />
      <input {...PLAIN} id="q" type="search" enterKeyHint="search" placeholder={eat ? (eat.what === 'food' ? '店や料理をさがす' : '宿をさがす') : '場所や駅をさがす'} aria-label={eat ? '店や宿をさがす' : '場所や駅をさがす'} value={eat ? eat.text : f.text}
        onBlur={() => setTyping(false)} onFocus={() => { setTyping(true); setChipsOpen(true); if (!wide && snap === 'peek' && f.text) setSnap('half'); }}
        onChange={(e) => { if (selId || card) closeAll(); if (eat) { putEat({ text: e.target.value }); if (!wide) setSnap(e.target.value ? 'half' : 'peek'); return; } if (tab !== 'map') setTab('map'); change({ text: e.target.value }); if (!wide) setSnap(e.target.value ? 'half' : 'peek'); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.currentTarget.blur(); setChipsOpen(false); if (!eat) setGoFor(f.text.trim()); } }} />
      {(eat ? eat.text : f.text) && <button className="icon" aria-label="検索語を消す" onClick={() => { if (eat) putEat({ text: '' }); else change({ text: '' }); if (!wide) setSnap('peek'); }}><IconClose size={20} /></button>}
      {!eat && !f.text && <button className="icon" aria-label="経路をさがす" onClick={() => { go('map'); showNav({ to: null, name: '' }); }}><IconRoute size={23} /></button>}
      {!eat && <button className="icon filter" aria-label={`絞り込み${n ? `(${n}件の条件)` : ''}`} aria-expanded={showFilters} onClick={() => { setTab('map'); setSelId(null); setShop(null); setTrail([]); setShowFilters(!showFilters); setSnap(showFilters ? 'peek' : 'full'); }}><IconFilter size={22} />{n > 0 && <b>{n}</b>}</button>}
    </div>
  );
  const whatOf = (w: What) => <><ShopIcon k={w === 'food' ? 'food' : 'inn'} size={17} />{w === 'food' ? '食事' : '宿'}</>; const tint = (w: What) => ({ '--c': SHOP_COLOR[w === 'food' ? 'food' : 'inn'], '--on': '#fff' }) as React.CSSProperties;
  const routeBar = navView && nav ? going ? <TurnBar g={guide} name={nav.toName} trouble={lost ? '現在地を受け取れていません' : me && me.accuracy > 120 ? '現在地の誤差が大きくなっています' : ''} /> : <RouteBar s={nav} set={editNav} answers={navWants ? { walk: answer(navWants.walk), car: answer(navWants.car) } : {}} rail={!byRail ? '調べる' : trainTrip ? duration(minutes(trainTrip.dep, trainTrip.arr)) : rail.answer && typeof rail.answer !== 'object' ? '―' : '…'} kmh={kmh} onClose={closeNav} /> : null;
  const chips = eat ? (
    <div className="groups" key={eat.what} role="group" aria-label={eat.what === 'food' ? '料理の種類' : '宿の種類'}>
      <button aria-pressed style={tint(eat.what)} aria-label={`${eat.what === 'food' ? '食事' : '宿'}をさがすのをやめる`} onClick={endEat}>{whatOf(eat.what)}<IconClose size={15} /></button>
      {kinds.data?.groups.filter(([g]) => INN_GROUPS.includes(g) === (eat.what === 'inn') && g !== 'other').map(([g, l]) => <button key={g} aria-pressed={eat.groups.includes(g)} style={tint(eat.what)} onClick={() => putEat({ groups: eat.groups.includes(g) ? eat.groups.filter((x) => x !== g) : [...eat.groups, g] })}>{l}</button>)}
    </div>
  ) : (!chipsOpen && !f.groups.length) || (typing && !!f.text && !wide) ? null : (
    <div className="groups" role="group" aria-label="ジャンル">
      {(['food', 'inn'] as const).map((w) => <button key={w} aria-pressed={false} style={tint(w)} onClick={() => lookFor(w)}>{whatOf(w)}</button>)}
      {!f.groups.length && EVERYDAY.map(([w, k]) => <button key={w} style={{ '--c': SHOP_COLOR[k] } as React.CSSProperties} onClick={() => { setTab('map'); change({ text: w }); setGoFor(w); }}><ShopIcon k={k} size={17} />{w}</button>)}
      {GROUPS.map((g) => { const on = f.groups.includes(g.id); return (
        <button key={g.id} aria-pressed={on} style={{ '--c': `var(--g-${g.id})` } as React.CSSProperties} onClick={() => change({ groups: on ? f.groups.filter((x) => x !== g.id) : [...f.groups, g.id] })}><GroupIcon g={g.id} size={17} />{g.label}</button>
      ); })}
    </div>
  );

  const chosen = useMemo<Chosen | null>(() => (shop ? { id: shop.id, name: shop.name, lat: shop.lat, lon: shop.lon, group: shop.label === '駅' ? 'station' : shop.kind } : own ? { id: `o:${own.id}`, name: ownSaved || own.name ? ownName(own) : '', lat: own.lat, lon: own.lon, group: `own-${own.kind}` } : selected), [shop, own, ownSaved, selected]);
  const ownHits = q.text.trim() ? sortOwn(st.own ?? []).filter((o) => plainName(ownName(o)).includes(plainName(q.text))).slice(0, 3) : [];
  const hitSpots = useMemo(() => (searching ? hits.flatMap((h) => (h.spot ? [h.spot] : [])) : NO_SPOTS), [searching, hits]);
  const wishes = useMemo(() => { const inRoute = new Set(day?.stops.map((s) => s.spot?.id)); return Object.fromEntries(Object.entries(marks).filter(([id, m]) => m.want && !inRoute.has(id))); }, [marks, day?.stops]);
  const plain = !f.text.trim() && !f.groups.length && !n;
  let header; let body; let label = '見どころの一覧'; let page = listKey;
  const rows = (l: Spot[]) => <ul className="rows">{l.map((s) => <SpotRow key={s.id} spot={s} genre={ds!.genreOf.get(s.genre)?.label ?? ''} mark={marks[s.id]} from={sort === 'near' ? origin ?? center : origin} onOpen={open} />)}</ul>;
  const hitRow = (h: Hit) => h.spot ? <SpotRow key={h.key} spot={h.spot} genre={ds!.genreOf.get(h.spot.genre)?.label ?? ''} mark={marks[h.spot.id]} from={askAt?.center ?? null} via={h.via} onOpen={() => openHit(h)} /> : <ShopRow key={h.key} s={h.place!} via={h.via} from={found3.ask?.at ?? askAt?.center ?? null} onOpen={() => openHit(h)} />;
  const inOrder = useMemo(() => (sort === 'near' ? [...hits].sort((a, b) => (a.km ?? 0) - (b.km ?? 0)).map((h) => ({ ...h, main: true })) : hits), [hits, sort]); const mainHits = inOrder.filter((h) => h.main).slice(0, limit); const restHits = inOrder.filter((h) => !h.main); const pins = useMemo(() => (searching ? hits.flatMap((h) => (h.place ? [h.place] : [])) : null), [searching, hits]);
  if (navView && nav && ds && !over) {
    label = nav.toName ? `${nav.toName}への経路` : '経路をさがす'; page = `nav:${nav.edit ?? nav.toName}`;
    header = going ? <GuideHead g={guide} onEnd={endGuide} /> : byRail && !nav.edit ? <RailHead state={rail} trip={trainTrip} fares={railFares} onStep={stepRail} /> : <RouteHead s={nav} answer={navAnswer} kmh={kmh} onGo={startGuide} />;
    body = nav.edit ? <RoutePicker s={nav} set={editNav} ds={ds} stations={stations} marks={marks} me={me} center={view?.center ?? null} locating={locating} onLocate={locate} /> : byRail ? <RailNav s={nav} set={editNav} ask={railAsk} state={rail} trip={trainTrip} fares={railFares} onStep={stepRail} /> : <NavPanel s={nav} set={editNav} want={navWant} answer={navAnswer} me={me} />;
  } else if (shop) {
    label = shop.name; page = `spot:${shop.id}`;
    header = <div className="bar card"><ShopHead shop={shop} me={me} /><button className="round" aria-label={over ? '経路に戻る' : '閉じる'} onClick={() => (over ? closeOver() : closeAll())}><IconClose size={18} /></button></div>;
    body = shop.label === '駅' ? <StationCard key={shop.id} shop={shop} mark={marks[shop.id]} onGo={goTrip} /> : <ShopCard key={shop.id} shop={shop} mark={marks[shop.id]} target={eat?.target} stay={eat?.what === 'inn' && eat.vacant ? { date: eat.date, out: addDays(eat.date, 1), adults: eat.adults } : undefined} onGo={goTrip} />;
  } else if (own) {
    label = ownSaved ? ownName(own) : 'ピンを立てた場所'; page = `own:${own.id}`; const id = own.id;
    header = <div className="bar card"><OwnHead own={own} saved={!!ownSaved} me={me} /><button className="round" aria-label="閉じる" onClick={() => closeAll()}><IconClose size={18} /></button></div>;
    body = <OwnCard key={id} own={own} saved={!!ownSaved} moving={moving} placed={placed} onHere={() => locate((m) => { changeOwn(id, { lat: m.lat, lon: m.lon, ...(own.addr && distanceKm(own, m) < 0.3 ? {} : { addr: undefined }) }); flyTo(m, { zoom: 18.4 }); })} locating={locating} onMoving={(v) => { setMoving(v); setPlaced(null); }} onChange={(p) => changeOwn(id, p)} onGo={goTrip} onGone={(o) => { closeAll(); actions.removeOwn(o.id); setGone(o); }} />;
  } else if (selected && src) {
    label = selected.name; page = `spot:${selected.id}`;
    header = <div className="bar card">{trail.length > 0 && <button className="icon" aria-label="前の場所に戻る" onClick={back}><IconBack /></button>}<SpotHead spot={selected} genre={src.genreOf.get(selected.genre)?.label ?? ''} me={me} /><button className="round" aria-label="閉じる" onClick={() => closeAll(true)}><IconClose size={18} /></button></div>;
    body = <Detail key={selected.id} spot={selected} ds={src} spots={src.spots} marks={marks} mark={marks[selected.id]} onOpen={open} onGo={goTrip} onEat={(what) => { lookFor(what); setTimeout(() => flyTo(selected, { zoom: what === 'food' ? 15.5 : 13.5 }), 0); }} />;
  } else if (tab === 'trip' && sug && ds) {
    label = 'おすすめの巡り方'; page = sug.list ? `suggest:${sug.at}` : 'suggest';
    header = <div className="bar"><button className="icon" aria-label={sug.list ? '条件に戻る' : '旅程に戻る'} onClick={() => { if (sug.list) updateSug((s) => ({ ...s, list: null })); else { setSug(null); if (!wide) setSnap(tripSel ? 'half' : 'full'); } }}><IconBack /></button><h1>おすすめの巡り方</h1></div>;
    body = <Suggest state={sug} set={updateSug} day={sugDay} ds={ds} stations={stations} marks={marks} signals={st.signals} shows={st.shows} learn={st.settings.learn} kmh={kmh} me={me} center={view?.center ?? null} locating={locating} onLocate={locate} onOpen={open} onMade={goTrip} />;
  } else if (tab === 'trip') {
    label = trip?.title ?? '旅程'; page = trip ? `trip:${trip.id}:${tripDay!.id}` : '旅程';
    header = trip ? <div className="bar"><button className="icon" aria-label="旅程の一覧に戻る" onClick={() => pickTrip(null)}><IconBack /></button><h1>{trip.title}</h1></div> : <h1 className="title">旅程</h1>;
    body = ds && <Trips incoming={incoming} onIncoming={setIncoming} roads={roads} trips={st.trips} onSuggest={suggest} sel={trip && tripDay ? { trip: trip.id, day: tripDay.id } : null} onSel={pickTrip} ds={ds} stations={stations} marks={marks} kmh={kmh} me={me} onOpen={open} onEat={lookFor} onShow={(p) => { if (!wide) setSnap('half'); setTimeout(() => flyTo(p, { zoom: 16 }), 0); }} />;
  } else if (tab === 'list') {
    label = 'マイリスト'; header = <h1 className="title">マイリスト</h1>;
    body = ds && <MyList marks={marks} shows={st.shows} ds={ds} byId={byId} me={me} tab={listTab} setTab={setListTab} news={news} onOpen={open} locating={locating} onLocate={locate} onOwn={(o, check) => openOwn(o, true, check)} onMap={pinFromMap} />; page = `マイリスト:${listTab}`;
  } else if (tab === 'set') {
    label = page = '設定'; header = <h1 className="title">設定</h1>; body = ds && <Settings ds={ds} offered={offered} onUsed={() => setOffered('')} me={me} locating={locating} onLocate={locate} onOwn={(o, check) => openOwn(o, true, check)} onMap={pinFromMap} />;
  } else if (showFilters && ds) {
    label = page = '絞り込み'; header = <h1 className="title">絞り込み</h1>;
    body = <Filters onFind={(w) => lookFor(w)} f={f} set={change} genres={ds.genres} count={found.length} locating={locating} geoError={geoError} onDone={() => { setShowFilters(false); setSnap('half'); }} />;
  } else if (eat) {
    label = eat.what === 'food' ? '食事をさがす' : '宿をさがす'; page = `eat:${eat.what}${eatSet}${eat.groups}${eat.text}${eat.noChain}${eat.open}`; const title = kinds.data?.groups.filter(([g]) => eat.groups.includes(g)).map((g) => g[1]).join('・') || (eat.what === 'food' ? '食事' : '宿');
    header = <div className="count eat">{eat.target && <button className="icon" aria-label="旅程に戻る" onClick={endEat}><IconBack /></button>}<h1>{eat.target ? `${eat.target.label}の近くの${title}` : eat.within ? `近くの${title}` : `この範囲の${title}`}</h1><p>{found2.state !== 'wide' && <><b>{found2.list.length.toLocaleString('ja-JP')}</b>件</>}</p><button className="set-eat" aria-expanded={eatSet} onClick={() => { setEatSet(!eatSet); if (!wide) setSnap(eatSet ? 'half' : 'full'); }}><IconFilter size={18} />条件{countEat(eat) > 0 && <b>{countEat(eat)}</b>}</button></div>;
    const setup = () => { go('set'); setTimeout(() => { const d = document.getElementById('services') as HTMLDetailsElement | null; if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } }, 80); };
    const b = listView?.bounds; const near = here && b && here.lat > b.south && here.lat < b.north && here.lon > b.west && here.lon < b.east; const base = eat.target ? { p: eat.target.at, name: eat.target.label } : near ? { p: here, name: '現在地' } : center ? { p: center, name: '地図の中心' } : null;
    body = eatSet ? <EatFilter e={eat} view={found2} kmh={kmh} base={base} kinds={kinds.data?.groups.filter(([g]) => INN_GROUPS.includes(g) === (eat.what === 'inn') && g !== 'other') ?? []} onSetup={setup} onDone={() => { setEatSet(false); if (!wide) setSnap('half'); }}
      set={(p) => { putEat(p); const c = p.at ?? eat.at; if (p.within && c) setTimeout(() => flyTo(c, { radiusKm: p.within }), 0); }} /> : <EatPanel e={eat} set={putEat} view={found2} from={eatFrom} limit={limit} onMore={() => setLimit(limit + PAGE * 2)} onOpen={(s) => openShop(s, true)} onRetry={found2.retry} onZoom={() => { if (view) flyTo(view.center, { zoom: eat.what === 'food' ? 15 : 12 }); }} onWiden={() => { if (view) flyTo(view.center, { zoom: Math.max(eat.what === 'food' ? 12.6 : 9.2, view.zoom - 1.5) }); }} onSetup={setup} />;
  } else {
    header = <div className="count"><h1>{heading}</h1><p>{ds && (searching ? !(found3.loading && !hits.length) && <><b>{hits.length >= 120 ? '120' : hits.length}</b>{hits.length >= 120 ? '件以上' : '件'}</> : <><b>{found.length.toLocaleString('ja-JP')}</b>か所</>)}</p>
      {!(searching && found3.ask?.near) && <div className="seg mini" role="group" aria-label="並び順"><button aria-pressed={sort === 'renown'} onClick={() => setSort('renown')}>有名な順</button><button aria-pressed={sort === 'near'} onClick={() => setSort('near')}>{origin ? '近い順' : '中心から'}</button></div>}
      {active.length > 0 && <div className="active" role="group" aria-label="いまの条件">{active.map((a) => <button key={a.t} aria-label={`${a.t}の条件を外す`} onClick={() => change(a.off)}>{a.t}<IconClose size={14} /></button>)}</div>}</div>;
    body = loadError ? <div className="empty"><p>スポットのデータを読み込めませんでした。通信状況を確認してください。</p><button className="solid" onClick={boot}>もう一度読み込む</button></div>
      : !ds ? <ul className="rows" aria-busy>{Array.from({ length: 6 }, (_, i) => <li key={i} className="ghost-row" />)}</ul>
      : <>
          {unlocated && <div className="notice" role="status"><p>{locating ? '現在地を調べています。わかりしだい距離で絞り込みます。' : '現在地がわからないため、距離ではまだ絞り込んでいません。'}</p>
            {!locating && <div className="btns"><button className="solid" onClick={() => change({ origin: 'center' })}>地図の中心から{f.radiusKm}km</button><button className="ghost" onClick={() => change({ origin: 'me' })}>現在地を調べる</button></div>}</div>}
          {plain && <button className="suggest-row" onClick={() => suggest()}><IconPlan size={20} />おすすめの巡り方を見る</button>}
          {f.groups.length > 0 && f.groups.every(huntable) && !q.text.trim() && <ShowHunt spots={listed} all={ds.spots} onOpen={open} />}
          {ownHits.length > 0 && <ul className="rows stations">{ownHits.map((o) => <li key={o.id}><button className="row" onClick={() => openOwn(o, true)}><OwnDot k={o.kind} /><span className="row-main"><b>{ownName(o)}</b><small>{o.addr || ownLabel(o.kind)}</small></span></button></li>)}</ul>}
          {homes.length > 0 && <ul className="rows stations">{homes.map((h) => <li key={h.name + (h.building ?? '')}><button className="row" onClick={() => openOwn(newOwn(h, { addr: h.name }), true)}><span className="ic st"><IconPin size={19} /></span><span className="row-main"><b>{h.name}</b><small>{placedAt(h)}</small></span></button></li>)}</ul>}
          {searching ? <>
              {found3.ask?.near && found3.ask.at && <p className="hint near-of">{found3.ask.at.name}から近い順</p>}
              {mainHits.length > 0 && <ul className="rows">{mainHits.map(hitRow)}</ul>}
              {restHits.length > 0 && <><h2 className="others">ほかの場所</h2><ul className="rows quiet">{restHits.slice(0, limit).map(hitRow)}</ul></>}
              {!hits.length && homes.length + ownHits.length === 0 && (found3.loading ? <p className="text faint" role="status">探しています</p> : <div className="empty"><p>{found3.failed ? '通信できないため、全国の場所を探せませんでした。電波の届く所でもう一度試してください。' : '見つかりませんでした。言葉を短くするか、地名を足して「京都駅 カフェ」のように打ってみてください。'}</p></div>)}
              {(sort === 'near' ? inOrder.length : restHits.length) > limit && <button className="more" onClick={() => setLimit(limit + PAGE * 2)}>さらに表示</button>}
            </> : <>
          {listed.length === 0 ? <div className="empty"><p>{n || f.groups.length || f.text ? '条件に合う場所がありません。ジャンルや距離をゆるめてみてください。' : 'この範囲には登録がありません。地図を動かすか、縮小してみてください。'}</p>{(n > 0 || f.groups.length > 0) && <button className="ghost" onClick={() => change({ ...EMPTY_FILTER, text: f.text })}>条件をすべて外す</button>}</div>
            : rows(listed)}
          {found.length > limit && <button className="more" onClick={() => setLimit(limit + PAGE * 2)}>さらに表示</button>}</>}
        </>;
  }

  return (
    <div className={`app${kb ? ' kb' : ''}${full ? ' typing' : ''}${wide ? ' wide' : ''}${folded ? ' folded' : ''}${bare ? ' bare' : ''} snap-${snap} tab-${tab}`} style={{ '--side': `${sideW}px`, '--sheet': `${sheetH}px`, '--kb': `${kb}px` } as React.CSSProperties}>
      <MapView base={st.settings.base} dark={dark} spots={onTrip || navView || eat ? NO_SPOTS : searching ? hitSpots : filtered} eats={navView ? null : eat ? found2.list : tab === 'map' ? pins : null} onEat={(id) => { const s = (eat ? found2.list : pins ?? []).find((x) => x.id === id); if (s) openShop(s); }} marks={navView || eat ? NO_MARKS : onTrip ? wishes : shownMarks} selected={navView && !over ? null : chosen} vias={vias} onStation={openStation} route={route} parts={parts} own={navView ? NO_OWN : st.own ?? NO_OWN} onOwn={(id) => { const o = st.own?.find((x) => `o:${x.id}` === id); if (o) openOwn(o); }} onHold={hold} placing={moving} onDrag={own && (!ownSaved || moving) ? (p) => changeOwn(own.id, { ...p, ...(own.addr && distanceKm(own, p) < 0.3 ? {} : { addr: undefined }) }) : undefined} shops={(plain || onTrip) && !navView && !eat} quiet={plain} circle={circle} me={going && me && onRoad ? { ...me, ...onRoad } : me} course={course} fly={fly} pad={pad} onPick={pick} onShop={openShop} onStop={(id) => { const s = day?.stops.find((x) => x.id === id); if (s?.spot) open(s.spot.id, true); }} onView={onView} zoomer={zoomer} onMove={() => { if (typing) (document.activeElement as HTMLElement | null)?.blur(); setFollow(false); if (!wide) setSnap('peek'); }} />
      {!wide && (routeBar ? <header className="top route-top">{routeBar}</header> : tab === 'map' && !navView && <header className="top">{search}{chips}</header>)}
      <div className="tools">
        <button className={`tool base${st.settings.base === 'photo' ? ' photo' : ''}`} aria-label={st.settings.base === 'map' ? '航空写真に切り替える' : '地図に切り替える'} aria-pressed={st.settings.base === 'photo'} onClick={() => actions.setting({ base: st.settings.base === 'map' ? 'photo' : 'map' })}><IconLayers size={23} /></button>
        <button className={`tool${me ? ' on' : ''}${locating ? ' busy' : ''}`} aria-label={going ? '現在地に合わせて進む' : '現在地を表示'} onClick={() => going ? setFollow(true) : locate((m) => flyTo(m, { zoom: Math.max(view?.zoom ?? 0, 14) }))}><IconLocate /></button>
        {wide && <div className="zoom"><button aria-label="拡大" onClick={() => zoomer.current?.(1)}><IconPlus size={22} /></button><button aria-label="縮小" onClick={() => zoomer.current?.(-1)}><IconMinus size={22} /></button></div>}
      </div>
      {wide && <button className="fold" aria-label={folded ? 'パネルを開く' : 'パネルを閉じて地図を広げる'} aria-expanded={!folded} onClick={() => setFolded(!folded)}><IconFold size={22} /></button>}
      {geoError && !showFilters && <p className="toast" role="alert">{geoError}<button aria-label="閉じる" onClick={() => setGeoError(null)}>×</button></p>}
      {note && <p className="toast" role="status">{note}<button aria-label="閉じる" onClick={() => setNote('')}>×</button></p>}
      {gone && <p className="toast act-toast" role="status">「{ownName(gone)}」を消しました。<button onClick={() => { actions.putOwn(gone); setGone(null); }}>元に戻す</button></p>}
      {saveFailed && <p className="toast" role="alert">記録を保存できませんでした。プライベートブラウズを解除するか、空き容量を確認してください。</p>}
      {wide ? <aside className="side"><div className="side-top">{routeBar ?? <>{search}{tab === 'map' && chips}</>}</div><Sheet snap="full" onSnap={setSnap} wide vh={vh} peek={PEEK} label={label} page={page} header={header}>{body}</Sheet></aside>
        : <Sheet snap={full ? 'full' : snap} onSnap={(s) => { if (full) (document.activeElement as HTMLElement | null)?.blur(); setSnap(s); }} wide={false} vh={sheetVh} peek={peek} label={label} page={page} header={header}>{body}</Sheet>}
      <GooglePanel photo={st.settings.base === 'photo'} me={me} locating={locating} onLocate={() => locate()} />
      {ds && <LineForm ds={ds} stations={stations} me={me} />}
      <StampMoment onBook={() => { setListTab('been'); go('list'); }} />
      <nav className="tabs" aria-label="メニュー">
        <button aria-current={tab === 'map' ? 'page' : undefined} onClick={() => go('map')}><IconMap />地図</button>
        <button aria-current={tab === 'trip' ? 'page' : undefined} onClick={() => go('trip')}><IconPlan />旅程</button>
        <button aria-current={tab === 'list' ? 'page' : undefined} onClick={() => go('list')}>{news && <i className="dot" aria-label="新しい催しがあります" />}<IconFlag />マイリスト</button>
        <button aria-current={tab === 'set' ? 'page' : undefined} onClick={() => go('set')}><IconGear />設定</button>
      </nav>
    </div>
  );
}
const IconSearchBox = () => <svg className="mag" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="10.800" cy="10.800" r="6.300" /><path d="m15.600 15.600 4.600 4.600" /></svg>;
