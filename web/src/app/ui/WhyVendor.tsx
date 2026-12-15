import type { Org } from '../../lib/api';

/** Page 2 of a quotation: "Why <company>" from the vendor's company page (prototype Decide / Quotation). */
export function WhyVendor({ org }: { org: Pick<Org, 'name' | 'city' | 'profile'> }) {
  const p = org.profile ?? {};
  const has = (a?: unknown[]) => Array.isArray(a) && a.length > 0;
  const empty = !p.about && !has(p.stats) && !has(p.certifications) && !has(p.products) && !has(p.differentiators) && !has(p.projects) && !p.warranty && !p.safety;
  return (
    <div className="why">
      <h2 className="disp" style={{ fontSize: 30, margin: 0 }}>
        Why {org.name.replace(/\.$/, '')}.
      </h2>
      {empty && <p className="muted">{org.name} hasn’t written their company page yet.</p>}
      {p.about && <p className="why__about">{p.about}</p>}
      {has(p.stats) && (
        <div className="why__stats">
          {p.stats!.map((s, i) => (
            <div key={i} className="stat">
              <b>{s.value}</b>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
      {(has(p.certifications) || has(p.products)) && (
        <div className="why__two">
          {has(p.certifications) && (
            <div>
              <p className="why__h">Certifications</p>
              <ul className="ulist">
                {p.certifications!.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {has(p.products) && (
            <div>
              <p className="why__h">What we supply</p>
              <ul className="ulist">
                {p.products!.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {has(p.differentiators) && (
        <div>
          <p className="why__h">Why teams pick us</p>
          <div className="why__diff">
            {p.differentiators!.map((d, i) => (
              <div key={i}>
                <b>{d.title}</b>
                {d.text}
              </div>
            ))}
          </div>
        </div>
      )}
      {has(p.projects) && (
        <div>
          <p className="why__h">Similar projects we’ve delivered</p>
          <div className="why__proj">
            {p.projects!.map((x, i) => (
              <div key={i}>
                <b>{x.name}</b>
                <span className="small muted">
                  {[x.year, x.scope].filter(Boolean).join(' · ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {(p.warranty || p.safety) && (
        <div className="why__two">
          {p.warranty && (
            <div>
              <p className="why__h">Warranty</p>
              <p className="small">{p.warranty}</p>
            </div>
          )}
          {p.safety && (
            <div>
              <p className="why__h">Safety</p>
              <p className="small">{p.safety}</p>
            </div>
          )}
        </div>
      )}
      {org.city && <p className="small muted">{org.name} · {org.city}</p>}
    </div>
  );
}
