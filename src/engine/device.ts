const has = typeof matchMedia !== 'undefined', ua = has ? navigator.userAgent : '', query = new URLSearchParams(has ? location.search : '');

/** Phones and tablets, where the main pointer is a finger. A laptop with a touchscreen is still a desktop. `?touch` forces it, for a look from a computer. */
export const TOUCH = has && (query.has('touch') || matchMedia('(pointer: coarse)').matches);
/** iPads introduce themselves as Macs. */
export const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
/** Opened from the home screen, without the browser's bars. */
export const HOME = has && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true);
export const DIAG = query.has('diag');
