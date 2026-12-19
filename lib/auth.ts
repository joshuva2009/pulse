import type { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { jsonError } from '@/lib/api-helpers';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { UserAccount, UserRole } from '@/lib/types';

export interface AuthContext {
  user: User;
  account: UserAccount;
}

export type RoleGuardResult =
  | { user: User; account: UserAccount; errorResponse: null }
  | { user: null; account: null; errorResponse: NextResponse };

export const ROLE_HOME_ROUTE: Record<UserRole, string> = {
  rider: '/rider',
  paramedic: '/paramedic',
  dispatcher: '/dispatch',
  hospital: '/hospital',
};

/**
 * Resolves the authenticated Supabase Auth user (from Bearer token or SSR cookies)
 * and loads their authoritative role record from `public.user_accounts`.
 */
export async function getAuthenticatedAccount(
  request?: Request
): Promise<AuthContext | null> {
  let user: User | null = null;

  const authHeader = request?.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (!error && data.user) {
        user = data.user;
      }
    }
  }

  if (!user) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user) {
        user = data.user;
      }
    } catch {
      return null;
    }
  }

  if (!user) return null;

  const { data: account, error: accError } = await supabaseAdmin
    .from('user_accounts')
    .select('*')
    .eq('user_id', user.id)
    .single();

  if (accError || !account) return null;

  return { user, account: account as UserAccount };
}

/**
 * Verifies authentication AND checks that the user's server-stored role
 * is included in `allowedRoles`.
 */
export async function requireRole(
  allowedRoles: UserRole[],
  request?: Request
): Promise<RoleGuardResult> {
  const auth = await getAuthenticatedAccount(request);
  if (!auth) {
    return {
      user: null,
      account: null,
      errorResponse: jsonError('Authentication required', 401),
    };
  }

  if (!allowedRoles.includes(auth.account.role)) {
    return {
      user: null,
      account: null,
      errorResponse: jsonError(
        `Role '${auth.account.role}' is not authorized for this action`,
        403
      ),
    };
  }

  return {
    user: auth.user,
    account: auth.account,
    errorResponse: null,
  };
}
