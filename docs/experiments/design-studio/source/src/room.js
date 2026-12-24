// How much room the floating panels take, in rem. The styles read these from App.vue, and the canvas fits itself between them.
export const EDGE = 0.75
export const TRAY = 17.25
export const INSPECTOR = 19
export const STRIP = 3.75
export const PHONE_STRIP = 2.9
export const TOP = 5
export const PHONE_TOP = 4.5

export const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16

/** Small upright screens slide panels up from the bottom. Wide ones have more room at the sides, even when they are small. */
export const isCompact = (width, height) => width < 600 || (width < 760 && height >= width)
