import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserX,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/hooks/useAuth';
import { CREATABLE_ROLES, ROLES, ROLE_LABELS, WALLET_ROLES, type Role } from '@/lib/roles';
import { adminUserService } from '@/services/adminUserService';
import { extractApiError } from '@/services/api';
import type { AuthUser, UserListParams } from '@/types/auth';

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

const createUserSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
  email: z.string().trim().email('Enter a valid email address.'),
  role: z.enum(['GOVERNMENT_ADMIN', 'DEPARTMENT_OFFICER', 'CONTRACTOR', 'AUDITOR']),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(72, 'Password is too long.'),
  wallet_address: z
    .string()
    .trim()
    .refine((val) => val === '' || ETH_ADDRESS_REGEX.test(val), {
      message: 'Enter a valid 42-character 0x Ethereum address.',
    }),
});

const editUserSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
  role: z.enum(['PLATFORM_ADMIN', 'GOVERNMENT_ADMIN', 'DEPARTMENT_OFFICER', 'CONTRACTOR', 'AUDITOR']),
  wallet_address: z
    .string()
    .trim()
    .refine((val) => val === '' || ETH_ADDRESS_REGEX.test(val), {
      message: 'Enter a valid 42-character 0x Ethereum address.',
    }),
  password: z
    .string()
    .refine((val) => val === '' || (val.length >= 8 && val.length <= 72), {
      message: 'New password must be 8–72 characters.',
    }),
});

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

type RoleFilterValue = 'ALL' | Role;
type StatusFilterValue = 'ALL' | 'ACTIVE' | 'INACTIVE';

export function UsersPage() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; message: string } | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createFullName, setCreateFullName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createRole, setCreateRole] = useState<Role>('GOVERNMENT_ADMIN');
  const [createPassword, setCreatePassword] = useState('');
  const [createShowPassword, setCreateShowPassword] = useState(false);
  const [createWallet, setCreateWallet] = useState('');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createFormError, setCreateFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Edit modal state
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<Role>('GOVERNMENT_ADMIN');
  const [editWallet, setEditWallet] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Status confirmation modal state
  const [statusTarget, setStatusTarget] = useState<AuthUser | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const params: UserListParams = { page: 1, page_size: 100 };
    if (roleFilter !== 'ALL') params.role = roleFilter;
    if (statusFilter === 'ACTIVE') params.is_active = true;
    if (statusFilter === 'INACTIVE') params.is_active = false;
    if (searchInput.trim()) params.search = searchInput.trim();

    try {
      const response = await adminUserService.list(params);
      setUsers(response.items);
      setTotal(response.total);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load user accounts.');
      setLoadError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, searchInput]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchUsers();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [fetchUsers]);

  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const item of users) {
      if (item.is_active) active += 1;
      else inactive += 1;
    }
    return { active, inactive };
  }, [users]);

  const hasActiveFilters =
    roleFilter !== 'ALL' || statusFilter !== 'ALL' || searchInput.trim() !== '';

  function resetCreateForm() {
    setCreateFullName('');
    setCreateEmail('');
    setCreateRole('GOVERNMENT_ADMIN');
    setCreatePassword('');
    setCreateShowPassword(false);
    setCreateWallet('');
    setCreateErrors({});
    setCreateFormError(null);
  }

  function openEditDialog(target: AuthUser) {
    setEditingUser(target);
    setEditFullName(target.full_name);
    setEditRole(target.role);
    setEditWallet(target.wallet_address ?? '');
    setEditPassword('');
    setEditErrors({});
    setEditFormError(null);
  }

  async function handleCopyWallet(userId: string, address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedId(userId);
      window.setTimeout(() => setCopiedId((prev) => (prev === userId ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures in headless/restricted environments.
    }
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateFormError(null);

    const parsed = createUserSchema.safeParse({
      full_name: createFullName,
      email: createEmail,
      role: createRole,
      password: createPassword,
      wallet_address: createWallet,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setCreateErrors(next);
      return;
    }

    setCreateErrors({});
    setCreating(true);
    try {
      const created = await adminUserService.create({
        full_name: parsed.data.full_name,
        email: parsed.data.email,
        role: parsed.data.role,
        password: parsed.data.password,
        wallet_address: parsed.data.wallet_address || null,
      });
      setCreateOpen(false);
      resetCreateForm();
      setFeedback({
        tone: 'success',
        message: `Created ${ROLE_LABELS[created.role]} account for ${created.full_name}.`,
      });
      await fetchUsers();
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not create user account.');
      setCreateFormError(apiErr.message);
      if (Object.keys(apiErr.fieldErrors).length > 0) {
        setCreateErrors(apiErr.fieldErrors);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingUser) return;
    setEditFormError(null);

    const parsed = editUserSchema.safeParse({
      full_name: editFullName,
      role: editRole,
      wallet_address: editWallet,
      password: editPassword,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setEditErrors(next);
      return;
    }

    setEditErrors({});
    setSavingEdit(true);
    try {
      const updated = await adminUserService.update(editingUser.id, {
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        wallet_address: parsed.data.wallet_address || null,
        ...(parsed.data.password ? { password: parsed.data.password } : {}),
      });
      setEditingUser(null);
      setFeedback({
        tone: 'success',
        message: `Updated ${updated.full_name} (${ROLE_LABELS[updated.role]}). Role changes apply immediately.`,
      });
      await fetchUsers();
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not update user account.');
      setEditFormError(apiErr.message);
      if (Object.keys(apiErr.fieldErrors).length > 0) {
        setEditErrors(apiErr.fieldErrors);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmStatusToggle() {
    if (!statusTarget) return;
    setStatusError(null);
    setTogglingStatus(true);
    const nextStatus = !statusTarget.is_active;
    try {
      const updated = await adminUserService.setStatus(statusTarget.id, nextStatus);
      setStatusTarget(null);
      setFeedback({
        tone: 'success',
        message: updated.is_active
          ? `Reactivated ${updated.full_name}.`
          : `Deactivated ${updated.full_name}. Active sessions are blocked immediately.`,
      });
      await fetchUsers();
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not update account status.');
      setStatusError(apiErr.message);
    } finally {
      setTogglingStatus(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Users"
        description="Provision accounts, assign operational roles, and control active access across the platform."
        actions={
          <Button
            size="sm"
            onClick={() => {
              resetCreateForm();
              setCreateOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            New user
          </Button>
        }
      />

      {feedback ? (
        <div
          role="status"
          className={
            feedback.tone === 'success'
              ? 'flex items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-4 py-2.5 text-sm text-success'
              : 'flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger'
          }
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="rounded-sm p-0.5 opacity-80 transition-opacity hover:opacity-100"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Matching accounts</span>
            <span className="text-2xl font-medium tabular-nums">{loading ? '—' : total}</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Active in view</span>
            <span className="text-2xl font-medium tabular-nums text-success">
              {loading ? '—' : counts.active}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Deactivated in view</span>
            <span className="text-2xl font-medium tabular-nums text-muted-foreground">
              {loading ? '—' : counts.inactive}
            </span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by name or email"
                aria-label="Search users"
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={roleFilter}
                onValueChange={(value) => setRoleFilter(value as RoleFilterValue)}
              >
                <SelectTrigger className="w-[180px]" aria-label="Filter by role">
                  <SelectValue placeholder="All roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All roles</SelectItem>
                  {ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(value) => setStatusFilter(value as StatusFilterValue)}
              >
                <SelectTrigger className="w-[150px]" aria-label="Filter by status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="INACTIVE">Deactivated</SelectItem>
                </SelectContent>
              </Select>

              {hasActiveFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchInput('');
                    setRoleFilter('ALL');
                    setStatusFilter('ALL');
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </div>

          {loadError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{loadError}</p>
              <Button variant="secondary" size="sm" onClick={() => void fetchUsers()}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="flex flex-col gap-3 p-4" aria-busy="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-11 w-full rounded-md" />
              ))}
            </div>
          ) : users.length === 0 ? (
            <EmptyState
              icon={UsersIcon}
              title={hasActiveFilters ? 'No matching users' : 'No user accounts yet'}
              description={
                hasActiveFilters
                  ? 'Try adjusting your search query or clearing the active filters.'
                  : 'Create accounts for Government Admins, Department Officers, Contractors, and Auditors.'
              }
              action={
                hasActiveFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchInput('');
                      setRoleFilter('ALL');
                      setStatusFilter('ALL');
                    }}
                  >
                    Reset filters
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => {
                      resetCreateForm();
                      setCreateOpen(true);
                    }}
                  >
                    <Plus aria-hidden="true" />
                    New user
                  </Button>
                )
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Wallet</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((item) => {
                  const isSelf = currentUser?.id === item.id;
                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium text-foreground">
                            {item.full_name}
                            {isSelf ? (
                              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                (you)
                              </span>
                            ) : null}
                          </span>
                          <span className="text-xs text-muted-foreground">{item.email}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={item.role === 'PLATFORM_ADMIN' ? 'outline' : 'neutral'}>
                          {ROLE_LABELS[item.role]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {item.wallet_address ? (
                          <div className="inline-flex items-center gap-1.5 font-mono text-xs text-subtle">
                            <span title={item.wallet_address}>
                              {truncateAddress(item.wallet_address)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyWallet(item.id, item.wallet_address!)}
                              aria-label={`Copy wallet address for ${item.full_name}`}
                              className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                            >
                              {copiedId === item.id ? (
                                <Check className="size-3.5 text-success" aria-hidden="true" />
                              ) : (
                                <Copy className="size-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={item.is_active ? 'success' : 'danger'}>
                          {item.is_active ? 'Active' : 'Deactivated'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatDate(item.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditDialog(item)}
                            aria-label={`Edit ${item.full_name}`}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSelf && item.is_active}
                            title={
                              isSelf && item.is_active
                                ? 'You cannot deactivate your own account.'
                                : undefined
                            }
                            onClick={() => {
                              setStatusError(null);
                              setStatusTarget(item);
                            }}
                          >
                            {item.is_active ? (
                              <>
                                <UserX className="size-3.5 text-danger" aria-hidden="true" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="size-3.5 text-success" aria-hidden="true" />
                                Activate
                              </>
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create User Dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create user account</DialogTitle>
            <DialogDescription>
              Provision a Government Admin, Department Officer, Contractor, or Auditor account.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleCreateSubmit} noValidate>
            {createFormError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{createFormError}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-full-name">Full name</Label>
              <Input
                id="create-full-name"
                value={createFullName}
                onChange={(e) => setCreateFullName(e.target.value)}
                placeholder="e.g. Priya Deshmukh"
                disabled={creating}
              />
              {createErrors.full_name ? (
                <p className="text-xs text-danger">{createErrors.full_name}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-email">Email</Label>
              <Input
                id="create-email"
                type="email"
                value={createEmail}
                onChange={(e) => setCreateEmail(e.target.value)}
                placeholder="priya.deshmukh@gov.local"
                disabled={creating}
              />
              {createErrors.email ? (
                <p className="text-xs text-danger">{createErrors.email}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-role">Role</Label>
              <Select
                value={createRole}
                onValueChange={(value) => setCreateRole(value as Role)}
                disabled={creating}
              >
                <SelectTrigger id="create-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREATABLE_ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {createErrors.role ? (
                <p className="text-xs text-danger">{createErrors.role}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-password">Initial password</Label>
              <div className="relative">
                <Input
                  id="create-password"
                  type={createShowPassword ? 'text' : 'password'}
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  disabled={creating}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setCreateShowPassword((prev) => !prev)}
                  aria-label={createShowPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {createShowPassword ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {createErrors.password ? (
                <p className="text-xs text-danger">{createErrors.password}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-wallet">
                Ethereum wallet address{' '}
                <span className="font-normal text-muted-foreground">
                  ({WALLET_ROLES.includes(createRole) ? 'recommended for on-chain signing' : 'optional'})
                </span>
              </Label>
              <Input
                id="create-wallet"
                value={createWallet}
                onChange={(e) => setCreateWallet(e.target.value)}
                placeholder="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
                className="font-mono text-xs"
                disabled={creating}
              />
              {createErrors.wallet_address ? (
                <p className="text-xs text-danger">{createErrors.wallet_address}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Creating…
                  </>
                ) : (
                  'Create account'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog
        open={editingUser !== null}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit user account</DialogTitle>
            <DialogDescription>
              {editingUser ? `${editingUser.email} — role changes take effect immediately.` : ''}
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleEditSubmit} noValidate>
            {editFormError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{editFormError}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-full-name">Full name</Label>
              <Input
                id="edit-full-name"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                disabled={savingEdit}
              />
              {editErrors.full_name ? (
                <p className="text-xs text-danger">{editErrors.full_name}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-role">Role</Label>
              <Select
                value={editRole}
                onValueChange={(value) => setEditRole(value as Role)}
                disabled={savingEdit || editingUser?.role === 'PLATFORM_ADMIN'}
              >
                <SelectTrigger id="edit-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(editingUser?.role === 'PLATFORM_ADMIN' ? ROLES : CREATABLE_ROLES).map(
                    (role) => (
                      <SelectItem key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              {editErrors.role ? <p className="text-xs text-danger">{editErrors.role}</p> : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-wallet">Ethereum wallet address</Label>
              <Input
                id="edit-wallet"
                value={editWallet}
                onChange={(e) => setEditWallet(e.target.value)}
                placeholder="Leave blank to clear"
                className="font-mono text-xs"
                disabled={savingEdit}
              />
              {editErrors.wallet_address ? (
                <p className="text-xs text-danger">{editErrors.wallet_address}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-password">Reset password (optional)</Label>
              <Input
                id="edit-password"
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                disabled={savingEdit}
              />
              {editErrors.password ? (
                <p className="text-xs text-danger">{editErrors.password}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditingUser(null)}
                disabled={savingEdit}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Save changes'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Activate / Deactivate Confirmation Dialog */}
      <Dialog
        open={statusTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setStatusTarget(null);
            setStatusError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {statusTarget?.is_active ? 'Deactivate user account?' : 'Reactivate user account?'}
            </DialogTitle>
            <DialogDescription>
              {statusTarget?.is_active
                ? `Deactivating ${statusTarget.full_name} (${statusTarget.email}) takes effect immediately on their very next API request, even before their current session expires.`
                : `Reactivating ${statusTarget?.full_name ?? ''} (${statusTarget?.email ?? ''}) will allow them to sign in again immediately.`}
            </DialogDescription>
          </DialogHeader>

          {statusError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{statusError}</span>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStatusTarget(null)}
              disabled={togglingStatus}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={statusTarget?.is_active ? 'destructive' : 'primary'}
              onClick={() => void handleConfirmStatusToggle()}
              disabled={togglingStatus}
            >
              {togglingStatus ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Updating…
                </>
              ) : statusTarget?.is_active ? (
                'Deactivate account'
              ) : (
                'Reactivate account'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
