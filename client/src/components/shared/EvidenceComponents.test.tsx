import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { EvidenceUploadZone } from '@/components/shared/EvidenceUploadZone';
import { documentService } from '@/services/documentService';
import {
  IPFS_PRIVACY_NOTICE,
  MAX_DOCUMENT_SIZE_BYTES,
  type DocumentRecord,
} from '@/types/document';

vi.mock('@/services/documentService', () => ({
  documentService: {
    upload: vi.fn(),
    getById: vi.fn(),
    listByProject: vi.fn(),
    fetchLocalFileBlob: vi.fn(),
  },
}));

const SAMPLE_DOC: DocumentRecord = {
  id: 'doc-1',
  project_id: 'proj-1',
  entity_type: 'FUND_RELEASE_EVIDENCE',
  entity_id: 'proj-1',
  file_name: 'milestone_invoice_01.pdf',
  file_size_bytes: 245_760,
  mime_type: 'application/pdf',
  ipfs_cid: 'bafybeilocal1234567890abcdef1234567890abcdef1234567890',
  storage_mode: 'local',
  gateway_url: '/api/v1/documents/doc-1/file',
  fallback_gateway_url: '/api/v1/documents/doc-1/file',
  privacy_notice: IPFS_PRIVACY_NOTICE,
  uploaded_by: 'user-1',
  uploader: { id: 'user-1', full_name: 'Apex Infra', email: 'contractor@publicfunds.local' },
  created_at: '2026-06-15T10:00:00Z',
};

describe('Phase 11 Evidence & IPFS UI components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates file MIME type and 15 MB ceiling before uploading valid PDFs', async () => {
    const onUploaded = vi.fn();
    vi.mocked(documentService.upload).mockResolvedValue(SAMPLE_DOC);

    render(
      <EvidenceUploadZone
        entityType="FUND_RELEASE_EVIDENCE"
        projectId="proj-1"
        onUploaded={onUploaded}
      />,
    );

    expect(screen.getByText(IPFS_PRIVACY_NOTICE)).toBeInTheDocument();

    const input = screen.getByLabelText(/Upload Fund release evidence/i);

    // 1. Disallowed MIME type rejected client-side
    const webpFile = new File(['abc'], 'photo.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [webpFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Only PDF, JPEG, and PNG/i);
    expect(documentService.upload).not.toHaveBeenCalled();

    // 2. Oversized file (>15 MB) rejected client-side
    const hugeFile = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(hugeFile, 'size', { value: MAX_DOCUMENT_SIZE_BYTES + 1 });
    fireEvent.change(input, { target: { files: [hugeFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/15 MB limit/i);
    expect(documentService.upload).not.toHaveBeenCalled();

    // 3. Valid PDF uploads cleanly and fires callback
    const validPdf = new File(['%PDF-1.4\n'], 'milestone_invoice_01.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [validPdf] } });

    await waitFor(() => expect(documentService.upload).toHaveBeenCalledTimes(1));
    expect(onUploaded).toHaveBeenCalledWith(SAMPLE_DOC);
  });

  it('renders EvidenceCard with truncated CID, privacy notice, and preview trigger', () => {
    const onPreview = vi.fn();
    render(<EvidenceCard document={SAMPLE_DOC} onPreview={onPreview} />);

    expect(screen.getByText('milestone_invoice_01.pdf')).toBeInTheDocument();
    expect(screen.getByText('240 KB')).toBeInTheDocument();
    expect(screen.getByText('Local IPFS')).toBeInTheDocument();
    expect(screen.getByText(IPFS_PRIVACY_NOTICE)).toBeInTheDocument();
    expect(screen.getByText(/bafybeilocal…/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    expect(onPreview).toHaveBeenCalledWith(SAMPLE_DOC);
  });

  it('fetches authenticated blob in DocumentPreviewModal for local-mode PDFs', async () => {
    const blob = new Blob(['%PDF-1.4\n'], { type: 'application/pdf' });
    vi.mocked(documentService.fetchLocalFileBlob).mockResolvedValue(blob);

    const origCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const origRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjSpy = vi.fn().mockReturnValue('blob:local-pdf-preview');
    const revokeObjSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjSpy });

    try {
      const { unmount } = render(
        <DocumentPreviewModal document={SAMPLE_DOC} open={true} onOpenChange={vi.fn()} />,
      );

      await waitFor(() =>
        expect(documentService.fetchLocalFileBlob).toHaveBeenCalledWith('doc-1'),
      );
      const frame = await screen.findByTitle('Preview of milestone_invoice_01.pdf');
      expect(frame).toHaveAttribute('src', 'blob:local-pdf-preview');
      expect(screen.getByText(SAMPLE_DOC.ipfs_cid)).toBeInTheDocument();

      unmount();
      expect(createObjSpy).toHaveBeenCalled();
      expect(revokeObjSpy).toHaveBeenCalledWith('blob:local-pdf-preview');
    } finally {
      if (origCreate) {
        Object.defineProperty(URL, 'createObjectURL', origCreate);
      } else {
        delete (URL as Partial<typeof URL>).createObjectURL;
      }
      if (origRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', origRevoke);
      } else {
        delete (URL as Partial<typeof URL>).revokeObjectURL;
      }
    }
  });
});
