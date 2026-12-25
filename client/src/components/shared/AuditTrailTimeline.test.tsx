import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AuditTrailEvent } from '@/types/auditTrail';
import { AuditTrailTimeline } from './AuditTrailTimeline';

const sampleEvents: AuditTrailEvent[] = [
  {
    id: 'evt-1',
    event_type: 'ProjectCreated',
    project_id: 'proj-1',
    entity_id: 'proj-1',
    tx_hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
    block_number: 2,
    block_timestamp: '2026-12-25T10:00:00Z',
    log_index: 0,
    event_data: { projectId: 701, totalBudget: 5000000, name: 'Metro Feeder Bridge' },
    indexed_at: '2026-12-25T10:00:02Z',
  },
  {
    id: 'evt-2',
    event_type: 'AuditFindingRecorded',
    project_id: 'proj-1',
    entity_id: 'finding-1',
    tx_hash: '0x2222222222222222222222222222222222222222222222222222222222222222',
    block_number: 8,
    block_timestamp: '2026-12-25T12:00:00Z',
    log_index: 1,
    event_data: {
      projectId: 701,
      findingId: 9001,
      flagId: 0,
      auditorWallet: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
      findingOutcome: 1,
      reportCid: 'QmAuditReport123456',
    },
    indexed_at: '2026-12-25T12:00:02Z',
  },
];

describe('AuditTrailTimeline', () => {
  it('renders chronological blockchain events and expands ledger details on demand', () => {
    render(<AuditTrailTimeline events={sampleEvents} />);

    expect(screen.getByText('Project created')).toBeInTheDocument();
    expect(screen.getByText('Audit finding recorded')).toBeInTheDocument();
    expect(screen.getByText(/Finding #9001 \(Admin escalation\)/i)).toBeInTheDocument();

    // Progressive disclosure: block details hidden until toggled
    expect(screen.queryByText(/Block #8 · Log #1/i)).not.toBeInTheDocument();

    const toggles = screen.getAllByRole('button', { name: /Ledger details/i });
    fireEvent.click(toggles[1]);

    expect(screen.getByText(/Block #8 · Log #1/i)).toBeInTheDocument();
    expect(screen.getByText('QmAuditReport123456')).toBeInTheDocument();
    expect(screen.getByText('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC')).toBeInTheDocument();
  });

  it('renders empty state when no events are indexed', () => {
    render(<AuditTrailTimeline events={[]} />);
    expect(screen.getByText('No blockchain events indexed yet')).toBeInTheDocument();
  });

  it('renders error alert with retry callback when loading fails', () => {
    const onRetry = vi.fn();
    render(
      <AuditTrailTimeline
        events={[]}
        error="Failed to fetch audit trail."
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Failed to fetch audit trail.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
