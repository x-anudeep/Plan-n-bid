import { useState, type ReactNode } from 'react';
import { getDocumentUrl, type ProjectDocument } from '../../lib/api';
import { errorMessage } from './components';
import { formatBytes, formatDate } from './format';
import { StatusTag } from './StatusTag';
import './ui.css';

type Props = {
  docs: ProjectDocument[];
  /** Drafts only (the database refuses otherwise). */
  onDelete?: (doc: ProjectDocument) => void;
  /** Extra controls per document (Phase 6: start/retry the plan reader). */
  extra?: (doc: ProjectDocument) => ReactNode;
  showExtraction?: boolean;
  busyId?: string | null;
  empty?: string;
};

/** Plan documents with signed download links (valid 5 minutes, made on click). */
export function DocumentList({ docs, onDelete, extra, showExtraction = true, busyId, empty = 'No files yet.' }: Props) {
  const [error, setError] = useState<string | null>(null);

  async function open(doc: ProjectDocument) {
    setError(null);
    // Open the tab first (pop-up blockers allow it only during the click), then point it at the signed URL.
    const tab = window.open('', '_blank');
    try {
      const url = await getDocumentUrl(doc.storage_path);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setError(errorMessage(e));
    }
  }

  if (!docs.length) return <p className="muted small">{empty}</p>;
  return (
    <div>
      <ul className="docs" aria-label="Files">
        {docs.map((d) => (
          <li key={d.id}>
            <span className="grow">
              <button type="button" className="linkish name" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => void open(d)}>
                {d.name}
              </button>
              <span className="small muted" style={{ display: 'block' }}>
                {d.kind === 'required' ? 'Main plans' : 'Supporting file'} · {formatBytes(d.size_bytes)} · {formatDate(d.created_at)}
              </span>
            </span>
            {showExtraction && d.extraction_status !== 'none' && <StatusTag kind="extraction" status={d.extraction_status} />}
            {extra?.(d)}
            {onDelete && (
              <button type="button" className="btn ghost" disabled={busyId === d.id} onClick={() => onDelete(d)} aria-label={`Remove ${d.name}`}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
