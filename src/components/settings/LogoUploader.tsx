import { useRef, useState } from 'react';
import { Building2, Camera, Zap } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { errorMessage } from '@/lib/supabase';
import { useUploadCompanyLogo } from '@/hooks/useCompany';
import { useUploadAvatar } from '@/hooks/useProfile';
import { initials } from '@/lib/utils';

const VIEWPORT = 240; // crop preview size, px
const OUTPUT = 320; // exported logo size, px

/** Renders the cropped square from `img` at the current pan/zoom onto a canvas and returns it as a PNG blob. */
function renderCrop(img: HTMLImageElement, zoom: number, offset: { x: number; y: number }): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT;
  canvas.height = OUTPUT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas not supported'));

  const scale = (OUTPUT / VIEWPORT) * zoom;
  const baseFit = Math.max(VIEWPORT / img.naturalWidth, VIEWPORT / img.naturalHeight);
  const drawWidth = img.naturalWidth * baseFit * scale;
  const drawHeight = img.naturalHeight * baseFit * scale;
  const dx = (OUTPUT - drawWidth) / 2 + offset.x * (OUTPUT / VIEWPORT);
  const dy = (OUTPUT - drawHeight) / 2 + offset.y * (OUTPUT / VIEWPORT);

  ctx.drawImage(img, dx, dy, drawWidth, drawHeight);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not export image'))), 'image/png');
  });
}

export function LogoUploader({
  logoUrl,
  companyName,
  onUploaded,
  variant = 'row',
  kind = 'logo',
}: {
  logoUrl: string | null;
  companyName: string;
  onUploaded: (url: string) => void;
  /** 'avatar': a big square logo with a small camera button, for the settings side card. */
  variant?: 'row' | 'avatar' | 'photo';
  /** 'photo' uploads a person's profile photo instead of the company logo. */
  kind?: 'logo' | 'photo';
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origin: { x: number; y: number } } | null>(null);

  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);

  const logoUpload = useUploadCompanyLogo();
  const photoUpload = useUploadAvatar();
  const upload = kind === 'photo' ? photoUpload : logoUpload;

  function handleFile(file: File) {
    setError(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    const reader = new FileReader();
    reader.onload = () => setImageSrc(reader.result as string);
    reader.readAsDataURL(file);
  }

  function onPointerDown(e: React.PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origin: offset };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragRef.current) return;
    const { startX, startY, origin } = dragRef.current;
    setOffset({ x: origin.x + (e.clientX - startX), y: origin.y + (e.clientY - startY) });
  }
  function onPointerUp() {
    dragRef.current = null;
  }

  async function handleSave() {
    if (!imgRef.current) return;
    setError(null);
    try {
      const blob = await renderCrop(imgRef.current, zoom, offset);
      const url = await upload.mutateAsync(blob);
      onUploaded(url);
      setImageSrc(null);
    } catch (err) {
      setError(errorMessage(err, kind === 'photo' ? 'Could not upload photo.' : 'Could not upload logo.'));
    }
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) handleFile(file);
        e.target.value = '';
      }}
    />
  );

  return (
    <>
      {variant === 'photo' ? (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-5">
          <div className="relative h-24 w-24 shrink-0">
            <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-navy-100 text-2xl font-semibold text-navy-600 ring-4 ring-white shadow-card">
              {logoUrl ? (
                <img src={logoUrl} alt={`${companyName} photo`} className="h-full w-full object-cover" />
              ) : (
                initials(companyName)
              )}
            </div>
            <button
              type="button"
              aria-label={logoUrl ? 'Change photo' : 'Add photo'}
              onClick={() => inputRef.current?.click()}
              className="absolute bottom-0 right-0 grid h-9 w-9 place-items-center rounded-full bg-amber-500 text-amber-950 ring-4 ring-white transition-colors hover:bg-amber-400"
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>
          <div className="text-center sm:text-left">
            <Button type="button" variant="secondary" size="sm" icon={<Camera className="h-4 w-4" />} onClick={() => inputRef.current?.click()}>
              {logoUrl ? 'Change photo' : 'Add photo'}
            </Button>
            <p className="mt-1 text-xs text-ink-subtle">JPG or PNG. Your team sees it in chat, schedules and timesheets.</p>
          </div>
          {fileInput}
        </div>
      ) : variant === 'avatar' ? (
        <div className="relative mx-auto h-20 w-20">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-navy-950">
            {logoUrl ? (
              <img src={logoUrl} alt={`${companyName} logo`} className="h-full w-full object-cover" />
            ) : (
              <Zap className="h-10 w-10 text-amber-500" />
            )}
          </div>
          <button
            type="button"
            aria-label={logoUrl ? 'Change logo' : 'Upload logo'}
            title={logoUrl ? 'Change logo' : 'Upload logo'}
            onClick={() => inputRef.current?.click()}
            className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full bg-amber-500 text-amber-950 ring-4 ring-navy-800 transition-colors hover:bg-amber-400"
          >
            <Camera className="h-4 w-4" />
          </button>
          {fileInput}
        </div>
      ) : (
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-navy-100 bg-navy-50">
          {logoUrl ? (
            <img src={logoUrl} alt={`${companyName} logo`} className="h-full w-full object-cover" />
          ) : (
            <Building2 className="h-7 w-7 text-ink-subtle" />
          )}
        </div>
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Camera className="h-4 w-4" />}
            onClick={() => inputRef.current?.click()}
          >
            {logoUrl ? 'Change logo' : 'Upload logo'}
          </Button>
          <p className="mt-1 text-xs text-ink-subtle">PNG or JPG, square works best.</p>
        </div>
        {fileInput}
      </div>
      )}

      <Modal open={!!imageSrc} onClose={() => setImageSrc(null)} title={kind === 'photo' ? 'Adjust photo' : 'Adjust logo'} className="max-w-sm">
        <div className="space-y-4">
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {imageSrc && (
            <div
              className="mx-auto touch-none overflow-hidden rounded-2xl border border-navy-100 bg-navy-50"
              style={{ width: VIEWPORT, height: VIEWPORT }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            >
              <img
                ref={imgRef}
                src={imageSrc}
                alt="Logo preview"
                draggable={false}
                className="h-full w-full select-none object-cover"
                style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
              />
            </div>
          )}
          <div>
            <label htmlFor="logo-zoom" className="block text-xs font-medium text-ink-muted">
              Zoom
            </label>
            <input
              id="logo-zoom"
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full accent-volt-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setImageSrc(null)} disabled={upload.isPending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} loading={upload.isPending}>
              {kind === 'photo' ? 'Save photo' : 'Save logo'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
