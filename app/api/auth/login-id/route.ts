import { NextResponse } from 'next/server';
import { clampString, jsonError, parseJsonBody } from '@/lib/api-helpers';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface LoginIdBody {
  identifier?: string;
  password?: string;
}

const GENERIC_AUTH_ERROR = 'Invalid Login ID/email or password';
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 40;
const attemptStore = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  if (attemptStore.size > 2000) {
    for (const [k, v] of attemptStore.entries()) {
      if (v.resetAt <= now) attemptStore.delete(k);
    }
  }
  const existing = attemptStore.get(key);
  if (!existing || existing.resetAt <= now) {
    attemptStore.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_LIMIT_MAX) {
    return false;
  }
  existing.count += 1;
  return true;
}

function escapeIlikeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function POST(request: Request) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (!checkRateLimit(`ip:${ip}`)) {
    return jsonError('Too many sign-in attempts. Please try again shortly.', 429);
  }

  const body = await parseJsonBody<LoginIdBody>(request);
  const identifier = clampString(body?.identifier, 160);
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!identifier || !password || password.length > 128) {
    return jsonError(GENERIC_AUTH_ERROR, 401);
  }

  let resolvedEmail: string | null = null;

  if (identifier.includes('@')) {
    resolvedEmail = identifier.toLowerCase();
  } else {
    const escaped = escapeIlikeLiteral(identifier);

    // 1. Lookup against user_accounts.badge_id (case-insensitive exact match)
    const { data: badgeAccount } = await supabaseAdmin
      .from('user_accounts')
      .select('email')
      .ilike('badge_id', escaped)
      .limit(1)
      .maybeSingle();

    if (badgeAccount?.email) {
      resolvedEmail = badgeAccount.email;
    } else {
      // 2. Fallback lookup against profiles.nfc_uid for riders
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .ilike('nfc_uid', escaped)
        .limit(1)
        .maybeSingle();

      if (profile?.id) {
        const { data: riderAccount } = await supabaseAdmin
          .from('user_accounts')
          .select('email')
          .eq('profile_id', profile.id)
          .limit(1)
          .maybeSingle();

        if (riderAccount?.email) {
          resolvedEmail = riderAccount.email;
        }
      }
    }
  }

  if (!resolvedEmail) {
    return jsonError(GENERIC_AUTH_ERROR, 401);
  }

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: signInError } =
    await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });

  if (signInError || !authData.user) {
    return jsonError(GENERIC_AUTH_ERROR, 401);
  }

  const { data: account, error: accErr } = await supabaseAdmin
    .from('user_accounts')
    .select('*')
    .eq('user_id', authData.user.id)
    .single();

  if (accErr || !account) {
    await supabase.auth.signOut().catch(() => {});
    return jsonError(GENERIC_AUTH_ERROR, 401);
  }

  return NextResponse.json({
    authenticated: true,
    account,
  });
}
