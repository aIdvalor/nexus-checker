// Normalises a free-text US state field to a 2-letter code.
const NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
// Territories and military mail: real US addresses, but not in the state table.
const OTHER = { PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa',
  MP: 'Northern Mariana Islands', AA: 'Armed Forces Americas', AE: 'Armed Forces Europe', AP: 'Armed Forces Pacific' };

const key = s => s.toLowerCase().replace(/[^a-z]/g, '');
const LOOKUP = new Map();
for (const [code, name] of Object.entries(NAMES)) { LOOKUP.set(key(code), code); LOOKUP.set(key(name), code); }
for (const [code, name] of Object.entries(OTHER)) { LOOKUP.set(key(code), code); LOOKUP.set(key(name), code); }
for (const alias of ['Washington DC', 'Washington D.C.', 'D.C.', 'Dist. of Columbia']) LOOKUP.set(key(alias), 'DC');
LOOKUP.set(key('Virgin Islands'), 'VI');

/** @returns {{code: string|null, kind: 'state'|'other'|'unknown'}} */
export function normalizeState(raw) {
  const k = key(raw ?? '');
  if (!k) return { code: null, kind: 'unknown' };
  const code = LOOKUP.get(k) ?? null;
  if (!code) return { code: null, kind: 'unknown' };
  return { code, kind: code in NAMES ? 'state' : 'other' };
}

const US = new Set(['us', 'usa', 'unitedstates', 'unitedstatesofamerica']);
export function isUS(country) { return US.has(key(country ?? '')); }
export const STATE_NAMES = NAMES;
