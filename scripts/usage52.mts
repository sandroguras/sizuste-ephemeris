// SPDX-License-Identifier: GPL-3.0-only
// The usage example from the Phase 52 notes.
import { astronomicalYear } from '../calendar.mjs';
import { historicalInstant } from '../historical-instant.mjs';
import { houseUncertainty } from '../house-uncertainty.mjs';
import { historicalHousesUT } from '../index.mjs';

console.log(historicalInstant('julian', astronomicalYear(585, 'BCE'), 5, 28, 43200));
const t = historicalInstant('julian', 1850, 3, 3, 14.5 * 3600 - 240 * 30.3);
const range = houseUncertainty((ut, dt) => historicalHousesUT(ut, dt, 59.9, 30.3), {
	jdUT1: t.jdUT1,
	deltaTSeconds: t.deltaTSeconds,
	deltaTUncertaintySeconds: t.uncertaintySeconds,
	clockUncertaintySeconds: 600,
	known: 'UT1'
});
console.log(t, range.rotationDegrees, range.asc, range.mc, range.systemChanged);
