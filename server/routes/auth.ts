import { RequestHandler } from "express";
import { getSupabaseAdmin, hasSupabaseServerConfig } from "../lib/supabase";

const PROFILES_TABLE = "profiles";
const ADMINS_TABLE = "admins";
const DEFAULT_ADMIN_EMAIL = "coinkrazy26@gmail.com";
const DEFAULT_ADMIN_PASSWORD = "admin123";

async function upsertAdminUser(params: {
  email: string;
  password: string;
  name?: string;
  isAdmin?: boolean;
}) {
  if (!hasSupabaseServerConfig) {
    return null;
  }

  const { email, password, name, isAdmin } = params;
  const admin = getSupabaseAdmin();
  const normalizedEmail = email.trim().toLowerCase();
  const displayName = name || normalizedEmail.split("@")[0];

  const { data: existingUsers, error: listErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) throw listErr;

  let userId = (existingUsers.users as Array<{ id: string; email?: string }>)
    .find((user) => user.email?.toLowerCase() === normalizedEmail)
    ?.id;

  if (!userId) {
    const { data: userRes, error: createErr } =
      await admin.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { name: displayName },
      });
    if (createErr) throw createErr;
    userId = userRes.user?.id;
  }

  if (!userId) {
    throw new Error("No user id returned");
  }

  const profilePayload = {
    id: userId,
    email: normalizedEmail,
    name: displayName,
    is_admin: !!isAdmin,
    verified: false,
    kyc_status: "not_submitted",
    kyc_documents: null,
    created_at: new Date().toISOString(),
    last_login_at: new Date().toISOString(),
    total_losses: 0,
    jackpot_opt_in: false,
  };

  const { error: profileErr } = await admin
    .from(PROFILES_TABLE)
    .upsert(profilePayload, {
      onConflict: "id",
    });
  if (profileErr) throw profileErr;

  if (isAdmin) {
    const { error: adminErr } = await admin
      .from(ADMINS_TABLE)
      .upsert({ user_id: userId }, { onConflict: "user_id" });
    if (adminErr) throw adminErr;
  }

  return userId;
}

export async function ensureDefaultAdminAccount() {
  return upsertAdminUser({
    email: DEFAULT_ADMIN_EMAIL,
    password: DEFAULT_ADMIN_PASSWORD,
    name: "Admin",
    isAdmin: true,
  });
}

export const seedTestUser: RequestHandler = async (req, res) => {
  try {
    if (!hasSupabaseServerConfig) {
      return res
        .status(501)
        .json({ error: "Supabase not configured on server" });
    }
    const { email, password, name, isAdmin } = req.body as {
      email: string;
      password: string;
      name?: string;
      isAdmin?: boolean;
    };
    if (!email || !password)
      return res.status(400).json({ error: "Missing email/password" });

    const userId = await upsertAdminUser({
      email,
      password,
      name,
      isAdmin,
    });

    return res.json({ success: true, userId });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || String(e) });
  }
};
