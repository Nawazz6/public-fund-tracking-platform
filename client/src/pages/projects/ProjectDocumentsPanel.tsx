import { AlertCircle, FileStack, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { EvidenceUploadZone } from '@/components/shared/EvidenceUploadZone';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { extractApiError } from '@/services/api';
import { documentService } from '@/services/documentService';
import {
  DOCUMENT_ENTITY_LABELS,
  type DocumentEntityType,
  type DocumentRecord,
} from '@/types/document';
import type { Project } from '@/types/project';

interface ProjectDocumentsPanelProps {
  project: Project;
  onFeedback?: (message: string) => void;
  /** Hide the upload area where another form handles uploads. */
  readOnly?: boolean;
}

type EntityFilter = 'ALL' | DocumentEntityType;

function resolveUploadEntityType(
  role: string | undefined,
  userId: string | undefined,
  project: Project,
): DocumentEntityType | null {
  if (role === 'CONTRACTOR' && project.status === 'Active') {
    return 'FUND_RELEASE_EVIDENCE';
  }
  if (
    role === 'DEPARTMENT_OFFICER' &&
    project.status === 'Active' &&
    project.assigned_officer_id === userId
  ) {
    return 'OFFICER_REPORT';
  }
  if (role === 'AUDITOR') {
    return 'AUDIT_REPORT';
  }
  return null;
}

export function ProjectDocumentsPanel({
  project,
  onFeedback,
  readOnly = false,
}: ProjectDocumentsPanelProps) {
  const { user } = useAuth();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState<EntityFilter>('ALL');
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  const reqVersionRef = useRef(0);
  const projectIdRef = useRef(project.id);
  projectIdRef.current = project.id;
  const entityFilterRef = useRef<EntityFilter>(entityFilter);
  entityFilterRef.current = entityFilter;

  const uploadEntityType = readOnly
    ? null
    : resolveUploadEntityType(user?.role, user?.id, project);

  const fetchDocuments = useCallback(
    async (options?: { silent?: boolean; projectId?: string; filter?: EntityFilter }) => {
      const version = reqVersionRef.current + 1;
      reqVersionRef.current = version;
      const targetProjectId = options?.projectId ?? projectIdRef.current;
      const targetFilter = options?.filter ?? entityFilterRef.current;
      if (!options?.silent) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const response = await documentService.listByProject(
          targetProjectId,
          targetFilter === 'ALL' ? undefined : targetFilter,
        );
        if (
          reqVersionRef.current !== version ||
          projectIdRef.current !== targetProjectId ||
          entityFilterRef.current !== targetFilter
        ) {
          return;
        }
        setDocuments(response.items);
      } catch (error) {
        if (
          reqVersionRef.current !== version ||
          projectIdRef.current !== targetProjectId ||
          entityFilterRef.current !== targetFilter
        ) {
          return;
        }
        const parsed = extractApiError(error, 'Failed to load project evidence documents.');
        setLoadError(parsed.message);
      } finally {
        if (
          reqVersionRef.current === version &&
          projectIdRef.current === targetProjectId &&
          entityFilterRef.current === targetFilter
        ) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void fetchDocuments({ projectId: project.id, filter: entityFilter });
    return () => {
      reqVersionRef.current += 1;
    };
  }, [project.id, entityFilter, fetchDocuments]);

  function handleUploaded(doc: DocumentRecord) {
    if (doc.project_id !== null && doc.project_id !== projectIdRef.current) {
      return;
    }

    onFeedback?.(`Uploaded "${doc.file_name}" (CID ${doc.ipfs_cid.slice(0, 14)}…).`);
    const currentFilter = entityFilterRef.current;

    if (currentFilter === 'ALL' || currentFilter === doc.entity_type) {
      reqVersionRef.current += 1;
      setDocuments((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)]);
      void fetchDocuments({
        silent: true,
        projectId: projectIdRef.current,
        filter: currentFilter,
      });
    } else {
      reqVersionRef.current += 1;
      setEntityFilter('ALL');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {uploadEntityType ? (
        <Card>
          <CardHeader>
            <CardTitle>Upload {DOCUMENT_ENTITY_LABELS[uploadEntityType].toLowerCase()}</CardTitle>
            <CardDescription>
              Pin invoices, site photographs, inspection reports, or audit records (PDF, JPEG, or
              PNG up to 15 MB) and obtain a content identifier (CID).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EvidenceUploadZone
              entityType={uploadEntityType}
              projectId={project.id}
              entityId={project.id}
              onUploaded={handleUploaded}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Project evidence &amp; documents</CardTitle>
            <CardDescription>
              Content-addressed documents anchored via IPFS for fund release verification and
              audits.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={entityFilter}
              onValueChange={(value) => setEntityFilter(value as EntityFilter)}
            >
              <SelectTrigger className="w-[210px]" aria-label="Filter documents by type">
                <SelectValue placeholder="All document types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All document types</SelectItem>
                <SelectItem value="FUND_RELEASE_EVIDENCE">Fund release evidence</SelectItem>
                <SelectItem value="OFFICER_REPORT">Officer inspection reports</SelectItem>
                <SelectItem value="AUDIT_REPORT">Audit reports</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void fetchDocuments()}
              disabled={loading}
            >
              <RefreshCw
                className={loading ? 'size-3.5 animate-spin' : 'size-3.5'}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {loadError ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{loadError}</p>
              <Button variant="secondary" size="sm" onClick={() => void fetchDocuments()}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true">
              <Skeleton className="h-36 w-full rounded-lg" />
              <Skeleton className="h-36 w-full rounded-lg" />
            </div>
          ) : documents.length === 0 ? (
            <EmptyState
              icon={FileStack}
              title="No evidence documents yet"
              description={
                entityFilter !== 'ALL'
                  ? 'No uploaded files match the selected document category.'
                  : uploadEntityType
                    ? 'Upload a PDF, JPEG, or PNG file above to generate its IPFS CID.'
                    : 'Contractor evidence, Officer inspection reports, and Auditor reports uploaded for this project will appear here.'
              }
              action={
                entityFilter !== 'ALL' ? (
                  <Button variant="secondary" size="sm" onClick={() => setEntityFilter('ALL')}>
                    Show all types
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {documents.map((doc) => (
                <EvidenceCard key={doc.id} document={doc} onPreview={setPreviewDoc} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <DocumentPreviewModal
        document={previewDoc}
        open={Boolean(previewDoc)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPreviewDoc(null);
        }}
      />
    </div>
  );
}
