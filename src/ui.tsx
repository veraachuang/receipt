import { CSSProperties } from 'react'
const P: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 4-6 8-6s8 2 8 6',
  bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2', x: 'M5 5l14 14M19 5L5 19', check: 'M5 12.5l4.5 4.5L19 7.5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', face: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8.5 9v1.5M15.5 9v1.5M12 9v4h-1M9 16c2 1.5 4 1.5 6 0',
  phone: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17h2', store: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-6h4v6',
  grid: 'M4 4h6v8H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 16h6v4H4z', alert: 'M12 4L2.5 20h19zM12 10v5M12 17.5v.5', bot: 'M5 9h14v10H5zM12 9V5M9 13v2M15 13v2',
  plug: 'M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3', gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2 2M16.4 16.4l2 2M5.6 18.4l2-2M16.4 7.6l2-2',
  pause: 'M9 6v12M15 6v12', down: 'M6 9l6 6 6-6', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16v.5',
}
export const Icon = ({ n, s = 18, w = 2, style }: { n: string; s?: number; w?: number; style?: CSSProperties }) =>
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={style}><path d={P[n]} /></svg>
export const Logo = ({ h = 22 }: { h?: number }) => <span className="logo" style={{ fontSize: h }}><img src="/mark.svg" alt="" style={{ height: h * 1.1 }} />Receipt</span>
export const Spark = () => <svg className="spark" viewBox="0 0 24 24" aria-hidden><g stroke="#D65E30" strokeWidth="2.6" strokeLinecap="round">{[0, 30, 60, 90, 120, 150].map(a => <line key={a} x1="12" y1="3" x2="12" y2="21" transform={`rotate(${a} 12 12)`} />)}</g></svg>
