import { AlertCircle, ArrowLeft, ArrowRight, Check, Landmark, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { BudgetAmountInput } from '@/components/shared/BudgetAmountInput';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import { extractApiError } from '@/services/api';
import { projectService } from '@/services/projectService';
import {
  APPROVED_PROJECT_CATEGORIES,
  PROJECT_CURRENCIES,
  type ProjectCurrency,
} from '@/types/project';

const PROJECT_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,49}$/;
const DIGITS_ONLY_REGEX = /^[0-9]+$/;

const detailsStepSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Project name must be at least 3 characters.')
    .max(255, 'Project name must be 255 characters or fewer.'),
  project_code: z
    .string()
    .trim()
    .refine((val) => val === '' || PROJECT_CODE_REGEX.test(val), {
      message: 'Code must be 2–50 letters, digits, hyphens, or underscores.',
    }),
  category: z.string().trim().min(2, 'Select a project category.'),
  state: z
    .string()
    .trim()
    .min(2, 'State must be at least 2 characters.')
    .max(100, 'State must be 100 characters or fewer.'),
  city: z
    .string()
    .trim()
    .min(2, 'City must be at least 2 characters.')
    .max(100, 'City must be 100 characters or fewer.'),
  region_district: z
    .string()
    .trim()
    .min(2, 'District or region must be at least 2 characters.')
    .max(100, 'District or region must be 100 characters or fewer.'),
  site_address: z
    .string()
    .trim()
    .min(5, 'Enter the street or site address (at least 5 characters).')
    .max(500, 'Address must be 500 characters or fewer.'),
  description: z
    .string()
    .trim()
    .min(10, 'Provide a concise scope description (at least 10 characters).')
    .max(4000, 'Description must be 4,000 characters or fewer.'),
});

const budgetStepSchema = z
  .object({
    currency: z.enum(['INR', 'USD']),
    total_budget: z
      .string()
      .trim()
      .refine((val) => DIGITS_ONLY_REGEX.test(val) && Number(val) > 0, {
        message: 'Enter a positive whole-number budget using digits 0–9 only.',
      }),
    start_date: z.string().min(1, 'Select a start date.'),
    expected_end_date: z.string().min(1, 'Select an expected end date.'),
  })
  .refine(
    (data) => !data.start_date || !data.expected_end_date || data.expected_end_date >= data.start_date,
    {
      message: 'Expected end date must be on or after the start date.',
      path: ['expected_end_date'],
    },
  );

export function ProjectCreatePage() {
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2>(1);

  // Step 1 fields
  const [name, setName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [category, setCategory] = useState<string>(APPROVED_PROJECT_CATEGORIES[0]);
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [regionDistrict, setRegionDistrict] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [description, setDescription] = useState('');

  // Step 2 fields
  const [currency, setCurrency] = useState<ProjectCurrency>('INR');
  const [totalBudget, setTotalBudget] = useState('');
  const [startDate, setStartDate] = useState('');
  const [expectedEndDate, setExpectedEndDate] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function clearFieldError(field: string) {
    setFormError(null);
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function validateStep1(): boolean {
    const parsed = detailsStepSchema.safeParse({
      name,
      project_code: projectCode,
      category,
      state: stateName,
      city,
      region_district: regionDistrict,
      site_address: siteAddress,
      description,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return false;
    }
    setFieldErrors({});
    return true;
  }

  function handleNextStep() {
    setFormError(null);
    if (validateStep1()) {
      setStep(2);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (step === 1) {
      handleNextStep();
      return;
    }

    const parsedDetails = detailsStepSchema.safeParse({
      name,
      project_code: projectCode,
      category,
      state: stateName,
      city,
      region_district: regionDistrict,
      site_address: siteAddress,
      description,
    });
    const parsedBudget = budgetStepSchema.safeParse({
      currency,
      total_budget: totalBudget,
      start_date: startDate,
      expected_end_date: expectedEndDate,
    });

    if (!parsedDetails.success || !parsedBudget.success) {
      const next: Record<string, string> = {};
      const issues = [
        ...(parsedDetails.success ? [] : parsedDetails.error.issues),
        ...(parsedBudget.success ? [] : parsedBudget.error.issues),
      ];
      for (const issue of issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      if (!parsedDetails.success) setStep(1);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const created = await projectService.create({
        project_code: parsedDetails.data.project_code
          ? parsedDetails.data.project_code.toUpperCase()
          : null,
        name: parsedDetails.data.name,
        description: parsedDetails.data.description,
        category: parsedDetails.data.category,
        state: parsedDetails.data.state,
        city: parsedDetails.data.city,
        region_district: parsedDetails.data.region_district,
        site_address: parsedDetails.data.site_address,
        currency: parsedBudget.data.currency,
        total_budget: Number(parsedBudget.data.total_budget).toFixed(2),
        start_date: parsedBudget.data.start_date,
        expected_end_date: parsedBudget.data.expected_end_date,
      });

      navigate(`/projects/${created.id}/manage`, {
        replace: true,
        state: {
          banner: `Created "${created.name}" in Draft status and anchored ProjectCreated on-chain.`,
          txHash: created.latest_tx_hash,
        },
      });
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not create project.');
      setFormError(apiErr.message);
      if (Object.keys(apiErr.fieldErrors).length > 0) {
        setFieldErrors(apiErr.fieldErrors);
        const step1Keys = [
          'name',
          'project_code',
          'category',
          'state',
          'city',
          'region_district',
          'site_address',
          'description',
        ];
        if (step1Keys.some((k) => k in apiErr.fieldErrors)) {
          setStep(1);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New project"
        description="Register a public infrastructure project and anchor its approved ceiling budget on the blockchain."
        actions={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/projects">
              <ArrowLeft aria-hidden="true" />
              Back to projects
            </Link>
          </Button>
        }
      />

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        {/* Step indicator */}
        <ol aria-label="Project creation steps" className="grid grid-cols-2 gap-3">
          <li>
            <button
              type="button"
              onClick={() => {
                if (!submitting) setStep(1);
              }}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors',
                step === 1
                  ? 'border-accent bg-card text-foreground shadow-subtle'
                  : 'border-border bg-muted/40 text-subtle hover:bg-muted',
              )}
            >
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                  step === 2 ? 'bg-success/15 text-success' : 'bg-accent text-accent-foreground',
                )}
              >
                {step === 2 ? <Check className="size-3.5" aria-hidden="true" /> : '1'}
              </span>
              <div className="flex flex-col">
                <span className="text-xs font-medium text-foreground">Project details</span>
                <span className="text-xs text-muted-foreground">Name, address, category, scope</span>
              </div>
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                if (!submitting && step === 1) handleNextStep();
              }}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors',
                step === 2
                  ? 'border-accent bg-card text-foreground shadow-subtle'
                  : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
              )}
            >
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                  step === 2 ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                2
              </span>
              <div className="flex flex-col">
                <span className="text-xs font-medium text-foreground">Budget &amp; schedule</span>
                <span className="text-xs text-muted-foreground">Ceiling budget and dates</span>
              </div>
            </button>
          </li>
        </ol>

        <Card>
          <CardHeader>
            <CardTitle>
              {step === 1 ? 'Step 1 — Project details' : 'Step 2 — Budget & schedule'}
            </CardTitle>
            <CardDescription>
              {step === 1
                ? 'Define the infrastructure scope and full site location. All details become visible to authorized roles.'
                : 'Set the approved total budget ceiling (INR default, USD optional) and expected delivery window.'}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form className="flex flex-col gap-5" onSubmit={handleSubmit} noValidate>
              {formError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs text-danger"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              ) : null}

              {step === 1 ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="project-name">Project name</Label>
                    <Input
                      id="project-name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearFieldError('name');
                      }}
                      placeholder="e.g. East Ring Road Resurfacing & Drainage"
                      aria-invalid={Boolean(fieldErrors.name)}
                      disabled={submitting}
                    />
                    {fieldErrors.name ? (
                      <p className="text-xs text-danger">{fieldErrors.name}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-code">
                        Project code{' '}
                        <span className="font-normal text-muted-foreground">(optional)</span>
                      </Label>
                      <Input
                        id="project-code"
                        value={projectCode}
                        onChange={(e) => {
                          setProjectCode(e.target.value);
                          clearFieldError('project_code');
                        }}
                        placeholder="Auto-generated if blank"
                        className="font-mono text-xs uppercase"
                        aria-invalid={Boolean(fieldErrors.project_code)}
                        disabled={submitting}
                      />
                      {fieldErrors.project_code ? (
                        <p className="text-xs text-danger">{fieldErrors.project_code}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-category">Category</Label>
                      <Select
                        value={category}
                        onValueChange={(value) => {
                          setCategory(value);
                          clearFieldError('category');
                        }}
                        disabled={submitting}
                      >
                        <SelectTrigger id="project-category">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {APPROVED_PROJECT_CATEGORIES.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors.category ? (
                        <p className="text-xs text-danger">{fieldErrors.category}</p>
                      ) : null}
                    </div>
                  </div>

                  {/* Structured Address Section */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-state">State</Label>
                      <Input
                        id="project-state"
                        value={stateName}
                        onChange={(e) => {
                          setStateName(e.target.value);
                          clearFieldError('state');
                        }}
                        placeholder="e.g. Maharashtra"
                        aria-invalid={Boolean(fieldErrors.state)}
                        disabled={submitting}
                      />
                      {fieldErrors.state ? (
                        <p className="text-xs text-danger">{fieldErrors.state}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-city">City</Label>
                      <Input
                        id="project-city"
                        value={city}
                        onChange={(e) => {
                          setCity(e.target.value);
                          clearFieldError('city');
                        }}
                        placeholder="e.g. Pune"
                        aria-invalid={Boolean(fieldErrors.city)}
                        disabled={submitting}
                      />
                      {fieldErrors.city ? (
                        <p className="text-xs text-danger">{fieldErrors.city}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="project-region">District / region</Label>
                    <Input
                      id="project-region"
                      value={regionDistrict}
                      onChange={(e) => {
                        setRegionDistrict(e.target.value);
                        clearFieldError('region_district');
                      }}
                      placeholder="e.g. Pune District"
                      aria-invalid={Boolean(fieldErrors.region_district)}
                      disabled={submitting}
                    />
                    {fieldErrors.region_district ? (
                      <p className="text-xs text-danger">{fieldErrors.region_district}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="project-site-address">Site / project address</Label>
                    <Textarea
                      id="project-site-address"
                      value={siteAddress}
                      onChange={(e) => {
                        setSiteAddress(e.target.value);
                        clearFieldError('site_address');
                      }}
                      placeholder="e.g. Survey No. 42, East Ring Road Corridor, Hadapsar, Pune 411028"
                      rows={2}
                      className="min-h-[68px]"
                      aria-invalid={Boolean(fieldErrors.site_address)}
                      disabled={submitting}
                    />
                    {fieldErrors.site_address ? (
                      <p className="text-xs text-danger">{fieldErrors.site_address}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="project-description">Scope description</Label>
                    <Textarea
                      id="project-description"
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        clearFieldError('description');
                      }}
                      placeholder="Describe the civil works, target beneficiaries, and key deliverables."
                      rows={4}
                      aria-invalid={Boolean(fieldErrors.description)}
                      disabled={submitting}
                    />
                    {fieldErrors.description ? (
                      <p className="text-xs text-danger">{fieldErrors.description}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t pt-4">
                    <Button variant="secondary" type="button" asChild>
                      <Link to="/projects">Cancel</Link>
                    </Button>
                    <Button type="button" onClick={handleNextStep}>
                      Continue to budget
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-lg border bg-muted/40 p-3.5 text-xs">
                    <p className="font-medium text-foreground">{name.trim()}</p>
                    <p className="mt-0.5 text-muted-foreground">
                      {category} · {city.trim()}, {stateName.trim()} ({regionDistrict.trim()})
                      {projectCode.trim() ? ` · ${projectCode.trim().toUpperCase()}` : ''}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">{siteAddress.trim()}</p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="project-budget">Total approved budget</Label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Select
                        value={currency}
                        onValueChange={(value) => {
                          setCurrency(value as ProjectCurrency);
                          clearFieldError('currency');
                        }}
                        disabled={submitting}
                      >
                        <SelectTrigger
                          id="project-currency"
                          aria-label="Budget currency"
                          className="w-full sm:w-[130px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PROJECT_CURRENCIES.map((item) => (
                            <SelectItem key={item.code} value={item.code}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <BudgetAmountInput
                        id="project-budget"
                        value={totalBudget}
                        onChange={(digits) => {
                          setTotalBudget(digits);
                          clearFieldError('total_budget');
                        }}
                        currency={currency}
                        step={1000}
                        placeholder="e.g. 1000000"
                        disabled={submitting}
                        invalid={Boolean(fieldErrors.total_budget)}
                        className="flex-1"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>Digits 0–9 only · adjuster steps by 1,000</span>
                      {totalBudget && Number(totalBudget) > 0 ? (
                        <span className="font-medium text-foreground tabular-nums">
                          {formatCurrency(totalBudget, currency)}
                        </span>
                      ) : null}
                    </div>
                    {fieldErrors.total_budget ? (
                      <p className="text-xs text-danger">{fieldErrors.total_budget}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-start-date">Start date</Label>
                      <Input
                        id="project-start-date"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          clearFieldError('start_date');
                          clearFieldError('expected_end_date');
                        }}
                        aria-invalid={Boolean(fieldErrors.start_date)}
                        disabled={submitting}
                      />
                      {fieldErrors.start_date ? (
                        <p className="text-xs text-danger">{fieldErrors.start_date}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="project-end-date">Expected end date</Label>
                      <Input
                        id="project-end-date"
                        type="date"
                        value={expectedEndDate}
                        onChange={(e) => {
                          setExpectedEndDate(e.target.value);
                          clearFieldError('expected_end_date');
                        }}
                        aria-invalid={Boolean(fieldErrors.expected_end_date)}
                        disabled={submitting}
                      />
                      {fieldErrors.expected_end_date ? (
                        <p className="text-xs text-danger">{fieldErrors.expected_end_date}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3.5 text-xs text-subtle">
                    <Landmark className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                    <p>
                      Submitting creates the project in <strong>Draft</strong> status and relays a{' '}
                      <code className="font-mono text-foreground">ProjectCreated</code> transaction
                      to the smart contract. Allocate budget and assign a Department Officer on the
                      next screen to activate the project.
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-4">
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => {
                        setFieldErrors({});
                        setStep(1);
                      }}
                      disabled={submitting}
                    >
                      <ArrowLeft aria-hidden="true" />
                      Back
                    </Button>
                    <Button type="submit" disabled={submitting}>
                      {submitting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          Anchoring on-chain…
                        </>
                      ) : (
                        'Create project'
                      )}
                    </Button>
                  </div>
                </>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
