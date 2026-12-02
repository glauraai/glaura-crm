// Focus-list rules for commercials. Targets: 15–20 signatures per rep per month.
// Funnel assumptions behind the numbers (replace after a month of real data):
// ~30% of first meetings (R1) sign, ~20% of new contacts accept a first meeting.

export const FOCUS_LIST_CAP = 40; // max warm accounts a rep actively works at once
export const DAILY_NEW_CONTACT_QUOTA = 15; // cold contacts per working day, taken in rank order
export const WARM_FIRST_TOUCH_HOURS = 48; // a new warm account must be touched within this
export const WARM_NEXT_STEP_MAX_DAYS = 7; // every warm account needs a next step within this

export const MONTHLY_SIGNATURE_TARGET = { min: 15, max: 20 } as const;
export const MONTHLY_R1_TARGET = 60;
export const MONTHLY_NEW_CONTACT_TARGET = 300;
