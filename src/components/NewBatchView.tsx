import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Club, EnrichedBatch, SessionUser } from '../lib/types';
import { IPM_APP_NO_REGEX } from '../lib/validation';

interface NewBatchViewProps {
  user: SessionUser;
  onCreated: (batch: EnrichedBatch) => void;
  onCancel: () => void;
}

export function NewBatchView({ user, onCreated, onCancel }: NewBatchViewProps) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState(user.clubId ?? '');
  const [eventName, setEventName] = useState('');
  const [claimDate, setClaimDate] = useState(() => {
    const dt = new Date(Date.now() + 2 * 86400000);
    return dt.toISOString().slice(0, 10);
  });
  const [ipmApplicationNo, setIpmApplicationNo] = useState('');
  const [purpose, setPurpose] = useState('');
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

  const trimmedIpm = ipmApplicationNo.trim();
  const isIpmValid = IPM_APP_NO_REGEX.test(trimmedIpm);
  const showIpmFormatError = trimmedIpm.length > 0 && !isIpmValid;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isIpmValid) {
      setError('Enter a valid 7-digit Yellow Form (IPM) Application No. (e.g. 2604792).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>('/api/batches', {
        method: 'POST',
        body: JSON.stringify({
          clubId,
          eventName: eventName.trim(),
          claimDate,
          ipmApplicationNo: trimmedIpm,
          purpose: purpose.trim(),
        }),
      });
      onCreated(res.batch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create claim sheet.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
          Create Claim Sheet
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Create a single-date claim sheet and assign its 7-digit Yellow Form (IPM) Application No. upfront. The volunteer invite link will be generated immediately.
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

          <div className="sm:col-span-2">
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
              Claim Date
            </label>
            <input
              type="date"
              required
              value={claimDate}
              onChange={(e) => setClaimDate(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-md text-sm font-mono focus:border-[#0B2545]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Yellow Form (IPM) Application No.
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={7}
              required
              value={ipmApplicationNo}
              onChange={(e) => {
                setIpmApplicationNo(e.target.value.replace(/\D/g, '').slice(0, 7));
                setError(null);
              }}
              placeholder="e.g. 2604801"
              className={`w-full h-10 px-3 border rounded-md text-sm font-mono tracking-wider text-[#0B2545] focus:border-[#0B2545] ${
                showIpmFormatError ? 'border-red-400 bg-red-50/40' : 'border-slate-300 bg-white'
              }`}
            />
            {showIpmFormatError && (
              <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-700">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>Must be exactly 7 digits (e.g. 2604792)</span>
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Purpose
          </label>
          <textarea
            required
            rows={3}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Describe the organizing committee, logistics, or volunteer duties covered by this claim sheet."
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
            disabled={submitting || !isIpmValid}
            className="px-5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-sm font-semibold"
          >
            {submitting
              ? 'Creating Claim Sheet...'
              : 'Create Claim Sheet & Generate Invite Link'}
          </button>
        </div>
      </form>
    </div>
  );
}
