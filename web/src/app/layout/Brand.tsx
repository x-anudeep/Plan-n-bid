import { Link } from 'react-router-dom';

/** qBotica cube + PLAN N BID (front-end prototypes' header), then the user's company. */
export function Brand({ companyName }: { companyName?: string }) {
  return (
    <Link to="/" className="brand" aria-label="qBotica PLAN N BID home">
      <svg className="brand__mark" width="22" height="24" viewBox="0 0 22 24" aria-hidden>
        <path d="M11 1 L20.5 6.2 L11 11.4 L1.5 6.2 Z" fill="#FF7805" />
        <path d="M1 7.6 L10.3 12.8 V23 L1 17.8 Z" fill="#FF7805" />
        <path d="M21 7.6 L11.7 12.8 V23 L21 17.8 Z" fill="#FF7805" />
      </svg>
      <span className="brand__q">qBotica</span>
      <span className="brand__sep" aria-hidden />
      <span className="brand__word">PLAN N BID</span>
      {companyName && <span className="brand__tenant muted">{companyName}</span>}
    </Link>
  );
}
