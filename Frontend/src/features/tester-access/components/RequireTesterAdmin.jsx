import { Outlet } from "react-router-dom";
import { useSession } from "@/features/auth";
import { hasAnyRole, ROLES } from "@/shared/lib/roles";
import { useTesterMe } from "../hooks/useTesterAccess.js";

/**
 * Guards the Testers page with the same rule as its menu item: a Super Admin, and GET
 * /api/tester-access/me says available: true. Anything else (another role, the switcher off here,
 * /me still loading or failed) shows nothing. The server still decides (rule 2).
 */
export default function RequireTesterAdmin() {
  const { user } = useSession();
  const isSuperAdmin = hasAnyRole(user, [ROLES.SuperAdmin]);
  const me = useTesterMe({ enabled: isSuperAdmin });
  if (!isSuperAdmin || me.data?.available !== true) return null;
  return <Outlet />;
}
