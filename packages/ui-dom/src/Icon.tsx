export type IconName =
  | 'undo'
  | 'restart'
  | 'book'
  | 'close'
  | 'brand'
  | 'sun'
  | 'moon'
  | 'spark'
  | 'pause'
  | 'play'
  | 'flame'
  | 'flip'
  | 'flag'
  | 'handshake'
  | 'copy'
  | 'globe'
  | 'trophy'
  | 'settings'
  | 'user'
  | 'eye'

const PATHS: Record<IconName, string> = {
  undo: 'M9 14 4 9l5-5M4 9h9a6 6 0 0 1 0 12h-2',
  restart: 'M3 11a9 9 0 1 1 2.4 7M3 4v7h7',
  book: 'M12 5.5C9 3.5 6 3.5 2.5 5v14c3.5-1.5 6.5-1.5 9.5.5 3-2 6-2 9.5-.5V5C18 3.5 15 3.5 12 5.5Zm0 0v14',
  close: 'm6 6 12 12M18 6 6 18',
  brand: 'M12 2.5 20 6v5.5c0 4.8-3 8-8 10-5-2-8-5.2-8-10V6l8-3.5Zm-3 11.3h6m-6.8-2L9 8l3 2 3-2 .8 3.8',
  sun: 'M12 4V2m0 20v-2M4.93 4.93 3.51 3.51m16.98 16.98-1.42-1.42M4 12H2m20 0h-2M4.93 19.07l-1.42 1.42M20.49 3.51l-1.42 1.42M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  moon: 'M20.35 15.35A9 9 0 0 1 8.65 3.65a9 9 0 1 0 11.7 11.7Z',
  spark: 'm12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z',
  pause: 'M9 6v12m6-12v12',
  play: 'm8 6 10 6-10 6V6Z',
  flame: 'M12 2.5c1.5 3.2 4.5 4.7 4.5 8.5a4.5 4.5 0 1 1-9 0c0-2 .9-3.6 2-4.8.4 1.6 1.5 2.4 2.5 2.6-.4-2-.1-4.3 0-6.3Z',
  flip: 'M7 16V4m0 0-3 3m3-3 3 3M17 8v12m0 0 3-3m-3 3-3-3',
  flag: 'M5 21V4m0 0h11l-2 4 2 4H5',
  handshake: 'm11 17 2 2a1 1 0 0 0 3-3l-2-2m-5 1-2 2a1 1 0 0 1-3-3l4-4 3-1 4 4m-9-4L4 8l4-4 4 2 4-2 4 4-3 3',
  copy: 'M9 9h10v10H9ZM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-9.5 10h19M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0V4Zm5 10v5m-4 2h8M7 6H4v2a3 3 0 0 0 3 3m10-5h3v2a3 3 0 0 1-3 3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-2a7.5 7.5 0 0 0 0-2l2-1.5-2-3.5-2.3.8a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.3a7.4 7.4 0 0 0-1.7 1l-2.3-.8-2 3.5 2 1.5a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.5 2.3-.8a7.4 7.4 0 0 0 1.7 1l.4 2.3h4l.4-2.3a7.4 7.4 0 0 0 1.7-1l2.3.8 2-3.5-2-1.5Z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
