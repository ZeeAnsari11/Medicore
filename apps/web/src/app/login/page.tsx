'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { ApiError } from '@/lib/api-client';
import { MedicoreMark } from '@/components/brand/medicore-logo';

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

  const field = (invalid: boolean) =>
    `h-11 w-full rounded-[10px] border bg-white px-3.5 text-sm text-[#101828] outline-none transition placeholder:text-[#98A2B3] focus:border-blue-600 focus:ring-4 focus:ring-blue-100 ${invalid ? 'border-[#F04438]' : 'border-[#D0D5DD]'}`;
  const label = 'mb-1.5 block text-[13px] font-semibold text-[#101828]';
  const FEATURES = [
    ['Batch-level stock', 'Expiry, low stock and valuation per batch.'],
    ['Orders to delivery', 'Pending orders, processing and delivery challans.'],
    ['Ledgers and accounts', 'Customer and vendor ledgers with a full general ledger.'],
    ['Live and offline ready', 'Updates as people save, and works through weak connections.'],
  ];

  return (
    <div className="flex min-h-screen flex-wrap bg-white text-[#101828]">
      {/* Sign-in form */}
      <section className="flex min-w-0 flex-1 basis-[26rem] flex-col px-6 py-8 sm:px-14">
        <div className="flex items-center gap-2.5">
          <MedicoreMark size={34} />
          <span className="text-lg font-bold tracking-tight">Medicore</span>
        </div>

        <div className="mc-up my-auto w-full max-w-[380px] self-center py-10">
          <h1 className="text-[1.75rem] font-bold tracking-tight">Sign in to your workspace</h1>
          <p className="mb-7 mt-2 text-[14.5px] text-[#667085]">Enter your details to manage stock, orders and the books.</p>

          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            {loginError && (
              <div role="alert" className="mb-[18px] flex items-start gap-2.5 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-3 text-[13px] text-[#B42318]">
                <AlertCircle className="mt-px size-4 shrink-0" />
                {loginError instanceof ApiError ? loginError.message : 'Unable to sign in'}
              </div>
            )}

            <label htmlFor="username" className={label}>Username</label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              placeholder="your.username"
              aria-invalid={!!errors.username}
              className={`${field(!!errors.username)} mb-1`}
              {...register('username', { required: 'Username is required' })}
            />
            {errors.username && <p className="mb-2 flex items-center gap-1 text-xs text-[#B42318]"><AlertCircle className="size-3" />{errors.username.message}</p>}
            <div className="mb-4" />

            {/* Organization code: only shown when the server says this account exists in several organizations */}
            {needsOrganization && (
              <>
                <label htmlFor="organization" className={label}>
                  Organization code <span className="font-normal text-[#98A2B3]">(asked only when your username exists in several organizations)</span>
                </label>
                <input
                  id="organization"
                  type="text"
                  autoComplete="organization"
                  placeholder="your-organization"
                  className={`${field(!!errors.organization)} mb-1`}
                  {...register('organization', { required: 'Organization code is required' })}
                />
                {errors.organization && <p className="mb-2 text-xs text-[#B42318]">{errors.organization.message}</p>}
                <div className="mb-4" />
              </>
            )}

            <label htmlFor="password" className={label}>Password</label>
            <div className="relative mb-1">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                aria-invalid={!!errors.password}
                className={`${field(!!errors.password)} pr-12`}
                {...register('password', { required: 'Password is required' })}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-1.5 top-1.5 flex size-8 items-center justify-center text-[#667085] hover:text-[#101828]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
              </button>
            </div>
            {errors.password && <p className="flex items-center gap-1 text-xs text-[#B42318]"><AlertCircle className="size-3" />{errors.password.message}</p>}
            <div className="mb-5" />

            <button
              type="submit"
              disabled={isLoggingIn}
              className="flex h-[46px] w-full items-center justify-center gap-2 rounded-[10px] bg-blue-600 text-[14.5px] font-semibold text-white transition hover:bg-blue-700 disabled:opacity-75"
            >
              {isLoggingIn ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-[#EAECF0] pt-[18px] text-center text-[12.5px] text-[#667085]">
            Demo credentials
            <br />
            <code className="mt-2 inline-block rounded-lg bg-[#F2F4F7] px-2.5 py-1 font-mono text-[12.5px] text-[#344054]">admin@gmail.com / admin</code>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-[#98A2B3]">
          <span>&copy; {new Date().getFullYear()} Medicore</span>
          <span>Privacy</span>
          <span>Terms</span>
          <span>Status: all systems normal</span>
        </div>
      </section>

      {/* Brand panel */}
      <section className="relative flex min-w-0 flex-1 basis-[32rem] flex-col justify-center gap-7 overflow-hidden bg-sidebar px-6 py-12 text-white sm:p-14">
        <div aria-hidden className="absolute -right-[120px] -top-[120px] size-[420px] rounded-full opacity-50" style={{ background: 'radial-gradient(closest-side,var(--brand-600) 0%,transparent 70%)' }} />
        <div className="relative max-w-[520px]">
          <h2 className="text-[2.125rem] font-bold leading-[1.15] tracking-[-0.025em]">Every batch, every balance, in one reliable system.</h2>
          <p className="mt-3.5 text-[15.5px] leading-relaxed text-[#A8B3C7]">
            Sales, purchasing, batch-level stock, expiry, customer and vendor ledgers, and full accounting for pharmaceutical distributors.
          </p>
        </div>
        <div className="relative grid max-w-[520px] grid-cols-1 gap-3 sm:grid-cols-2">
          {FEATURES.map(([t, d]) => (
            <div key={t} className="rounded-xl border border-[#1E2940] bg-[#111A2E] p-4">
              <div className="text-sm font-semibold">{t}</div>
              <div className="mt-1 text-[12.5px] leading-normal text-[#8A97B0]">{d}</div>
            </div>
          ))}
        </div>
        <div className="mc-up relative max-w-[520px] rounded-xl bg-white p-[18px] text-[#101828]">
          <div className="flex justify-between text-[12.5px] text-[#667085]">
            <span>Today</span>
            <span className="font-semibold text-[#067647]">+12% vs last month</span>
          </div>
          <div className="mb-2.5 mt-1 text-[1.75rem] font-bold">20,756</div>
          <svg viewBox="0 0 400 50" width="100%" height="50" aria-hidden="true">
            <path d="M0 40C40 38 60 20 90 22S150 5 190 14 250 38 290 26 350 8 400 12" fill="none" stroke="var(--brand-600)" strokeWidth="2.5" />
          </svg>
        </div>
      </section>
    </div>
  );
}
