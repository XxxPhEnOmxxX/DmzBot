// The country calling codes ITU-T E.164 assigns to countries and territories. The services' own codes (800, 870, 878, 881
// to 883, 888) are left out: no national number is written under them.
const RANGES: readonly (readonly [number, number])[] = [
  [1, 1], [7, 7], [20, 20], [27, 27], [30, 34], [36, 36], [39, 41], [43, 49], [51, 58], [60, 66], [81, 82], [84, 84], [86, 86],
  [90, 95], [98, 98], [211, 213], [216, 216], [218, 218], [220, 258], [260, 269], [290, 291], [297, 299], [350, 359], [370, 378],
  [380, 383], [385, 387], [389, 389], [420, 421], [423, 423], [500, 509], [590, 599], [670, 670], [672, 683], [685, 692],
  [850, 850], [852, 853], [855, 856], [880, 880], [886, 886], [960, 968], [970, 977], [992, 996], [998, 998],
];

export const isCallingCode = (code: string): boolean => /^[1-9]\d{0,2}$/.test(code) && RANGES.some(([from, to]) => Number(code) >= from && Number(code) <= to);
