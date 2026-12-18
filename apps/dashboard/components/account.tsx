'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { client, payload } from './client';
import { Button } from './ui/button';

const schema = z.object({
  email: z.string().trim(),
  password: z.string(),
  name: z.string().trim(),
});
type Fields = z.infer<typeof schema>;
type Mode = 'login' | 'register' | 'forgot' | 'resend';

export function Account({
  action,
  token,
  signedIn,
}: {
  action: string;
  token: string;
  signedIn: boolean;
}) {
  const [mode, setMode] = useState<Mode>('login');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const params = useSearchParams();
  const query = useQueryClient();
  const form = useForm<Fields>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '', name: '' },
  });
  const verifying = action === 'verify';
  const resetting = action === 'reset';
  const linking = action === 'extension' && signedIn;
  const formTitle = verifying
    ? 'Verify your email'
    : resetting
      ? 'Set a new password'
      : linking
        ? 'Link the Chrome extension'
        : {
            login: 'Sign in to Markzen',
            register: 'Create your account',
            forgot: 'Reset your password',
            resend: 'Resend verification',
          }[mode];

  async function submit(data: Fields) {
    setError('');
    setMessage('');
    try {
      if (linking) {
        const result = payload(
          await client.POST('/api/v1/extension/authorize', {
            body: {
              challenge: params.get('challenge') ?? '',
              state: params.get('state') ?? '',
              redirect_uri: params.get('redirect_uri') ?? '',
            },
          }),
        );
        window.location.assign(result.url);
      } else if (verifying) {
        payload(await client.POST('/api/v1/auth/verify', { body: { token } }));
        setMessage('Email verified. You can sign in now.');
      } else if (resetting) {
        payload(
          await client.POST('/api/v1/auth/reset-password', {
            body: { token, password: data.password },
          }),
        );
        await query.invalidateQueries({ queryKey: ['profile'] });
        setMessage('Password updated. You can sign in now.');
      } else if (mode === 'login') {
        payload(
          await client.POST('/api/v1/auth/login', {
            body: { email: data.email, password: data.password },
          }),
        );
        await query.invalidateQueries({ queryKey: ['profile'] });
      } else if (mode === 'register') {
        payload(await client.POST('/api/v1/auth/register', { body: data }));
        setMessage('Check your email for a verification link.');
      } else {
        const route =
          mode === 'forgot'
            ? '/api/v1/auth/forgot-password'
            : '/api/v1/auth/resend-verification';
        payload(await client.POST(route, { body: { email: data.email } }));
        setMessage('If the account is eligible, an email is on its way.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Try again.');
    }
  }

  return (
    <section className="account panel" id="account">
      <h2>{formTitle}</h2>
      {action === 'extension' && !signedIn && (
        <p>Sign in before linking the extension.</p>
      )}
      {action === 'invite' && (
        <p>Use the email address that received the workspace invitation.</p>
      )}
      {linking && (
        <p>
          Allow the Chrome extension to send feedback to your Markzen projects.
        </p>
      )}
      <form onSubmit={form.handleSubmit(submit)} className="form-stack">
        {!linking && !verifying && !resetting && (
          <>
            {mode === 'register' && (
              <label>
                Name
                <input
                  autoComplete="name"
                  required
                  maxLength={120}
                  {...form.register('name')}
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                {...form.register('email')}
              />
            </label>
          </>
        )}
        {(resetting ||
          (!linking &&
            !verifying &&
            (mode === 'login' || mode === 'register'))) && (
          <label>
            Password
            <input
              type="password"
              autoComplete={
                mode === 'login' && !resetting
                  ? 'current-password'
                  : 'new-password'
              }
              minLength={mode === 'register' || resetting ? 10 : 1}
              maxLength={128}
              required
              {...form.register('password')}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="success">
            {message}
          </p>
        )}
        {message && (verifying || resetting) ? (
          <a href="/">Back to sign in</a>
        ) : (
          <Button variant="primary" disabled={form.formState.isSubmitting}>
            {linking
              ? 'Allow extension access'
              : verifying
                ? 'Verify email'
                : resetting
                  ? 'Update password'
                  : mode === 'login'
                    ? 'Sign in'
                    : mode === 'register'
                      ? 'Create account'
                      : 'Send email'}
          </Button>
        )}
      </form>
      {!linking && !verifying && !resetting && (
        <div className="account-links">
          {(mode === 'login'
            ? (['register', 'forgot', 'resend'] as const)
            : (['login'] as const)
          ).map((item) => (
            <Button
              key={item}
              variant="ghost"
              type="button"
              onClick={() => {
                setMode(item);
                setMessage('');
                setError('');
              }}
            >
              {
                {
                  register: 'Create account',
                  forgot: 'Forgot password?',
                  resend: 'Resend verification',
                  login: 'Back to sign in',
                }[item]
              }
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
