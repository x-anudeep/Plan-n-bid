import { useId, useRef, useState } from 'react';
import { formatBytes } from './format';
import './ui.css';

/** The storage bucket's limit (migration: file_size_limit 52428800). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const PLAN_ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';

type Props = {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  hint?: string;
};

/** Drop zone + "choose files" (handoff PortalRequest "Drawings"). Rejects types and sizes the bucket won't take. */
export function FileDrop({ onFiles, disabled, hint = 'PDF or images, up to 50 MB each. Full drawing sets are fine.' }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function take(list: FileList | null) {
    const files = Array.from(list ?? []);
    const accepted = PLAN_ACCEPT.split(',');
    const bad = files.filter((f) => !accepted.includes(f.type));
    const big = files.filter((f) => f.size > MAX_FILE_BYTES);
    const ok = files.filter((f) => !bad.includes(f) && !big.includes(f));
    const problems = [
      bad.length ? `${bad.map((f) => f.name).join(', ')}: only PDF, PNG, JPEG or WebP.` : '',
      big.length ? `${big.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ')}: larger than 50 MB.` : '',
    ].filter(Boolean);
    setError(problems.length ? problems.join(' ') : null);
    if (ok.length) onFiles(ok);
  }

  return (
    <div>
      <div
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) take(e.dataTransfer.files);
        }}
      >
        <p style={{ margin: 0 }}>
          Drop files here, or{' '}
          <button type="button" className="linkish" disabled={disabled} onClick={() => input.current?.click()}>
            choose files
          </button>
        </p>
        <p className="small muted" style={{ margin: '6px 0 0' }} id={`${id}-hint`}>
          {hint}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={PLAN_ACCEPT}
          className="vh"
          aria-label="Choose files"
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {error && (
        <p className="error-text small" role="alert" style={{ margin: '8px 0 0' }}>
          {error}
        </p>
      )}
    </div>
  );
}
