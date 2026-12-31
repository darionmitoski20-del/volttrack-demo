import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bell, Building2, CheckCircle2, Clock, Database, Download, FileStack, Gavel, LayoutGrid, MapPin, Pencil, Ruler, Send } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { COMMON_TIMEZONES } from '@/lib/datetime';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompany, useUpdateCompany, useBidsAccess, useSetBidsEnabled, useBenderEnabled, useSetBenderEnabled, useTimeMode, useSetTimeMode } from '@/hooks/useCompany';
import { useRequestTimesheetSubmission } from '@/hooks/useTimesheets';
import { useBackups, downloadBackup } from '@/hooks/useBackups';
import { PageHeader } from '@/components/ui/widgets';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Select } from '@/components/ui/form';
import { InfoTooltip } from '@/components/ui/Tooltip';
import { SkeletonRows } from '@/components/ui/states';
import { PlanAccountSection } from '@/components/settings/PlanAccountSection';
import { LastReminder } from '@/components/settings/LastReminder';
import { PhoneAlerts } from '@/components/PhoneAlerts';
import { LogoUploader } from '@/components/settings/LogoUploader';

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;
const PHONE_RE = /^[+()0-9\s-]{6,20}$/;

const schema = z.object({
  name: z.string().min(2, 'Company name is required'),
  timezone: z.string().min(1, 'Select a timezone'),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  address_line: z.string().optional(),
  city: z.string().optional(),
  postal_code: z.string().optional(),
  phone: z
    .string()
    .optional()
    .refine((v) => !v || PHONE_RE.test(v), 'Enter a valid phone number'),
  auto_submit_day: z.string().optional(),
  auto_submit_hour: z.string().optional(),
  ot_multiplier: z.string().optional(),
  overtime_alert_hours: z.string().optional(),
});
type Values = z.infer<typeof schema>;

export function SettingsPage() {
  const company = useCompany();
  const update = useUpdateCompany();
  const { refresh } = useAuth();
  const requestSubmission = useRequestTimesheetSubmission();
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reminded, setReminded] = useState<number | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const toForm = (c: NonNullable<typeof company.data>): Values => ({
    name: c.name,
    timezone: c.timezone,
    email: c.email ?? '',
    address_line: c.address_line ?? '',
    city: c.city ?? '',
    postal_code: c.postal_code ?? '',
    phone: c.phone ?? '',
    auto_submit_day: c.auto_submit_day?.toString() ?? '',
    auto_submit_hour: c.auto_submit_hour?.toString() ?? '17',
    ot_multiplier: c.ot_multiplier?.toString() ?? '1.5',
    overtime_alert_hours: c.overtime_alert_hours?.toString() ?? '40',
  });

  useEffect(() => {
    if (company.data) reset(toForm(company.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.data, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setSaved(false);
    try {
      await update.mutateAsync({
        name: values.name.trim(),
        timezone: values.timezone,
        email: values.email?.trim() || null,
        address_line: values.address_line?.trim() || null,
        city: values.city?.trim() || null,
        postal_code: values.postal_code?.trim() || null,
        address: values.address_line?.trim() || null,
        phone: values.phone?.trim() || null,
        auto_submit_day: values.auto_submit_day ? Number(values.auto_submit_day) : null,
        auto_submit_hour: values.auto_submit_hour ? Number(values.auto_submit_hour) : null,
        ot_multiplier: values.ot_multiplier ? Number(values.ot_multiplier) : 1.5,
        overtime_alert_hours: values.overtime_alert_hours ? Number(values.overtime_alert_hours) : 40,
      });
      await refresh();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save changes.'));
    }
  });

  const c = company.data;
  const autoDay = watch('auto_submit_day');
  const autoOn = !!autoDay;

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-24">
      <PageHeader title="Company settings" subtitle="Your company profile, how hours are recorded and what the app shows." />

      {company.isLoading || !c ? (
        <Card>
          <CardBody>
            <SkeletonRows rows={6} />
          </CardBody>
        </Card>
      ) : (
        <form onSubmit={onSubmit} noValidate className="mx-auto max-w-3xl">
          {/* ------------------------------------------------ sections */}
          <div className="min-w-0 space-y-5">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}
              </p>
            )}

            <Section id="company" icon={Building2} title="Company">
              <div className="mb-5">
                <LogoUploader
                  logoUrl={c.logo_url}
                  companyName={c.name}
                  onUploaded={(url) =>
                    update.mutate({ ...requiredFields(c), logo_url: url }, { onSuccess: () => void refresh() })
                  }
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label="Company name" htmlFor="name" error={errors.name?.message} required>
                  <Input id="name" invalid={!!errors.name} {...register('name')} />
                </FormField>
                <FormField label="Contact email" htmlFor="email" error={errors.email?.message}>
                  <Input id="email" type="email" invalid={!!errors.email} {...register('email')} />
                </FormField>
                <FormField label="Phone" htmlFor="phone" error={errors.phone?.message}>
                  <Input id="phone" type="tel" invalid={!!errors.phone} {...register('phone')} />
                </FormField>
                <FormField label="Timezone" htmlFor="timezone" error={errors.timezone?.message} required>
                  <Select id="timezone" invalid={!!errors.timezone} {...register('timezone')}>
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Street address" htmlFor="address_line" className="sm:col-span-2">
                  <Input id="address_line" {...register('address_line')} />
                </FormField>
                <FormField label="City" htmlFor="city">
                  <Input id="city" {...register('city')} />
                </FormField>
                <FormField label="Postal code" htmlFor="postal_code">
                  <Input id="postal_code" {...register('postal_code')} />
                </FormField>
              </div>
            </Section>

            <Section id="hours" icon={Clock} title="How employees record hours" tip="Choose one. Employees see only this option on their home screen. Hours already recorded stay as they are. Saves right away.">
              <TimeModeChoice />
            </Section>

            <Section id="timesheets" icon={Send} title="Timesheets" tip="Sends the hours of everybody who worked, on the day and hour you choose. Crew who have not submitted get a reminder 24 hours before, by email and on their phone.">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-navy-50 p-3 text-sm text-ink">
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoOn}
                  aria-label="Auto-submit timesheets"
                  onClick={() => setValue('auto_submit_day', autoOn ? '' : '7', { shouldDirty: true })}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${autoOn ? 'bg-amber-500' : 'bg-navy-200'}`}
                >
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${autoOn ? 'left-6' : 'left-1'}`} />
                </button>
                <span className={autoOn ? '' : 'text-ink-subtle'}>Auto-submit every</span>
                <div className={`flex flex-wrap items-center gap-2 ${autoOn ? '' : 'pointer-events-none opacity-50'}`}>
                  <Select aria-label="Day of week" className="w-auto" disabled={!autoOn} value={autoDay || '7'} onChange={(e) => setValue('auto_submit_day', e.target.value, { shouldDirty: true })}>
                    {WEEKDAYS.slice(1).map((day, i) => (
                      <option key={i + 1} value={i + 1}>{day}</option>
                    ))}
                  </Select>
                  <span>at</span>
                  <Select aria-label="Hour" className="w-auto" disabled={!autoOn} {...register('auto_submit_hour')}>
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {autoOn && (
                <p className="mt-2 text-xs text-ink-muted">
                  {Number(autoDay) <= 3
                    ? `Every ${WEEKDAYS[Number(autoDay)]} it sends last week's hours (Monday to Sunday).`
                    : Number(autoDay) === 7
                      ? "Every Sunday it sends this week's hours (Monday to Sunday)."
                      : `Every ${WEEKDAYS[Number(autoDay)]} it sends this week's hours so far. Work after that hour is not included. Sunday evening or Monday covers the full week.`}
                </p>
              )}
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-ink-muted">Need hours sooner? Remind everybody who has not submitted, by email and on their phone.</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<Bell className="h-4 w-4" />}
                  loading={requestSubmission.isPending}
                  onClick={() => {
                    setReminded(null);
                    requestSubmission.mutate(undefined, { onSuccess: (n) => setReminded(n) });
                  }}
                >
                  Send reminder
                </Button>
              </div>
              {reminded !== null && (
                <p role="status" className="mt-2 text-xs font-medium text-emerald-600">
                  {reminded === 0 ? 'Everybody has already submitted. Nothing to send.' : `Reminder sent to ${reminded} crew member${reminded === 1 ? '' : 's'}.`}
                </p>
              )}
              {requestSubmission.isError && (
                <p role="alert" className="mt-2 text-xs font-medium text-red-600">{errorMessage(requestSubmission.error, 'Could not send reminder.')}</p>
              )}
              <LastReminder />
              <div className="mt-4"><PhoneAlerts variant="row" text="Know right away about hours, chat, inspections, low storage and forgotten clock outs." /></div>
            </Section>

            <Section id="features" icon={LayoutGrid} title="Features" tip="Turn off what your company does not use. It disappears from the menu and the dashboard. Nothing is deleted: turn it back on to see everything again.">
              <FeaturesGrid />
            </Section>

            <BackupsSection />

            {/* ------------------------------------------------ save bar */}
            {(isDirty || saved) && (
              <div className="sticky bottom-[calc(80px+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 rounded-2xl bg-navy-800 px-4 py-3 text-white shadow-pop animate-slide-in lg:bottom-4">
                {saved && !isDirty ? (
                  <span role="status" className="text-sm font-medium text-emerald-300">Changes saved.</span>
                ) : (
                  <>
                    <span className="text-sm font-medium"><span className="sm:hidden">Not saved</span><span className="hidden sm:inline">Unsaved changes</span></span>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => reset(toForm(c))} className="rounded-lg px-2 py-2 text-sm text-navy-200 hover:text-white sm:px-3">
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="whitespace-nowrap rounded-xl bg-amber-500 px-3 py-2 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
                      >
                        {isSubmitting ? 'Saving…' : 'Save changes'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </form>
      )}
      {c && <PlanAccountSection />}
    </div>
  );
}

/** A card with an amber icon tile and a title; `id` lets the side menu scroll to it. */
function Section({ id, icon: Icon, title, tip, children }: { id: string; icon: typeof Clock; title: string; tip?: string; children: React.ReactNode }) {
  return (
    <section id={`settings-${id}`} className="scroll-mt-4 rounded-2xl border border-navy-100 bg-white p-5 shadow-card">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
          <Icon className="h-5 w-5" />
        </span>
        <h2 className="flex items-center gap-1.5 text-base font-semibold text-ink">
          {title}
          {tip && <InfoTooltip text={tip} label={title} />}
        </h2>
      </div>
      {children}
    </section>
  );
}

/** Clock in/out or Add hours: exactly one is active. Saves right away. */
function TimeModeChoice() {
  const mode = useTimeMode();
  const set = useSetTimeMode();
  const shown = set.isPending && set.variables ? set.variables : mode;
  const opts = [
    { id: 'clock' as const, icon: MapPin, title: 'Clock in / Clock out', text: 'Tap in and out, location saved' },
    { id: 'manual' as const, icon: Pencil, title: "Add today's hours", text: 'Type start and end, no location' },
  ];
  return (
    <>
      <div role="radiogroup" aria-label="How employees record hours" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {opts.map((o) => {
          const on = shown === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={set.isPending}
              onClick={() => !on && set.mutate(o.id)}
              className={`relative rounded-2xl border p-4 text-left transition-colors ${on ? 'border-2 border-amber-500 bg-amber-50' : 'border-navy-100 hover:bg-navy-50'}`}
            >
              {on && <CheckCircle2 className="absolute right-3 top-3 h-5 w-5 text-amber-600" />}
              <o.icon className={`h-6 w-6 ${on ? 'text-amber-700' : 'text-ink-subtle'}`} />
              <span className={`mt-3 block text-sm font-semibold ${on ? 'text-amber-950' : 'text-ink'}`}>{o.title}</span>
              <span className={`block text-xs ${on ? 'text-amber-800' : 'text-ink-subtle'}`}>{o.text}</span>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-2 text-xs text-ink-muted">
        {set.isSuccess
          ? <span className="font-medium text-emerald-700">Saved. Your whole crew now uses {shown === 'clock' ? 'Clock in / Clock out' : "Add today's hours"}.</span>
          : 'Changes apply right away for your whole crew. No need to press Save.'}
      </p>
      {set.isError && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{errorMessage(set.error, 'Could not save.')}</p>}
    </>
  );
}

function FeaturesGrid() {
  const company = useCompany();
  const bids = useBidsAccess();
  const setBids = useSetBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const setBender = useSetBenderEnabled();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {bids.included && (
        <FeatureRow
          id="bids-toggle-label"
          icon={Gavel}
          label="Bids"
          description="Bids, walkthroughs, due dates"
          enabled={bids.enabled}
          loading={company.isLoading}
          setEnabled={setBids}
          columnName="bids_enabled"
          migrationHint="Run migration 0043 in Supabase, then try again."
        />
      )}
      <FeatureRow
        id="bender-toggle-label"
        icon={Ruler}
        label="Pipe Bender"
        description="Offsets and saddles"
        enabled={benderEnabled}
        loading={company.isLoading}
        setEnabled={setBender}
        columnName="bender_enabled"
        migrationHint="Run migration 0048 in Supabase, then try again."
      />
    </div>
  );
}

function BackupsSection() {
  const backups = useBackups();
  const [all, setAll] = useState(false);
  const list = backups.data ?? [];
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <section id="settings-backups" className="scroll-mt-4 rounded-2xl border border-navy-100 bg-white p-5 shadow-card">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
          <Database className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink">Data backups</h2>
          <p className="text-xs text-ink-subtle">Auto on the 1st · next {next}</p>
        </div>
        {list.length > 0 ? (
          <Button type="button" variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => downloadBackup(list[0]!)}>
            Download
          </Button>
        ) : (
          !backups.isLoading && <span className="text-xs text-ink-subtle">No backups yet</span>
        )}
      </div>
      {list.length > 1 && (
        <div className="mt-3 border-t border-navy-50 pt-3">
          <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-medium text-navy-600 hover:text-ink">
            {all ? 'Hide older backups' : `Show older backups (${list.length - 1})`}
          </button>
          {all && (
            <ul className="mt-2 divide-y divide-navy-50">
              {list.slice(1).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-sm text-ink">{b.period}</span>
                  <Button type="button" variant="ghost" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => downloadBackup(b)}>
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** One on/off row in the Features card. Saves right away, no Save button. */
function FeatureRow({
  id,
  icon: Icon,
  label,
  description,
  enabled,
  loading,
  setEnabled,
  columnName,
  migrationHint,
}: {
  id: string;
  icon: typeof FileStack | typeof Gavel;
  label: string;
  description: string;
  enabled: boolean;
  loading: boolean;
  setEnabled: ReturnType<typeof useSetBidsEnabled> | ReturnType<typeof useSetBenderEnabled>;
  columnName: string;
  migrationHint: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const on = setEnabled.isPending && setEnabled.variables !== undefined ? setEnabled.variables : enabled;

  const toggle = () => {
    setError(null);
    setEnabled.mutate(!on, {
      onError: (err) => {
        const msg = errorMessage(err, 'Could not save.');
        setError(new RegExp(columnName, 'i').test(msg) ? `The database is not updated yet. ${migrationHint}` : msg);
      },
    });
  };

  return (
    <div className="rounded-2xl border border-navy-100 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Icon className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
          <div className="min-w-0">
            <p id={id} className="text-sm font-semibold text-ink">{label}</p>
            <p className="text-xs text-ink-subtle">{description}</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={id}
          disabled={loading || setEnabled.isPending}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-amber-500' : 'bg-navy-200'}`}
        >
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-6' : 'left-1'}`} />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function requiredFields(company: { name: string; timezone: string; address: string | null; phone: string | null }) {
  return { name: company.name, timezone: company.timezone, address: company.address, phone: company.phone };
}
