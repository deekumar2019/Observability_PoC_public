import type { OpaqueSession } from '@microsoft/rayfin-auth';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Root } from './Root';
import type { AuthConfig, IAuthService } from './services/rayfin-auth.service';

// The console's own behavior is covered elsewhere; here it stands in for "protected app content".
vi.mock('./App.tsx', () => ({ default: () => <h1>Protected console</h1> }));

const authenticated: OpaqueSession = {
  user: null,
  isAuthenticated: true,
  isAnonymous: false,
};

function service(config: AuthConfig = { kind: 'ready' }): IAuthService {
  return {
    config,
    canSignIn: config.kind === 'ready',
    resolveSession: vi.fn(async () => null),
    signIn: vi.fn(async () => authenticated),
  };
}

const content = () => screen.queryByRole('heading', { name: 'Protected console' });

describe('protected app content with standalone sign-in', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not render the console while session resolution is pending', () => {
    const auth = service();
    auth.resolveSession = vi.fn(() => new Promise<OpaqueSession | null>(() => {}));
    render(<Root rayfinAuthService={auth} />);
    expect(content()).toBeNull();
    expect(screen.getByText('Connecting to Fabric…')).toBeVisible();
  });

  it('offers sign-in without rendering protected content', async () => {
    render(<Root rayfinAuthService={service()} />);
    expect(await screen.findByRole('button', { name: 'Sign in with Microsoft' })).toBeVisible();
    expect(content()).toBeNull();
  });

  it('renders the console only after a silent authenticated session resolves', async () => {
    const auth = service();
    auth.resolveSession = vi.fn(async () => authenticated);
    render(<Root rayfinAuthService={auth} />);
    expect(await screen.findByRole('heading', { name: 'Protected console' })).toBeVisible();
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('does not treat an anonymous SDK session as an authenticated app user', async () => {
    const auth = service();
    auth.resolveSession = vi.fn(async () => ({ ...authenticated, isAnonymous: true }));
    render(<Root rayfinAuthService={auth} />);
    expect(await screen.findByRole('button', { name: 'Sign in with Microsoft' })).toBeVisible();
    expect(content()).toBeNull();
  });

  it('keeps content protected after interactive sign-in fails', async () => {
    const auth = service();
    auth.signIn = vi.fn(async () => {
      throw new Error('Sign-in was cancelled.');
    });
    render(<Root rayfinAuthService={auth} />);
    const button = await screen.findByRole('button', { name: 'Sign in with Microsoft' });
    await act(async () => fireEvent.click(button));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in was cancelled.');
    expect(content()).toBeNull();
  });

  it('removes protected content when the authenticated session ends', async () => {
    const auth = service();
    auth.resolveSession = vi.fn(async () => authenticated);
    let notify: ((session: OpaqueSession | null) => void) | undefined;
    auth.onSessionChange = vi.fn((listener) => {
      notify = listener;
      return vi.fn();
    });
    render(<Root rayfinAuthService={auth} />);
    expect(await screen.findByRole('heading', { name: 'Protected console' })).toBeVisible();
    await act(async () => notify?.(null));
    expect(await screen.findByRole('button', { name: 'Sign in with Microsoft' })).toBeVisible();
    expect(content()).toBeNull();
  });

  it.each<AuthConfig>([
    { kind: 'not-deployed' },
    { kind: 'incomplete', missing: ['publishableKey'] },
    { kind: 'config-error', message: 'Runtime configuration is unavailable.' },
  ])('fails closed for $kind configuration', async (config) => {
    await act(async () => render(<Root rayfinAuthService={service(config)} />));
    expect(content()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in with Microsoft' })).toBeNull();
  });
});
