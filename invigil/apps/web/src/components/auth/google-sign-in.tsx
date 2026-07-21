'use client';

import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { useAuth } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { dashboardPath } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { useState } from 'react';

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';

function GoogleSignInInner() {
  const { loginGoogle } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleDemo() {
    setLoading(true);
    setError('');
    try {
      await loginGoogle({ email: 'admin@invigil.dev', name: 'Super Admin', googleId: 'demo-google-admin' });
      const raw = localStorage.getItem('invigil_auth');
      const role = raw ? JSON.parse(raw).user.role : 'CANDIDATE';
      router.push(dashboardPath(role));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  if (!GOOGLE_CLIENT_ID) {
    return (
      <>
        <Button type="button" variant="outline" className="w-full h-10 text-[13px]" onClick={handleDemo} disabled={loading}>
          Continue with Google (demo)
        </Button>
        <p className="text-[11px] text-muted-foreground text-center mt-2">Set NEXT_PUBLIC_GOOGLE_CLIENT_ID for production OAuth</p>
        {error && <p className="text-[13px] text-destructive mt-2">{error}</p>}
      </>
    );
  }

  return (
    <>
      <GoogleLogin
        onSuccess={async (res) => {
          if (!res.credential) return;
          setLoading(true);
          setError('');
          try {
            await loginGoogle({ credential: res.credential });
            const raw = localStorage.getItem('invigil_auth');
            const role = raw ? JSON.parse(raw).user.role : 'CANDIDATE';
            router.push(dashboardPath(role));
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Google sign-in failed');
          } finally {
            setLoading(false);
          }
        }}
        onError={() => setError('Google sign-in was cancelled or failed')}
        theme="outline"
        size="large"
        width="100%"
        text="continue_with"
      />
      {error && <p className="text-[13px] text-destructive mt-2">{error}</p>}
    </>
  );
}

export function GoogleSignIn() {
  if (!GOOGLE_CLIENT_ID) return <GoogleSignInInner />;
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <GoogleSignInInner />
    </GoogleOAuthProvider>
  );
}
