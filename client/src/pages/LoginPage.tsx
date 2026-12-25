import { AlertCircle, Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { DEFAULT_ROLE_ROUTE } from '@/lib/roles';
import { extractApiError } from '@/services/api';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

interface LocationState {
  from?: { pathname?: string; search?: string };
}

export function LoginPage() {
  const { isAuthenticated, user, login, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && user) {
    const target = state?.from?.pathname && state.from.pathname !== '/login'
      ? `${state.from.pathname}${state.from.search ?? ''}`
      : DEFAULT_ROLE_ROUTE[user.role];
    return <Navigate to={target} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    clearSessionNotice();

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'email' || key === 'password') {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const signedInUser = await login({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      const fallbackRoute = DEFAULT_ROLE_ROUTE[signedInUser.role];
      const requestedPath =
        state?.from?.pathname && state.from.pathname !== '/login'
          ? `${state.from.pathname}${state.from.search ?? ''}`
          : fallbackRoute;
      navigate(requestedPath, { replace: true });
    } catch (error) {
      const parsedError = extractApiError(error, 'Sign in failed. Verify your credentials and try again.');
      setFormError(parsedError.message);
      if (parsedError.fieldErrors.email || parsedError.fieldErrors.password) {
        setFieldErrors({
          email: parsedError.fieldErrors.email,
          password: parsedError.fieldErrors.password,
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const bannerMessage = formError ?? sessionNotice;

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-6 py-16 sm:py-24">
      <Card>
        <CardHeader className="gap-2">
          <div className="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground">
            <Lock className="size-4" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <CardTitle className="text-lg">Sign in</CardTitle>
            <CardDescription>
              Access your role workspace using the credentials issued by the Platform Admin.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
            {bannerMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{bannerMessage}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="name@publicfunds.gov"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                disabled={submitting}
              />
              {fieldErrors.email ? (
                <p id="email-error" className="text-xs text-danger">
                  {fieldErrors.email}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                  disabled={submitting}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={submitting}
                >
                  {showPassword ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password ? (
                <p id="password-error" className="text-xs text-danger">
                  {fieldErrors.password}
                </p>
              ) : null}
            </div>

            <Button type="submit" className="mt-1" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </Button>

            <p className="text-xs text-muted-foreground">
              Sessions expire after 60 minutes. Role and account status changes apply immediately.
            </p>
          </form>
        </CardContent>
      </Card>

      <Button variant="link" asChild className="self-center">
        <Link to="/">Back to public projects</Link>
      </Button>
    </div>
  );
}
