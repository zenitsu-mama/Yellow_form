export const MORNING_SHIFT_LABEL = '7:00 AM – 1:00 PM Shift';
export const REGULAR_SHIFT_LABEL = '9:45 AM – 4:45 PM Shift';

export const MORNING_PERIODS = [
  'Period7AM',
  'Period8AM',
  'Period9AM',
  'Period10AM',
  'Period11AM',
  'Period12PM',
] as const;

export const REGULAR_PERIODS = [
  'Period9_45AM',
  'Period10_45AM',
  'Period11_45AM',
  'Period12_45PM',
  'Period1_45PM',
  'Period2_45PM',
  'Period3_45PM',
] as const;

export const ALL_PERIODS = [...MORNING_PERIODS, ...REGULAR_PERIODS] as const;

/** Full human-readable range labels for receipts, tooltips, and accessibility. */
export const PERIOD_RANGE_LABELS: Record<string, string> = {
  Period7AM: '7:00 AM – 8:00 AM',
  Period8AM: '8:00 AM – 9:00 AM',
  Period9AM: '9:00 AM – 10:00 AM',
  Period10AM: '10:00 AM – 11:00 AM',
  Period11AM: '11:00 AM – 12:00 PM',
  Period12PM: '12:00 PM – 1:00 PM',
  Period9_45AM: '9:45 AM – 10:45 AM',
  Period10_45AM: '10:45 AM – 11:45 AM',
  Period11_45AM: '11:45 AM – 12:45 PM',
  Period12_45PM: '12:45 PM – 1:45 PM',
  Period1_45PM: '1:45 PM – 2:45 PM',
  Period2_45PM: '2:45 PM – 3:45 PM',
  Period3_45PM: '3:45 PM – 4:45 PM',
};

/** Compact range labels for period selector chips. */
export const PERIOD_LABELS: Record<string, string> = {
  Period7AM: '7:00–8:00',
  Period8AM: '8:00–9:00',
  Period9AM: '9:00–10:00',
  Period10AM: '10:00–11:00',
  Period11AM: '11:00–12:00',
  Period12PM: '12:00–1:00',
  Period9_45AM: '9:45–10:45',
  Period10_45AM: '10:45–11:45',
  Period11_45AM: '11:45–12:45',
  Period12_45PM: '12:45–1:45',
  Period1_45PM: '1:45–2:45',
  Period2_45PM: '2:45–3:45',
  Period3_45PM: '3:45–4:45',
};
