'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { ApiError } from '@/lib/api-client';
import { Button, Input, Label, Alert } from '@medicore/ui';
import { MedicoreLogo, MedicoreMark } from '@/components/brand/medicore-logo';

interface LoginFormValues {
  username: string;
  password: string;
  organization?: string;
}

export default function LoginPage() {
  const { login, isLoggingIn, loginError, user, isLoading } = useAuth();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const needsOrganization = loginError instanceof ApiError && loginError.status === 409;
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>();

  useEffect(() => {
    if (!isLoading && user) {
      const destination = user.systemRole === 'SUPER_ADMIN' ? '/platform/tenants' : '/dashboard';
      router.replace(destination);
    }
  }, [isLoading, user, router]);

  const onSubmit = async (values: LoginFormValues) => {
    try {
      const result = await login({ ...values, organization: values.organization?.trim() || undefined });
      const destination = result.user.systemRole === 'SUPER_ADMIN' ? '/platform/tenants' : '/dashboard';
      router.replace(destination);
    } catch {
      // surfaced via loginError below
    }
  };

  const fieldCls = (invalid: boolean) =>
    `h-12 w-full rounded-xl border bg-card px-4 text-[15px] ${invalid ? 'border-destructive/60' : 'border-input hover:border-primary/40'}`;

  return (
    <div className="flex min-h-screen flex-wrap bg-background">
      {/* Brand panel */}
      <section className="relative flex min-h-[280px] flex-1 basis-[34rem] flex-col justify-between overflow-hidden bg-[#0A1F1C] p-8 text-white sm:p-14">
        <MedicoreLogo size={44} tone="light" className="relative z-10" />
        <div className="relative z-10 my-10 max-w-md">
          <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">Every batch, every balance, in one calm view.</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-[#B7CFCA]">Distribution management for your pharmacy: stock, expiry, customers and the books.</p>
        </div>
        <p className="relative z-10 text-sm text-[#7FA39C]">Medicore · medicine &amp; pharmaceutical distribution</p>
        <svg className="mc-capsule pointer-events-none absolute -right-14 top-32 overflow-visible opacity-90" width="320" height="160" viewBox="0 0 320 160" aria-hidden="true">
          <g transform="rotate(-30 160 80)">
            <rect x="20" y="40" width="280" height="80" rx="40" fill="#12B5A0" />
            <path d="M160 40h100a40 40 0 010 80H160z" fill="#A7F3D0" />
          </g>
        </svg>
        <svg className="mc-capsule pointer-events-none absolute bottom-20 right-28 overflow-visible opacity-50" style={{ animationDelay: '-3s' }} width="200" height="100" viewBox="0 0 200 100" aria-hidden="true">
          <g transform="rotate(25 100 50)">
            <rect x="10" y="25" width="180" height="50" rx="25" fill="#0A8F7E" />
            <path d="M100 25h65a25 25 0 010 50h-65z" fill="#4FE3C8" />
          </g>
        </svg>
      </section>

      {/* Sign-in form */}
      <section className="flex flex-1 basis-[26rem] items-center justify-center p-6 sm:p-10">
        <div className="mc-up w-full max-w-[26rem]">
          <MedicoreMark size={48} animate className="mb-5 lg:hidden" />
          <h2 className="font-display text-3xl font-bold tracking-tight">Welcome back</h2>
          <p className="mt-1.5 text-[15px] text-muted-foreground">Sign in to your Medicore account.</p>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
            {loginError && (
              <Alert variant="destructive" className="rounded-xl border-destructive/30 bg-destructive/10">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span className="text-destructive">{loginError instanceof ApiError ? loginError.message : 'Unable to sign in'}</span>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="username" className="text-[13px] font-semibold">
                Username
              </Label>
              <Input
                id="username"
                type="text"
                autoComplete="username"
                placeholder="your.username"
                aria-invalid={!!errors.username}
                className={fieldCls(!!errors.username)}
                {...register('username', { required: 'Username is required' })}
              />
              {errors.username && (
                <p className="flex items-center gap-1 text-xs text-destructive">
                  <AlertCircle className="h-3 w-3" />
                  {errors.username.message}
                </p>
              )}
            </div>

            {/* Organization code: only shown when the server says this account exists in several organizations */}
            {needsOrganization && (
              <div className="space-y-1.5">
                <Label htmlFor="organization" className="text-[13px] font-semibold">
                  Organization code
                </Label>
                <Input
                  id="organization"
                  type="text"
                  autoComplete="organization"
                  placeholder="your-organization"
                  className={fieldCls(false)}
                  {...register('organization', { required: 'Organization code is required' })}
                />
                {errors.organization && <p className="text-xs text-destructive">{errors.organization.message}</p>}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-[13px] font-semibold">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  aria-invalid={!!errors.password}
                  className={`${fieldCls(!!errors.password)} pr-12`}
                  {...register('password', { required: 'Password is required' })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="flex items-center gap-1 text-xs text-destructive">
                  <AlertCircle className="h-3 w-3" />
                  {errors.password.message}
                </p>
              )}
            </div>

            <Button
              type="submit"
              disabled={isLoggingIn}
              className="mt-2 h-12 w-full rounded-xl text-base font-semibold shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#12B5A0] disabled:opacity-75"
            >
              {isLoggingIn ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>

          <div className="mt-8 border-t border-border pt-5 text-center">
            <p className="text-xs text-muted-foreground">
              Demo credentials:
              <br />
              <code className="mt-2 inline-block rounded-lg bg-muted px-2 py-1 font-mono text-xs text-foreground">admin@gmail.com / admin</code>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
