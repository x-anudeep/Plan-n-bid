import type { BidRequestStatus, BidStatus, ExtractionStatus, ProjectStatus, ProposalStatus } from '../../lib/api';
import './ui.css';

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Draft',
  submitted: 'Waiting for proposals',
  quoted: 'Proposals in',
  accepted: 'Accepted',
  closed: 'Closed',
};
/** Same words for client and vendor, except where the viewer matters (`viewer`). */
export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  rejected: 'Declined',
  superseded: 'Replaced by a newer version',
  withdrawn: 'Withdrawn',
  revision_requested: 'Revision requested',
};
export const BID_REQUEST_STATUS_LABELS: Record<BidRequestStatus, string> = { open: 'Open', closed: 'Closed', awarded: 'Awarded' };
export const BID_STATUS_LABELS: Record<BidStatus, string> = {
  submitted: 'Submitted',
  accepted: 'Selected',
  rejected: 'Not selected',
  superseded: 'Replaced',
};
export const EXTRACTION_LABELS: Record<ExtractionStatus, string> = {
  none: 'Not read',
  pending: 'Queued',
  processing: 'Reading…',
  done: 'Read',
  failed: 'Read failed',
};

type Props =
  | { kind: 'project'; status: ProjectStatus }
  | { kind: 'proposal'; status: ProposalStatus; viewer?: 'client' | 'vendor' }
  | { kind: 'bidRequest'; status: BidRequestStatus }
  | { kind: 'bid'; status: BidStatus }
  | { kind: 'extraction'; status: ExtractionStatus };

/** Colored pill for any status in the app (reuses the `.stage` pill; colors in ui.css). */
export function StatusTag(props: Props) {
  let label: string;
  let tone: string = props.status;
  switch (props.kind) {
    case 'project':
      label = PROJECT_STATUS_LABELS[props.status];
      break;
    case 'proposal':
      label = props.viewer === 'client' && props.status === 'sent' ? 'Ready for your decision' : PROPOSAL_STATUS_LABELS[props.status];
      if (props.status === 'sent') tone = props.viewer === 'client' ? 'quoted' : 'submitted';
      if (props.status === 'revision_requested') tone = 'quoted';
      break;
    case 'bidRequest':
      label = BID_REQUEST_STATUS_LABELS[props.status];
      if (props.status === 'awarded') tone = 'accepted';
      break;
    case 'bid':
      label = BID_STATUS_LABELS[props.status];
      if (props.status === 'submitted') tone = 'quoted';
      break;
    case 'extraction':
      label = EXTRACTION_LABELS[props.status];
      break;
  }
  return <span className={`stage stage--${tone}`}>{label}</span>;
}
