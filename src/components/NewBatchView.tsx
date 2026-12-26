import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, FileText } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ActivityCategory, Club, EnrichedBatch, SessionUser } from '../lib/types';
import { IPM_APP_NO_REGEX, enumerateDates, formatDateDDMMYYYY } from '../lib/validation';

interface NewBatchViewProps {
  user: SessionUser;
  onCreated: (batch: EnrichedBatch) => void;
  onCancel: () => void;
}

export function NewBatchView({ user, onCreated, onCancel }: NewBatchViewProps) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState(user.clubId ?? '');
  const [eventName, setEventName] = useState('');
  const [activityType, setActivityType] = useState<ActivityCategory>('DEPARTMENTAL_ACTIVITIES');
  const [eventStartDate, setEventStartDate] = useState(() => {
    const dt = new Date(Date.now() + 2 * 86400000);
    return dt.toISOString().slice(0, 10);
  });
  const [eventEndDate, setEventEndDate] = useState(() => {
    const dt = new Date(Date.now() + 3 * 86400000);
    return dt.toISOString().slice(0, 10);
  });
  const [dayIpmMap, setDayIpmMap] = useState<Record<string, string>>({});
  const [purpose, setPurpose] = useState('');
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ clubs: Club[] }>('/api/clubs')
      .then((res) => {
        const active = res.clubs.filter((c) => c.isActive);
        setClubs(active);
        if (!clubId && active.length > 0) {
          setClubId(user.clubId ?? active[0].id);
        }
      })
      .catch(() => {});
  }, [clubId, user.clubId]);

  const eventDates = useMemo(() => {
    if (!eventStartDate || !eventEndDate || eventEndDate < eventStartDate) return [];
    return enumerateDates(eventStartDate, eventEndDate);
  }, [eventStartDate, eventEndDate]);

  const dayValidation = useMemo(() => {
    const errors: Record<string, string> = {};
    const seen = new Map<string, string>();
    let validCount = 0;

    for (const date of eventDates) {
      const val = (dayIpmMap[date] ?? '').trim();
      if (!val) {
        errors[date] = 'Required (7 digits)';
        continue;
      }
      if (!IPM_APP_NO_REGEX.test(val)) {
        errors[date] = 'Must be exactly 7 digits (e.g. 2604792)';
        continue;
      }
      const prevDate = seen.get(val);
      if (prevDate) {
        const msg = `Duplicate of ${formatDateDDMMYYYY(prevDate)} — each date needs a unique number`;
        errors[date] = msg;
        if (!errors[prevDate]) {
          errors[prevDate] = `Duplicate of ${formatDateDDMMYYYY(date)} — each date needs a unique number`;
        }
        continue;
      }
      seen.set(val, date);
      validCount += 1;
    }

    const allValid = eventDates.length > 0 && Object.keys(errors).length === 0;
    return { errors, allValid, validCount };
  }, [eventDates, dayIpmMap]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!dayValidation.allValid) {
      setError('Enter a unique 7-digit Yellow Form Application No. for every event date before creating the batch.');
      return;
    }

    setSubmitting(true);
    try {
      const daySheets = eventDates.map((d) => ({
        claimDate: d,
        ipmApplicationNo: (dayIpmMap[d] ?? '').trim(),
      }));

      const res = await apiRequest<{ batch: EnrichedBatch }>('/api/batches', {
        method: 'POST',
        body: JSON.stringify({
          clubId,
          eventName,
          activityType,
          eventStartDate,
          eventEndDate,
          purpose,
          additionalDetails: additionalDetails || null,
          daySheets,
        }),
      });
      onCreated(res.batch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create batch.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
          Create Event Claim Batch
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Set event dates and assign each day&apos;s unique 7-digit Yellow Form (IPM) Application No. upfront. Daily claim sheets and the volunteer invite link will be created immediately.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Event Name
            </label>
            <input
              type="text"
              required
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="e.g. DOCMUN 6.0 / DoC Analytica Datathon"
              className="w-full h-10 px-3 border border-slate-300 rounded-md text-sm focus:border-[#0B2545]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Organizing Club
            </label>
            <select
              required
              value={clubId}
              disabled={user.role === 'CLUB_LEAD' && Boolean(user.clubId)}
              onChange={(e) => setClubId(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-md text-sm bg-white disabled:bg-slate-100 focus:border-[#0B2545]"
            >
              {clubs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Activity Category
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {(
                [
                  ['CO_CURRICULAR', 'Co-Curr.'],
                  ['EXTRA_CURRICULAR', 'Extra-Curr.'],
                  ['DEPARTMENTAL_ACTIVITIES', 'Dept.'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setActivityType(val)}
                  className={`py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                    activityType === val
                      ? 'bg-[#0B2545] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Event Start Date
            </label>
            <input
              type="date"
              required
              value={eventStartDate}
              onChange={(e) => {
                setEventStartDate(e.target.value);
                if (e.target.value > eventEndDate) setEventEndDate(e.target.value);
              }}
              className="w-full h-10 px-3 border border-slate-300 rounded-md text-sm font-mono focus:border-[#0B2545]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Event End Date
            </label>
            <input
              type="date"
              required
              min={eventStartDate}
              value={eventEndDate}
              onChange={(e) => setEventEndDate(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-md text-sm font-mono focus:border-[#0B2545]"
            />
          </div>
        </div>

        {/* Dynamic Per-Day Yellow Form Application Numbers */}
        <div className="rounded-lg border border-[#EAB308]/50 bg-[#FEF9C3]/40 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0B2545] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[#0B2545]" />
                <span>Daily Yellow Form Application Numbers</span>
              </h2>
              <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                Enter the unique 7-digit red pre-printed number from the top-right of each event day&apos;s physical Yellow Form (IPM). One date = one claim sheet = one unique Application No.
              </p>
            </div>
            <span
              className={`text-xs font-mono font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                dayValidation.allValid
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-white border-amber-300 text-amber-900'
              }`}
            >
              {dayValidation.validCount} / {eventDates.length} assigned
            </span>
          </div>

          <div className="space-y-2.5">
            {eventDates.map((d, idx) => {
              const value = dayIpmMap[d] ?? '';
              const fieldError = value.length > 0 ? dayValidation.errors[d] : undefined;
              const isValid = IPM_APP_NO_REGEX.test(value) && !dayValidation.errors[d];

              return (
                <div
                  key={d}
                  className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0B2545] flex items-center gap-2">
                      <span>Day {idx + 1}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono">{formatDateDDMMYYYY(d)}</span>
                      <span className="text-[11px] font-normal text-slate-500">
                        (Sheet D{idx + 1})
                      </span>
                    </div>
                    {fieldError && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-700">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{fieldError}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={7}
                      required
                      aria-label={`Yellow Form Application No. for Day ${idx + 1} (${formatDateDDMMYYYY(d)})`}
                      value={value}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 7);
                        setDayIpmMap((prev) => ({ ...prev, [d]: digits }));
                        setError(null);
                      }}
                      placeholder="e.g. 2604801"
                      className={`h-9 w-36 px-3 rounded-md border font-mono text-sm tracking-wider text-[#0B2545] focus:border-[#0B2545] ${
                        fieldError
                          ? 'border-red-400 bg-red-50/40'
                          : isValid
                          ? 'border-emerald-400 bg-emerald-50/30'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                    {isValid ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <span className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Purpose (Pre-Approval Form Header)
          </label>
          <textarea
            required
            rows={2}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Describe the organizing committee, logistics, or volunteer duties covered by this exemption."
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:border-[#0B2545]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Additional Explanation (Optional — maps to reverse side of physical form)
          </label>
          <textarea
            rows={2}
            value={additionalDetails}
            onChange={(e) => setAdditionalDetails(e.target.value)}
            placeholder="Venue details, shift rotation notes, or justification for early morning shifts."
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:border-[#0B2545]"
          />
        </div>

        {error && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-md border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !dayValidation.allValid}
            className="px-5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-sm font-semibold"
          >
            {submitting ? 'Creating Batch & Sheets...' : 'Create Event Batch & Generate Invite Link'}
          </button>
        </div>
      </form>
    </div>
  );
}
