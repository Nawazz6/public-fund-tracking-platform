import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  Info,
  Loader2,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate, formatFileSize, truncateHex } from '@/lib/format';
import { extractApiError } from '@/services/api';
import { documentService } from '@/services/documentService';
import {
  DOCUMENT_ENTITY_LABELS,
  IPFS_PRIVACY_NOTICE,
  type DocumentRecord,
} from '@/types/document';

interface EvidenceCardProps {
  document: DocumentRecord;
  onPreview: (document: DocumentRecord) => void;
  onRemove?: (document: DocumentRecord) => void;
}

export function EvidenceCard({ document: doc, onPreview, onRemove }: EvidenceCardProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const isPdf = doc.mime_type === 'application/pdf';
  const Icon = isPdf ? FileText : FileImage;

  async function handleCopyCid() {
    try {
      await navigator.clipboard.writeText(doc.ipfs_cid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  }

  async function handleLocalDownload() {
    setDownloading(true);
    setDownloadError(null);
    try {
      const blob = await documentService.fetchLocalFileBlob(doc.id);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = doc.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      const parsed = extractApiError(error, 'Unable to download document.');
      setDownloadError(parsed.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-muted-foreground/30">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-subtle">
            <Icon className="size-4" aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-sm font-medium text-foreground" title={doc.file_name}>
              {doc.file_name}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <span>{isPdf ? 'PDF' : doc.mime_type === 'image/png' ? 'PNG' : 'JPEG'}</span>
              <span>·</span>
              <span>{formatFileSize(doc.file_size_bytes)}</span>
              <span>·</span>
              <span>{formatDate(doc.created_at)}</span>
              {doc.uploader ? (
                <>
                  <span>·</span>
                  <span>{doc.uploader.full_name}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <Badge variant="outline" className="shrink-0">
          {DOCUMENT_ENTITY_LABELS[doc.entity_type]}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs text-muted-foreground">CID</span>
          <code
            className="truncate font-mono text-xs text-foreground"
            title={doc.ipfs_cid}
          >
            {truncateHex(doc.ipfs_cid, 12, 8)}
          </code>
          <button
            type="button"
            onClick={() => void handleCopyCid()}
            aria-label={`Copy IPFS CID for ${doc.file_name}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-success" aria-hidden="true" />
                <span className="text-success">Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        <Badge variant={doc.storage_mode === 'pinata' ? 'success' : 'neutral'}>
          {doc.storage_mode === 'pinata' ? 'Pinata IPFS' : 'Local IPFS'}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden="true" />
          {doc.privacy_notice || IPFS_PRIVACY_NOTICE}
        </span>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onPreview(doc)}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            Preview
          </Button>

          {doc.storage_mode === 'pinata' ? (
            <Button variant="ghost" size="sm" asChild>
              <a
                href={doc.gateway_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${doc.file_name} on IPFS gateway`}
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Gateway
              </a>
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={downloading}
              onClick={() => void handleLocalDownload()}
            >
              {downloading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-3.5" aria-hidden="true" />
              )}
              Download
            </Button>
          )}

          {onRemove ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onRemove(doc)}
              className="text-danger hover:text-danger"
            >
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {downloadError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      ) : null}
    </div>
  );
}
