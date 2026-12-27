import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatFileSize } from '@/lib/format';
import { extractApiError } from '@/services/api';
import { documentService } from '@/services/documentService';
import {
  DOCUMENT_ENTITY_LABELS,
  IPFS_PRIVACY_NOTICE,
  type DocumentRecord,
} from '@/types/document';

interface DocumentPreviewModalProps {
  document: DocumentRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DocumentPreviewModal({
  document: doc,
  open,
  onOpenChange,
}: DocumentPreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [useFallbackGateway, setUseFallbackGateway] = useState(false);
  const [copied, setCopied] = useState(false);
  const reqVersionRef = useRef(0);

  const loadLocalBlob = useCallback(async (targetDoc: DocumentRecord) => {
    const version = reqVersionRef.current + 1;
    reqVersionRef.current = version;
    setLoading(true);
    setLoadError(null);

    try {
      const blob = await documentService.fetchLocalFileBlob(targetDoc.id);
      if (reqVersionRef.current !== version) return;
      const url = URL.createObjectURL(blob);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      if (reqVersionRef.current !== version) return;
      const parsed = extractApiError(err, 'Unable to load document preview.');
      setLoadError(parsed.message);
    } finally {
      if (reqVersionRef.current === version) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setUseFallbackGateway(false);
    setLoadError(null);

    if (!open || !doc) {
      reqVersionRef.current += 1;
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setLoading(false);
      return;
    }

    if (doc.storage_mode === 'local') {
      void loadLocalBlob(doc);
    } else {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setLoading(false);
    }
  }, [open, doc, loadLocalBlob]);

  useEffect(() => {
    return () => {
      reqVersionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [blobUrl]);

  async function handleCopyCid() {
    if (!doc) return;
    try {
      await navigator.clipboard.writeText(doc.ipfs_cid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  const activeUrl =
    doc?.storage_mode === 'local'
      ? blobUrl
      : doc
        ? useFallbackGateway
          ? doc.fallback_gateway_url
          : doc.gateway_url
        : null;

  const isPdf = doc?.mime_type === 'application/pdf';
  const showLoading =
    loading || (Boolean(open && doc && doc.storage_mode === 'local') && !blobUrl && !loadError);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] max-w-3xl flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="truncate">{doc?.file_name ?? 'Document preview'}</DialogTitle>
            {doc ? (
              <Badge variant="outline">{DOCUMENT_ENTITY_LABELS[doc.entity_type]}</Badge>
            ) : null}
          </div>
          {doc ? (
            <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
              <span>{formatFileSize(doc.file_size_bytes)}</span>
              <span>·</span>
              <span>{formatDate(doc.created_at)}</span>
              {doc.uploader ? (
                <>
                  <span>·</span>
                  <span>Uploaded by {doc.uploader.full_name}</span>
                </>
              ) : null}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {doc ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-xs text-muted-foreground">IPFS CID</span>
              <code className="truncate font-mono text-xs text-foreground">{doc.ipfs_cid}</code>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCid()}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {copied ? (
                <>
                  <Check className="size-3.5 text-success" aria-hidden="true" />
                  <span className="text-success">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="size-3.5" aria-hidden="true" />
                  <span>Copy CID</span>
                </>
              )}
            </button>
          </div>
        ) : null}

        <div className="relative flex h-[58vh] min-h-[360px] max-h-[600px] w-full items-center justify-center overflow-auto rounded-lg border bg-muted/20 p-3">
          {showLoading ? (
            <Skeleton className="h-full w-full rounded-md" />
          ) : loadError ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{loadError}</p>
              {doc?.storage_mode === 'local' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadLocalBlob(doc)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Retry
                </Button>
              ) : null}
            </div>
          ) : activeUrl && doc ? (
            isPdf ? (
              <iframe
                src={activeUrl}
                title={`Preview of ${doc.file_name}`}
                className="h-full w-full rounded border bg-card"
              />
            ) : (
              <img
                src={activeUrl}
                alt={doc.file_name}
                onError={() => {
                  if (doc.storage_mode === 'pinata' && !useFallbackGateway) {
                    setUseFallbackGateway(true);
                  } else {
                    setLoadError('Unable to render image preview from gateway.');
                  }
                }}
                className="max-h-full max-w-full rounded object-contain"
              />
            )
          ) : null}
        </div>

        <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            {doc?.privacy_notice || IPFS_PRIVACY_NOTICE}
          </span>

          <div className="flex items-center justify-end gap-2">
            {doc && activeUrl ? (
              doc.storage_mode === 'pinata' ? (
                <Button variant="secondary" size="sm" asChild>
                  <a href={activeUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    Open gateway
                  </a>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" asChild>
                  <a href={activeUrl} download={doc.file_name}>
                    <Download className="size-3.5" aria-hidden="true" />
                    Download file
                  </a>
                </Button>
              )
            ) : null}
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
