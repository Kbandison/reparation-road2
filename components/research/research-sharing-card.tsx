'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

/** Dashboard → Settings: whether other members can see what this member researches. */
export function ResearchSharingCard() {
  const [state, setState] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/research/sharing')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setState(data))
      .catch(() => {});
  }, []);

  // Not set up yet (the SQL hasn't run): there is nothing to choose.
  if (!state?.available) return null;

  const toggle = async () => {
    const enabled = !state.enabled;
    setSaving(true);
    try {
      const res = await fetch('/api/research/sharing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Couldn't save");
      setState({ available: true, enabled });
      toast.success(enabled ? 'Other members can see what you research' : 'Your research activity is private');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-6 space-y-3">
      <h2 className="font-display text-lg font-semibold text-brand-cream">Research activity</h2>
      <p className="text-sm text-brand-muted">
        Members can see which other members have opened the same record or run the same search, so people tracing the same
        family can find each other. Only your forum name is shown, never your email.
      </p>
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={state.enabled}
          onChange={toggle}
          disabled={saving}
          className="mt-1 accent-brand-gold"
        />
        <span className="text-sm text-brand-cream">
          Show my research activity to other members
          <span className="block text-xs text-brand-muted mt-0.5">
            Turn this off to research privately. You then won&apos;t see who else is researching a record either.
          </span>
        </span>
        {saving && <Loader2 className="w-4 h-4 animate-spin text-brand-gold" aria-hidden="true" />}
      </label>
    </div>
  );
}
