import { formatMoney } from '@/lib/money';
import { useState, useMemo } from 'react';
import { Plus, Trash2, Download, Image as ImageIcon, ChevronDown, FileText } from 'lucide-react';
import { formatDate } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useMaterials, useMaterialCostsByJobSite, useDeleteMaterial } from '@/hooks/useMaterials';
import { useJobSiteOptions } from '@/hooks/useJobSites';
import { useBidsEnabled } from '@/hooks/useCompany';
import { PageHeader, Avatar } from '@/components/ui/widgets';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/states';
import { AddMaterialModal } from '@/components/forms/AddMaterialModal';
import { ScanReceiptModal } from '@/components/forms/ScanReceiptModal';
import { Receipt } from 'lucide-react';
import { ImageLightbox } from '@/components/chat/ImageLightbox';

export function MaterialsPage() {
  const { timezone } = useCompanyContext();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState('');
  const [openSite, setOpenSite] = useState<string | null>(null);
  const materials = useMaterials();
  const costsRaw = useMaterialCostsByJobSite();
  // The cost list also contains projects that are still bids. Keep them apart so the count
  // matches Dashboard / Job Sites ("6 job sites + 3 bids") and let the owner filter.
  const siteOptions = useJobSiteOptions();
  const realSiteIds = useMemo(() => new Set((siteOptions.data ?? []).map((s) => s.id)), [siteOptions.data]);
  const isBid = (id: string) => !!siteOptions.data && !realSiteIds.has(id);
  const [siteKind, setSiteKind] = useState<'all' | 'sites' | 'bids'>('all');
  const bidsEnabled = useBidsEnabled();
  const costRows = bidsEnabled ? costsRaw.data : costsRaw.data?.filter((r) => !isBid(r.job_site_id));
  const allCostRows = costRows ?? [];
  const siteCount = allCostRows.filter((r) => !isBid(r.job_site_id)).length;
  const bidCount = allCostRows.length - siteCount;
  const costs = {
    ...costsRaw,
    data: costRows?.filter((r) => (siteKind === 'all' ? true : siteKind === 'bids' ? isBid(r.job_site_id) : !isBid(r.job_site_id))),
  };
  const deleteMaterial = useDeleteMaterial();

  const handleViewPhoto = (photoUrl: string | null) => {
    if (photoUrl) {
      setLightboxSrc(photoUrl);
      setLightboxOpen(true);
    }
  };

  const handleDelete = async (materialId: string) => {
    if (confirm('Delete this material?')) {
      try {
        await deleteMaterial.mutateAsync(materialId);
      } catch (e) {
        alert(e instanceof Error ? e.message : 'Could not delete.');
      }
    }
  };

  const totalCost = useMemo(
    () => {
      if (!costsRaw.data || !Array.isArray(costsRaw.data)) return 0;
      return costsRaw.data.reduce((sum, site) => sum + (site.total_cost || 0), 0);
    },
    [costsRaw.data],
  );

  return (
    <div className="pb-24">
      <PageHeader
        title="Materials"
        subtitle="Track supplies and equipment used on job sites."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" icon={<Receipt className="h-4 w-4" />} onClick={() => setScanOpen(true)}>
              Scan receipt
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setAddModalOpen(true)}
              className="lg:inline-flex hidden"
            >
              Add Material
            </Button>
          </div>
        }
      />

      {/* Cost Summary */}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <CardBody>
            <p className="text-xs uppercase tracking-wide text-ink-subtle">Total Cost</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{formatMoney(totalCost)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs uppercase tracking-wide text-ink-subtle">Materials</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{materials.data?.length || 0}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs uppercase tracking-wide text-ink-subtle">Job Sites</p>
            <p className="mt-2 text-2xl font-semibold text-ink">
              {siteCount}
              {bidCount > 0 && <span className="ml-1.5 text-base font-medium text-ink-muted">+ {bidCount} bid{bidCount === 1 ? '' : 's'}</span>}
            </p>
          </CardBody>
        </Card>
      </div>

      {/* Costs by Job Site */}
      {allCostRows.length > 0 && (
        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-ink">Cost Summary by Job Site</h2>
            {bidCount > 0 && (
              <div className="flex gap-1.5" role="group" aria-label="Show">
                {([['all', 'All'], ['sites', `Job sites (${siteCount})`], ['bids', `Bids (${bidCount})`]] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={siteKind === k}
                    onClick={() => setSiteKind(k)}
                    className={'rounded-full px-3 py-1 text-xs font-semibold transition-colors ' + (siteKind === k ? 'bg-navy-900 text-white' : 'bg-white text-ink-muted hover:bg-navy-100')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-2">
            {(costs.data ?? []).map((site) => {
              const isOpen = openSite === site.job_site_id;
              return (
                <Card key={site.job_site_id}>
                  <button
                    type="button"
                    onClick={() => setOpenSite(isOpen ? null : site.job_site_id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
                  >
                    <div>
                      <p className="font-medium text-ink">
                        {site.job_site_name}
                        {isBid(site.job_site_id) && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Bid</span>}
                      </p>
                      <p className="text-sm text-ink-muted">{site.material_count} materials</p>
                    </div>
                    <span className="flex items-center gap-3">
                      <span className="text-xl font-semibold text-ink">{formatMoney(site.total_cost)}</span>
                      <ChevronDown className={`h-5 w-5 text-ink-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {isOpen && (
                    <SiteMaterials
                      items={(materials.data ?? []).filter((m) => m.job_site_id === site.job_site_id)}
                      timezone={timezone}
                      onPhoto={handleViewPhoto}
                      onDelete={handleDelete}
                    />
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Materials List */}
      <h2 className="mb-3 text-lg font-semibold text-ink">All Materials</h2>
      {!materials.data || materials.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Plus}
            title="No materials yet"
            description="Start tracking materials by adding your first entry."
            action={
              <Button
                variant="primary"
                icon={<Plus className="h-4 w-4" />}
                onClick={() => setAddModalOpen(true)}
              >
                Add Material
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {materials.data.map((m) => (
              <Card key={m.id}>
                <CardBody className="space-y-3">
                  <div className="flex items-start gap-3">
                    {m.photo_url ? (
                      <button
                        onClick={() => handleViewPhoto(m.photo_url)}
                        className="shrink-0 overflow-hidden rounded-lg hover:opacity-80"
                      >
                        <img
                          src={m.photo_url}
                          alt={m.name}
                          className="h-16 w-16 object-cover"
                        />
                      </button>
                    ) : (
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-navy-100">
                        <ImageIcon className="h-6 w-6 text-ink-subtle" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-ink">{m.name}</p>
                          <p className="text-sm text-ink-muted">{m.category_name}</p>
                        </div>
                        {m.price && (
                          <p className="shrink-0 text-lg font-semibold text-ink">
                            ${(m.price * m.quantity).toFixed(2)}
                          </p>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-ink-muted">
                        <span>{m.quantity} {m.unit}</span>
                        {m.price && <span>@ ${m.price.toFixed(2)}</span>}
                        <span>•</span>
                        <span>{formatDate(m.created_at, timezone)}</span>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <Avatar name={m.profile?.full_name || 'Unknown'} size="sm" />
                        <span className="text-xs text-ink-muted">{m.profile?.full_name}</span>
                      </div>
                    </div>
                  </div>
                  {m.description && (
                    <p className="text-sm text-ink-muted italic">"{m.description}"</p>
                  )}
                  <div className="flex gap-2 pt-2">
                    {m.receipt_url && (
                      <a
                        href={m.receipt_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-volt-600 hover:text-volt-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Receipt
                      </a>
                    )}
                    <button
                      onClick={() => handleDelete(m.id)}
                      disabled={deleteMaterial.isPending}
                      className="ml-auto flex items-center gap-1 text-xs text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        )
      }

      <AddMaterialModal
        open={addModalOpen}
        jobSiteId="" // Default, user will select in modal
        onClose={() => setAddModalOpen(false)}
      />

      <ScanReceiptModal open={scanOpen} onClose={() => setScanOpen(false)} />

      {lightboxOpen && (
        <ImageLightbox
          src={lightboxSrc}
          alt="Material photo"
          onClose={() => setLightboxOpen(false)}
        />
      )}

      {/* Mobile FAB Button */}
      <button
        onClick={() => setAddModalOpen(true)}
        className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-volt-500 shadow-lg hover:bg-volt-600 active:scale-95 transition-all lg:hidden"
        aria-label="Add material"
      >
        <Plus className="h-6 w-6 text-navy-900" strokeWidth={2.5} />
      </button>
    </div>
  );
}

type MaterialRow = NonNullable<ReturnType<typeof useMaterials>['data']>[number];

/** One job site's materials, grouped by receipt: the receipt (photo or PDF) and every product on it. */
function SiteMaterials({ items, timezone, onPhoto, onDelete }: {
  items: MaterialRow[]; timezone: string; onPhoto: (url: string | null) => void; onDelete: (id: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, { title: string; receiptUrl: string | null; by: string; date: string; rows: MaterialRow[] }>();
    for (const m of items) {
      const fromReceipt = !!m.receipt_url || (m.description ?? '').startsWith('Receipt');
      const key = fromReceipt ? m.receipt_url ?? m.description ?? m.id : 'manual';
      const g = map.get(key) ?? {
        title: fromReceipt ? (m.description ?? 'Receipt').replace(/^Receipt · /, '') : 'Added by hand',
        receiptUrl: m.receipt_url, by: m.profile?.full_name ?? '', date: m.created_at, rows: [],
      };
      g.rows.push(m);
      map.set(key, g);
    }
    return [...map.values()];
  }, [items]);

  if (!items.length) return <p className="border-t border-navy-100 px-5 py-4 text-sm text-ink-muted">No materials.</p>;

  return (
    <div className="space-y-3 border-t border-navy-100 bg-navy-50/40 px-4 py-4">
      {groups.map((g, gi) => {
        const total = g.rows.reduce((a, m) => a + (m.price ?? 0) * m.quantity, 0);
        const isPdf = /\.pdf($|\?)/i.test(g.receiptUrl ?? '');
        return (
          <div key={gi} className="rounded-xl border border-navy-100 bg-white">
            <div className="flex flex-wrap items-start gap-3 p-3">
              {g.receiptUrl ? (
                isPdf ? (
                  <a href={g.receiptUrl} target="_blank" rel="noopener noreferrer" className="flex h-20 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-navy-100 text-xs font-medium text-ink hover:bg-navy-200">
                    <FileText className="h-6 w-6" /> PDF
                  </a>
                ) : (
                  <button type="button" onClick={() => onPhoto(g.receiptUrl)} className="shrink-0 overflow-hidden rounded-lg ring-1 ring-navy-100 hover:opacity-80" aria-label="View receipt">
                    <img src={g.receiptUrl} alt="Receipt" className="h-20 w-16 object-cover" />
                  </button>
                )
              ) : (
                <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg bg-navy-100">
                  <ImageIcon className="h-6 w-6 text-ink-subtle" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{g.title}</p>
                <p className="text-xs text-ink-muted">{g.rows.length} products · {g.by}{g.by ? ' · ' : ''}{formatDate(g.date, timezone)}</p>
                {g.receiptUrl && (
                  <button type="button" onClick={() => (isPdf ? window.open(g.receiptUrl!, '_blank') : onPhoto(g.receiptUrl))} className="mt-1 flex items-center gap-1 text-xs font-medium text-volt-700 hover:underline">
                    <Download className="h-3.5 w-3.5" /> View receipt
                  </button>
                )}
              </div>
              <p className="shrink-0 text-lg font-semibold text-ink">{formatMoney(total)}</p>
            </div>
            <div className="divide-y divide-navy-100 border-t border-navy-100">
              {g.rows.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  {m.photo_url && (
                    <button type="button" onClick={() => onPhoto(m.photo_url)} className="shrink-0 overflow-hidden rounded" aria-label="View photo">
                      <img src={m.photo_url} alt="" className="h-8 w-8 object-cover" />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-ink">{m.name}</p>
                    <p className="text-xs text-ink-muted">{m.category_name} · {m.quantity} {m.unit}{m.price ? ` @ $${m.price.toFixed(2)}` : ''}</p>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">{m.price ? `$${(m.price * m.quantity).toFixed(2)}` : '—'}</span>
                  <button type="button" onClick={() => onDelete(m.id)} className="shrink-0 rounded p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-600" aria-label="Delete">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
