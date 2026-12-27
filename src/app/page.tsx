import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { LogOut } from "lucide-react";
import { auth, signOut } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bills } from "@/lib/db/schema";
import { ensureSeededServices, getOrCreateCycle } from "@/lib/cycles";
import { DashboardClient } from "@/components/dashboard/DashboardClient";

export default async function HomePage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const [{ cycle, settings }, serviceList] = await Promise.all([
    getOrCreateCycle(),
    ensureSeededServices(),
  ]);

  const db = getDb();
  const cycleBills = await db
    .select()
    .from(bills)
    .where(eq(bills.cycleId, cycle.id))
    .orderBy(asc(bills.dueDate), asc(bills.serviceName));

  return (
    <main className="min-h-dvh px-4 pb-10 pt-5">
      <header className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">
            Facturas Hogar
          </p>
          <h1 className="text-lg font-bold text-slate-900">
            Hola, {session.user.name?.split(" ")[0] ?? "Usuario"}
          </h1>
        </div>

        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button
            type="submit"
            title="Cerrar sesión"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs active:scale-95 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Salir
          </button>
        </form>
      </header>

      <DashboardClient
        initialCycle={cycle}
        initialSettings={settings}
        initialServices={serviceList}
        initialBills={cycleBills}
        needsReconnect={
          session.error === "RefreshTokenError" || !session.hasGmailAccess
        }
      />
    </main>
  );
}
