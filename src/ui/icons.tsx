import type { OwnKind } from '../lib/own';
import type { ReactNode, SVGProps } from 'react';
import type { ShopKind } from '../lib/shops';
import type { GroupId } from '../lib/types';

/** 24×24。地図のピンにも使うので、塗りだけで描く */
export const GROUP_PATH: Record<GroupId, string> = {
  // 多重塔
  temple: 'M11.4 2h1.2v2.6c1.5.9 3.4 1.5 5.4 1.7v1.6h-2v2.1c1.2.6 2.5.9 3.9 1.1v1.6h-2.4v2.4c1.3.6 2.8 1 4.5 1.2V18h-2.6v3.6h-5.2v-3.2h-4.4v3.2H4.6V18H2v-1.7c1.700-.2 3.200-.6 4.500-1.200v-2.400H4.100v-1.600c1.400-.2 2.700-.5 3.900-1.100V7.900H6V6.300c2-.2 3.900-.8 5.400-1.700zM10 7.900v1.900h4V7.900zM8.500 12.700v2h7v-2z',
  // 鳥居
  shrine: 'M2 3.600c6 1.300 14 1.300 20 0v2.900c-1 .2-2.100.4-3.200.5v2.900H21v2.200h-2.200v9.500h-2.600v-9.500H7.800v9.500H5.200v-9.500H3V9.900h2.200V7c-1.100-.1-2.200-.3-3.200-.5zm5.800 3.600v2.700h3.100V7.400c-1 0-2.100-.1-3.100-.2zm5.300.2v2.500h3.100V7.200c-1 .1-2.100.2-3.100.2z',
  // 天守
  castle: 'M11.300 2h1.400l3.700 3.300v1.500H15v2.100l4.300 2.900v1.700h-1.700v2.400l3.900 2.700V21.600h-19v-3l3.900-2.700v-2.400H4.700v-1.700L9 8.900V6.800H7.600V5.300zM10.800 6.900v1.700h2.400V6.900zM8.600 13.500v2h6.800v-2zM10.300 17.700v3.900h3.400v-3.900z',
  // 合掌造り
  historic: 'M12 2.200 21.800 17l-1.900 1.200-.9-1.300v4.700H5v-4.700l-.9 1.300L2.200 17zm-2.200 9v2.600h4.400v-2.600zm-1.700 5v5.400h3v-5.400zm4.800 0v2.500h3v-2.500z',
  // 列柱の館
  museum: 'M12 2 22 7.500V9.700H2V7.500zM4 11.200h2.700v6.300H4zm4.500 0h2.700v6.300H8.500zm4.300 0h2.700v6.300h-2.700zm4.500 0H20v6.300h-2.700zM2.500 19h19v2.600h-19z',
  // 山並み
  scenic: 'M9.300 4.200 13.200 11l2.200-3.200L22.500 20.200h-21zm0 4.300-2 3.600 1.300-.6 1 1.100 1-1.100.8.300z',
  // 松
  garden: 'M12 2.200c2.500 0 4.400 1.500 4.700 3.500 2.900.2 5 1.900 5 4.200 0 2.400-2.300 4.200-5.300 4.200h-3.100v2.300c1.300-.1 2.500-.6 3.600-1.500l1.400 1.800c-1.400 1.200-3.100 1.900-5 2v2.900h-2.600v-7.500H7.600c-3 0-5.300-1.800-5.300-4.200 0-2.300 2.100-4 5-4.200.3-2 2.200-3.500 4.700-3.500z',
  // 湯けむり
  onsen: 'M11.900 1.800c2.500 2.400 2.500 4.500 1.200 6.600-1 1.600-1.200 2.900.2 4.800l-1.900 1.400c-2.200-2.700-2-4.900-.6-7.200.9-1.500.9-2.600-.6-4.100zM6.700 4.300c2 2 2 3.700 1 5.300-.7 1.200-.8 2.100.2 3.500L6 14.500c-1.800-2.300-1.600-4.100-.4-5.900.7-1.100.7-1.900-.5-3zm10.800 0c2 2 2 3.700 1 5.300-.7 1.200-.8 2.100.2 3.500l-1.900 1.400c-1.800-2.300-1.600-4.100-.4-5.900.7-1.100.7-1.900-.5-3zM1.600 12.500h2.600c.2 3.700 3.200 6.300 7.800 6.300s7.600-2.600 7.800-6.300h2.600c-.2 5.500-4.300 9-10.400 9S1.800 18 1.600 12.500z',
};

export const SHOP_PATH: Record<ShopKind, string> = {
  food: 'M6 2h1.500v6H9V2h1.500v6H12V2h1.500v7.500c0 1.700-1 3-2.500 3.400V22H8.500v-9.100C7 12.500 6 11.200 6 9.500zM19 2v20h-2.500v-7.500H15V7c0-2.800 1.800-4.700 4-5z',
  cafe: 'M3 6h14v2h1.500a3.500 3.500 0 0 1 0 7H17c-.6 2.300-2.500 4-5 4H8c-3 0-5-2.200-5-5zm14 4v3h1.500a1.500 1.500 0 0 0 0-3zM3 20.500h15v1.800H3zM7 1.500h1.700v3H7zm4 0h1.700v3H11z',
  bar: 'M3 3h18l-7.700 9.500v6.700H18v2.300H6v-2.300h4.700v-6.700zm5 2.300 1.700 2.200h4.600L16 5.300z',
  buy: 'M8 8V6.500a4 4 0 0 1 8 0V8h4l1 13.500H3L4 8zm2 0h4V6.500a2 2 0 0 0-4 0z',
  inn: 'M2 5h2.500v8H11V8h7a4 4 0 0 1 4 4v8h-2.500v-3.500h-15V20H2zm5.700 2.500a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600z',
  wc: 'M7 2.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm10 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM4.500 7.500h5l1 7H9V21.500H5V14.500H3.500zM15 7.500h4l2 8h-2v6h-4v-6h-2z',
  med: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  car: 'M7 6h10l2.300 5.200c1 .3 1.700 1.200 1.700 2.300V20h-3.200v-2H6.200v2H3v-6.500c0-1.100.7-2 1.700-2.300zm1.500 2.200-1.200 2.900h9.400l-1.200-2.900zM6.700 13a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zm10.600 0a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z',
  bus: 'M6.500 3h11A2.500 2.500 0 0 1 20 5.500V18h-1.500v3h-3v-3h-7v3h-3v-3H4V5.500A2.500 2.500 0 0 1 6.500 3zM6.500 6v5.500h11V6zm1 7.500a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zm9 0a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z',
  etc: 'M5 3h10v6h5v12h-8v-4H9v4H5zm2.500 3v2h2V6zm3.500 0v2h2V6zm-3.500 4v2h2v-2zm3.500 0v2h2v-2zm5 2v2h2v-2zm0 4v2h2v-2z',
};
export const ShopIcon = ({ k, size = 20 }: { k: ShopKind; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="currentColor" fillRule="evenodd"><path d={SHOP_PATH[k]} /></svg>
);
export const GroupIcon = ({ g, size = 20 }: { g: GroupId; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="currentColor" fillRule="evenodd"><path d={GROUP_PATH[g]} /></svg>
);
/** 自宅やピンなど、自分で決めた場所の記号 */
export const OWN_PATH: Record<OwnKind, string> = {
  home: 'M12 3 3 11h2.600v9h5v-5.500h2.800V20h5v-9H21z',
  work: 'M9 4h6a1.500 1.500 0 0 1 1.500 1.500V7H20a1 1 0 0 1 1 1v4.500H3V8a1 1 0 0 1 1-1h3.500V5.500A1.500 1.500 0 0 1 9 4zm.5 2v1h5V6zM3 14.200h7.500V16h3v-1.800H21V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  kin: 'M12 3 3 11h2.600v9h12.800v-9H21zm0 14.500c-2.600-1.900-3.800-3.100-3.800-4.600 0-1.900 2.600-2.600 3.800-.7 1.200-1.900 3.800-1.200 3.800.7 0 1.500-1.200 2.700-3.800 4.600z',
  pin: 'M12 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11z',
  star: 'm12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z',
  meet: 'M8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm8 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2.500 19c0-4 2.200-6.500 5.500-6.500 1.600 0 3 .6 4 1.700 1-1.100 2.400-1.700 4-1.700 3.300 0 5.500 2.500 5.500 6.500z',
  park: 'M7 4h6.200a5 5 0 0 1 0 10h-2.700v6H7zm3.500 3.300v3.500H13a1.750 1.750 0 0 0 0-3.500z',
  photo: 'M9 5h6l1.500 2.500H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.500a1 1 0 0 1 1-1h3.500zm3 4.200a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
};
export const OwnIcon = ({ k, size = 20 }: { k: OwnKind; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="currentColor" fillRule="evenodd"><path d={OWN_PATH[k]} /></svg>;
export const AnyIcon = ({ g, size }: { g: GroupId | ShopKind; size?: number }) => (g in GROUP_PATH ? <GroupIcon g={g as GroupId} size={size} /> : <ShopIcon k={g as ShopKind} size={size} />);

const line = (children: ReactNode) => function Icon({ size = 22, ...p }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>{children}</svg>
  );
};
export const IconSearch = line(<><circle cx="10.800" cy="10.800" r="6.300" /><path d="m15.600 15.600 4.600 4.600" /></>);
export const IconClose = line(<path d="M6 6l12 12M18 6 6 18" />);
export const IconBack = line(<path d="M14.500 5 8 12l6.500 7" />);
export const IconFilter = line(<><path d="M4 7h9m5 0h2M4 17h2m5 0h9" /><circle cx="15.500" cy="7" r="2.300" /><circle cx="8.500" cy="17" r="2.300" /></>);
export const IconLocate = line(<><circle cx="12" cy="12" r="5.500" /><circle cx="12" cy="12" r="1.200" fill="currentColor" /><path d="M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4" /></>);
export const IconMap = line(<path d="m9 4.500-5.500 2v13L9 17.500l6 2 5.500-2v-13L15 6.500zM9 4.500v13M15 6.500v13" />);
export const IconList = line(<><path d="M9.500 6.500H20M9.500 12H20M9.500 17.500H20" /><path d="M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01" strokeWidth="3" /></>);
export const IconGear = line(<><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800" /></>);
export const IconFlag = line(<path d="M6 21V4c4-2 7 2 12 0v9.500c-5 2-8-2-12 0" />);
export const IconCheck = line(<path d="m5 12.500 4.500 4.500L19 7" />);
export const IconHide = line(<><path d="M4 4l16 16" /><path d="M9.500 6.200A9.600 9.600 0 0 1 12 5.900c5 0 8.200 4 9.300 6.100-.5 1-1.500 2.400-2.900 3.600M6.300 7.900A13 13 0 0 0 2.700 12c1.100 2.100 4.300 6.100 9.300 6.100 1.400 0 2.700-.3 3.800-.8" /></>);
export const IconOut = line(<path d="M13.500 5H19v5.500M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4" />);
export const IconRoute = line(<><circle cx="6" cy="18.500" r="2.200" /><circle cx="18" cy="5.500" r="2.200" /><path d="M8.200 18.500H15a3.200 3.200 0 0 0 0-6.500H9a3.200 3.200 0 0 1 0-6.500h6.800" /></>);
export const IconStreet = line(<><circle cx="12" cy="5" r="2.300" /><path d="M9 10.500h6v4.500h-1.500V19h-3v-4H9z" /><path d="M7 17.500c-2.200.5-3.500 1.200-3.500 2 0 1.300 3.800 2 8.500 2s8.500-.7 8.500-2c0-.8-1.300-1.500-3.500-2" /></>);
export const IconTrain = line(<><rect x="6" y="3.500" width="12" height="13" rx="3" /><path d="M6 10.500h12M8.500 20.500l1.700-4M15.500 20.500l-1.700-4M9.300 13.600h.01M14.700 13.600h.01" /></>);
export const IconCable = line(<><path d="M6.500 7.500 17.500 3.500v9L6.500 16.500zM6.500 12 17.500 8M12 5.500v9M3.500 21.500 20.500 15.300" /></>);
export const IconRope = line(<><path d="M3.500 6.500 20.500 3M12 4.800V9" /><rect x="5.500" y="9" width="13" height="11.500" rx="3" /><path d="M5.500 14.800h13M12 9v5.800" /></>);
export const IconBus = line(<><rect x="4.500" y="5" width="15" height="12.500" rx="2.500" /><path d="M4.500 11.500h15M12 5v6.500M7.500 17.500v2M16.500 17.500v2M8 14.500h.01M16 14.500h.01" /></>);
export const IconShip = line(<><path d="M4 13.500h16l-2 4.500H6zM7 13.500V9h10v4.500M10 9V5.500h4V9M3.500 21c1.400 0 1.400-1 2.800-1s1.400 1 2.900 1 1.400-1 2.800-1 1.400 1 2.900 1 1.400-1 2.800-1 1.400 1 2.800 1" /></>);
export const IconPlan = line(<><rect x="4" y="5" width="16" height="15.500" rx="2.500" /><path d="M8 3v4M16 3v4M4 10h16M8 14h5M8 17h8" /></>);
export const IconSwap = line(<path d="M19.500 8.500H6.500M10 5 6.500 8.500 10 12M4.500 15.500h13M14 12l3.500 3.500L14 19" />);
export const IconLayers = line(<path d="m12 4 9 5-9 5-9-5zM4.500 13 12 17.200 19.500 13M4.500 16.800 12 21l7.500-4.200" />);
export const IconMinus = line(<path d="M5 12h14" />);
export const IconFold = line(<path d="M4 5h16v14H4zM10 5v14M17 9.500 14.500 12l2.500 2.500" />);
export const IconPlus = line(<path d="M12 5v14M5 12h14" />);
export const IconUp = line(<path d="m6 14.500 6-6 6 6" />);
export const IconDown = line(<path d="m6 9.500 6 6 6-6" />);
export const IconTrash = line(<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 13h9.400l.8-13M10.300 11v5.500M13.700 11v5.500" />);
export const IconWalk = line(<><circle cx="13" cy="4.300" r="1.700" /><path d="M8 11.500 11 8.200l3 1 1.500 3 2.700 1M12.300 9l-1.500 5 3.200 2.700.8 4.300M10.500 14.500 9 17.800 6.300 21" /></>);
export const IconCar = line(<><path d="M4 16.500v-4l2-5.500h12l2 5.500v4zM4.500 12h15M6 16.500V19M18 16.500V19M7.500 14.300h.01M16.500 14.300h.01" /></>);
export const IconShare = line(<path d="M12 14.500V3.500M8 7l4-4 4 4M6.500 11H5v9.500h14V11h-1.500" />);
export const IconTel = line(<path d="M8.200 4 10 8.300 7.900 10a12 12 0 0 0 6.100 6.100l1.700-2.100L20 15.800V19a1.500 1.500 0 0 1-1.600 1.500C11 20 4 13 3.500 5.600A1.500 1.500 0 0 1 5 4z" />);
export const IconSave = line(<><path d="M12 3.500v11M7.500 10.500l4.500 4.500 4.500-4.500" /><path d="M4.500 16v4.500h15V16" /></>);
const SKY = {
  sun: <><circle cx="12" cy="12" r="4.200" fill="currentColor" stroke="none" /><path d="M12 2.500v2.700M12 18.800v2.700M2.500 12h2.700M18.800 12h2.700M5.300 5.300l1.900 1.900M16.800 16.800l1.900 1.900M18.700 5.300l-1.900 1.900M7.200 16.800l-1.900 1.900" /></>,
  cloud: <path d="M7 18.500a4 4 0 0 1-.4-8 5.600 5.600 0 0 1 10.800-.9 4.500 4.500 0 0 1-.4 8.900z" fill="currentColor" stroke="none" />,
  rain: <><path d="M7 14.500a3.600 3.600 0 0 1-.3-7.200 5.200 5.200 0 0 1 10-.8 4 4 0 0 1-.2 8z" fill="currentColor" stroke="none" /><path d="M8.500 17.500 7.500 21M12.500 17.500l-1 3.500M16.500 17.500l-1 3.500" /></>,
  snow: <><path d="M7 14.500a3.600 3.600 0 0 1-.3-7.200 5.200 5.200 0 0 1 10-.8 4 4 0 0 1-.2 8z" fill="currentColor" stroke="none" /><path d="M8 18v.1M12 18v.1M16 18v.1M10 21v.1M14 21v.1" strokeWidth="2.600" /></>,
  storm: <><path d="M7 14.500a3.600 3.600 0 0 1-.3-7.200 5.200 5.200 0 0 1 10-.8 4 4 0 0 1-.2 8z" fill="currentColor" stroke="none" /><path d="m12.500 15.500-2.500 3.500h3.500L11 22.500" /></>,
  fog: <path d="M4 8h16M6 12h13M4 16h12M9 20h10" />,
};
export const IconSky = ({ k, size = 18 }: { k: keyof typeof SKY; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{SKY[k]}</svg>;
export const IconClock = line(<><circle cx="12" cy="12" r="8.500" /><path d="M12 7v5.200l3.500 2" /></>);
export const IconPin = line(<><path d="M12 21.500c-4.500-5-6.500-8.300-6.500-11.300a6.500 6.500 0 0 1 13 0c0 3-2 6.300-6.500 11.300z" /><circle cx="12" cy="10" r="2.300" /></>);
export const IconStraight = line(<path d="M12 21V4M5.500 10.500 12 4l6.500 6.500" />);
export const IconSound = line(<><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" /><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18.200 6.300a8 8 0 0 1 0 11.400" /></>);
export const IconMute = line(<><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" /><path d="m16 9.500 5 5M21 9.500l-5 5" /></>);
/** 曲がる向きをそのまま矢印にする */
export function IconTurn({ angle }: { angle: number }) {
  const a = Math.max(-165, Math.min(165, angle)); const r = ((a - 90) * Math.PI) / 180; const x = 20 + 13 * Math.cos(r); const y = 20 + 13 * Math.sin(r); const h = (d: number) => `${(x - 8 * Math.cos(r + d)).toFixed(1)} ${(y - 8 * Math.sin(r + d)).toFixed(1)}`; const s = Math.abs(a) > 125 ? (a > 0 ? -5 : 5) : 0;
  return <svg viewBox="0 0 40 40" width="42" height="42" fill="none" stroke="currentColor" strokeWidth="4.200" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={`M${20 + s} 37V${s ? 17 : 20}${s ? `L20 ${20 - 4}` : ''}L${x.toFixed(1)} ${y.toFixed(1)}M${h(0.62)}L${x.toFixed(1)} ${y.toFixed(1)}L${h(-0.62)}`} /></svg>;
}
export const IconMove = line(<path d="M12 3v18M3 12h18M9.500 5.500 12 3l2.500 2.500M9.500 18.500 12 21l2.500-2.500M5.500 9.500 3 12l2.500 2.500M18.500 9.500 21 12l-2.500 2.500" />);
