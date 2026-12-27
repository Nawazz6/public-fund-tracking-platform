import { AlertCircle, Info, Loader2, UploadCloud } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { formatFileSize } from '@/lib/format';
import { cn } from '@/lib/utils';
import { extractApiError } from '@/services/api';
import { documentService } from '@/services/documentService';
import {
  ALLOWED_DOCUMENT_ACCEPT,
  ALLOWED_DOCUMENT_MIME_TYPES,
  DOCUMENT_ENTITY_LABELS,
  IPFS_PRIVACY_NOTICE,
  MAX_DOCUMENT_SIZE_BYTES,
  type DocumentEntityType,
  type DocumentRecord,
} from '@/types/document';

interface EvidenceUploadZoneProps {
  entityType: DocumentEntityType;
  projectId?: string | null;
  entityId?: string | null;
  onUploaded: (document: DocumentRecord) => void;
  disabled?: boolean;
  label?: string;
  helperText?: string;
  className?: string;
}

function validateClientFile(file: File): string | null {
  const mime = file.type.toLowerCase();
  const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const isAllowed = (ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(normalizedMime);
  if (!isAllowed) {
    return 'Only PDF, JPEG, and PNG files are allowed.';
  }
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return `File exceeds the 15 MB limit (${formatFileSize(file.size)} selected).`;
  }
  return null;
}

export function EvidenceUploadZone({
  entityType,
  projectId = null,
  entityId = null,
  onUploaded,
  disabled = false,
  label,
  helperText,
  className,
}: EvidenceUploadZoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDisabled = disabled || uploading;

  async function processFile(file: File | undefined) {
    if (!file || isDisabled) return;

    const validationError = validateClientFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const uploaded = await documentService.upload({
        file,
        entity_type: entityType,
        project_id: projectId,
        entity_id: entityId,
      });
      onUploaded(uploaded);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to upload document.');
      setError(parsed.message);
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    void processFile(file);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!isDisabled) {
      setDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (isDisabled) return;
    const file = event.dataTransfer.files?.[0];
    void processFile(file);
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-7 text-center transition-colors',
          dragging
            ? 'border-accent bg-accent/5'
            : 'border-border bg-muted/20 hover:border-muted-foreground/40',
          isDisabled && 'opacity-70',
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={ALLOWED_DOCUMENT_ACCEPT}
          onChange={handleInputChange}
          disabled={isDisabled}
          className="sr-only"
          aria-label={label ?? `Upload ${DOCUMENT_ENTITY_LABELS[entityType]}`}
        />

        <div className="flex size-10 items-center justify-center rounded-md border bg-card text-muted-foreground">
          {uploading ? (
            <Loader2 className="size-5 animate-spin text-accent" aria-hidden="true" />
          ) : (
            <UploadCloud className="size-5" aria-hidden="true" />
          )}
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-foreground">
            {uploading
              ? 'Uploading evidence and anchoring CID…'
              : (label ?? `Upload ${DOCUMENT_ENTITY_LABELS[entityType].toLowerCase()}`)}
          </p>
          <p className="text-xs text-muted-foreground">
            {helperText ?? 'Drag and drop a PDF, JPEG, or PNG file here, or browse (max 15 MB).'}
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isDisabled}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? 'Uploading…' : 'Choose file'}
        </Button>
      </div>

      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{IPFS_PRIVACY_NOTICE}</span>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
