'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * The site-wide switch for "other members researching this". Off until an
 * admin turns it on; only activity from that moment on is ever shown.
 */
export function ResearchSharingSwitch() {
  const [start, setStart] = useState<string | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    fetch('/api/admin/research-sharing')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((data: { start: string | null }) => setStart(data.start))
      .catch(() => setStart(null));
  }, []);

  const set = async (enabled: boolean) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/research-sharing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save");
      setStart(data.start);
      setConfirming(false);
      toast.success(enabled ? 'Members can now see who else is researching a record' : 'Turned off for everyone');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  if (start === undefined) return null;
  const on = start !== null;

  return (
    <section className="mt-8 bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <Users className="w-5 h-5 text-brand-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold text-brand-cream">Research activity between members</h2>
          <p className="text-sm text-brand-muted mt-1 max-w-2xl">
            Shows members which other members opened the same record or ran the same search, and what they also viewed.
            {on
              ? ` On since ${new Date(start).toLocaleDateString(undefined, { dateStyle: 'long' })}. Only activity from that date is shown.`
              : ' Off. Turn it on the day the privacy page describes it: only activity from that moment on is ever shown, and each member can opt out in their settings.'}
          </p>

          {on ? (
            <Button variant="outline" onClick={() => set(false)} disabled={saving} className="mt-4 border-brand-gold/20 text-brand-cream rounded-xl">
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Turn off for everyone
            </Button>
          ) : confirming ? (
            <div className="mt-4 rounded-xl border border-brand-gold/25 bg-brand-gold/[0.06] p-4">
              <p className="text-sm text-brand-cream">
                Has the privacy page been updated to say that members can see each other&apos;s research activity?
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <Button onClick={() => set(true)} disabled={saving} className="bg-brand-gold text-brand-bg hover:bg-brand-gold-light rounded-xl">
                  {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  Yes, turn it on
                </Button>
                <Button variant="outline" onClick={() => setConfirming(false)} disabled={saving} className="border-brand-gold/20 text-brand-cream rounded-xl">
                  Not yet
                </Button>
              </div>
            </div>
          ) : (
            <Button onClick={() => setConfirming(true)} className="mt-4 bg-brand-gold text-brand-bg hover:bg-brand-gold-light rounded-xl">
              Turn on
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
