/**
 * Canonical formation string formatter shared by the tactics editor
 * (`computeFormation` / `selectFormation`) and the match report
 * (`formationOf`).
 *
 * Splits non-goalkeeper starters into five depth bands:
 *   DEF — DM — CM/WM — AM — FWD
 *
 * Rules:
 *  - Goalkeepers are excluded.
 *  - Only populated midfield sub-bands (DM, CM/WM, AM) are emitted so
 *    classic shapes stay concise (`4-4-2`, `4-3-3`) while multi-tier
 *    midfields keep their real shape (`4-2-3-1`, `4-1-2-3`, `4-1-4-1`,
 *    `4-1-2-1-2`, `4-3-2-1`, `3-4-2-1`).
 *  - When there is a lone centre-forward (`cf === 1`) supported by at
 *    least one attacking midfielder (`am >= 1`), `LW`/`RW` fold into the
 *    attacking-midfield band so both template and winger-built 4-2-3-1
 *    setups display as `4-2-3-1` instead of `4-2-1-3`.
 *  - Always <= 9 characters for any 11-player lineup (fits `varchar(10)`).
 */

const DEF_SLOTS = new Set([
  'LB',
  'RB',
  'LWB',
  'RWB',
  'WBL',
  'WBR',
  'CB',
  'CBL',
  'CBR',
  'CD',
  'CDL',
  'CDR',
]);

const DM_SLOTS = new Set(['DM', 'DML', 'DMR', 'DMF', 'DMFL', 'DMFR', 'CDM']);

const CM_SLOTS = new Set([
  'CM',
  'CML',
  'CMR',
  'CMC',
  'LM',
  'RM',
  'WML',
  'WMR',
]);

const AM_SLOTS = new Set(['AM', 'AML', 'AMR', 'CAM', 'CAML', 'CAMR']);

const WINGER_SLOTS = new Set(['LW', 'RW']);

const CF_SLOTS = new Set(['CF', 'CFL', 'CFR', 'ST']);

export function formatFormationFromSlots(
  slots: Iterable<string | null | undefined>,
): string | null {
  let def = 0;
  let dm = 0;
  let cm = 0;
  let am = 0;
  let wingers = 0;
  let cf = 0;

  for (const raw of slots) {
    if (!raw) continue;
    const key = raw.toUpperCase();
    if (DEF_SLOTS.has(key)) def += 1;
    else if (DM_SLOTS.has(key)) dm += 1;
    else if (CM_SLOTS.has(key)) cm += 1;
    else if (AM_SLOTS.has(key)) am += 1;
    else if (WINGER_SLOTS.has(key)) wingers += 1;
    else if (CF_SLOTS.has(key)) cf += 1;
  }

  if (def + dm + cm + am + wingers + cf === 0) return null;

  let fwd: number;
  if (am >= 1 && wingers >= 1 && cf === 1) {
    am += wingers;
    fwd = cf;
  } else {
    fwd = wingers + cf;
  }

  const midBands = [dm, cm, am].filter((n) => n > 0);
  if (midBands.length === 0) {
    return `${def}-0-${fwd}`;
  }
  return `${def}-${midBands.join('-')}-${fwd}`;
}
