import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ensureAppSettings, ensureSeededServices } from "@/lib/cycles";
import { SettingsClient } from "@/components/settings/SettingsClient";

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const [settings, services] = await Promise.all([
    ensureAppSettings(),
    ensureSeededServices(),
  ]);

  return (
    <SettingsClient initialSettings={settings} initialServices={services} />
  );
}
