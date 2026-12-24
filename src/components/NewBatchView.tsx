import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { ActivityCategory, Club, EnrichedBatch, SessionUser } from '../lib/types';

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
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
          Set event dates and activity details. Once created, you can share a live volunteer self-entry link or bulk-import a CSV/Excel roster.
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
            disabled={submitting}
            className="px-5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-60 text-white text-sm font-semibold"
          >
            {submitting ? 'Creating...' : 'Create Draft Batch'}
          </button>
        </div>
      </form>
    </div>
  );
}
