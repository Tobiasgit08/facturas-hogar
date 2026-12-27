import { redirect } from "next/navigation";
import { ReceiptText, ShieldCheck, AlertCircle } from "lucide-react";
import { auth, signIn } from "@/lib/auth";

interface LoginPageProps {
  searchParams: Promise<{ error?: string }>;
}

const ERROR_MESSAGES: Record<string, string> = {
  AccessDenied:
    "Tu cuenta de Google no está autorizada para acceder a esta app. Revisá la variable ALLOWED_EMAILS.",
  OAuthSignin: "No se pudo iniciar el flujo de Google. Revisá GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET.",
  OAuthCallbackError:
    "Error al volver desde Google. Verificá la Redirect URI configurada en Google Cloud Console.",
  Configuration:
    "Faltan variables de entorno de autenticación (AUTH_SECRET, GOOGLE_CLIENT_ID o GOOGLE_CLIENT_SECRET).",
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await auth();
  if (session?.user && session.hasGmailAccess && !session.error) {
    redirect("/");
  }

  const params = await searchParams;
  const errorKey = params.error;
  const errorMessage = errorKey
    ? ERROR_MESSAGES[errorKey] ??
      "No se pudo completar el inicio de sesión. Intentá nuevamente."
    : null;

  return (
    <main className="flex min-h-dvh flex-col justify-between px-6 py-10">
      <div className="mt-8 flex flex-col items-center text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md">
          <ReceiptText className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Facturas Hogar
        </h1>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-600">
          Control automático de servicios mensuales directo desde tu Gmail, con
          resumen en PDF listo para WhatsApp.
        </p>
      </div>

      <div className="my-8 space-y-4">
        {errorMessage && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-left text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <p>{errorMessage}</p>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/" });
            }}
          >
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-teal-700 px-4 py-3.5 text-base font-semibold text-white shadow-sm transition active:scale-[0.99] hover:bg-teal-800 cursor-pointer"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.72 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.12 3.2 3.03 7.29 3.03 12.5s4.09 9.3 9.14 9.3c5.27 0 8.77-3.71 8.77-8.93 0-.6-.06-1.15-.19-1.77z"
                />
              </svg>
              Continuar con Google
            </button>
          </form>

          <div className="mt-4 flex items-start gap-2.5 text-xs text-slate-500">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
            <p>
              Acceso privado familiar con permiso de <strong>solo lectura</strong>{" "}
              en Gmail. Nunca se modifican ni borran tus correos.
            </p>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-slate-400">
        Uso personal y familiar
      </p>
    </main>
  );
}
